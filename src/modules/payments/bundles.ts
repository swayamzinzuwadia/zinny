/**
 * Bundles: one payment for several orders, so a marketplace cart with courses from different
 * institutes is paid in one go. Each order stays an ordinary order at its own institute (seat,
 * GST invoice, refunds); the bundle carries only the shared Razorpay order and payment.
 *
 *  - start: the learner's own pending orders, one gateway order for their total.
 *  - pay: the Checkout signature is verified, the payment checked against the bundle total
 *    (captured if only authorised), then core `confirmPayment` runs for every order with the
 *    same payment id. The webhook does the same when the browser never comes back.
 *  - dismiss or failure: core `failPayment` releases every seat.
 *
 * Exception to "never use systemDb()", like the marketplace: a bundle spans institutes, so
 * its two tables have no university_id and are read and written through the system
 * connection. Everything that changes an order goes through core under that order's
 * institute.
 */
import { and, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { systemDb } from "@/db/client";
import { courses, orders, universities, users } from "@/db/schema";
import { audit, confirmPayment, failPayment, gateway, notify, systemActorFor, withTenant } from "@/server/core";
import { NotFoundError, ValidationError } from "@/server/errors";
import { testModeAllowed } from "./config";
import { financeUserIds } from "./internal";
import { inr } from "./money";
import { GatewayError, isRazorpay, RAZORPAY_CHECKOUT_JS } from "./razorpay";
import { payBundleOrders, payBundles, type BundleStatus } from "./schema";
import type { RazorpayCheckoutOptions } from "./checkout";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function bundleOrders(bundleId: string) {
  return systemDb()
    .select({
      id: orders.id,
      universityId: orders.universityId,
      userId: orders.userId,
      status: orders.status,
      basePaise: orders.basePaise,
      gstPaise: orders.gstPaise,
      totalPaise: orders.totalPaise,
      gatewayPaymentId: orders.gatewayPaymentId,
      /** The course's own name. The checkout page shows the marketplace listing's title, found by this batch. */
      title: courses.title,
      // Never null: a bundle's orders are marketplace purchases, each made with its seat.
      batchId: sql<string>`${orders.batchId}`,
      institute: universities.name,
      instituteSlug: universities.slug,
    })
    .from(payBundleOrders)
    .innerJoin(orders, eq(orders.id, payBundleOrders.orderId))
    .innerJoin(courses, eq(courses.id, orders.courseId))
    .innerJoin(universities, eq(universities.id, orders.universityId))
    .where(eq(payBundleOrders.bundleId, bundleId))
    .orderBy(universities.name, courses.title);
}

async function ownBundle(userId: string, bundleId: string) {
  if (!UUID.test(bundleId)) throw new NotFoundError("Checkout");
  const [b] = await systemDb().select().from(payBundles).where(eq(payBundles.id, bundleId));
  if (!b || b.userId !== userId) throw new NotFoundError("Checkout");
  return b;
}

/**
 * One gateway order for these pending orders, all the learner's own. Checking out the same
 * orders again returns the bundle already open for them. A different set starts a new bundle
 * and the earlier one expires; it keeps its orders, because its gateway order can still be
 * paid (an open widget, a UPI request approved late), and a payment that lands on it must
 * still confirm them (`settleBundle`).
 */
export async function startBundle(userId: string, orderIds: string[]): Promise<{ bundleId: string }> {
  const ids = [...new Set(orderIds)];
  if (ids.length === 0) throw new ValidationError("There's nothing to pay for.");
  const db = systemDb();
  const rows = await db.select().from(orders).where(inArray(orders.id, ids));
  if (rows.length !== ids.length || rows.some((o) => o.userId !== userId)) throw new NotFoundError("Order");
  if (rows.some((o) => o.status !== "pending")) throw new ValidationError("One of these checkouts has closed. Go back to your cart and try again.");
  const totalPaise = rows.reduce((n, o) => n + o.totalPaise, 0);
  const g = gateway();

  // Pending bundles that hold any of these orders, each with all of its orders.
  const open = await db
    .select({ id: payBundles.id, totalPaise: payBundles.totalPaise, gateway: payBundles.gateway, orderId: payBundleOrders.orderId })
    .from(payBundles)
    .innerJoin(payBundleOrders, eq(payBundleOrders.bundleId, payBundles.id))
    .where(
      and(
        eq(payBundles.userId, userId),
        eq(payBundles.status, "pending"),
        inArray(payBundles.id, db.select({ id: payBundleOrders.bundleId }).from(payBundleOrders).where(inArray(payBundleOrders.orderId, ids))),
      ),
    );
  const held = new Map<string, { totalPaise: number; gateway: string; orderIds: Set<string> }>();
  for (const r of open) {
    const b = held.get(r.id) ?? { totalPaise: r.totalPaise, gateway: r.gateway, orderIds: new Set<string>() };
    b.orderIds.add(r.orderId);
    held.set(r.id, b);
  }
  // The same orders, total and gateway: one checkout, however many times Check out is pressed.
  for (const [id, b] of held) {
    if (b.gateway === g.name && b.totalPaise === totalPaise && b.orderIds.size === ids.length && ids.every((x) => b.orderIds.has(x))) return { bundleId: id };
  }

  const bundleId = crypto.randomUUID();
  const go = await g.createOrder({ amountPaise: totalPaise, receipt: `bundle_${bundleId.slice(0, 30)}`, notes: { bundleId } });

  await db.transaction(async (tx) => {
    if (held.size) await tx.update(payBundles).set({ status: "expired" }).where(and(inArray(payBundles.id, [...held.keys()]), eq(payBundles.status, "pending")));
    await tx.insert(payBundles).values({ id: bundleId, userId, totalPaise, gateway: g.name, gatewayOrderId: go.gatewayOrderId });
    await tx.insert(payBundleOrders).values(ids.map((orderId) => ({ bundleId, orderId })));
  });
  for (const o of rows) {
    const sys = systemActorFor(o.universityId);
    await withTenant(sys, (tx) => audit(tx, sys, "payment.bundle_start", "order", o.id, { bundleId, totalPaise }));
  }
  return { bundleId };
}

export type BundleView = {
  id: string;
  status: BundleStatus;
  totalPaise: number;
  items: Awaited<ReturnType<typeof bundleOrders>>;
  gateway: { kind: "mock"; testMode: boolean } | { kind: "razorpay"; scriptUrl: string; options: RazorpayCheckoutOptions; mode: "test" | "live" } | { kind: "other"; name: string };
  problem: string | null;
};

export async function bundleView(userId: string, bundleId: string): Promise<BundleView> {
  const b = await ownBundle(userId, bundleId);
  const [items, [me]] = await Promise.all([
    bundleOrders(b.id),
    systemDb().select({ name: users.name, email: users.email, phone: users.phone }).from(users).where(eq(users.id, userId)),
  ]);
  const g = gateway();
  let problem: string | null = null;
  let gw: BundleView["gateway"];
  if (isRazorpay(g)) {
    if (b.gateway !== "razorpay") problem = "This checkout was started before online payments were switched on. Go back to your cart and check out again.";
    gw = {
      kind: "razorpay",
      scriptUrl: RAZORPAY_CHECKOUT_JS,
      mode: g.mode,
      options: {
        key: g.keyId,
        order_id: b.gatewayOrderId,
        amount: b.totalPaise,
        currency: "INR",
        name: "Zinny marketplace",
        description: `${items.length} ${items.length === 1 ? "recording" : "recordings"}`,
        prefill: { name: me?.name ?? "", email: me?.email ?? "", ...(me?.phone ? { contact: me.phone } : {}) },
        notes: { bundleId: b.id },
        theme: { color: "#0B5E4C" },
        config: undefined,
        retry: { enabled: true, max_count: 3 },
        timeout: 900,
        remember_customer: false,
      },
    };
  } else if (g.name === "mock") {
    gw = { kind: "mock", testMode: testModeAllowed() };
    if (!testModeAllowed()) problem = "Online payments aren't set up yet. Try again later.";
    if (b.gateway !== "mock") problem = "This checkout was started with Razorpay, which isn't set up here any more. Go back to your cart and check out again.";
  } else {
    gw = { kind: "other", name: g.name };
    problem = "This payment method isn't available.";
  }
  if (b.status === "pending" && items.some((i) => i.status !== "pending" && i.status !== "paid")) {
    problem = "Part of this checkout has closed. Go back to your cart and check out again.";
  }
  return { id: b.id, status: b.status, totalPaise: b.totalPaise, items, gateway: gw, problem };
}

/**
 * Confirms every order in the bundle with one payment. Safe to repeat: core skips orders
 * already paid. It works for a bundle a newer checkout replaced too, since the money is taken
 * either way. An order that another payment already paid for is a second payment: its
 * institute's finance staff are told to refund it, as for a single order paid twice.
 */
export async function settleBundle(bundleId: string, gatewayPaymentId: string) {
  const items = await bundleOrders(bundleId);
  // Only a bundle made before orders stayed with a replaced checkout can be empty. Nothing can be confirmed for it.
  if (items.length === 0) {
    throw new ValidationError(
      `This checkout was replaced by a newer one, so payment ${gatewayPaymentId} can't be matched to an order. Contact support with that payment ID and it will be refunded.`,
      "bundle_replaced",
    );
  }
  let duplicates = 0;
  for (const o of items) {
    if (o.gatewayPaymentId && o.gatewayPaymentId !== gatewayPaymentId && ["paid", "refund_due", "refunded"].includes(o.status)) {
      duplicates++;
      const sys = systemActorFor(o.universityId);
      const body = `${o.title}: payment ${gatewayPaymentId} of ${inr(o.totalPaise)} is a second payment for an order that was already paid with ${o.gatewayPaymentId}. Refund it from the Razorpay dashboard.`;
      await withTenant(sys, async (tx) => {
        await notify(tx, o.universityId, await financeUserIds(tx), { kind: "finance.duplicate_payment", title: "A student paid twice", body, data: { orderId: o.id } });
        await audit(tx, sys, "finance.duplicate_payment", "order", o.id, { body });
      });
      continue;
    }
    await confirmPayment(o.universityId, { orderId: o.id, gatewayPaymentId });
  }
  // A bundle already paid keeps the payment that paid it.
  await systemDb()
    .update(payBundles)
    .set({ status: "paid", gatewayPaymentId, paidAt: new Date() })
    .where(and(eq(payBundles.id, bundleId), sql`${payBundles.status} <> 'paid'`));
  return { orders: items.length, duplicates };
}

/**
 * For the hourly safety net: Razorpay bundles not yet paid that hold an order of this
 * institute and were started between 15 minutes and 3 days ago. A cart is paid on the
 * bundle's own gateway order, so the per-order check never sees its payment.
 */
export async function unpaidBundlesOf(universityId: string, now: Date) {
  const db = systemDb();
  return db
    .select({ id: payBundles.id, gatewayOrderId: payBundles.gatewayOrderId, totalPaise: payBundles.totalPaise })
    .from(payBundles)
    .where(
      and(
        eq(payBundles.gateway, "razorpay"),
        inArray(payBundles.status, ["pending", "failed", "expired"]),
        gt(payBundles.createdAt, new Date(now.getTime() - 3 * 86_400_000)),
        lt(payBundles.createdAt, new Date(now.getTime() - 15 * 60_000)),
        inArray(
          payBundles.id,
          db
            .select({ id: payBundleOrders.bundleId })
            .from(payBundleOrders)
            .innerJoin(orders, eq(orders.id, payBundleOrders.orderId))
            .where(and(eq(orders.universityId, universityId), inArray(orders.status, ["pending", "failed", "expired"]))),
        ),
      ),
    )
    .orderBy(desc(payBundles.createdAt))
    .limit(50);
}

/** The bundle a Razorpay order belongs to, for the webhook. */
export async function bundleByGatewayOrder(gatewayOrderId: string) {
  const [b] = await systemDb().select().from(payBundles).where(eq(payBundles.gatewayOrderId, gatewayOrderId));
  return b ?? null;
}

/** The success callback from Razorpay Checkout, for a bundle. */
export async function verifyBundlePayment(userId: string, input: { bundleId: string; razorpayOrderId: string; razorpayPaymentId: string; signature: string }) {
  const b = await ownBundle(userId, input.bundleId);
  const g = gateway();
  if (!isRazorpay(g) || b.gateway !== "razorpay") throw new ValidationError("This checkout isn't paid through Razorpay.");
  if (input.razorpayOrderId !== b.gatewayOrderId) throw new ValidationError("This payment belongs to a different checkout, so it can't be used here.", "order_mismatch");
  if (!g.verifyPayment({ gatewayOrderId: b.gatewayOrderId, gatewayPaymentId: input.razorpayPaymentId, signature: input.signature })) {
    throw new ValidationError("We couldn't verify this payment with Razorpay. If money left your account, it's refunded automatically; otherwise try again.", "bad_signature");
  }
  try {
    let p = await g.fetchPayment(input.razorpayPaymentId);
    if (p.order_id !== b.gatewayOrderId || p.amount !== b.totalPaise || p.currency !== "INR") {
      throw new ValidationError("This payment doesn't match the checkout total, so it wasn't accepted. Contact support.", "payment_mismatch");
    }
    if (p.status === "failed") throw new ValidationError("Razorpay says this payment failed. Try again.", "payment_failed");
    if (p.status === "authorized") p = await g.capturePayment(p.id, b.totalPaise);
  } catch (e) {
    if (!(e instanceof GatewayError)) throw e;
    // Razorpay unreachable: the verified signature is enough; the webhook confirms the capture later.
  }
  return settleBundle(b.id, input.razorpayPaymentId);
}

/** Test-mode payment for a bundle (mock gateway, development and demo sites only). */
export async function payBundleInTestMode(userId: string, bundleId: string) {
  const b = await ownBundle(userId, bundleId);
  if (gateway().name !== "mock" || b.gateway !== "mock") throw new ValidationError("Test payments are off. Use the real checkout.");
  if (!testModeAllowed()) throw new ValidationError("Test payments are off on this site.");
  if (b.status === "paid") return { orders: 0 };
  if (b.status !== "pending") throw new ValidationError("This checkout has closed. Go back to your cart and check out again.");
  return settleBundle(b.id, `mock_pay_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`);
}

/** Checkout dismissed or the payment failed: release every seat (core only changes pending orders). */
export async function abandonBundle(userId: string, bundleId: string) {
  const b = await ownBundle(userId, bundleId);
  return releaseBundle(b.id);
}

/** Fails every pending order in the bundle and closes it. Used by abandon and by the webhook's payment.failed. */
export async function releaseBundle(bundleId: string) {
  // Only the checkout that is still open may release its seats. One a newer checkout replaced
  // shares orders with it, and closing the old tab must not fail what the new one is paying for.
  const [claimed] = await systemDb()
    .update(payBundles)
    .set({ status: "failed" })
    .where(and(eq(payBundles.id, bundleId), eq(payBundles.status, "pending")))
    .returning({ id: payBundles.id });
  if (!claimed) return { released: 0 };
  const items = await bundleOrders(bundleId);
  for (const o of items) if (o.status === "pending") await failPayment(o.universityId, o.id);
  return { released: items.filter((o) => o.status === "pending").length };
}

/** The orders a cart payment paid, in a fixed order (for refunds of the whole payment). */
export async function ordersPaidByBundle(bundleId: string, gatewayPaymentId: string) {
  return (await bundleOrders(bundleId))
    .filter((o) => o.gatewayPaymentId === gatewayPaymentId)
    .map((o) => ({ id: o.id, universityId: o.universityId, totalPaise: o.totalPaise, title: o.title }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * For the webhook, which logs every event under one institute: a bundle's events are logged
 * under the institute of its first order (the bundle spans several; the log needs one).
 */
export async function bundleUniversity(gatewayOrderId: string) {
  const [row] = await systemDb()
    .select({ universityId: orders.universityId })
    .from(payBundles)
    .innerJoin(payBundleOrders, eq(payBundleOrders.bundleId, payBundles.id))
    .innerJoin(orders, eq(orders.id, payBundleOrders.orderId))
    .where(eq(payBundles.gatewayOrderId, gatewayOrderId))
    .limit(1);
  return row?.universityId ?? null;
}
