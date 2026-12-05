/**
 * The backfill that starts seller approvals (admin redesign, part 1, spec 3.2): every institute
 * already selling keeps selling, and saved roles that edit courses keep the marketplace. Safe to
 * run any number of times, and it never undoes a later decision or a later change to a role.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, customRoles, sellerAccess, universities } from "@/db/schema";
import { seedDemo } from "@/db/seed";
import { setTestModules } from "@/server/registry";
import contentProgress from "@/modules/content-progress";
import marketplace from "@/modules/marketplace";
import payments from "@/modules/payments";
import zinnyTeamPanel from "@/modules/zinny-team-panel";
import { mktListings } from "@/modules/marketplace/schema";
import { applyBackfill } from "../../scripts/db-push";
import { makeDepartment, makeUniversity, person, setupCourse, uniqueCode } from "../fixtures";
import { addVideo, sellerRow, setSeller } from "./helpers";
import { approveSeller } from "../fixtures";
import { createListing } from "@/modules/marketplace/listings";

afterAll(async () => {
  setTestModules([]);
  await closeDb();
});

const backfill = () => applyBackfill(process.env.DATABASE_URL_OWNER!);

async function quietSeed() {
  const log = console.log;
  console.log = () => {};
  try {
    return await seedDemo();
  } finally {
    console.log = log;
  }
}

/** An institute with a listing, made before approvals existed: listed, then its seller row taken away. */
async function sellingBeforeApprovals(name: string) {
  const s = await setupCourse({ name: `${name} ${uniqueCode()}` });
  await addVideo(s.uni.id, s.course.id);
  await approveSeller(s.uni.id);
  const listing = await createListing(s.hod, { kind: "course", sourceId: s.course.id, title: `${name}, recorded`, description: "", pricePaise: 100_000 });
  await systemDb().delete(sellerAccess).where(eq(sellerAccess.universityId, s.uni.id));
  return { ...s, listing };
}

describe("institutes already selling", () => {
  it("become Selling, with no review of new listings, and their log says so", async () => {
    const a = await sellingBeforeApprovals("Backfill A");
    await backfill();
    expect(await sellerRow(a.uni.id)).toMatchObject({ state: "approved", review: "none", liveAllowed: true, note: "Approved when approvals began" });
    const log = await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, a.uni.id), eq(auditLog.action, "marketplace.access")));
    expect(log).toEqual([expect.objectContaining({ actorUserId: null, data: expect.objectContaining({ from: "off", to: "approved", action: "backfill" }) })]);
  });

  it("leave out an institute whose listings were all removed, or that never listed", async () => {
    const removed = await sellingBeforeApprovals("Backfill Removed");
    await systemDb().update(mktListings).set({ status: "removed" }).where(eq(mktListings.universityId, removed.uni.id));
    const never = await makeUniversity(`Never Listed ${uniqueCode()}`);
    await backfill();
    expect(await sellerRow(removed.uni.id)).toBeNull();
    expect(await sellerRow(never.id)).toBeNull();
  });

  it("sell since their first listing, not since the day the backfill ran", async () => {
    // Its first listing, from March, has since been removed; the one it still has is from June. It has sold since March.
    const a = await sellingBeforeApprovals("Backfill Since");
    await systemDb().update(mktListings).set({ createdAt: new Date("2026-06-20T04:00:00Z") }).where(eq(mktListings.id, a.listing.id));
    const lesson = await addVideo(a.uni.id, a.course.id, "Lecture two");
    await approveSeller(a.uni.id);
    const first = await createListing(a.hod, { kind: "lecture", sourceId: lesson.id, title: "Lecture two", description: "", pricePaise: 20_000 });
    await systemDb().delete(sellerAccess).where(eq(sellerAccess.universityId, a.uni.id));
    await systemDb().update(mktListings).set({ createdAt: new Date("2026-03-12T09:30:00Z"), status: "removed" }).where(eq(mktListings.id, first.id));
    await backfill();
    expect(await sellerRow(a.uni.id)).toMatchObject({ state: "approved", changedAt: new Date("2026-03-12T09:30:00Z"), changedBy: null });
  });

  it("move a row an earlier run dated with the day it ran back to the first listing, and leave rows Zinny changed alone", async () => {
    const early = await sellingBeforeApprovals("Backfill Early");
    const touched = await sellingBeforeApprovals("Backfill Touched");
    const firstListed = new Date("2026-02-01T05:00:00Z");
    await systemDb().update(mktListings).set({ createdAt: firstListed }).where(inArray(mktListings.universityId, [early.uni.id, touched.uni.id]));
    const ranOn = new Date("2026-12-04T10:00:00Z");
    // As the earlier run left it: its note, no person, and the day it ran.
    await systemDb().insert(sellerAccess).values({ universityId: early.uni.id, state: "approved", note: "Approved when approvals began", review: "none", changedAt: ranOn });
    // Ended and turned on again by Zinny since, with the same note typed: its date is Zinny's.
    const zinnyDay = new Date("2026-12-05T08:00:00Z");
    const zara = await person("Zara Zinny", "super_admin", {});
    await systemDb()
      .insert(sellerAccess)
      .values({ universityId: touched.uni.id, state: "approved", note: "Approved when approvals began", review: "none", changedAt: zinnyDay, changedBy: zara.user.id });
    await backfill();
    await backfill();
    expect((await sellerRow(early.uni.id))?.changedAt).toEqual(firstListed);
    expect((await sellerRow(touched.uni.id))?.changedAt).toEqual(zinnyDay);
    // The repair adds nothing to their logs.
    expect(await systemDb().select().from(auditLog).where(and(inArray(auditLog.universityId, [early.uni.id, touched.uni.id]), eq(auditLog.action, "marketplace.access")))).toEqual([]);
  });

  it("never undo a later decision, and add nothing when run again", async () => {
    const ended = await sellingBeforeApprovals("Backfill Ended");
    await backfill();
    await setSeller(ended.uni.id, "declined", { note: "Ended after refund complaints.", mayReapply: false });
    const logged = async () => (await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, ended.uni.id), eq(auditLog.action, "marketplace.access")))).length;
    const before = await logged();
    await backfill();
    await backfill();
    expect(await sellerRow(ended.uni.id)).toMatchObject({ state: "declined", note: "Ended after refund complaints.", mayReapply: false });
    expect(await logged()).toBe(before);
  });
});

describe("saved roles that edit courses", () => {
  /** A database from before this part: the repair hasn't run yet. */
  const beforeTheRepair = () => systemDb().delete(auditLog).where(and(isNull(auditLog.universityId), eq(auditLog.action, "backfill.marketplace_abilities")));

  it("get the marketplace actions once, and keep everything else", async () => {
    const uni = await makeUniversity(`Roles ${uniqueCode()}`);
    await makeDepartment(uni.id, uniqueCode(), "Commerce");
    const [custom] = await systemDb()
      .insert(customRoles)
      .values({ universityId: uni.id, kind: "custom_department", name: `Course editor ${uniqueCode()}`, actions: ["course.view", "batch.view", "enrolment.view", "course.create", "course.update"] })
      .returning();
    const [hodEdit] = await systemDb()
      .insert(customRoles)
      .values({ universityId: uni.id, kind: "hod", name: null, actions: ["course.view", "batch.view", "enrolment.view", "course.create", "course.update", "batch.teach"] })
      .returning();
    const [viewer] = await systemDb()
      .insert(customRoles)
      .values({ universityId: uni.id, kind: "custom_institute", name: `Viewer ${uniqueCode()}`, actions: ["course.view", "batch.view", "enrolment.view"] })
      .returning();
    await beforeTheRepair();
    await backfill();

    const roles = await systemDb().select().from(customRoles).where(inArray(customRoles.id, [custom.id, hodEdit.id, viewer.id]));
    const actions = (id: string) => roles.find((r) => r.id === id)!.actions;
    expect(actions(custom.id)).toEqual(["course.view", "batch.view", "enrolment.view", "course.create", "course.update", "marketplace.view", "marketplace.manage"]);
    expect(actions(hodEdit.id)).toEqual(expect.arrayContaining(["course.update", "batch.teach", "marketplace.view", "marketplace.manage"]));
    expect(actions(viewer.id)).toEqual(["course.view", "batch.view", "enrolment.view"]);
    const notes = await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, uni.id), eq(auditLog.action, "role.marketplace_abilities")));
    expect(notes.map((n) => n.entityId).sort()).toEqual([custom.id, hodEdit.id].sort());
  });

  it("are left alone after the repair: a role saved later without the marketplace keeps it off", async () => {
    const uni = await makeUniversity(`Later Roles ${uniqueCode()}`);
    await beforeTheRepair();
    await backfill();
    // Saved after this part shipped, with selling deliberately off.
    const [later] = await systemDb()
      .insert(customRoles)
      .values({ universityId: uni.id, kind: "custom_institute", name: `Editor ${uniqueCode()}`, actions: ["course.view", "batch.view", "enrolment.view", "course.update"] })
      .returning();
    await backfill();
    await backfill();
    const [row] = await systemDb().select().from(customRoles).where(eq(customRoles.id, later.id));
    expect(row.actions).toEqual(["course.view", "batch.view", "enrolment.view", "course.update"]);
  });
});

describe("the seeded selling institutes", () => {
  beforeAll(async () => {
    setTestModules([contentProgress, marketplace, payments, zinnyTeamPanel], { only: true });
    // Twice: Riverside, made by the Zinny team panel's seed, gets its listings on the second run.
    await quietSeed();
    await quietSeed();
  });

  it("are still Selling after the backfill: the Demo Institute and Riverside", async () => {
    const sellers = await systemDb()
      .select({ id: universities.id, slug: universities.slug })
      .from(universities)
      .where(inArray(universities.slug, ["demo", "riverside"]));
    expect(sellers.map((x) => x.slug).sort()).toEqual(["demo", "riverside"]);
    for (const x of sellers) expect((await systemDb().select().from(mktListings).where(eq(mktListings.universityId, x.id))).length, x.slug).toBeGreaterThan(0);

    // A database seeded before approvals began: listings, and no seller rows.
    await systemDb().delete(sellerAccess).where(inArray(sellerAccess.universityId, sellers.map((x) => x.id)));
    await backfill();
    for (const x of sellers) expect(await sellerRow(x.id), x.slug).toMatchObject({ state: "approved", note: "Approved when approvals began" });
  });
});
