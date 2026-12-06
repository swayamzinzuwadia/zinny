/**
 * Zinny's Marketplace pages (admin redesign, part 7): Overview, Orders and Buyers, read across
 * institutes through withPlatformRead and opened by action: the Super Admin and the Marketplace
 * Manager (platform.marketplace), Analytics readers for the Overview (platform.view_analytics),
 * and Finance for Orders (platform.finance). Nobody signed in as someone else reads across
 * institutes, and the seller pages no longer use the system connection.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { orders } from "@/db/schema";
import { confirmPayment, type Actor } from "@/server/core";
import { loadActor } from "@/server/actor";
import { addDays } from "@/server/lib/dates";
import { todayIn } from "@/components/format";
import { overviewAction, zinnyMarketplaceOverview } from "@/modules/marketplace/analytics";
import { sellerDetail, sellerQueue, applyToSell, decideSeller } from "@/modules/marketplace/seller";
import { startPurchase } from "@/modules/marketplace/service";
import { salesSummary } from "@/modules/marketplace/listings";
import { ordersAction, zinnyMarketplaceBuyers, zinnyMarketplaceOrder, zinnyMarketplaceOrders } from "@/modules/marketplace/zinny";
import { ZINNY_MARKETPLACE_PAGES } from "@/modules/marketplace/components/zinny-nav";
import { platformAreasFor } from "@/modules/zinny-team-panel/lib/access";
import { seedMarketplaceManager } from "@/modules/zinny-team-panel/seed";
import { person, uniqueCode } from "../fixtures";
import { cast, learner, shop } from "../marketplace-access/helpers";

afterAll(closeDb);

type Cast = Awaited<ReturnType<typeof cast>>;
let c: Cast;
let manager: Actor;
let finance: Actor;
let contentQa: Actor;
let orderId: string;

beforeAll(async () => {
  c = await cast("Zinny Overview U");
  const seeded = await seedMarketplaceManager(c.superAdmin, { email: `mm.${uniqueCode().toLowerCase()}@test.zinny`, name: "Mina Marketplace" });
  manager = await loadActor(seeded.userId, null);
  finance = await (await person("Fiona Finance", "finance_admin", {})).actor();
  contentQa = await (await person("Cora Content", "content_qa", {})).actor();
  const s = await shop("Zinny Orders College");
  const userId = await learner("zinny");
  orderId = (await startPurchase(userId, s.recorded.id)).orderId;
  await confirmPayment(s.uni.id, { orderId, gatewayPaymentId: `pay_${orderId.slice(0, 10)}` });
});

describe("who opens which page", () => {
  it("Overview: platform.marketplace, or platform.view_analytics to read the figures", async () => {
    for (const who of [c.superAdmin, manager]) expect(overviewAction(who)).toBe("platform.marketplace");
    expect((await zinnyMarketplaceOverview(manager)).figures.orders).toBeGreaterThanOrEqual(1);
    for (const who of [contentQa, c.admin]) await expect(zinnyMarketplaceOverview(who)).rejects.toMatchObject({ status: 403 });
  });

  it("Orders: platform.marketplace or platform.finance; Buyers: platform.marketplace only", async () => {
    expect(ordersAction(finance)).toBe("platform.finance");
    for (const who of [c.superAdmin, manager, finance]) {
      expect((await zinnyMarketplaceOrders(who, { q: "Zinny Orders College" })).rows.map((r) => r.id)).toContain(orderId);
      expect(await zinnyMarketplaceOrder(who, orderId)).toMatchObject({ id: orderId, state: "paid" });
    }
    for (const who of [contentQa, c.accountManager, c.admin]) await expect(zinnyMarketplaceOrders(who)).rejects.toMatchObject({ status: 403 });
    expect((await zinnyMarketplaceBuyers(manager)).total).toBeGreaterThanOrEqual(1);
    for (const who of [finance, contentQa, c.admin]) await expect(zinnyMarketplaceBuyers(who)).rejects.toMatchObject({ status: 403 });
    // The shell's Marketplace area shows each page by the same rules.
    const shell = (a: typeof finance) => platformAreasFor(a).find((x) => x.key === "marketplace")?.pages.map((p) => p.key) ?? [];
    expect(ZINNY_MARKETPLACE_PAGES.filter((p) => p.allowed(finance)).map((p) => p.key)).toEqual(["orders"]);
    expect(ZINNY_MARKETPLACE_PAGES.filter((p) => p.allowed(manager)).map((p) => p.key)).toEqual(["overview", "sellers", "orders", "buyers"]);
    expect(shell(finance)).toEqual(["orders"]);
    expect(shell(manager)).toEqual(["overview", "sellers", "orders", "buyers"]);
  });

  it("Analytics readers (an Account Manager, a Support Agent) read the Overview's figures through platform.view_analytics", async () => {
    for (const who of [c.accountManager, c.supportAgent]) {
      expect(overviewAction(who)).toBe("platform.view_analytics");
      const o = await zinnyMarketplaceOverview(who);
      expect(o.figures.orders).toBeGreaterThanOrEqual(1);
      // Reading only: the orders and the sellers stay with platform.marketplace.
      await expect(zinnyMarketplaceOrders(who)).rejects.toMatchObject({ status: 403 });
      await expect(sellerQueue(who)).rejects.toMatchObject({ status: 403 });
    }
  });

  it("never for someone signed in as another person, nor viewing as one", async () => {
    const by = { userId: c.superAdmin.userId, name: c.superAdmin.name };
    const as: Actor = { ...c.superAdmin, impersonatedBy: by };
    const viewing: Actor = { ...c.superAdmin, viewedBy: by };
    for (const who of [as, viewing]) {
      await expect(zinnyMarketplaceOverview(who)).rejects.toMatchObject({ status: 403 });
      await expect(zinnyMarketplaceOrders(who)).rejects.toMatchObject({ status: 403 });
      await expect(sellerQueue(who)).rejects.toMatchObject({ status: 403 });
      await expect(sellerDetail(who, c.uni.id)).rejects.toMatchObject({ status: 403 });
    }
  });
});

describe("the Overview's figures", () => {
  it("are the institutes' own, summed: the marketplace sales of every institute over the same India days", async () => {
    const today = todayIn("Asia/Kolkata");
    const o = await zinnyMarketplaceOverview(c.superAdmin, { period: "30d" });
    const [start, end] = await systemDb()
      .execute<{ start: string; end: string }>(sql`select (${addDays(today, -29)}::date::timestamp at time zone 'Asia/Kolkata') as start, ((${today}::date + 1)::timestamp at time zone 'Asia/Kolkata') as end`)
      .then((r) => [new Date(r[0].start), new Date(r[0].end)]);
    const [{ base }] = await systemDb()
      .select({ base: sql<number>`coalesce(sum(${orders.basePaise}), 0)::bigint` })
      .from(orders)
      .where(and(eq(orders.channel, "marketplace"), inArray(orders.status, ["paid", "refund_due", "refunded"]), isNotNull(orders.gatewayPaymentId), gte(orders.paidAt, start), lt(orders.paidAt, end)));
    expect(o.figures.salesPaise).toBe(Number(base));
    expect(o.sellersByState.approved).toBeGreaterThanOrEqual(1);
  });

  it("measure the time from applying to Zinny's decision", async () => {
    const x = await cast("Decision Time U");
    await applyToSell(x.admin, {
      storefrontName: "Decision Time College",
      about: "We teach accounting, GST and Tally to shop owners and accountants in training, in small evening batches. ".repeat(2),
      sells: "recorded",
      subjects: "GST",
      contactName: "Kavita Menon",
      contactPhone: "98200 55555",
      contactEmail: "kavita@decision.edu",
      agreed: true,
    });
    await decideSeller(x.superAdmin, x.uni.id, { from: "applied", to: "approved", review: "none", liveAllowed: true });
    const o = await zinnyMarketplaceOverview(manager, { period: "7d" });
    expect(o.applications.decided).toBeGreaterThanOrEqual(1);
    expect(o.applications.medianHours).not.toBeNull();
    expect(o.applications.sent).toBeGreaterThanOrEqual(1);
  });
});

describe("sums of money past ₹2.15 crore", () => {
  it("add up in bigint, so a big seller's figures don't overflow", async () => {
    const s = await shop("Crore College");
    const big = 1_200_000_000; // ₹1.2 crore before GST, twice: more than a 32-bit integer holds.
    const ids: string[] = [];
    for (const i of [1, 2]) {
      const userId = await learner(`crore${i}`);
      const [o] = await systemDb()
        .insert(orders)
        .values({ universityId: s.uni.id, userId, courseId: s.course.id, batchId: s.recorded.batchId, basePaise: big, gstPaise: 0, totalPaise: big, status: "paid", channel: "marketplace", gatewayPaymentId: `pay_crore_${i}_${uniqueCode()}`, paidAt: new Date() })
        .returning({ id: orders.id });
      ids.push(o.id);
    }
    try {
      const today = todayIn("Asia/Kolkata");
      expect(await salesSummary(s.admin, today)).toMatchObject({ earnedPaise: 2 * big, earnedThisMonthPaise: 2 * big });
      expect((await sellerDetail(c.superAdmin, s.uni.id)).numbers).toMatchObject({ salesPaise: 2 * big, salesThisMonthPaise: 2 * big, sales30Paise: 2 * big });
      expect((await sellerQueue(c.superAdmin)).rows.find((r) => r.id === s.uni.id)?.sales30Paise).toBe(2 * big);
    } finally {
      // Other tests' sums across every institute shouldn't meet these.
      await systemDb().delete(orders).where(inArray(orders.id, ids));
    }
  });
});

describe("the seller pages", () => {
  it("read across institutes only through withPlatformRead, never the system connection", () => {
    const source = readFileSync(new URL("../../src/modules/marketplace/seller.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/systemDb/);
    const zinny = readFileSync(new URL("../../src/modules/marketplace/zinny.ts", import.meta.url), "utf8");
    expect(zinny).not.toMatch(/systemDb/);
  });

  it("talk to other modules only through core: the marketplace's Zinny pages import no other module", () => {
    for (const page of ["page.tsx", "orders/page.tsx", "buyers/page.tsx", "sellers/page.tsx", "sellers/[universityId]/page.tsx"]) {
      const source = readFileSync(new URL(`../../src/app/platform/marketplace/${page}`, import.meta.url), "utf8");
      expect(source.match(/from "@\/modules\/([a-z-]+)/g)?.filter((m) => !m.endsWith("/marketplace")) ?? [], page).toEqual([]);
    }
  });
});
