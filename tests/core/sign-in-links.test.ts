/**
 * A sign-in limited to one institute (v2 first release, step 1, part 4): a one-time link
 * made for a student by the institute's website, and the limited session it opens.
 */
import { afterAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, roleAssignments, sessions, signInLinks, students, universities, users } from "@/db/schema";
import { loadActor, systemActorFor } from "@/server/actor";
import { apiKeyActor, resolveApiKey } from "@/server/api/auth";
import { returnCookieName } from "@/server/auth/impersonation";
import { createSignInLink, pruneSignInLinks, redeemSignInLink, SIGN_IN_LINK_MS } from "@/server/auth/sign-in-links";
import { createSession, resolveSession, sessionCookieName, sessionFromCookies, WEBSITE_SESSION_MS, type CookieJar, type CookieOptions } from "@/server/auth/session";
import { startGuardianConsent } from "@/modules/privacy/services/children";
import { grantConsent, myConsents, withdrawConsent } from "@/modules/privacy/services/consents";
import { fileRequest } from "@/modules/privacy/services/requests";
import { sha256 } from "@/server/auth/tokens";
import { can } from "@/server/authz/engine";
import { allowWebsiteSignInTx, createApiKey, ensureStudentRecordTx } from "@/server/core";
import { cspModeFor } from "@/server/security/csp";
import { withTenant } from "@/server/tenant";
import { hashPassword } from "@/server/auth/passwords";
import {
  cancelPhoneChange,
  changePassword,
  getProfile,
  mySessions,
  removePhone,
  signOutEverywhere,
  signOutSession,
  startPhoneChange,
  updateName,
  verifyPhoneChange,
} from "@/modules/identity/profile";
import { idnSessions } from "@/modules/identity/schema";
import { expectTenantIsolated } from "../helpers/isolation";
import { grant, makeUniversity, makeUser, person, setupCourse } from "../fixtures";

afterAll(() => closeDb());

const client = { ip: "203.0.113.9", userAgent: "vitest" };

/** A cookie store like the browser's, for one device. */
function jar(): CookieJar & { all: Map<string, string>; setCalls: { name: string; options: CookieOptions }[] } {
  const all = new Map<string, string>();
  const setCalls: { name: string; options: CookieOptions }[] = [];
  return {
    all,
    setCalls,
    get: (name) => (all.has(name) ? { value: all.get(name)! } : undefined),
    set: (name, value, options) => {
      all.set(name, value);
      setCalls.push({ name, options });
    },
    delete: (name) => void all.delete(name),
  };
}

type Shop = Awaited<ReturnType<typeof setupCourse>>;

async function websiteStudent(s: Shop, name: string) {
  const p = await person(name, "student", { universityId: s.uni.id });
  const sys = systemActorFor(s.uni.id);
  const { student } = await withTenant(sys, async (tx) => {
    const made = await ensureStudentRecordTx(tx, sys, p.user.id, { source: "website" });
    // As for a login the website's own call made: its link may sign them in (v2 step 2).
    await allowWebsiteSignInTx(tx, sys, made.student.id);
    return made;
  });
  return { user: p.user, student };
}

/** The actor the website's live key runs as. */
async function keyActor(s: Shop) {
  const made = await createApiKey(s.admin, { name: "Website", mode: "live" });
  return apiKeyActor((await resolveApiKey(made.key))!);
}

describe("tenant isolation", () => {
  it("sign_in_links is isolated", () =>
    expectTenantIsolated(signInLinks, async (uni) => {
      const u = await makeUser("Linked Lila");
      const [st] = await systemDb()
        .insert(students)
        .values({ universityId: uni.id, userId: u.id, studentNo: `TU/26/${Math.floor(Math.random() * 1e9)}`, displayName: "Linked Lila", source: "website" })
        .returning();
      return { universityId: uni.id, studentId: st.id, userId: u.id, tokenHash: sha256(`t-${Math.random()}`), expiresAt: new Date(Date.now() + 60_000) };
    }));
});

describe("making a one-time sign-in link", () => {
  it("is short-lived, tied to one student of one institute, and stored only as a hash", async () => {
    const s = await setupCourse({ name: "Link University" });
    const w = await websiteStudent(s, "Link Leena");
    const now = new Date("2026-12-01T10:00:00Z");
    const link = await createSignInLink(await keyActor(s), w.student.id, { now });
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(link.path).toBe(`/enter/${link.token}`);
    expect(link.url.endsWith(link.path)).toBe(true);
    expect(link.expiresAt.getTime() - now.getTime()).toBe(SIGN_IN_LINK_MS);
    expect(SIGN_IN_LINK_MS).toBe(60_000);

    const [row] = await systemDb().select().from(signInLinks).where(eq(signInLinks.studentId, w.student.id));
    expect(row).toMatchObject({ universityId: s.uni.id, userId: w.user.id, tokenHash: sha256(link.token), usedAt: null });
    expect(JSON.stringify(row)).not.toContain(link.token);
    // The log says a link was made for whom, never the link.
    const logged = await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, s.uni.id), eq(auditLog.action, "student.sign_in_link")));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ entityId: w.student.id });
    expect(JSON.stringify(logged)).not.toContain(link.token);
    expect(JSON.stringify(logged)).not.toContain(sha256(link.token));
  });

  it("only the website connection makes one: a key or the system may, an admin, a HOD and the student may not", async () => {
    const s = await setupCourse({ name: "Link Rights University" });
    const w = await websiteStudent(s, "Rights Rupa");
    await expect(createSignInLink(await keyActor(s), w.student.id)).resolves.toMatchObject({ path: expect.stringMatching(/^\/enter\//) });
    await expect(createSignInLink(systemActorFor(s.uni.id), w.student.id)).resolves.toBeDefined();
    // A person holding the raw link could open it and act as the student, so no person gets one.
    expect(can(s.admin, "connection.manage", { universityId: s.uni.id })).toBe(true);
    await expect(createSignInLink(s.admin, w.student.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(createSignInLink(s.hod, w.student.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(createSignInLink(await loadActor(w.user.id, s.uni.id, { session: null }), w.student.id)).rejects.toMatchObject({ code: "forbidden" });
    // Another institute's key can't make one for this student.
    const other = await setupCourse({ name: "Link Rights Other University" });
    await expect(createSignInLink(await keyActor(other), w.student.id)).rejects.toMatchObject({ code: "not_found" });
  });

  it("refuses a student who has left, and a test key's link never works because nothing was saved", async () => {
    const s = await setupCourse({ name: "Link Left University" });
    const w = await websiteStudent(s, "Left Lokesh");
    const testKey = await createApiKey(s.admin, { name: "Trying", mode: "test" });
    const dry = await createSignInLink(apiKeyActor((await resolveApiKey(testKey.key))!), w.student.id);
    expect(await redeemSignInLink(dry.token, { jar: jar(), client })).toEqual({ status: "invalid" });
    expect(await systemDb().select().from(signInLinks).where(eq(signInLinks.studentId, w.student.id))).toEqual([]);
    expect(await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, s.uni.id), eq(auditLog.action, "student.sign_in_link")))).toEqual([]);
    await expect(createSignInLink(await keyActor(s), "not-an-id")).rejects.toMatchObject({ code: "not_found" });

    await systemDb().update(students).set({ status: "left" }).where(eq(students.id, w.student.id));
    await expect(createSignInLink(await keyActor(s), w.student.id)).rejects.toThrow(/left/);
  });
});

describe("opening the link", () => {
  it("works once: it starts a session limited to that institute and says where the student's home is", async () => {
    const s = await setupCourse({ name: "Open University" });
    const w = await websiteStudent(s, "Open Ojas");
    const link = await createSignInLink(await keyActor(s), w.student.id);
    const device = jar();
    const r = await redeemSignInLink(link.token, { jar: device, client });
    expect(r).toMatchObject({ status: "signed_in", userId: w.user.id, universitySlug: s.uni.slug, home: `/${s.uni.slug}/learn` });

    const token = device.all.get(sessionCookieName())!;
    expect(token).toBeTruthy();
    expect(device.setCalls[0].options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
    const session = await resolveSession(token);
    expect(session).toMatchObject({ userId: w.user.id, scopeUniversityId: s.uni.id, impersonatorUserId: null });
    const [meta] = await systemDb().select().from(idnSessions).where(eq(idnSessions.sessionId, session!.sessionId));
    expect(meta).toMatchObject({ method: "website", scopeUniversityId: s.uni.id, ip: client.ip });
    const [row] = await systemDb().select().from(signInLinks).where(eq(signInLinks.studentId, w.student.id));
    expect(row.usedAt).toBeInstanceOf(Date);
    const logged = await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, s.uni.id), eq(auditLog.action, "session.website_sign_in")));
    expect(logged.map((l) => l.actorUserId)).toEqual([w.user.id]);
  });

  it("a second use is refused, and starts no session", async () => {
    const s = await setupCourse({ name: "Open Twice University" });
    const w = await websiteStudent(s, "Twice Trisha");
    const link = await createSignInLink(await keyActor(s), w.student.id);
    expect((await redeemSignInLink(link.token, { jar: jar(), client })).status).toBe("signed_in");
    const second = jar();
    expect(await redeemSignInLink(link.token, { jar: second, client })).toEqual({ status: "used" });
    expect(second.all.size).toBe(0);
    expect(await systemDb().select().from(sessions).where(eq(sessions.userId, w.user.id))).toHaveLength(1);
    // Two people opening it at the same moment: one gets in.
    const racing = await createSignInLink(await keyActor(s), w.student.id);
    const both = await Promise.all([redeemSignInLink(racing.token, { jar: jar(), client }), redeemSignInLink(racing.token, { jar: jar(), client })]);
    expect(both.map((b) => b.status).sort()).toEqual(["signed_in", "used"]);
  });

  it("an expired link is refused, and so is one that was never made", async () => {
    const s = await setupCourse({ name: "Open Late University" });
    const w = await websiteStudent(s, "Late Lavanya");
    const now = new Date();
    const link = await createSignInLink(await keyActor(s), w.student.id, { now });
    const late = jar();
    expect(await redeemSignInLink(link.token, { jar: late, client, now: new Date(now.getTime() + SIGN_IN_LINK_MS + 1) })).toEqual({ status: "expired" });
    expect(late.all.size).toBe(0);
    // Still good one second before the end.
    expect((await redeemSignInLink(link.token, { jar: jar(), client, now: new Date(now.getTime() + SIGN_IN_LINK_MS - 1000) })).status).toBe("signed_in");
    expect(await redeemSignInLink("x".repeat(43), { jar: jar(), client })).toEqual({ status: "invalid" });
    expect(await redeemSignInLink("", { jar: jar(), client })).toEqual({ status: "invalid" });
    expect(await redeemSignInLink(sha256(link.token), { jar: jar(), client })).toEqual({ status: "invalid" });
  });

  it("is refused once the student has left the institute or lost their role there", async () => {
    const s = await setupCourse({ name: "Open Gone University" });
    const w = await websiteStudent(s, "Gone Gauri");
    const link = await createSignInLink(await keyActor(s), w.student.id);
    await systemDb().update(students).set({ status: "left" }).where(eq(students.id, w.student.id));
    expect(await redeemSignInLink(link.token, { jar: jar(), client })).toEqual({ status: "not_a_student" });
    // The link is spent all the same.
    expect(await redeemSignInLink(link.token, { jar: jar(), client })).toEqual({ status: "used" });

    const r = await websiteStudent(s, "Revoked Ravi");
    const second = await createSignInLink(await keyActor(s), r.student.id);
    await systemDb().update(roleAssignments).set({ revokedAt: new Date() }).where(eq(roleAssignments.userId, r.user.id));
    expect(await redeemSignInLink(second.token, { jar: jar(), client })).toEqual({ status: "not_a_student" });

    const c = await websiteStudent(s, "Closed Chhaya");
    const third = await createSignInLink(await keyActor(s), c.student.id);
    await systemDb().update(universities).set({ status: "suspended" }).where(eq(universities.id, s.uni.id));
    const closed = jar();
    expect(await redeemSignInLink(third.token, { jar: closed, client })).toEqual({ status: "not_a_student" });
    expect(closed.all.size).toBe(0);
  });

  it("never signs another person out: a browser signed in as someone else is left alone, and the link isn't used up", async () => {
    const s = await setupCourse({ name: "Open Replace University" });
    const w = await websiteStudent(s, "Replace Rina");
    const other = await makeUser("Someone Else");
    const device = jar();
    const old = await createSession(other.id, "password", client);
    device.all.set(sessionCookieName(), old.token);
    const link = await createSignInLink(await keyActor(s), w.student.id);
    expect(await redeemSignInLink(link.token, { jar: device, client })).toEqual({ status: "other_session" });
    expect((await resolveSession(old.token))?.userId).toBe(other.id);
    expect(device.all.get(sessionCookieName())).toBe(old.token);
    // A Super Admin signed in as someone keeps both of their sessions too.
    const parked = jar();
    parked.all.set(sessionCookieName(), old.token);
    parked.all.set(returnCookieName(), "a-super-admins-own-session");
    expect(await redeemSignInLink(link.token, { jar: parked, client })).toEqual({ status: "other_session" });
    // Once they've signed out, the same link still works (within its minute).
    expect((await redeemSignInLink(link.token, { jar: jar(), client })).status).toBe("signed_in");
  });

  it("never downgrades the same person's full sign-in, and coming back to a used link just goes home", async () => {
    const s = await setupCourse({ name: "Open Same University" });
    const w = await websiteStudent(s, "Same Sara");

    // The same student already signed in with their password: the link takes them home and leaves that session be.
    const full = jar();
    const mine = await createSession(w.user.id, "password", client);
    full.all.set(sessionCookieName(), mine.token);
    const r = await redeemSignInLink((await createSignInLink(await keyActor(s), w.student.id)).token, { jar: full, client });
    expect(r.status).toBe("signed_in");
    expect(full.all.get(sessionCookieName())).toBe(mine.token);
    expect((await sessionFromCookies(full))?.scopeUniversityId).toBeUndefined();

    // Back or reload on the link, in the browser it signed in: home again, and no second session.
    const device = jar();
    const link = await createSignInLink(await keyActor(s), w.student.id);
    await redeemSignInLink(link.token, { jar: device, client });
    const cookie = device.all.get(sessionCookieName());
    expect(await redeemSignInLink(link.token, { jar: device, client })).toMatchObject({ status: "signed_in", home: `/${s.uni.slug}/learn` });
    expect(device.all.get(sessionCookieName())).toBe(cookie);
    // Anyone else who has the used link gets nothing.
    expect(await redeemSignInLink(link.token, { jar: jar(), client })).toEqual({ status: "used" });
  });

  it("the route that opens links is a handler, so it sets its own headers", () => {
    expect(cspModeFor(`/enter/${"a".repeat(43)}`)).toBe("handler");
    expect(cspModeFor("/enter")).not.toBe("handler");
  });
});

describe("the limited session", () => {
  async function limited() {
    const s = await setupCourse({ name: "Limited University" });
    const other = await makeUniversity("Limited Other University");
    const w = await websiteStudent(s, "Limited Lata");
    // The same person is a student elsewhere and on the Zinny team, and has a password and a mobile number.
    await grant(w.user.id, "student", { universityId: other.id });
    await grant(w.user.id, "super_admin");
    await systemDb().update(users).set({ passwordHash: await hashPassword("Correct-Horse-9!"), phone: "+919820012345" }).where(eq(users.id, w.user.id));
    const device = jar();
    await redeemSignInLink((await createSignInLink(await keyActor(s), w.student.id)).token, { jar: device, client });
    const session = (await sessionFromCookies(device))!;
    return { s, other, w, session, here: await loadActor(w.user.id, s.uni.id, { session }) };
  }

  it("opens only that institute: no roles anywhere else, and no Zinny team role", async () => {
    const { s, other, w, session, here } = await limited();
    expect(session.scopeUniversityId).toBe(s.uni.id);
    expect(here.limitedSession).toBe("website");
    expect(here.assignments.map((a) => [a.role, a.universityId])).toEqual([["student", s.uni.id]]);
    expect(can(here, "self.view_learning", { universityId: s.uni.id, ownerUserId: w.user.id })).toBe(true);

    const elsewhere = await loadActor(w.user.id, other.id, { session });
    expect(elsewhere.assignments).toEqual([]);
    expect(can(elsewhere, "self.view_learning", { universityId: other.id, ownerUserId: w.user.id })).toBe(false);
    expect((await loadActor(w.user.id, null, { session })).assignments).toEqual([]);
    // With their own password they are all of those people again.
    const full = await loadActor(w.user.id, other.id, { session: null });
    expect(full.assignments.map((a) => a.role).sort()).toEqual(["student", "super_admin"]);
    expect(full.limitedSession).toBeUndefined();
  });

  it("can't change how the person signs in, their name, or their other devices", async () => {
    const { w, here } = await limited();
    const refused = { code: "forbidden", message: expect.stringMatching(/signed in from your institute/) };
    await expect(changePassword(here, w.user.id, { current: "Correct-Horse-9!", next: "Another-Horse-10!", confirm: "Another-Horse-10!", keepSessionId: null })).rejects.toMatchObject(refused);
    await expect(startPhoneChange(here, w.user.id, { phone: "+919999900000", defer: () => {} })).rejects.toMatchObject(refused);
    await expect(removePhone(here, w.user.id)).rejects.toMatchObject(refused);
    await expect(signOutEverywhere(here, w.user.id)).rejects.toMatchObject(refused);
    await expect(updateName(here, w.user.id, "A New Name")).rejects.toMatchObject(refused);
    const before = await systemDb().select().from(sessions).where(eq(sessions.userId, w.user.id));
    await expect(signOutSession(here, w.user.id, before[0].id)).rejects.toMatchObject(refused);
    // It doesn't see the person's other devices either.
    await createSession(w.user.id, "password", client);
    expect(await mySessions(here, w.user.id)).toEqual([]);

    const [login] = await systemDb().select().from(users).where(eq(users.id, w.user.id));
    expect(login).toMatchObject({ name: "Limited Lata", phone: "+919820012345" });
    expect(await systemDb().select().from(sessions).where(eq(sessions.userId, w.user.id))).toHaveLength(before.length + 1);
    // Reading their own profile here still works.
    expect((await getProfile(here, w.user.id)).name).toBe("Limited Lata");
  });

  it("carries the student's learning only: none of the staff roles the same person holds there", async () => {
    const s = await setupCourse({ name: "Limited Staff University" });
    const w = await websiteStudent(s, "Both Bina");
    // The same person is also an Institute Admin and teaches a batch here.
    await grant(w.user.id, "institute_admin", { universityId: s.uni.id });
    await grant(w.user.id, "permanent_faculty", { batchId: s.batch.id, universityId: s.uni.id });
    const device = jar();
    await redeemSignInLink((await createSignInLink(await keyActor(s), w.student.id)).token, { jar: device, client });
    const actor = await loadActor(w.user.id, s.uni.id, { session: (await sessionFromCookies(device))! });
    expect(actor.assignments.map((a) => a.role)).toEqual(["student"]);
    expect(can(actor, "connection.manage", { universityId: s.uni.id })).toBe(false);
    expect(can(actor, "user.view", { universityId: s.uni.id })).toBe(false);
    // So whoever holds the website's key can't walk in as an admin and make themselves a new key.
    await expect(createApiKey(actor, { name: "Replacement", mode: "live" })).rejects.toMatchObject({ code: "forbidden" });
    // With their own password they are the admin again.
    expect((await loadActor(w.user.id, s.uni.id, { session: null })).assignments.map((a) => a.role).sort()).toEqual(["institute_admin", "permanent_faculty", "student"]);
  });

  it("ends twelve hours after it started, however much it is used", async () => {
    const s = await setupCourse({ name: "Limited Hours University" });
    const w = await websiteStudent(s, "Hours Hina");
    const start = new Date("2026-12-01T03:00:00Z");
    const made = await createSession(w.user.id, "website", client, start, { scopeUniversityId: s.uni.id });
    expect(WEBSITE_SESSION_MS).toBe(12 * 3_600_000);
    expect(made.cookieExpires.getTime() - start.getTime()).toBe(WEBSITE_SESSION_MS);
    const at = (hours: number) => new Date(start.getTime() + hours * 3_600_000);
    expect(await resolveSession(made.token, at(6))).not.toBeNull();
    expect(await resolveSession(made.token, at(11.9))).not.toBeNull();
    expect(await resolveSession(made.token, at(12.1))).toBeNull();
    // A password session made at the same moment is still good a week on.
    const full = await createSession(w.user.id, "password", client, start);
    expect(await resolveSession(full.token, at(24 * 7))).not.toBeNull();
  });

  it("can't touch Zinny's own records of the person, state their age, or ask for the account to be erased", async () => {
    const { w, here } = await limited();
    const whole = { code: "forbidden", message: expect.stringMatching(/whole Zinny account/) };
    await expect(grantConsent(here, "marketing", { ip: null, zinnyWide: true })).rejects.toMatchObject(whole);
    // A consent given to Zinny itself from a full sign-in is neither shown to the limited session nor withdrawable by it.
    const full = await loadActor(w.user.id, null, { session: null });
    const ours = (await grantConsent(full, "marketing", { ip: null, zinnyWide: true }))!;
    expect((await myConsents(here)).filter((c) => c.fiduciary === "zinny")).toEqual([]);
    await expect(withdrawConsent(here, ours.id)).rejects.toMatchObject({ code: "not_found" });
    // The institute's own consent is theirs to give and take back.
    const mine = (await grantConsent(here, "marketing", { ip: null }))!;
    expect((await withdrawConsent(here, mine.id)).withdrawnAt).toBeInstanceOf(Date);

    const yourself = { code: "forbidden", message: expect.stringMatching(/sign in to Zinny yourself/) };
    await expect(startGuardianConsent(here, { birthDate: "2012-05-01", guardianName: "Someone", guardianEmail: "someone@example.com", guardianPhone: null }, { ip: null, linkBase: "http://localhost" })).rejects.toMatchObject(yourself);
    await expect(fileRequest(here, { kind: "erasure", details: "" })).rejects.toMatchObject(yourself);
    // Asking this institute to correct what it holds is fine.
    await expect(fileRequest(here, { kind: "correction", details: "My school is spelt wrongly on my record." })).resolves.toMatchObject({ kind: "correction" });
  });

  it("old links are cleared by the daily job", async () => {
    const s = await setupCourse({ name: "Limited Prune University" });
    const w = await websiteStudent(s, "Prune Priya");
    await createSignInLink(await keyActor(s), w.student.id, { now: new Date(Date.now() - 25 * 3_600_000) });
    const fresh = await createSignInLink(await keyActor(s), w.student.id);
    expect(await pruneSignInLinks(systemActorFor(s.uni.id))).toBe(1);
    const left = await systemDb().select().from(signInLinks).where(eq(signInLinks.studentId, w.student.id));
    expect(left.map((l) => l.tokenHash)).toEqual([sha256(fresh.token)]);
  });

  it("the same person signed in with their password can do all of it", async () => {
    const { w, s } = await limited();
    const full = await loadActor(w.user.id, s.uni.id, { session: null });
    await expect(updateName(full, w.user.id, "Lata Limited")).resolves.toEqual({ name: "Lata Limited" });
    expect((await mySessions(full, w.user.id)).length).toBeGreaterThan(0);
    await expect(removePhone(full, w.user.id)).resolves.toBeUndefined();
    await expect(signOutEverywhere(full, w.user.id)).resolves.toMatchObject({ sessionsEnded: expect.any(Number) });
  });

  it("a session made by a mobile code is limited in the same way", async () => {
    const s = await setupCourse({ name: "Limited Phone University" });
    const w = await websiteStudent(s, "Phone Pooja");
    const phone = await createSession(w.user.id, "phone", client, new Date(), { scopeUniversityId: s.uni.id });
    const session = (await resolveSession(phone.token))!;
    const actor = await loadActor(w.user.id, s.uni.id, { session });
    expect(actor.limitedSession).toBe("phone");
    const refused = { code: "forbidden", message: expect.stringMatching(/code sent to your mobile/) };
    await expect(signOutEverywhere(actor, w.user.id)).rejects.toMatchObject(refused);
    await expect(removePhone(actor, w.user.id)).rejects.toMatchObject(refused);
    await expect(startPhoneChange(actor, w.user.id, { phone: "+919999900001", defer: () => {} })).rejects.toMatchObject(refused);
    await expect(verifyPhoneChange(actor, w.user.id, { code: "123456" })).rejects.toMatchObject(refused);
    await expect(cancelPhoneChange(actor, w.user.id)).rejects.toMatchObject(refused);
    expect(await mySessions(actor, w.user.id)).toEqual([]);
    // They proved themselves with a code to their own mobile, so their name is still theirs to change.
    await expect(updateName(actor, w.user.id, "Pooja Phone")).resolves.toEqual({ name: "Pooja Phone" });
    // But a session an institute vouched for is not enough to hand out the institute's keys.
    const admin = await person("Phone Admin", "institute_admin", { universityId: s.uni.id });
    const adminPhone = await createSession(admin.user.id, "phone", client, new Date(), { scopeUniversityId: s.uni.id });
    const limitedAdmin = await loadActor(admin.user.id, s.uni.id, { session: (await resolveSession(adminPhone.token))! });
    await expect(createApiKey(limitedAdmin, { name: "Sneaky", mode: "live" })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("a website session that somehow lost its institute opens nothing", async () => {
    const s = await setupCourse({ name: "Limited Unbound University" });
    const w = await websiteStudent(s, "Unbound Uma");
    const made = await createSession(w.user.id, "website", client);
    const session = (await resolveSession(made.token))!;
    expect(session.scopeUniversityId).toBe("00000000-0000-0000-0000-000000000000");
    expect((await loadActor(w.user.id, s.uni.id, { session })).assignments).toEqual([]);
  });
});
