/**
 * Marketplace analytics (admin redesign, part 7; spec 5.8). For any period the totals agree with
 * Finance › Orders filtered to the Marketplace channel over the same dates, including a partial
 * and a full refund, with net before GST exact to the paisa. Days are the institute's own (an
 * institute outside India's time zone). "Abandoned" is pending after an hour, expired or failed.
 * A HOD sees their own department; Board and Accounts and fees read only.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { orders, universities } from "@/db/schema";
import { confirmPayment, todayIn, withTenant, type Actor } from "@/server/core";
import { systemActorFor } from "@/server/actor";
import { addDays } from "@/server/lib/dates";
import { createCourse } from "@/server/services/courses";
import { payRefunds } from "@/modules/payments/schema";
import { salesOverview } from "@/modules/payments/sales";
import { bucketFor, bucketKey, changeOf, isAbandoned, marketplaceAnalytics, median, periodFor } from "@/modules/marketplace/analytics";
import { listingRows, marketplaceBuyers, marketplaceOrder, marketplaceOrders } from "@/modules/marketplace/area";
import { handlers, refundBasePaise } from "@/modules/marketplace/events";
import { createListing, salesSummary } from "@/modules/marketplace/listings";
import { startPurchase } from "@/modules/marketplace/service";
import { makeDepartment, person } from "../fixtures";
import { addVideo, learner, shop } from "../marketplace-access/helpers";

afterAll(closeDb);

const refundHandler = handlers.find((h) => h.id === "marketplace.refund-ends-access")!;

/** A learner buys a listing and the gateway confirms it. */
async function buy(universityId: string, listingId: string, name = "buyer") {
  const userId = await learner(name);
  const { orderId } = await startPurchase(userId, listingId);
  await confirmPayment(universityId, { orderId, gatewayPaymentId: `pay_${orderId.slice(0, 12)}` });
  return { userId, orderId };
}

/** A processed refund, delivered to the marketplace's payment.refunded handler as the payments module would. */
async function refund(universityId: string, orderId: string, amountPaise: number, opts: { full?: boolean } = {}) {
  await systemDb().insert(payRefunds).values({ universityId, orderId, amountPaise, reason: "Test refund", status: "processed", gateway: "mock", processedAt: new Date() });
  if (opts.full) await systemDb().update(orders).set({ status: "refunded" }).where(eq(orders.id, orderId));
  const sys = systemActorFor(universityId);
  await withTenant(sys, (tx) =>
    refundHandler.handle({ tx, actor: sys, event: { id: crypto.randomUUID(), type: "payment.refunded", universityId, payload: { orderId, userId: "", amountPaise } } } as never),
  );
}

describe("periods", () => {
  it("are the institute's own days, each compared with the period before it", () => {
    expect(periodFor("7d", "2026-12-06")).toMatchObject({ from: "2026-11-30", to: "2026-12-06", previous: { from: "2026-11-23", to: "2026-11-29" }, days: 7 });
    expect(periodFor("month", "2026-12-06")).toMatchObject({ from: "2026-12-01", to: "2026-12-06", previous: { from: "2026-11-01", to: "2026-11-06" } });
    expect(periodFor("month", "2026-03-31")).toMatchObject({ previous: { from: "2026-02-01", to: "2026-02-28" } });
    expect(periodFor("last_month", "2026-01-15")).toMatchObject({ from: "2025-12-01", to: "2025-12-31", previous: { from: "2025-11-01", to: "2025-11-30" } });
    expect(periodFor("fy", "2027-02-10")).toMatchObject({ from: "2026-04-01", to: "2027-02-10", previous: { from: "2025-04-01", to: "2026-02-10" } });
    expect(periodFor("custom", "2026-12-06", { from: "2026-12-05", to: "2026-12-01" })).toMatchObject({ from: "2026-12-01", to: "2026-12-05", previous: { from: "2026-11-26", to: "2026-11-30" } });
    // Anything else is the last 30 days.
    expect(periodFor("forever", "2026-12-06")).toMatchObject({ key: "30d", from: "2026-11-07" });
  });

  it("chart by day up to 31 days, by week (from Monday) up to 26 weeks, otherwise by month", () => {
    expect([bucketFor(31), bucketFor(32), bucketFor(182), bucketFor(183)]).toEqual(["day", "week", "week", "month"]);
    expect(bucketKey("2026-12-06", "week")).toBe("2026-11-30");
    expect(bucketKey("2026-12-06", "month")).toBe("2026-12-01");
  });

  it("say a change in a few words, and know when lower is better", () => {
    expect(changeOf(150, 100, "last month")).toEqual({ text: "+50% vs last month", direction: "up", better: "up" });
    expect(changeOf(50, 100, "the period before", { better: "down" })).toEqual({ text: "−50% vs before", direction: "down", better: "down" });
    expect(changeOf(5, 5, "last month")).toEqual({ text: "Same as last month", direction: "flat" });
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe("the totals agree with Finance › Orders, filtered to the Marketplace channel", () => {
  type Shop = Awaited<ReturnType<typeof shop>>;
  let s: Shop;
  let today: string;
  const paid: string[] = [];

  beforeAll(async () => {
    s = await shop("Reconcile College");
    today = todayIn("Asia/Kolkata");
    for (let i = 0; i < 4; i++) paid.push((await buy(s.uni.id, s.recorded.id, `rec${i}`)).orderId);
    paid.push((await buy(s.uni.id, s.live.id, "seat")).orderId);
    // A partial refund that doesn't divide evenly, and a full one.
    await refund(s.uni.id, paid[0], 33_333);
    const [full] = await systemDb().select().from(orders).where(eq(orders.id, paid[1]));
    await refund(s.uni.id, paid[1], full.totalPaise, { full: true });
    // An order from the institute's own app: Finance shows it, the marketplace never counts it.
    const student = await s.student("Portal Priya");
    await systemDb()
      .insert(orders)
      .values({ universityId: s.uni.id, userId: student.userId, courseId: s.course.id, batchId: s.batch.id, basePaise: 77_777, gstPaise: 14_000, totalPaise: 91_777, status: "paid", channel: "portal", gatewayPaymentId: "pay_portal", paidAt: new Date() });
  });

  it("for any period: sales, GST, refunds, orders, and net before GST to the paisa", async () => {
    for (const range of [
      { from: today, to: today },
      { from: addDays(today, -29), to: today },
      { from: `${today.slice(0, 7)}-01`, to: today },
    ]) {
      const a = await marketplaceAnalytics(s.admin, { period: "custom", ...range });
      const fin = await salesOverview(s.admin, { channel: "marketplace", ...range });
      const t = fin.totals;
      expect(a.figures.salesPaise, JSON.stringify(range)).toBe(t.grossPaise - t.gstPaise);
      expect(a.figures.gstPaise).toBe(t.gstPaise);
      expect(a.figures.refundedTotalPaise).toBe(t.refundsPaise);
      expect(a.figures.orders).toBe(t.paidOrders);
      // Net before GST: each refund's part before GST, rounded down, as Finance's rows give it.
      const refundedBase = fin.rows.reduce((n, r) => n + refundBasePaise(r.refundedPaise, r), 0);
      expect(a.figures.refundedPaise).toBe(refundedBase);
      expect(a.figures.netPaise).toBe(t.grossPaise - t.gstPaise - refundedBase);
      expect(a.figures.refunds).toBe(2);
    }
    // Without the channel filter Finance also counts the institute's own order; with it, the two agree.
    const everything = await salesOverview(s.admin, { from: today, to: today });
    expect(everything.totals.grossPaise).toBe((await salesOverview(s.admin, { channel: "marketplace", from: today, to: today })).totals.grossPaise + 91_777);
  });

  it("the partial refund's part before GST is rounded down, and a full refund takes back the whole base", async () => {
    const [part] = await systemDb().select().from(orders).where(eq(orders.id, paid[0]));
    expect(refundBasePaise(33_333, part)).toBe(Math.floor((33_333 * part.basePaise) / part.totalPaise));
    const [full] = await systemDb().select().from(orders).where(eq(orders.id, paid[1]));
    expect(refundBasePaise(full.totalPaise, full)).toBe(full.basePaise);
  });

  it("each listing's figures add up to the totals", async () => {
    const a = await marketplaceAnalytics(s.admin, { period: "custom", from: today, to: today });
    expect(a.listings.reduce((n, l) => n + l.salesPaise, 0)).toBe(a.figures.salesPaise);
    expect(a.listings.reduce((n, l) => n + l.netPaise, 0)).toBe(a.figures.netPaise);
    expect(a.listings.find((l) => l.listingId === s.live.id)).toMatchObject({ orders: 1, kind: "batch" });
    expect(a.byKind.reduce((n, k) => n + k.netPaise, 0)).toBe(a.figures.netPaise);
    expect(a.series.reduce((n, p) => n + p.value, 0)).toBe(a.figures.netPaise);
    expect(a.currentKey).toBe(today);
  });

  it("Orders lists the same orders, with the part refund and the refund in their words", async () => {
    const o = await marketplaceOrders(s.admin, { from: today, to: today });
    expect(o.total).toBe(5);
    expect(o.rows.find((r) => r.id === paid[0])?.state).toBe("part_refunded");
    expect(o.rows.find((r) => r.id === paid[1])?.state).toBe("refunded");
    expect((await marketplaceOrders(s.admin, { state: "part_refunded" })).rows.map((r) => r.id)).toEqual([paid[0]]);
    expect(await marketplaceOrder(s.admin, paid[0])).toMatchObject({ refundedBasePaise: refundBasePaise(33_333, (await systemDb().select().from(orders).where(eq(orders.id, paid[0])))[0]) });
  });
});

describe("days are the institute's own", () => {
  it("an order paid at 10:30 pm on 30 November in New York is November's, though it is already 1 December in India", async () => {
    const s = await shop("Hudson Academy");
    await systemDb().update(universities).set({ timezone: "America/New_York" }).where(eq(universities.id, s.uni.id));
    const { orderId } = await buy(s.uni.id, s.recorded.id, "ny");
    const at = new Date("2026-12-01T03:30:00Z");
    await systemDb().update(orders).set({ paidAt: at, createdAt: new Date(at.getTime() - 60_000) }).where(eq(orders.id, orderId));
    const [order] = await systemDb().select().from(orders).where(eq(orders.id, orderId));
    const now = new Date("2026-12-10T15:00:00Z");

    expect((await marketplaceAnalytics(s.admin, { period: "custom", from: "2026-11-30", to: "2026-11-30" })).figures).toMatchObject({ orders: 1, salesPaise: order.basePaise });
    expect((await marketplaceAnalytics(s.admin, { period: "custom", from: "2026-12-01", to: "2026-12-01" })).figures.orders).toBe(0);
    expect((await marketplaceAnalytics(s.admin, { period: "month", now })).figures.orders).toBe(0);
    expect((await marketplaceAnalytics(s.admin, { period: "last_month", now })).figures.orders).toBe(1);
    // The dashboard's month starts at the institute's midnight too, not India's.
    expect((await salesSummary(s.admin, "2026-12-10")).earnedThisMonthPaise).toBe(0);
    expect((await salesSummary(s.admin, "2026-11-30")).earnedThisMonthPaise).toBe(order.basePaise);
    // Finance files it under the same day.
    expect((await salesOverview(s.admin, { channel: "marketplace", from: "2026-11-30", to: "2026-11-30" })).totals.paidOrders).toBe(1);
  });
});

describe("Abandoned", () => {
  it("counts checkouts still waiting after an hour, expired or failed, never one in its first hour", async () => {
    const s = await shop("Checkout College");
    const today = todayIn("Asia/Kolkata");
    await buy(s.uni.id, s.recorded.id, "payer");
    const started: string[] = [];
    for (const name of ["fresh", "stale", "expired", "failed"]) started.push((await startPurchase(await learner(name), s.recorded.id)).orderId);
    const now = Date.now();
    await systemDb().update(orders).set({ createdAt: new Date(now - 2 * 3_600_000) }).where(eq(orders.id, started[1]));
    await systemDb().update(orders).set({ status: "expired" }).where(eq(orders.id, started[2]));
    await systemDb().update(orders).set({ status: "failed" }).where(eq(orders.id, started[3]));
    const f = (await marketplaceAnalytics(s.admin, { period: "custom", from: today, to: today })).figures;
    expect(f).toMatchObject({ checkouts: 5, checkoutsPaid: 1, abandoned: 3, orders: 1 });
    expect(isAbandoned({ status: "pending", createdAt: new Date(now - 59 * 60_000) }, new Date(now))).toBe(false);
    expect(isAbandoned({ status: "pending", createdAt: new Date(now - 61 * 60_000) }, new Date(now))).toBe(true);
    expect(isAbandoned({ status: "paid", createdAt: new Date(0) }, new Date(now))).toBe(false);
  });
});

describe("who sees what", () => {
  type Shop = Awaited<ReturnType<typeof shop>>;
  let s: Shop;
  let board: Actor;
  let accounts: Actor;
  let otherListing: string;
  let otherOrder: string;
  let today: string;

  beforeAll(async () => {
    s = await shop("Two Departments College");
    today = todayIn("Asia/Kolkata");
    board = await (await person("Board Bharat", "board_owner", { universityId: s.uni.id })).actor();
    accounts = await (await person("Accounts Arun", "accounts_fees", { universityId: s.uni.id })).actor();
    const dept = await makeDepartment(s.uni.id, `MK${Math.floor(Math.random() * 9000) + 1000}`, "Marketing");
    const course = await createCourse(s.admin, { departmentId: dept.id, title: "Digital Marketing", pricePaise: 300_000 });
    await addVideo(s.uni.id, course.id);
    otherListing = (await createListing(s.admin, { kind: "course", sourceId: course.id, title: "Digital Marketing, recorded", description: "", pricePaise: 200_000 })).id;
    await buy(s.uni.id, s.recorded.id, "mine");
    otherOrder = (await buy(s.uni.id, otherListing, "theirs")).orderId;
  });

  it("a HOD sees only their own department's listings, orders, buyers and figures", async () => {
    const all = await marketplaceAnalytics(s.admin, { period: "custom", from: today, to: today });
    const hod = await marketplaceAnalytics(s.hod, { period: "custom", from: today, to: today });
    expect(all.figures.orders).toBe(2);
    expect(hod.figures.orders).toBe(1);
    expect(hod.listings.map((l) => l.listingId)).toEqual([s.recorded.id]);
    expect((await listingRows(s.hod)).map((l) => l.id)).not.toContain(otherListing);
    expect((await marketplaceOrders(s.hod)).rows.map((r) => r.id)).not.toContain(otherOrder);
    await expect(marketplaceOrder(s.hod, otherOrder)).rejects.toMatchObject({ status: 404 });
    expect((await marketplaceBuyers(s.hod)).total).toBe(1);
    expect((await marketplaceBuyers(s.admin)).total).toBe(2);
  });

  it("Board and Accounts and fees read every figure, and can't list anything", async () => {
    for (const who of [board, accounts]) {
      expect((await marketplaceAnalytics(who, { period: "custom", from: today, to: today })).figures.orders).toBe(2);
      expect((await marketplaceOrders(who)).total).toBe(2);
      await expect(createListing(who, { kind: "course", sourceId: s.course.id, title: "Again", description: "", pricePaise: 100_000 })).rejects.toMatchObject({ status: 403 });
    }
  });

  it("students and faculty see nothing", async () => {
    const student = await s.student("Riya Student");
    const faculty = await (await person("Faculty Farah", "permanent_faculty", { universityId: s.uni.id, departmentId: s.dept.id })).actor();
    for (const who of [student, faculty]) {
      await expect(marketplaceAnalytics(who)).rejects.toMatchObject({ status: 403 });
      await expect(marketplaceOrders(who)).rejects.toMatchObject({ status: 403 });
      await expect(marketplaceBuyers(who)).rejects.toMatchObject({ status: 403 });
    }
  });
});
