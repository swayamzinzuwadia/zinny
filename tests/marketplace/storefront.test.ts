/**
 * The storefront and the refund record (admin redesign, part 7): "Show my recordings on my
 * website" really takes the recordings off the institute's own website, the storefront is made
 * from the application when Zinny first approves, changing it needs marketplace.manage across
 * the institute, and mkt_refunds holds each marketplace order's refund before GST, written by the
 * payment.refunded handler and filled in once by src/db/backfill.sql.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { orders } from "@/db/schema";
import { confirmPayment, withTenant } from "@/server/core";
import { systemActorFor } from "@/server/actor";
import { payRefunds } from "@/modules/payments/schema";
import { handlers, recordMarketplaceRefund, refundBasePaise } from "@/modules/marketplace/events";
import { mktRefunds, mktStorefronts } from "@/modules/marketplace/schema";
import { applyToSell, decideSeller, type ApplicationInput } from "@/modules/marketplace/seller";
import { browseMarketplace, marketplaceInstitute, startPurchase } from "@/modules/marketplace/service";
import { getStorefront, logoType, setShowRecordingsOnWebsite, updateStorefront } from "@/modules/marketplace/storefront";
import { applyBackfill } from "../../scripts/db-push";
import { drainEvents } from "../helpers/events";
import { expectTenantIsolated } from "../helpers/isolation";
import { person, setupSellingCourse } from "../fixtures";
import { cast, learner, shop } from "../marketplace-access/helpers";

afterAll(closeDb);

const ABOUT = "We teach data analytics and programming to working people in small live batches, and sell the recordings so anyone can learn at their own pace.";

const ANSWERS: ApplicationInput = {
  storefrontName: "Lakeview Learning",
  about: ABOUT,
  sells: "both",
  subjects: "Data, Python",
  contactName: "Asha Admin",
  contactPhone: "98200 12345",
  contactEmail: "asha@lakeview.edu",
  agreed: true,
};

describe("Show my recordings on my website", () => {
  type Shop = Awaited<ReturnType<typeof shop>>;
  let s: Shop;
  beforeAll(async () => {
    s = await shop("Website Shelf College");
  });

  it("is on by default: the institute's website shows its recordings", async () => {
    expect((await getStorefront(s.admin)).showRecordingsOnWebsite).toBe(true);
    expect((await browseMarketplace({ institute: s.uni.slug, onWebsite: true })).map((i) => i.id)).toEqual([s.recorded.id]);
  });

  it("switched off, takes them off the website only: they stay on the marketplace and its storefront", async () => {
    // No storefront yet and no application to make one from: it asks for the name and about first.
    await expect(setShowRecordingsOnWebsite(s.admin, false)).rejects.toMatchObject({ code: "storefront_missing" });
    await updateStorefront(s.admin, { name: "Website Shelf", about: ABOUT });
    await setShowRecordingsOnWebsite(s.admin, false);
    expect(await browseMarketplace({ institute: s.uni.slug, onWebsite: true })).toEqual([]);
    expect((await browseMarketplace({ institute: s.uni.slug })).map((i) => i.id)).toEqual([s.recorded.id]);
    await setShowRecordingsOnWebsite(s.admin, true);
    expect((await browseMarketplace({ institute: s.uni.slug, onWebsite: true })).map((i) => i.id)).toEqual([s.recorded.id]);
  });

  it("buyers see the storefront's name before the institute's own", async () => {
    expect((await marketplaceInstitute(s.uni.slug))?.name).toBe("Website Shelf");
    expect((await marketplaceInstitute(s.uni.slug))?.storefront).toMatchObject({ about: ABOUT, logoUrl: null });
  });
});

describe("changing the storefront", () => {
  it("is for marketplace.manage across the institute: the Institute Admin, not a HOD, Board or a student", async () => {
    const s = await shop("Storefront Rights College");
    const board = await (await person("Board Bharat", "board_owner", { universityId: s.uni.id })).actor();
    const student = await s.student("Student Riya");
    await updateStorefront(s.admin, { name: "Rights College", about: ABOUT });
    for (const who of [s.hod, board]) {
      await expect(updateStorefront(who, { name: "Mine now", about: ABOUT })).rejects.toMatchObject({ status: 403 });
      await expect(setShowRecordingsOnWebsite(who, false)).rejects.toMatchObject({ status: 403 });
      // Reading it is for anyone in the marketplace area.
      expect((await getStorefront(who)).name).toBe("Rights College");
    }
    await expect(getStorefront(student)).rejects.toMatchObject({ status: 403 });
  });

  it("checks the name and about as the application does, and takes only PNG or JPEG logos", async () => {
    const s = await shop("Storefront Rules College");
    await expect(updateStorefront(s.admin, { name: "AB", about: ABOUT })).rejects.toMatchObject({ status: 422, code: "invalid" });
    await expect(updateStorefront(s.admin, { name: "Rules College", about: "Too short." })).rejects.toMatchObject({ status: 422, message: expect.stringContaining("120 to 600") });
    expect(logoType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(logoType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(logoType(new TextEncoder().encode("<svg></svg>"))).toBeNull();
  });

  it("starts from the application's name and about the first time Zinny approves", async () => {
    const c = await cast("Approved Storefront U");
    await applyToSell(c.admin, ANSWERS);
    await decideSeller(c.superAdmin, c.uni.id, { from: "applied", to: "approved", review: "none", liveAllowed: true });
    await drainEvents();
    const [row] = await systemDb().select().from(mktStorefronts).where(eq(mktStorefronts.universityId, c.uni.id));
    expect(row).toMatchObject({ name: "Lakeview Learning", about: ABOUT, showRecordingsOnWebsite: true });
  });
});

describe("mkt_refunds", () => {
  const refundHandler = handlers.find((h) => h.id === "marketplace.refund-ends-access")!;
  const deliver = async (universityId: string, orderId: string) => {
    const sys = systemActorFor(universityId);
    await withTenant(sys, (tx) => refundHandler.handle({ tx, actor: sys, event: { id: crypto.randomUUID(), type: "payment.refunded", universityId, payload: { orderId, userId: "", amountPaise: 0 } } } as never));
  };

  it("holds each order's refunds so far and their part before GST, once however often the event comes", async () => {
    const s = await shop("Refund Record College");
    const userId = await learner("refunded");
    const { orderId } = await startPurchase(userId, s.recorded.id);
    await confirmPayment(s.uni.id, { orderId, gatewayPaymentId: `pay_${orderId.slice(0, 10)}` });
    const [order] = await systemDb().select().from(orders).where(eq(orders.id, orderId));
    await systemDb().insert(payRefunds).values({ universityId: s.uni.id, orderId, amountPaise: 10_001, reason: "Part", status: "processed", gateway: "mock", processedAt: new Date() });
    await deliver(s.uni.id, orderId);
    await deliver(s.uni.id, orderId);
    let rows = await systemDb().select().from(mktRefunds).where(eq(mktRefunds.orderId, orderId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ listingId: s.recorded.id, amountPaise: 10_001, basePaise: refundBasePaise(10_001, order) });
    // A second refund: the row holds both.
    await systemDb().insert(payRefunds).values({ universityId: s.uni.id, orderId, amountPaise: 5_000, reason: "More", status: "processed", gateway: "mock", processedAt: new Date() });
    await deliver(s.uni.id, orderId);
    rows = await systemDb().select().from(mktRefunds).where(eq(mktRefunds.orderId, orderId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amountPaise: 15_001, basePaise: refundBasePaise(15_001, order) });

    // Refunds made before the table existed are filled in once, and again changes nothing.
    await systemDb().delete(mktRefunds).where(eq(mktRefunds.orderId, orderId));
    await applyBackfill(process.env.DATABASE_URL_OWNER!);
    await applyBackfill(process.env.DATABASE_URL_OWNER!);
    rows = await systemDb().select().from(mktRefunds).where(eq(mktRefunds.orderId, orderId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ listingId: s.recorded.id, amountPaise: 15_001, basePaise: refundBasePaise(15_001, order) });
  });

  it("leaves other channels' orders alone", async () => {
    const s = await setupSellingCourse({ name: "Portal Refund College", pricePaise: 100_000 });
    const student = await s.student("Portal Priya");
    const [o] = await systemDb()
      .insert(orders)
      .values({ universityId: s.uni.id, userId: student.userId, courseId: s.course.id, batchId: s.batch.id, basePaise: 100_000, gstPaise: 18_000, totalPaise: 118_000, status: "paid", channel: "portal", gatewayPaymentId: "pay_portal_r", paidAt: new Date() })
      .returning();
    await systemDb().insert(payRefunds).values({ universityId: s.uni.id, orderId: o.id, amountPaise: 1_000, reason: "Portal", status: "processed", gateway: "mock", processedAt: new Date() });
    expect(await withTenant(systemActorFor(s.uni.id), (tx) => recordMarketplaceRefund(tx, o.id))).toBeNull();
    expect(await systemDb().select().from(mktRefunds).where(eq(mktRefunds.orderId, o.id))).toEqual([]);
  });
});

describe("tenant isolation", () => {
  it("mkt_storefronts is isolated", () => expectTenantIsolated(mktStorefronts, (uni) => ({ universityId: uni.id, name: "Isolated storefront", about: ABOUT })));

  it("mkt_refunds is isolated", () =>
    expectTenantIsolated(mktRefunds, async (uni) => {
      // A listing and a paid order of this institute to hang the refund on.
      const s = await setupSellingCourse({ name: "Iso Refunds", pricePaise: 100_000 });
      const { mktListings } = await import("@/modules/marketplace/schema");
      const [listing] = await systemDb()
        .insert(mktListings)
        .values({ universityId: uni.id, courseId: s.course.id, batchId: s.batch.id, kind: "batch", title: "Iso seat", pricePaise: 10_000, status: "removed" })
        .returning();
      const student = await s.student("Iso Student");
      const [order] = await systemDb()
        .insert(orders)
        .values({ universityId: uni.id, userId: student.userId, courseId: s.course.id, batchId: s.batch.id, basePaise: 10_000, gstPaise: 1_800, totalPaise: 11_800, status: "refunded", channel: "marketplace" })
        .returning();
      return { universityId: uni.id, listingId: listing.id, orderId: order.id, amountPaise: 11_800, basePaise: 10_000, refundedAt: new Date() };
    }));
});
