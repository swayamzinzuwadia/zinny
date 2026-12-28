/**
 * Paying for a Zinny plan is one step: the licence, its invoice, the invoice marked paid and
 * the order marked paid are saved together or not at all, and the same payment confirmed twice
 * makes one licence and one invoice.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { universities } from "@/db/schema";
import { systemActorFor } from "@/server/actor";
import { platInvoices, platLicences } from "@/modules/zinny-team-panel/schema";
import { freezeIfTrialOver } from "@/modules/onboarding/services/trial";
import { confirmPlanPayment, startPlanOrder } from "@/modules/onboarding/services/plans";
import { onbPlanOrders } from "@/modules/onboarding/schema";
import { trialInstitute, upload } from "./helpers";

/** Set to make the next "mark the invoice paid" fail, as a crash at that point would. */
const fail = vi.hoisted(() => ({ next: false }));
vi.mock("@/modules/zinny-team-panel/services/billing", async (original) => {
  const real = await original<typeof import("@/modules/zinny-team-panel/services/billing")>();
  const once = <A extends unknown[], R>(fn: (...a: A) => R) => (...a: A): R => {
    if (fail.next) {
      fail.next = false;
      throw new Error("The server stopped while marking the invoice paid.");
    }
    return fn(...a);
  };
  return { ...real, markInvoicePaid: once(real.markInvoicePaid), recordPaymentTx: once(real.recordPaymentTx) };
});

afterAll(closeDb);

const saved = async (universityId: string) => ({
  licences: await systemDb().select().from(platLicences).where(eq(platLicences.universityId, universityId)),
  invoices: await systemDb().select().from(platInvoices).where(eq(platInvoices.universityId, universityId)),
  orders: await systemDb().select().from(onbPlanOrders).where(eq(onbPlanOrders.universityId, universityId)),
  status: (await systemDb().select().from(universities).where(eq(universities.id, universityId)))[0].status,
});

async function orderReady() {
  const t = await trialInstitute();
  await upload(t.admin, "pan");
  const order = await startPlanOrder(t.admin, "standard");
  const pay = (paymentId: string) => confirmPlanPayment(t.universityId, { gatewayOrderId: order.gatewayOrderId, gatewayPaymentId: paymentId, signature: "mock" });
  return { ...t, order, pay };
}

describe("paying for a plan", () => {
  it("the same payment confirmed twice at once makes one licence and one invoice", async () => {
    const t = await orderReady();
    const [a, b] = await Promise.all([t.pay("mock_pay_twice_0001"), t.pay("mock_pay_twice_0001")]);
    expect(a).toMatchObject({ status: "paid", id: t.order.id });
    expect(b).toMatchObject({ status: "paid", id: t.order.id, invoiceNumber: a.invoiceNumber, licenceId: a.licenceId });
    const now = await saved(t.universityId);
    expect(now.licences).toHaveLength(1);
    expect(now.invoices.map((i) => [i.number, i.status])).toEqual([[a.invoiceNumber, "paid"]]);
    // And again later changes nothing.
    expect(await t.pay("mock_pay_twice_0001")).toMatchObject({ status: "paid", invoiceNumber: a.invoiceNumber });
    expect((await saved(t.universityId)).invoices).toHaveLength(1);
  });

  it("a failure part-way saves nothing, and trying again finishes the job once", async () => {
    const t = await orderReady();
    fail.next = true;
    await expect(t.pay("mock_pay_crash_0001")).rejects.toThrow("The server stopped while marking the invoice paid.");
    const after = await saved(t.universityId);
    expect({ licences: after.licences.length, invoices: after.invoices.length, order: after.orders.map((o) => o.status) }).toEqual({ licences: 0, invoices: 0, order: ["created"] });

    const paid = await t.pay("mock_pay_crash_0001");
    expect(paid).toMatchObject({ status: "paid", gatewayPaymentId: "mock_pay_crash_0001" });
    const now = await saved(t.universityId);
    expect(now.licences).toHaveLength(1);
    expect(now.invoices.map((i) => [i.number, i.status, i.paymentReference])).toEqual([[paid.invoiceNumber, "paid", "mock_pay_crash_0001"]]);
  });

  it("a frozen institute that paid is active again, even when the first confirmation stopped before unfreezing", async () => {
    const t = await orderReady();
    await freezeIfTrialOver(systemActorFor(t.universityId), new Date(`${t.trialEndsAt}T12:00:00+05:30`));
    expect((await saved(t.universityId)).status).toBe("frozen");
    await t.pay("mock_pay_frozen_001");
    // As if the server had stopped right after the payment was saved.
    await systemDb().update(universities).set({ status: "frozen" }).where(eq(universities.id, t.universityId));
    await t.pay("mock_pay_frozen_001");
    expect((await saved(t.universityId)).status).toBe("active");
  });
});
