import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { loadActor } from "@/server/actor";
import { abandonBundle, bundleView, payBundleInTestMode, startBundle, verifyBundlePayment } from "@/modules/payments/bundles";
import { refundOrder } from "@/modules/payments/refunds";
import { payBundles, payRefunds } from "@/modules/payments/schema";
import { notifications } from "@/db/schema";
import { grant } from "../fixtures";
import { checkoutSig, fakeRazorpay, invoiceOf, orderRow, paidCourse, paymentEvent, postWebhook, refundEvent, startCheckout, useRazorpay, type FakeRazorpay } from "./helpers";

afterAll(closeDb);

/** One learner with a seat held at two institutes: what a marketplace cart turns into. */
async function twoInstitutes(tag: string) {
  const a = await paidCourse(`Bundle ${tag} A`);
  const b = await paidCourse(`Bundle ${tag} B`, { pricePaise: 500_000 });
  const atA = await a.student(`Bundle ${tag} Learner`);
  await grant(atA.userId, "student", { universityId: b.uni.id });
  const atB = await loadActor(atA.userId, b.uni.id);
  const one = await startCheckout(atA, a.batch.id);
  const two = await startCheckout(atB, b.batch.id);
  return { userId: atA.userId, orderIds: [one.orderId, two.orderId], total: one.order.totalPaise + two.order.totalPaise, totals: [one.order.totalPaise, two.order.totalPaise], a, b };
}

const bundleRow = async (id: string) => (await systemDb().select().from(payBundles).where(eq(payBundles.id, id)))[0];

describe("one payment for several orders", () => {
  let fake: FakeRazorpay;
  let undo: () => void;
  beforeEach(() => {
    fake = fakeRazorpay();
    undo = useRazorpay(fake);
  });
  afterEach(() => undo());

  it("pays orders at different institutes with one Razorpay payment, each with its own invoice", async () => {
    const t = await twoInstitutes("Pay");
    const { bundleId } = await startBundle(t.userId, t.orderIds);
    const b = await bundleRow(bundleId);
    expect(b).toMatchObject({ totalPaise: t.total, gateway: "razorpay", status: "pending" });
    expect((await bundleView(t.userId, bundleId)).items).toHaveLength(2);

    const p = fake.pay(b.gatewayOrderId);
    expect(p.amount).toBe(t.total);
    await verifyBundlePayment(t.userId, { bundleId, razorpayOrderId: b.gatewayOrderId, razorpayPaymentId: p.id, signature: checkoutSig(b.gatewayOrderId, p.id) });
    for (const id of t.orderIds) {
      expect(await orderRow(id)).toMatchObject({ status: "paid", gatewayPaymentId: p.id });
      expect(await invoiceOf(id)).toBeTruthy();
    }
    expect(await bundleRow(bundleId)).toMatchObject({ status: "paid", gatewayPaymentId: p.id });
  });

  it("refuses a bad signature, and someone else's bundle", async () => {
    const t = await twoInstitutes("Sig");
    const { bundleId } = await startBundle(t.userId, t.orderIds);
    const b = await bundleRow(bundleId);
    const p = fake.pay(b.gatewayOrderId);
    await expect(verifyBundlePayment(t.userId, { bundleId, razorpayOrderId: b.gatewayOrderId, razorpayPaymentId: p.id, signature: "nope" })).rejects.toMatchObject({ status: 422 });
    const other = await twoInstitutes("Sig Other");
    await expect(bundleView(other.userId, bundleId)).rejects.toMatchObject({ status: 404 });
    await expect(startBundle(other.userId, t.orderIds)).rejects.toMatchObject({ status: 404 });
    for (const id of t.orderIds) expect((await orderRow(id)).status).toBe("pending");
  });

  it("settles a bundle from the webhook when the browser never comes back, once", async () => {
    const t = await twoInstitutes("Hook");
    const { bundleId } = await startBundle(t.userId, t.orderIds);
    const b = await bundleRow(bundleId);
    const p = fake.pay(b.gatewayOrderId);
    expect(await postWebhook(paymentEvent("payment.captured", p))).toMatchObject({ status: 200, body: { status: "processed", outcome: "bundle_paid_2" } });
    for (const id of t.orderIds) expect((await orderRow(id)).status).toBe("paid");

    const again = fake.pay(b.gatewayOrderId);
    expect(await postWebhook(paymentEvent("payment.captured", again))).toMatchObject({ body: { outcome: "bundle_duplicate_payment" } });
    const short = fake.pay(b.gatewayOrderId, { amount: t.total - 100 });
    expect(await postWebhook(paymentEvent("payment.captured", short))).toMatchObject({ body: { status: "rejected", outcome: "bundle_amount_mismatch" } });
  });

  it("releases every seat when the payment fails or the learner gives up", async () => {
    const failed = await twoInstitutes("Fail");
    const f = await startBundle(failed.userId, failed.orderIds);
    const fb = await bundleRow(f.bundleId);
    await postWebhook(paymentEvent("payment.failed", fake.pay(fb.gatewayOrderId, { status: "failed" })));
    for (const id of failed.orderIds) expect((await orderRow(id)).status).toBe("failed");
    expect((await bundleRow(f.bundleId)).status).toBe("failed");

    const quit = await twoInstitutes("Quit");
    const q = await startBundle(quit.userId, quit.orderIds);
    await abandonBundle(quit.userId, q.bundleId);
    for (const id of quit.orderIds) expect((await orderRow(id)).status).toBe("failed");
  });

  it("keeps the one checkout when the learner checks out the same orders again", async () => {
    const t = await twoInstitutes("Again");
    const first = await startBundle(t.userId, t.orderIds);
    const second = await startBundle(t.userId, [...t.orderIds].reverse());
    expect(second.bundleId).toBe(first.bundleId);
    expect((await bundleRow(first.bundleId)).status).toBe("pending");
    expect((await bundleView(t.userId, first.bundleId)).items).toHaveLength(2);
  });

  it("a payment on a checkout that a newer one replaced still confirms its orders", async () => {
    const t = await twoInstitutes("Late");
    const first = await startBundle(t.userId, t.orderIds);
    const a = await bundleRow(first.bundleId);
    // "Buy" on one of the two starts a second checkout for that order alone. The first one's
    // Razorpay order can still be paid: an open widget, or a UPI request approved late.
    const second = await startBundle(t.userId, [t.orderIds[0]]);
    expect(second.bundleId).not.toBe(first.bundleId);
    expect((await bundleRow(first.bundleId)).status).toBe("expired");

    const p = fake.pay(a.gatewayOrderId);
    expect(p.amount).toBe(t.total);
    await verifyBundlePayment(t.userId, { bundleId: first.bundleId, razorpayOrderId: a.gatewayOrderId, razorpayPaymentId: p.id, signature: checkoutSig(a.gatewayOrderId, p.id) });
    for (const id of t.orderIds) expect(await orderRow(id)).toMatchObject({ status: "paid", gatewayPaymentId: p.id });
    expect(await bundleRow(first.bundleId)).toMatchObject({ status: "paid", gatewayPaymentId: p.id });

    // If the newer checkout is then paid as well, it is a second payment for an order already paid: finance is told.
    const b = await bundleRow(second.bundleId);
    const twice = fake.pay(b.gatewayOrderId);
    expect(await postWebhook(paymentEvent("payment.captured", twice))).toMatchObject({ body: { status: "processed", outcome: "bundle_duplicate_payment" } });
    expect(await orderRow(t.orderIds[0])).toMatchObject({ status: "paid", gatewayPaymentId: p.id });
    const { notifications } = await import("@/db/schema");
    const told = await systemDb().select().from(notifications).where(eq(notifications.kind, "finance.duplicate_payment"));
    expect(told.some((n) => n.body.includes(twice.id))).toBe(true);
  });

  it("settles a replaced checkout from the webhook too, instead of ignoring the payment", async () => {
    const t = await twoInstitutes("Late Hook");
    const first = await startBundle(t.userId, t.orderIds);
    const a = await bundleRow(first.bundleId);
    await startBundle(t.userId, [t.orderIds[1]]);
    const p = fake.pay(a.gatewayOrderId);
    expect(await postWebhook(paymentEvent("payment.captured", p))).toMatchObject({ status: 200, body: { status: "processed", outcome: "bundle_paid_2" } });
    for (const id of t.orderIds) expect((await orderRow(id)).status).toBe("paid");
  });

  it("closing a replaced checkout doesn't release the orders the newer one is paying for", async () => {
    const t = await twoInstitutes("Closed Old");
    const first = await startBundle(t.userId, t.orderIds);
    const second = await startBundle(t.userId, [t.orderIds[0]]);
    await abandonBundle(t.userId, first.bundleId);
    expect((await orderRow(t.orderIds[0])).status).toBe("pending");
    expect((await bundleRow(second.bundleId)).status).toBe("pending");
    // A failed payment on the old checkout's Razorpay order leaves them alone as well.
    const a = await bundleRow(first.bundleId);
    await postWebhook(paymentEvent("payment.failed", fake.pay(a.gatewayOrderId, { status: "failed" })));
    expect((await orderRow(t.orderIds[0])).status).toBe("pending");
  });

  it("the hourly safety net confirms a cart payment that the browser and the webhook both missed", async () => {
    const t = await twoInstitutes("Missed");
    const { bundleId } = await startBundle(t.userId, t.orderIds);
    const b = await bundleRow(bundleId);
    const p = fake.pay(b.gatewayOrderId);
    const { reconcilePayments } = await import("@/modules/payments/jobs");
    const { systemActorFor } = await import("@/server/actor");
    const first = await orderRow(t.orderIds[0]);
    const sys = systemActorFor(first.universityId);
    // Too recent: left alone (the learner may still be paying).
    expect((await reconcilePayments(sys)).confirmed).toBe(0);
    const later = new Date(Date.now() + 20 * 60_000);
    // One institute's run settles the whole cart, since the payment was for all of it.
    expect((await reconcilePayments(sys, later)).confirmed).toBe(2);
    for (const id of t.orderIds) expect(await orderRow(id)).toMatchObject({ status: "paid", gatewayPaymentId: p.id });
    expect(await bundleRow(bundleId)).toMatchObject({ status: "paid", gatewayPaymentId: p.id });
    // The other institute's run has nothing left to do, and neither has a repeat.
    const second = await orderRow(t.orderIds[1]);
    expect((await reconcilePayments(systemActorFor(second.universityId), later)).confirmed).toBe(0);
    expect((await reconcilePayments(sys, later)).confirmed).toBe(0);
  });
});

describe("refunds of a cart payment", () => {
  let fake: FakeRazorpay;
  let undo: () => void;
  beforeEach(() => {
    fake = fakeRazorpay();
    undo = useRazorpay(fake);
  });
  afterEach(() => undo());

  const refundsOf = async (orderId: string) => (await systemDb().select().from(payRefunds).where(eq(payRefunds.orderId, orderId))).map((r) => [r.amountPaise, r.status]);
  async function paidCart(tag: string) {
    const t = await twoInstitutes(tag);
    const { bundleId } = await startBundle(t.userId, t.orderIds);
    const b = await bundleRow(bundleId);
    const p = fake.pay(b.gatewayOrderId);
    await postWebhook(paymentEvent("payment.captured", p));
    return { ...t, p };
  }

  it("a refund Zinny started for one order of a cart is completed by its webhook, at either institute", async () => {
    const t = await paidCart("Refund");
    // The second institute's order: the cart's gateway order doesn't lead to it by itself.
    fake.refundStatus = "pending";
    const r = await refundOrder(t.b.accounts, { orderId: t.orderIds[1], amountPaise: 100_000, reason: "Joined a week late" });
    expect(r.status).toBe("pending");
    const [mine] = await systemDb().select().from(payRefunds).where(eq(payRefunds.id, r.refundId));
    const rzp = fake.refunds.get(mine.gatewayRefundId!)!;
    rzp.status = "processed";
    expect((await postWebhook(refundEvent("refund.processed", rzp, t.p))).body).toMatchObject({ status: "processed", outcome: "refund_processed" });
    expect(await refundsOf(t.orderIds[1])).toEqual([[100_000, "processed"]]);
    expect(await refundsOf(t.orderIds[0])).toEqual([]);

    // And the first institute's.
    const r2 = await refundOrder(t.a.accounts, { orderId: t.orderIds[0], amountPaise: 50_000, reason: "Goodwill for a cancelled class" });
    const [mine2] = await systemDb().select().from(payRefunds).where(eq(payRefunds.id, r2.refundId));
    const rzp2 = fake.refunds.get(mine2.gatewayRefundId!)!;
    rzp2.status = "failed";
    expect((await postWebhook(refundEvent("refund.failed", rzp2, t.p))).body).toMatchObject({ status: "processed", outcome: "refund_failed" });
    expect(await refundsOf(t.orderIds[0])).toEqual([[50_000, "failed"]]);
  });

  it("the whole cart refunded from the Razorpay dashboard refunds every order in it", async () => {
    const t = await paidCart("Dash All");
    const dash = { id: "rfnd_CartWhole00001", entity: "refund", payment_id: t.p.id, amount: t.total, currency: "INR", status: "processed", notes: [] };
    const body = refundEvent("refund.processed", dash, t.p);
    expect((await postWebhook(body)).body).toMatchObject({ status: "processed", outcome: "bundle_refund_recorded_2" });
    expect(await refundsOf(t.orderIds[0])).toEqual([[t.totals[0], "processed"]]);
    expect(await refundsOf(t.orderIds[1])).toEqual([[t.totals[1], "processed"]]);
    for (const id of t.orderIds) expect((await orderRow(id)).status).toBe("refunded");
    // Razorpay sending it again records nothing twice.
    expect((await postWebhook(body)).body).toMatchObject({ duplicate: true });
    expect((await postWebhook(refundEvent("refund.processed", dash, t.p))).body).toMatchObject({ outcome: "bundle_refund_known" });
    expect(await refundsOf(t.orderIds[0])).toHaveLength(1);
  });

  it("part of a cart refunded from the dashboard can't be matched to an order, so Accounts at each institute are told", async () => {
    const t = await paidCart("Dash Part");
    const dash = { id: "rfnd_CartPart000001", entity: "refund", payment_id: t.p.id, amount: 70_000, currency: "INR", status: "processed", notes: [] };
    expect((await postWebhook(refundEvent("refund.processed", dash, t.p))).body).toMatchObject({ status: "processed", outcome: "bundle_refund_unmatched" });
    for (const id of t.orderIds) expect(await refundsOf(id)).toEqual([]);
    for (const c of [t.a, t.b]) {
      const told = await systemDb().select().from(notifications).where(eq(notifications.userId, c.accounts.userId));
      const mine = told.filter((n) => n.kind === "finance.refund_unmatched");
      expect(mine).toHaveLength(1);
      expect(mine[0].body).toContain("₹700");
      expect(mine[0].body).toContain(dash.id);
    }
  });

  it("a refund on some other payment is ignored", async () => {
    const t = await paidCart("Other Pay");
    const dash = { id: "rfnd_OtherPay000001", entity: "refund", payment_id: "pay_SomeoneElse001", amount: t.total, currency: "INR", status: "processed", notes: [] };
    expect((await postWebhook(refundEvent("refund.processed", dash, { ...t.p, id: "pay_SomeoneElse001" }))).body).toMatchObject({ status: "ignored", outcome: "other_payment" });
    for (const id of t.orderIds) expect(await refundsOf(id)).toEqual([]);
  });
});

describe("test mode", () => {
  it("pays a bundle with the mock gateway", async () => {
    const t = await twoInstitutes("Mock");
    const { bundleId } = await startBundle(t.userId, t.orderIds);
    expect((await bundleRow(bundleId)).gateway).toBe("mock");
    await payBundleInTestMode(t.userId, bundleId);
    for (const id of t.orderIds) expect((await orderRow(id)).status).toBe("paid");
  });

  it("keeps bundles away from the app's database role", async () => {
    const c = await paidCourse("Bundle Role U");
    const { withTenant } = await import("@/server/tenant");
    await expect(withTenant(c.admin, (tx) => tx.select().from(payBundles))).rejects.toThrow();
  });
});
