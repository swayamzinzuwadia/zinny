/**
 * Fixes from the security review of the v2 first release: a mobile number somebody else put
 * on a login, a payment that isn't the fee, what a session one institute opened may read,
 * who may mark a student as left, and records erased at the person's request.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { students, users } from "@/db/schema";
import { loadActor } from "@/server/actor";
import { redeemSignInLink } from "@/server/auth/sign-in-links";
import { sessionFromCookies, type CookieJar } from "@/server/auth/session";
import { createApiKey, ensureStudentRecordTx, markStudentLeft, recordExternalOrder, updateStudent, withTenant, type Actor } from "@/server/core";
import { ForbiddenError } from "@/server/errors";
import { apiKeyActor, resolveApiKey } from "@/server/api/auth";
import { eraseStudentRecordTx } from "@/server/services/student-records";
import { addPerson } from "@/server/services/users";
import { listArrivals, placeAllSuggested, placeArrival } from "@/modules/connect/arrivals";
import { chooseForCourse } from "@/modules/connect/courses";
import { connCourses } from "@/modules/connect/schema";
import { sendOrder } from "@/modules/connect/orders";
import { sendStudent, signInLinkForRef } from "@/modules/connect/students";
import { completePasswordReset, requestPasswordReset, startPhoneSignIn, verifyPhoneCode } from "@/modules/identity/auth";
import { getProfile, startPhoneChange, verifyPhoneChange } from "@/modules/identity/profile";
import { setPhoneSignIn } from "@/modules/identity/settings";
import { myMinorState, startGuardianConsent } from "@/modules/privacy/services/children";
import { myRequests } from "@/modules/privacy/services/requests";
import { dpdpRequests } from "@/modules/privacy/schema";
import { codeIn, inlineDefer, linkIn, resetOutbox, sms, useIdentityOnly } from "../identity/helpers";
import { grant, makeDepartment, person, setupCourse } from "../fixtures";

beforeAll(() => useIdentityOnly());
beforeEach(() => resetOutbox());
afterAll(() => closeDb());

type Shop = Awaited<ReturnType<typeof setupCourse>>;
const client = { ip: "203.0.113.9", userAgent: "vitest" };
const FEE = 1_800_000;
let n = 0;
const uniq = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++n}`;
const freshPhone = () => `+9197${String(Date.now()).slice(-5)}${String(100 + ++n).slice(-3)}`;

function jar(): CookieJar & { all: Map<string, string> } {
  const all = new Map<string, string>();
  return { all, get: (name) => (all.has(name) ? { value: all.get(name)! } : undefined), set: (name, value) => void all.set(name, value), delete: (name) => void all.delete(name) };
}

async function keyActor(s: Shop) {
  const made = await createApiKey(s.admin, { name: "Website", mode: "live" });
  return apiKeyActor((await resolveApiKey(made.key))!);
}

const loginOf = async (userId: string) => (await systemDb().select().from(users).where(eq(users.id, userId)))[0];
const recordOfRef = async (s: Shop, ref: string) => (await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.sourceRef, ref))))[0];

/** A student the website sent, opened with the website's link. */
async function arrive(s: Shop, name: string, email = `${uniq("wp")}@example.test`) {
  const ref = uniq("wp");
  await sendStudent(s.admin, ref, { name, email, mobile: null });
  const student = await recordOfRef(s, ref);
  const link = await signInLinkForRef(await keyActor(s), ref);
  const device = jar();
  await redeemSignInLink(link.url.split("/enter/")[1], { jar: device, client });
  const session = await sessionFromCookies(device);
  const actor = await loadActor(student.userId, s.uni.id, { session });
  return { ref, email, student, actor };
}

async function confirmMobile(actor: Actor, phone: string) {
  const d = inlineDefer();
  await startPhoneChange(actor, actor.userId, { phone, defer: d.defer });
  await d.flush();
  return verifyPhoneChange(actor, actor.userId, { code: codeIn(phone) });
}

/**
 * Signs in with a code to `phone` at an institute: who it signs in, or "no_account" when the
 * number opens nobody there (then no code is even sent).
 */
async function phoneSignIn(universityId: string, phone: string): Promise<string> {
  const before = sms.filter((m) => m.to === phone).length;
  const d = inlineDefer();
  const start = await startPhoneSignIn({ universityId, phone, ip: "10.9.9.9", defer: d.defer });
  await d.flush();
  if (sms.filter((m) => m.to === phone).length === before) return "no_account";
  const r = await verifyPhoneCode({ ref: start.ref, code: codeIn(phone) });
  return r.status === "signed_in" ? r.userId : "choose";
}

let s: Shop;
let b: Shop;

beforeAll(async () => {
  s = await setupCourse({ name: "Release A", pricePaise: FEE });
  b = await setupCourse({ name: "Release B", pricePaise: FEE });
  await setPhoneSignIn(s.admin, true);
  await setPhoneSignIn(b.admin, true);
});

describe("a mobile number somebody else put on a login", () => {
  it("confirmed in a website's session, it signs in only at that institute, and only as a learner", async () => {
    const a = await arrive(s, "Tied By Website");
    const phone = freshPhone();
    await confirmMobile(a.actor, phone);
    expect(await loginOf(a.student.userId)).toMatchObject({ phone, phoneBoundUniversityId: s.uni.id, phoneBoundBy: "website" });

    // Another institute makes the same login its admin: the number doesn't open it there.
    await grant(a.student.userId, "institute_admin", { universityId: b.uni.id });
    expect(await phoneSignIn(b.uni.id, phone)).toBe("no_account");

    // At the institute whose website vouched, it works, with learner roles only, even for someone who is also staff there.
    expect(await phoneSignIn(s.uni.id, phone)).toBe(a.student.userId);
    await grant(a.student.userId, "institute_admin", { universityId: s.uni.id });
    const byCode = await loadActor(a.student.userId, s.uni.id, { session: { userId: a.student.userId, impersonatorUserId: null, scopeUniversityId: s.uni.id, limitedBy: "phone" } });
    expect(byCode.assignments.map((x) => x.role)).toEqual(["student"]);
  });

  it("typed in by staff, it signs in only at their institute", async () => {
    const email = `${uniq("staff")}@example.test`;
    const phone = freshPhone();
    const userId = await addPerson(s.admin, { name: "Typed By Staff", email, phone, role: "student" });
    expect(await loginOf(userId)).toMatchObject({ phoneBoundUniversityId: s.uni.id, phoneBoundBy: "staff" });
    await grant(userId, "student", { universityId: b.uni.id });
    expect(await phoneSignIn(b.uni.id, phone)).toBe("no_account");
    expect(await phoneSignIn(s.uni.id, phone)).toBe(userId);
  });

  it("confirmed by its owner from a full session, it is theirs everywhere", async () => {
    const a = await arrive(s, "Owner Confirms");
    await confirmMobile(a.actor, freshPhone());
    const full = await loadActor(a.student.userId, s.uni.id, { session: null });
    const own = freshPhone();
    await confirmMobile(full, own);
    expect(await loginOf(a.student.userId)).toMatchObject({ phone: own, phoneBoundUniversityId: null, phoneBoundBy: null });
    await grant(a.student.userId, "student", { universityId: b.uni.id });
    expect(await phoneSignIn(b.uni.id, own)).toBe(a.student.userId);
  });

  it("is dropped, and the website's link closed, once the email's owner sets a password", async () => {
    const a = await arrive(s, "Owner Claims");
    await confirmMobile(a.actor, freshPhone());
    expect((await recordOfRef(s, a.ref)).websiteSignIn).toBe(true);
    const d = inlineDefer();
    await requestPasswordReset({ email: a.email, ip: "10.1.1.1", defer: d.defer });
    await d.flush();
    const token = linkIn(a.email, "reset");
    await completePasswordReset({ token, password: "a long own password", confirm: "a long own password" });
    expect(await loginOf(a.student.userId)).toMatchObject({ phone: null, phoneBoundUniversityId: null, phoneBoundBy: null });
    expect((await recordOfRef(s, a.ref)).websiteSignIn).toBe(false);
    const link = await signInLinkForRef(await keyActor(s), a.ref);
    expect(await redeemSignInLink(link.url.split("/enter/")[1], { jar: jar(), client })).toMatchObject({ status: "sign_in_first" });
  });
});

describe("a payment that isn't the fee", () => {
  it("is left out of Place all, and placed one at a time only by someone who looks after fees", async () => {
    const shop = await setupCourse({ name: uniq("Amounts"), pricePaise: FEE });
    const course = { id: uniq("prod"), name: "JEE Main 2027" };
    const pay = async (name: string, amount: number) => {
      const ref = uniq("wp");
      await sendStudent(shop.admin, ref, { name, email: `${ref}@example.test`, mobile: null });
      await sendOrder(shop.admin, uniq("WC"), { studentRef: ref, courseId: course.id, courseName: course.name, amountPaise: amount, paidAt: new Date() });
    };
    await pay("Paid In Full", FEE);
    const [row] = await systemDb().select().from(connCourses).where(and(eq(connCourses.universityId, shop.uni.id), eq(connCourses.externalId, course.id)));
    await chooseForCourse(shop.admin, row.id, { batchId: shop.batch.id });
    await pay("Paid Too Little", 100);
    const short = (await listArrivals(shop.admin)).find((x) => x.reason?.kind === "amount_differs")!;
    expect(short.suggestion?.id).toBe(shop.batch.id);

    const all = await placeAllSuggested(shop.hod);
    expect(all.placed.map((x) => x.student)).toEqual(["Paid In Full"]);
    expect(all.left.map((x) => x.student)).toEqual(["Paid Too Little"]);
    await expect(placeArrival(shop.hod, short.key, shop.batch.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(placeArrival(shop.admin, short.key, shop.batch.id)).resolves.toMatchObject({ student: "Paid Too Little" });
  });
});

describe("a session one institute opened", () => {
  it("sees the login's email and mobile masked, none of the person's requests to Zinny, and the guardian by first name", async () => {
    const a = await arrive(s, "Limited Reader");
    const phone = freshPhone();
    await confirmMobile(a.actor, phone);
    const profile = await getProfile(a.actor, a.student.userId);
    expect(profile.email).not.toBe(a.email);
    expect(profile.email).toMatch(/•/);
    expect(profile.phone).toMatch(/•/);
    expect(profile.phone).not.toContain(phone.slice(5, 8));
    const full = await loadActor(a.student.userId, s.uni.id, { session: null });
    expect((await getProfile(full, a.student.userId)).email).toBe(a.email);

    await systemDb().insert(dpdpRequests).values({ universityId: null, userId: a.student.userId, kind: "grievance", details: "Kept between me and Zinny", dueOn: "2026-12-31" });
    expect((await myRequests(full)).map((r) => r.details)).toContain("Kept between me and Zinny");
    expect((await myRequests(a.actor)).map((r) => r.details)).not.toContain("Kept between me and Zinny");

    await startGuardianConsent(a.actor, { birthDate: "2012-01-01", guardianName: "Meena Kumari Shah", guardianEmail: "meena@example.test", guardianPhone: null }, { ip: client.ip, linkBase: "http://localhost" });
    expect(await myMinorState(a.actor)).toMatchObject({ minor: true, guardianName: "Meena" });
    expect(await myMinorState(full)).toMatchObject({ guardianName: "Meena Kumari Shah" });
  });
});

describe("a session one institute opened, downloading the person's data", () => {
  it("gets the login's email and mobile masked there too", async () => {
    const a = await arrive(s, "Limited Downloader");
    const phone = freshPhone();
    await confirmMobile(a.actor, phone);
    const { exportMyData } = await import("@/modules/privacy/services/erasure");
    const data = await exportMyData(a.actor);
    expect(data.profile?.email).not.toBe(a.email);
    expect(data.profile?.email).toMatch(/•/);
    expect(JSON.stringify(data)).not.toContain(phone);
    expect(JSON.stringify(data)).not.toContain(phone.slice(-10));
    // The person's own full session still gets the real thing.
    const full = await loadActor(a.student.userId, s.uni.id, { session: null });
    expect((await exportMyData(full)).profile?.email).toBe(a.email);
  });
});

describe("marking as left", () => {
  it("needs a say over every department the student is in; editing their details needs one", async () => {
    const shop = await setupCourse({ name: uniq("Two Departments") });
    const other = await makeDepartment(shop.uni.id, "MKT", "Marketing");
    const p = await person("Two Department Student", "student", { universityId: shop.uni.id });
    const { student } = await withTenant(shop.admin, (tx) => ensureStudentRecordTx(tx, shop.admin, p.user.id, { source: "staff" }));
    // The fixture puts every test student in every department: this one is in Computer Science and Marketing.
    const both = await systemDb().execute(`select count(*)::int as n from student_departments where user_id = '${p.user.id}'`);
    expect((both as unknown as { n: number }[])[0].n).toBe(2);
    await expect(markStudentLeft(shop.hod, student.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateStudent(shop.hod, student.id, { city: "Pune" })).resolves.toMatchObject({ city: "Pune" });
    const otherHod = await (await person("Hod Marketing", "hod", { universityId: shop.uni.id, departmentId: other.id })).actor();
    await expect(markStudentLeft(otherHod, student.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(markStudentLeft(shop.admin, student.id)).resolves.toMatchObject({ status: "left" });
  });
});

describe("a record erased at the person's request", () => {
  it("is never filled in again by the website, and an order doesn't bring them back", async () => {
    const shop = await setupCourse({ name: uniq("Erased"), pricePaise: FEE });
    const ref = uniq("wp");
    const email = `${ref}@example.test`;
    await sendStudent(shop.admin, ref, { name: "Asked To Erase", email, mobile: null });
    const record = await recordOfRef(shop, ref);
    await withTenant(shop.admin, (tx) => eraseStudentRecordTx(tx, shop.admin, record.userId, "Erased user"));

    await expect(sendStudent(shop.admin, uniq("wp"), { name: "Asked To Erase", email, mobile: null })).rejects.toMatchObject({ code: "student_erased" });
    await expect(
      recordExternalOrder(shop.admin, { studentId: record.id, courseId: shop.course.id, basePaise: FEE, gstPaise: 0, totalPaise: FEE, externalRef: uniq("WC"), paidAt: new Date() }),
    ).rejects.toMatchObject({ code: "student_erased" });
    const [after] = await systemDb().select().from(students).where(eq(students.id, record.id));
    expect(after).toMatchObject({ displayName: "Erased user", contactEmail: null, status: "left" });
  });
});
