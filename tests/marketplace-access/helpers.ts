/**
 * Shared set-up for the seller-approval tests (admin redesign, part 1): the cast of people,
 * putting an institute in a seller state, and an institute with something on the marketplace.
 */
import { eq } from "drizzle-orm";
import { systemDb } from "@/db/client";
import { sellerAccess, type SellerState } from "@/db/schema";
import { signUpMarketplaceLearner } from "@/modules/identity/auth";
import { contentLessons, contentSections } from "@/modules/content-progress/schema";
import { createBatchListing, createCode, createListing } from "@/modules/marketplace/listings";
import { approveSeller, makeDepartment, makeUniversity, person, setupCourse, uniqueCode } from "../fixtures";

/** Everyone the rules are about: the institute's roles, a student, and the Zinny team. */
export async function cast(name = "Seller U") {
  const uni = await makeUniversity(`${name} ${uniqueCode()}`);
  const dept = await makeDepartment(uni.id, uniqueCode(), "Commerce");
  const actor = async (label: string, role: Parameters<typeof person>[1], scope: Parameters<typeof person>[2]) => (await person(label, role, scope)).actor();
  return {
    uni,
    dept,
    admin: await actor("Admin Asha", "institute_admin", { universityId: uni.id }),
    hod: await actor("Hod Hema", "hod", { universityId: uni.id, departmentId: dept.id }),
    board: await actor("Board Bharat", "board_owner", { universityId: uni.id }),
    accounts: await actor("Accounts Arun", "accounts_fees", { universityId: uni.id }),
    student: await actor("Student Riya", "student", { universityId: uni.id }),
    superAdmin: await actor("Zara Zinny", "super_admin", {}),
    accountManager: await actor("Aman Accounts", "account_manager", {}),
    supportAgent: await actor("Sid Support", "support_agent", {}),
  };
}

/** Puts an institute straight into a seller state, as if Zinny had decided it. */
export async function setSeller(universityId: string, state: SellerState, over: Partial<typeof sellerAccess.$inferInsert> = {}) {
  const row = { state, note: null, review: "first", liveAllowed: true, mayReapply: true, changedAt: new Date(), ...over };
  await systemDb().insert(sellerAccess).values({ universityId, ...row }).onConflictDoUpdate({ target: sellerAccess.universityId, set: row });
}

export async function sellerRow(universityId: string) {
  const [row] = await systemDb().select().from(sellerAccess).where(eq(sellerAccess.universityId, universityId));
  return row ?? null;
}

let position = 0;

/** A ready video lesson, so the course's recordings can be sold. */
export async function addVideo(universityId: string, courseId: string, title = "Introduction") {
  const [section] = await systemDb().insert(contentSections).values({ universityId, courseId, title: "Week 1", position: position++ }).returning();
  const [lesson] = await systemDb()
    .insert(contentLessons)
    .values({ universityId, courseId, sectionId: section.id, title, kind: "video", content: { source: "youtube", videoId: "abc123", url: "https://youtu.be/abc123" }, ready: true, durationMinutes: 12 })
    .returning();
  return lesson;
}

/**
 * An institute Zinny approved, selling its course's recordings (with a code) and seats in its
 * live batch. The listings were made while it was Selling; tests then move it to other states.
 */
export async function shop(name = "Shelf College") {
  const s = await setupCourse({ name: `${name} ${uniqueCode()}`, pricePaise: 500_000 });
  await addVideo(s.uni.id, s.course.id);
  await approveSeller(s.uni.id);
  const recorded = await createListing(s.hod, { kind: "course", sourceId: s.course.id, title: "Data Analytics, recorded", description: "All of it.", pricePaise: 100_000 });
  const live = await createBatchListing(s.hod, { batchId: s.batch.id, description: "Taught live.", pricePaise: 300_000, lateJoin: true });
  const code = await createCode(s.hod, { code: `SAVE${uniqueCode("")}`, kind: "percent", value: 10, listingId: recorded.id });
  return { ...s, recorded, live, code };
}

/** Someone who signed up for the marketplace, so they may shop. */
export async function learner(name = "learner") {
  const r = await signUpMarketplaceLearner({
    name: "Neha Kulkarni",
    email: `${name}.${uniqueCode("").toLowerCase()}@sellers.test`,
    password: "a quiet green field",
    confirm: "a quiet green field",
    ip: `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
  });
  if (r.status !== "created") throw new Error("Sign-up was limited.");
  return r.userId;
}
