/**
 * The student's first visit (v2 first release, step 2, part 4): a student who arrives through
 * the institute's website confirms their mobile with a code and accepts how their details are
 * used, and can then sign in directly. And the lines it must not cross: a session the website
 * opened never touches a login somebody already holds.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, students, users } from "@/db/schema";
import { loadActor } from "@/server/actor";
import { redeemSignInLink } from "@/server/auth/sign-in-links";
import { hashPassword } from "@/server/auth/passwords";
import { sessionFromCookies, type CookieJar } from "@/server/auth/session";
import { completeFirstVisit, createApiKey, firstVisitState, type Actor } from "@/server/core";
import { setTestModules } from "@/server/registry";
import { addStudentToBatch } from "@/server/services/enrolment";
import { addPerson } from "@/server/services/users";
import { welcomeFor } from "@/modules/connect/first-visit";
import { sendOrder } from "@/modules/connect/orders";
import { sendStudent, signInLinkForRef } from "@/modules/connect/students";
import { getProfile, startPhoneChange, verifyPhoneChange } from "@/modules/identity/profile";
import { myMinorState, startGuardianConsent } from "@/modules/privacy/services/children";
import { myConsents, recordFirstVisitConsents } from "@/modules/privacy/services/consents";
import { dpdpConsents } from "@/modules/privacy/schema";
import { apiKeyActor, resolveApiKey } from "@/server/api/auth";
import { maskPhone } from "@/server/auth/phone";
import { codeIn, inlineDefer, resetOutbox, useIdentityOnly } from "../identity/helpers";
import { makeUser, setupCourse } from "../fixtures";

beforeAll(() => useIdentityOnly());
beforeEach(() => resetOutbox());
afterAll(async () => {
  setTestModules([]);
  await closeDb();
});

type Shop = Awaited<ReturnType<typeof setupCourse>>;
const client = { ip: "203.0.113.9", userAgent: "vitest" };

let n = 0;
const uniq = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++n}`;
/** A mobile number nobody else in the test database has. */
const freshPhone = () => `+9198${String(Date.now()).slice(-5)}${String(100 + ++n).slice(-3)}`;

function jar(): CookieJar & { all: Map<string, string> } {
  const all = new Map<string, string>();
  return { all, get: (name) => (all.has(name) ? { value: all.get(name)! } : undefined), set: (name, value) => void all.set(name, value), delete: (name) => void all.delete(name) };
}

async function keyActor(s: Shop) {
  const made = await createApiKey(s.admin, { name: "Website", mode: "live" });
  return apiKeyActor((await resolveApiKey(made.key))!);
}

const recordOf = async (s: Shop, ref: string) => (await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.sourceRef, ref))))[0];
const loginOf = async (userId: string) => (await systemDb().select().from(users).where(eq(users.id, userId)))[0];

/** A student the website sent, and the session its "Go to my classes" link opens for them. */
async function arrive(s: Shop, name: string, over: { email?: string; mobile?: string | null } = {}) {
  const ref = uniq("wp");
  const mobile = over.mobile === undefined ? freshPhone() : over.mobile;
  await sendStudent(s.admin, ref, { name, email: over.email ?? `${ref}@example.test`, mobile, guardianName: "Meena Shah", guardianMobile: "9820022002" });
  const student = await recordOf(s, ref);
  const link = await signInLinkForRef(await keyActor(s), ref);
  const device = jar();
  const opened = await redeemSignInLink(link.url.split("/enter/")[1], { jar: device, client });
  const session = await sessionFromCookies(device);
  const actor = session ? await loadActor(student.userId, s.uni.id, { session }) : null;
  return { ref, mobile, student, opened, actor: actor as Actor };
}

async function confirmMobile(actor: Actor, phone: string) {
  const d = inlineDefer();
  await startPhoneChange(actor, actor.userId, { phone, defer: d.defer });
  await d.flush();
  return verifyPhoneChange(actor, actor.userId, { code: codeIn(phone) });
}

describe("the first visit", () => {
  it("is due for a student who came from the website, and shows their first class", async () => {
    const s = await setupCourse({ name: "Sahyog Coaching Classes" });
    const a = await arrive(s, "Riya Shah");
    expect(a.opened).toMatchObject({ status: "signed_in" });
    expect(a.actor.limitedSession).toBe("website");
    expect(await firstVisitState(a.actor)).toMatchObject({ due: true, student: { id: a.student.id, welcomedAt: null, websiteSignIn: true } });

    // No seat yet and nothing paid: no class to show.
    expect(await welcomeFor(a.actor)).toMatchObject({ firstName: "Riya", institute: "Sahyog Coaching Classes", studentNo: a.student.studentNo, contactPhone: a.mobile, guardianName: "Meena Shah", guardianPhone: "+919820022002", firstClass: null, waitingForSeat: false });
    // Paid for a course nobody has matched: the institute is choosing the batch.
    await sendOrder(s.admin, uniq("WC"), { studentRef: a.ref, courseId: uniq("prod"), courseName: "JEE Main 2027 (Morning)", amountPaise: 1_800_000, paidAt: new Date() });
    expect(await welcomeFor(a.actor)).toMatchObject({ firstClass: null, waitingForSeat: true });
    // With a seat, the first class is named before any form.
    await addStudentToBatch(s.admin, { batchId: s.batch.id, email: a.student.contactEmail! });
    const withSeat = await welcomeFor(a.actor);
    expect(withSeat?.firstClass).toEqual({ when: expect.stringMatching(/, 9 am$/), what: "Data Analytics with Faculty Farah" });
  });

  it("confirms the mobile with a code, records the consent, and then they can sign in directly", async () => {
    const s = await setupCourse({ name: "First Visit One" });
    const a = await arrive(s, "Arjun Mehta");
    // Until the number is confirmed the visit can't be finished: they couldn't come back without the website.
    await expect(completeFirstVisit(a.actor)).rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("Confirm your mobile") });
    expect((await loginOf(a.student.userId)).phone).toBeNull();

    expect(await confirmMobile(a.actor, a.mobile!)).toEqual({ phone: a.mobile });
    expect((await loginOf(a.student.userId)).phone).toBe(a.mobile);
    // The website's session sees the login's number masked (release security review, finding 4); it is tied to this institute.
    expect((await getProfile(a.actor, a.student.userId)).phone).toBe(maskPhone(a.mobile!));
    expect(await loginOf(a.student.userId)).toMatchObject({ phoneBoundUniversityId: s.uni.id, phoneBoundBy: "website" });

    await recordFirstVisitConsents(a.actor, { ip: client.ip });
    await recordFirstVisitConsents(a.actor, { ip: client.ip });
    const consents = await systemDb().select().from(dpdpConsents).where(eq(dpdpConsents.userId, a.student.userId));
    // The institute's two records, and none on Zinny's own books.
    expect(consents.map((c) => [c.purpose, c.universityId, c.source]).sort()).toEqual([["account", s.uni.id, "website_first_visit"], ["service", s.uni.id, "website_first_visit"]]);
    expect((await myConsents(a.actor)).map((c) => c.purpose).sort()).toEqual(["account", "service"]);

    await completeFirstVisit(a.actor);
    const after = await recordOf(s, a.ref);
    expect(after.welcomedAt).toBeInstanceOf(Date);
    expect(await firstVisitState(a.actor)).toMatchObject({ due: false });
    expect(await welcomeFor(a.actor)).toBeNull();
    const log = await systemDb().select().from(auditLog).where(and(eq(auditLog.entityId, a.student.id), eq(auditLog.action, "student.first_visit")));
    expect(log).toHaveLength(1);
    // Doing it again changes nothing.
    await completeFirstVisit(a.actor);
    expect((await recordOf(s, a.ref)).welcomedAt).toEqual(after.welcomedAt);

    // The session the link opened is still limited: once a number is there, it can't be changed from it.
    await expect(startPhoneChange(a.actor, a.student.userId, { phone: freshPhone(), defer: () => {} })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("lets a student type another number, and one who was sent with no number at all", async () => {
    const s = await setupCourse({ name: "First Visit Two" });
    const a = await arrive(s, "No Number", { mobile: null });
    expect((await welcomeFor(a.actor))?.contactPhone).toBeNull();
    const typed = freshPhone();
    expect(await confirmMobile(a.actor, typed)).toEqual({ phone: typed });
    // The institute's own copy stays what its website sent.
    expect((await recordOf(s, a.ref)).contactPhone).toBeNull();
  });

  it("asks a student under 18 for their guardian, through privacy's own flow, only while the visit is due", async () => {
    const s = await setupCourse({ name: "First Visit Three" });
    const a = await arrive(s, "Young Yash");
    await confirmMobile(a.actor, a.mobile!);
    const sent = await startGuardianConsent(a.actor, { birthDate: null, guardianName: "Meena Shah", guardianEmail: "meena@example.test", guardianPhone: null }, { ip: client.ip, linkBase: "http://localhost" });
    expect(sent.sentTo).toContain("@example.test");
    // The website's session is told the guardian by first name only (release security review, finding 4).
    expect(await myMinorState(a.actor)).toMatchObject({ minor: true, verified: false, guardianName: "Meena" });
    await recordFirstVisitConsents(a.actor, { ip: client.ip });
    await completeFirstVisit(a.actor);
    // Afterwards a website session can't state anything about the person's age, as before.
    await expect(startGuardianConsent(a.actor, { birthDate: null, guardianName: "Someone Else", guardianEmail: "x@example.test", guardianPhone: null }, { ip: client.ip, linkBase: "http://localhost" })).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("a login somebody already had", () => {
  it("is never opened or changed by the website's link; its owner signs in and does the visit themselves", async () => {
    const s = await setupCourse({ name: "First Visit Four" });
    const existing = await makeUser("Private Person");
    const ownPhone = freshPhone();
    await systemDb().update(users).set({ phone: ownPhone, passwordHash: await hashPassword("their-own-password") }).where(eq(users.id, existing.id));
    const a = await arrive(s, "Somebody Else", { email: existing.email });
    expect(a.opened).toMatchObject({ status: "sign_in_first" });
    expect(a.actor).toBeNull();
    expect((await recordOf(s, a.ref)).websiteSignIn).toBe(false);

    // They sign in to Zinny their own way and land on the first visit: nothing to confirm, one thing to accept.
    const own = await loadActor(existing.id, s.uni.id, { session: null });
    expect(await firstVisitState(own)).toMatchObject({ due: true });
    await recordFirstVisitConsents(own, { ip: client.ip });
    await completeFirstVisit(own);
    expect(await recordOf(s, a.ref)).toMatchObject({ websiteSignIn: true });
    expect((await loginOf(existing.id)).phone).toBe(ownPhone);

    // From now on the website's button takes them straight in.
    const link = await signInLinkForRef(await keyActor(s), a.ref);
    await expect(redeemSignInLink(link.url.split("/enter/")[1], { jar: jar(), client })).resolves.toMatchObject({ status: "signed_in", userId: existing.id });
  });

  it("can't be given a mobile number from a website session, whatever the record says", async () => {
    const s = await setupCourse({ name: "First Visit Five" });
    // A login with a password of its own, whose record does allow the link (its owner did the first visit).
    const a = await arrive(s, "Has Password");
    await systemDb().update(users).set({ passwordHash: await hashPassword("their-own-password") }).where(eq(users.id, a.student.userId));
    await expect(startPhoneChange(a.actor, a.student.userId, { phone: freshPhone(), defer: () => {} })).rejects.toMatchObject({ code: "forbidden", message: expect.stringMatching(/signed in from your institute/) });

    // A login with nothing on it, but whose record the website was never allowed to open.
    const b = await arrive(s, "Not Vouched");
    await systemDb().update(students).set({ websiteSignIn: false }).where(eq(students.id, b.student.id));
    await expect(startPhoneChange(b.actor, b.student.userId, { phone: freshPhone(), defer: () => {} })).rejects.toMatchObject({ code: "forbidden" });

    // A code that was sent while it was allowed is no use once it isn't.
    const c = await arrive(s, "Changed Midway");
    const d = inlineDefer();
    await startPhoneChange(c.actor, c.student.userId, { phone: c.mobile!, defer: d.defer });
    await d.flush();
    await systemDb().update(users).set({ passwordHash: await hashPassword("set-in-between") }).where(eq(users.id, c.student.userId));
    await expect(verifyPhoneChange(c.actor, c.student.userId, { code: codeIn(c.mobile!) })).rejects.toMatchObject({ code: "forbidden" });
    expect((await loginOf(c.student.userId)).phone).toBeNull();
  });
});

describe("a login whose owner has set a password before the first visit", () => {
  it("can't have its age stated from a website session, and a limited session never opens it to the website", async () => {
    const s = await setupCourse({ name: "First Visit Seven" });
    const a = await arrive(s, "Set A Password");
    await systemDb().update(users).set({ passwordHash: await hashPassword("their-own-password") }).where(eq(users.id, a.student.userId));
    expect(await firstVisitState(a.actor)).toMatchObject({ due: true, hasPassword: true });
    await expect(startGuardianConsent(a.actor, { birthDate: null, guardianName: "Not Their Guardian", guardianEmail: "x@example.test", guardianPhone: null }, { ip: client.ip, linkBase: "http://localhost" })).rejects.toMatchObject({ code: "forbidden" });
    expect(await myMinorState(a.actor)).toEqual({ minor: false });

    // An account that existed, opened with a code to its mobile: the visit can be done, but the website's link stays closed.
    const existing = await makeUser("Phone Code Person");
    await systemDb().update(users).set({ phone: freshPhone() }).where(eq(users.id, existing.id));
    const b = await arrive(s, "Phone Code Person", { email: existing.email });
    expect(b.opened).toMatchObject({ status: "sign_in_first" });
    const byCode = await loadActor(existing.id, s.uni.id, { session: { userId: existing.id, impersonatorUserId: null, scopeUniversityId: s.uni.id, limitedBy: "phone" } });
    expect(byCode.limitedSession).toBe("phone");
    await completeFirstVisit(byCode);
    expect(await recordOf(s, b.ref)).toMatchObject({ websiteSignIn: false, welcomedAt: expect.any(Date) });
  });
});

describe("who has a first visit", () => {
  it("only a student with a website ID, and never someone looking as them", async () => {
    const s = await setupCourse({ name: "First Visit Six" });
    // A student the institute added itself has none to do.
    const plain = await s.student("Plain Student");
    expect(await firstVisitState(plain)).toBeNull();
    expect(await welcomeFor(plain)).toBeNull();
    expect(await firstVisitState(s.admin)).toBeNull();

    const a = await arrive(s, "Looked At");
    // A Super Admin signed in as the student, or viewing as them, is never asked, and can't do it for them.
    const asThem: Actor = { ...a.actor, impersonatedBy: { userId: "00000000-0000-4000-8000-000000000000", name: "Super Admin" } as Actor["impersonatedBy"] };
    expect(await firstVisitState(asThem)).toMatchObject({ due: false });
    await expect(completeFirstVisit(asThem)).rejects.toMatchObject({ code: "forbidden" });
    const viewing: Actor = { ...a.actor, viewedBy: { userId: "00000000-0000-4000-8000-000000000000", name: "Asha Admin" } as Actor["viewedBy"] };
    expect(await firstVisitState(viewing)).toMatchObject({ due: false });
    await expect(completeFirstVisit(viewing)).rejects.toMatchObject({ code: "forbidden" });
    // A student with a record but no website ID has no first visit, so nothing to complete and nothing to open.
    await addPerson(s.admin, { name: "Added By Staff", email: `${uniq("staff")}@example.test`, role: "student" }).then(async (userId) => {
      const own = await loadActor(userId, s.uni.id, { session: null });
      expect(await firstVisitState(own)).toMatchObject({ due: false });
      await expect(completeFirstVisit(own)).rejects.toMatchObject({ code: "not_found" });
      expect((await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.userId, userId))))[0]).toMatchObject({ websiteSignIn: false, welcomedAt: null });
    });
    // A student who has left has nothing to do here.
    await systemDb().update(students).set({ status: "left" }).where(eq(students.id, a.student.id));
    expect(await firstVisitState(a.actor)).toMatchObject({ due: false });
    await expect(completeFirstVisit(a.actor)).rejects.toMatchObject({ code: "not_found" });
    // Nobody finishes someone else's visit: it is always the actor's own record.
    await expect(completeFirstVisit(plain)).rejects.toMatchObject({ code: "not_found" });
  });
});
