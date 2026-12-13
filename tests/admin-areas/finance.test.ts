/**
 * Finance completed (admin redesign part 12b): the Overview's money by channel adds up to the
 * overall Collected, the Refunds queue lists what is due, failed and recent, and refunds behave
 * exactly as before (the same refundOrder and finance.refund check).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { orders } from "@/db/schema";
import { payInTestMode } from "@/modules/payments/checkout";
import { recordFeePayment } from "@/modules/payments/fees";
import { refundOrder, refundQueue } from "@/modules/payments/refunds";
import { financeOverview } from "@/modules/payments/sales";
import { payRefunds } from "@/modules/payments/schema";
import { paidCourse, paidTwice, startCheckout } from "../payments/helpers";
import { moneyThisMonth } from "@/server/core";
import { dashboard } from "@/server/services/dashboard";
import { loadInsights } from "@/modules/reports-board/insights";

afterAll(closeDb);

type World = Awaited<ReturnType<typeof paidCourse>>;
let w: World;
const ordersPaid: string[] = [];
let dueOrder = "";

beforeAll(async () => {
  w = await paidCourse("Finance Overview U");
  // Three paid marketplace purchases of ₹11,800 each; one is moved to the website channel, one to the student app.
  for (const name of ["Riya Sharma", "Kabir Mehta", "Aditi Rao"]) {
    const student = await w.student(name);
    const { orderId } = await startCheckout(student, w.batch.id);
    await payInTestMode(student, orderId);
    ordersPaid.push(orderId);
  }
  await systemDb().update(orders).set({ channel: "website" }).where(eq(orders.id, ordersPaid[1]));
  await systemDb().update(orders).set({ channel: "portal" }).where(eq(orders.id, ordersPaid[2]));
  // A fee paid at the desk: a receipt, counted as desk money.
  const desk = await w.student("Ishaan Gupta");
  await recordFeePayment(w.accounts, { userId: desk.userId, amountPaise: 250_000, mode: "cash", description: "Exam fee" });
  // A student who paid twice: one order is owed a refund.
  const twice = await w.student("Neha Twice");
  dueOrder = (await paidTwice(twice, w.batch.id)).first.orderId;
});

describe("Finance › Overview", () => {
  it("splits this month's Collected by channel, and the channels add up to it", async () => {
    const o = await financeOverview(w.accounts);
    const sum = o.byChannel.portal + o.byChannel.desk + o.byChannel.marketplace + o.byChannel.website;
    expect(sum).toBe(o.collectedPaise);
    expect(o.byChannel.website).toBe(1_180_000);
    expect(o.byChannel.portal).toBe(1_180_000);
    // ₹2,500 and its 18% GST.
    expect(o.byChannel.desk).toBe(295_000);
    // The marketplace: the first purchase, and both of the student who paid twice.
    expect(o.byChannel.marketplace).toBe(3 * 1_180_000);
    // The days add up to the same.
    expect(o.days.reduce((n, d) => n + d.totalPaise, 0)).toBe(o.collectedPaise);
    // Revenue is Collected minus GST.
    expect(o.revenuePaise).toBeLessThan(o.collectedPaise);
    expect(o.refundsDue).toEqual({ count: 1, paise: 1_180_000 });
  });

  it("is for finance.view across the institute: the Board reads it, a HOD and faculty can't", async () => {
    await expect(financeOverview(w.board)).resolves.toMatchObject({ can: { refund: false, manage: false } });
    await expect(financeOverview(w.admin)).resolves.toMatchObject({ can: { refund: true, manage: true } });
    for (const who of [w.hod, w.faculty]) await expect(financeOverview(who)).rejects.toThrow(/access/);
  });
});

describe("Collected and Revenue (6.11, the metric dictionary)", () => {
  it("show the same number on Home, Insights and Finance › Overview", async () => {
    const o = await financeOverview(w.admin);
    const shared = await moneyThisMonth(w.admin);
    expect([shared.collectedPaise, shared.revenuePaise]).toEqual([o.collectedPaise, o.revenuePaise]);
    // Desk fees count too: Collected is more than the orders.
    expect(shared.collectedPaise).toBe(shared.ordersPaise + 295_000);
    const home = await dashboard(w.admin);
    expect(home.money?.monthPaise).toBe(o.collectedPaise);
    const insights = await loadInsights(w.admin);
    expect(insights.stats.revenueThisMonthPaise).toBe(o.revenuePaise);
    expect(insights.revenue?.byMonth.find((m) => m.current)?.paise).toBe(o.revenuePaise);
    // The Board and Accounts and fees read the same figures.
    expect((await moneyThisMonth(w.board)).collectedPaise).toBe(o.collectedPaise);
    expect((await dashboard(w.accounts)).money?.monthPaise).toBe(o.collectedPaise);
    await expect(moneyThisMonth(w.hod)).rejects.toThrow(/access/);
  });
});

describe("Finance › Refunds", () => {
  it("lists the order owed a refund, and the Board may read but not send", async () => {
    const q = await refundQueue(w.board);
    expect(q.due.map((d) => d.orderId)).toEqual([dueOrder]);
    expect(q.due[0]).toMatchObject({ leftPaise: 1_180_000, student: "Neha Twice" });
    expect(q.canRefund).toBe(false);
    for (const who of [w.hod, w.faculty]) await expect(refundQueue(who)).rejects.toThrow(/access/);
  });

  it("sends refunds as before: finance.refund only, and the queue moves it to Recent", async () => {
    await expect(refundOrder(w.board, { orderId: dueOrder, amountPaise: 1_180_000, reason: "Paid twice for one seat" })).rejects.toThrow(/access/);
    const r = await refundOrder(w.accounts, { orderId: dueOrder, amountPaise: 1_180_000, reason: "Paid twice for one seat" });
    expect(r.status).toBe("processed");
    const q = await refundQueue(w.accounts);
    expect(q.due).toEqual([]);
    expect(q.recent[0]).toMatchObject({ orderId: dueOrder, status: "processed", amountPaise: 1_180_000 });
    expect(q.canRefund).toBe(true);
  });

  it("shows a failed refund with what went wrong, and offers to send it again while something is left", async () => {
    await systemDb()
      .insert(payRefunds)
      .values({ universityId: w.uni.id, orderId: ordersPaid[0], amountPaise: 100_000, reason: "Partial goodwill", gateway: "mock", status: "failed", failureReason: "The card was closed" });
    const q = await refundQueue(w.accounts);
    expect(q.failed.map((f) => [f.orderId, f.failureReason, f.retryable])).toEqual([[ordersPaid[0], "The card was closed", true]]);
    expect((await financeOverview(w.accounts)).refundsFailed).toBe(1);
  });
});
