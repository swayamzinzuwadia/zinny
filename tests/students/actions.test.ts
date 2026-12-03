/**
 * What staff can do with a student (v2 first release, step 3, part 3). Each action is allowed
 * to an admin anywhere and to a HOD for students of their own department, refused to
 * everyone else, and leaves an audit row.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, desc, eq, isNull } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, enrolments, roleAssignments, sessions, signInLinks, students, users } from "@/db/schema";
import type { MailMessage } from "@/contracts/mail";
import type { ZinnyModule } from "@/contracts/module";
import { loadActor } from "@/server/actor";
import { createSignInLinkTx, emailedSignInLink, redeemSignInLink } from "@/server/auth/sign-in-links";
import { createSession, resolveSession, sessionCookieName, type CookieJar } from "@/server/auth/session";
import { can } from "@/server/authz/engine";
import {
  bringStudentBack,
  ensureStudentRecordTx,
  ensureStudentRoleTx,
  getStudentPage,
  hasLeftInstitute,
  listStudentRows,
  markStudentLeft,
  sendStudentSignInLink,
  signOutStudent,
  studentJourney,
  systemActorFor,
  updateStudent,
  withTenant,
  type Actor,
} from "@/server/core";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { setTestModules } from "@/server/registry";
import { createBatch, seatsTaken } from "@/server/services/batches";
import { createCourse } from "@/server/services/courses";
import { addStudentToBatch, batchMoveChoices, moveStudentToBatch, removeFromBatch } from "@/server/services/enrolment";
import { eraseStudentRecordTx, getStudentNoPrefix, setStudentNoPrefix } from "@/server/services/student-records";
import { revokeRole } from "@/server/services/users";
import { eventsOfType } from "../helpers/events";
import { buyRecordings, grant, makeDepartment, person, setupCourse, slots } from "../fixtures";

afterAll(() => closeDb());

const mail: MailMessage[] = [];
const capture: ZinnyModule = { id: "notifications-delivery", mailTransport: { name: "test-mail", send: async (m) => (mail.push(m), {}) } };
const client = { ip: "203.0.113.9", userAgent: "vitest" };

function jar(): CookieJar & { all: Map<string, string> } {
  const all = new Map<string, string>();
  return { all, get: (name) => (all.has(name) ? { value: all.get(name)! } : undefined), set: (name, value) => void all.set(name, value), delete: (name) => void all.delete(name) };
}

type Shop = Awaited<ReturnType<typeof setupCourse>>;
let s: Shop;
let outsider: Actor; // a HOD of another department
let faculty: Actor; // teaches the student's batch: sees them, manages nothing
let n = 0;
const uniq = (p: string) => `${p}-${Date.now().toString(36)}-${++n}`;

async function student(name: string, opts: { seat?: boolean } = {}) {
  const p = await person(name, "student", { universityId: s.uni.id });
  const { student: record } = await withTenant(s.admin, (tx) => ensureStudentRecordTx(tx, s.admin, p.user.id, { source: "staff" }));
  // The fixture puts a test student in every department; these belong to Computer Science only.
  await systemDb().execute(`delete from student_departments where user_id = '${p.user.id}' and department_id <> '${s.dept.id}'`);
  const seat = opts.seat === false ? null : await addStudentToBatch(s.admin, { batchId: s.batch.id, email: p.user.email });
  return { userId: p.user.id, email: p.user.email, record, enrolmentId: seat?.enrolmentId ?? "", actor: p.actor };
}

const audited = async (action: string, entityId: string) =>
  (await systemDb().select().from(auditLog).where(and(eq(auditLog.action, action), eq(auditLog.entityId, entityId))).orderBy(desc(auditLog.at)))[0];

/** The four who may not: another department's HOD, the batch's teacher, the student themself, another institute's admin. */
async function refusedFor(run: (actor: Actor) => Promise<unknown>, who: { actor: () => Promise<Actor> }) {
  const elsewhere = await setupCourse({ name: uniq("Elsewhere") });
  for (const [label, actor] of [["other HOD", outsider], ["teacher", faculty], ["the student", await who.actor()], ["other institute", elsewhere.admin]] as const) {
    const err = await run(actor).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err instanceof ForbiddenError || err instanceof NotFoundError, `${label} got ${err === null ? "through" : (err as Error).name}`).toBe(true);
  }
}

beforeAll(async () => {
  // Only the capturing mail transport: no module handlers are needed here.
  setTestModules([capture], { only: true });
  s = await setupCourse({ name: "Actions Institute", seatLimit: 20 });
  const other = await makeDepartment(s.uni.id, "MKT", "Marketing");
  outsider = await (await person("Hod Other", "hod", { universityId: s.uni.id, departmentId: other.id })).actor();
  faculty = await loadActor(s.facultyUserId, s.uni.id);
});

beforeEach(() => {
  mail.length = 0;
});

describe("edit details", () => {
  it("changes the institute's copy and never the login", async () => {
    const a = await student("Edit Me");
    const after = await updateStudent(s.admin, a.record.id, { displayName: "Edited Name", contactEmail: "new@example.test", guardianName: "Meena", city: "Surat" });
    expect(after).toMatchObject({ displayName: "Edited Name", contactEmail: "new@example.test", guardianName: "Meena", city: "Surat" });
    const [login] = await systemDb().select().from(users).where(eq(users.id, a.userId));
    expect(login).toMatchObject({ name: "Edit Me", email: a.email });
    expect((await audited("student.update", a.record.id)).data).toMatchObject({ changed: expect.arrayContaining(["displayName", "city"]) });
    expect((await eventsOfType("student.updated", s.uni.id))[0].payload).toMatchObject({ studentId: a.record.id });
    // The student's own HOD may too.
    await expect(updateStudent(s.hod, a.record.id, { school: "St Xavier's" })).resolves.toMatchObject({ school: "St Xavier's" });
  });

  it("is refused to anyone else", async () => {
    const a = await student("Edit Denied");
    await refusedFor((actor) => updateStudent(actor, a.record.id, { city: "Nowhere" }), a);
    expect((await systemDb().select().from(students).where(eq(students.id, a.record.id)))[0].city).toBeNull();
  });
});

describe("send a sign-in link", () => {
  it("emails the login's own address a link that signs the student in to this institute only", async () => {
    const a = await student("Link Me");
    // Staff changing the institute's copy of the email must not change where the link goes.
    await updateStudent(s.admin, a.record.id, { contactEmail: "somebody.else@example.test" });
    const sent = await sendStudentSignInLink(s.admin, a.record.id);
    // The address someone signs in with is theirs: staff are shown enough to recognise it.
    expect(sent.sentTo).toMatch(/^.{1,2}•••@/);
    expect(sent.sentTo.endsWith(a.email.slice(a.email.lastIndexOf("@")))).toBe(true);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ to: a.email, kind: "security.sign_in_link", universityId: s.uni.id });
    const token = /\/enter\/([A-Za-z0-9_-]{43})/.exec(mail[0].text)?.[1];
    expect(token).toBeTruthy();
    // Nothing staff can read holds the link: not the answer, not the audit trail.
    const row = await audited("student.sign_in_link_sent", a.record.id);
    expect(row.actorUserId).toBe(s.admin.userId);
    expect(JSON.stringify([sent, row.data])).not.toContain(token!);
    const [link] = await systemDb().select().from(signInLinks).where(eq(signInLinks.studentId, a.record.id));
    expect(link.emailed).toBe(true);
    // It lasts a day, not a minute.
    expect(link.expiresAt.getTime() - link.createdAt.getTime()).toBe(24 * 60 * 60 * 1000);

    // The mailbox is the proof: it opens a session even though the website never vouched for this login, limited to the institute.
    expect((await systemDb().select().from(students).where(eq(students.id, a.record.id)))[0].websiteSignIn).toBe(false);
    const device = jar();
    expect(await redeemSignInLink(token!, { jar: device, client })).toMatchObject({ status: "signed_in", userId: a.userId, universityId: s.uni.id });
    const session = await resolveSession(device.all.get(sessionCookieName())!);
    expect(session).toMatchObject({ userId: a.userId, scopeUniversityId: s.uni.id });
    // Once only.
    expect(await redeemSignInLink(token!, { jar: jar(), client })).toEqual({ status: "used", emailed: true });
    // Not one a second: another is refused for a minute. Then the student's HOD may send one too, and it ends the one before it.
    await expect(sendStudentSignInLink(s.hod, a.record.id)).resolves.toBeTruthy();
    await expect(sendStudentSignInLink(s.admin, a.record.id)).rejects.toMatchObject({ code: "too_soon" });
    await systemDb().execute(`update sign_in_links set created_at = created_at - interval '2 minutes' where student_id = '${a.record.id}'`);
    mail.length = 0;
    await sendStudentSignInLink(s.admin, a.record.id);
    const live = await systemDb().select().from(signInLinks).where(and(eq(signInLinks.studentId, a.record.id), isNull(signInLinks.usedAt)));
    expect(live).toHaveLength(1);
    expect(mail).toHaveLength(1);
    // A website's key can never make a link for the mailbox.
    const key = { ...systemActorFor(s.uni.id), apiKey: { id: "k", name: "Website" } };
    await expect(withTenant(key, (tx) => createSignInLinkTx(tx, key, a.record.id, { emailed: true }))).rejects.toBeInstanceOf(ForbiddenError);
    // Looked at without being opened: a mail program's fetch uses nothing up.
    const fresh = /\/enter\/([A-Za-z0-9_-]{43})/.exec(mail[0].text)![1];
    expect(await emailedSignInLink(fresh)).toEqual({ institute: "Actions Institute", state: "ready" });
    expect(await emailedSignInLink(token!)).toEqual({ institute: "Actions Institute", state: "used" });
    expect(await emailedSignInLink("x".repeat(43))).toBeNull();
    expect((await getStudentPage(s.admin, a.record.id)).happened.map((h) => h.text)).toContain("Admin Asha sent Link a sign-in link.");
  });

  it("is refused to anyone else, to a limited session, and for a student who has left", async () => {
    const a = await student("Link Denied");
    await refusedFor((actor) => sendStudentSignInLink(actor, a.record.id), a);
    await expect(sendStudentSignInLink({ ...s.admin, limitedSession: "phone" }, a.record.id)).rejects.toBeInstanceOf(ForbiddenError);
    await markStudentLeft(s.admin, a.record.id);
    await expect(sendStudentSignInLink(s.admin, a.record.id)).rejects.toBeInstanceOf(ConflictError);
    expect(mail).toHaveLength(0);
    expect(await systemDb().select().from(signInLinks).where(eq(signInLinks.studentId, a.record.id))).toHaveLength(0);
  });
});

describe("sign out everywhere", () => {
  it("ends the student's sessions", async () => {
    const a = await student("Sign Out");
    await createSession(a.userId, "password", client);
    await createSession(a.userId, "phone", client, new Date(), { scopeUniversityId: s.uni.id });
    expect(await signOutStudent(s.hod, a.record.id)).toEqual({ everywhere: true });
    expect(await systemDb().select().from(sessions).where(eq(sessions.userId, a.userId))).toHaveLength(0);
    expect((await audited("student.sign_out", a.record.id)).actorUserId).toBe(s.hod.userId);
    expect((await getStudentPage(s.admin, a.record.id)).happened[0].text).toBe("Hod Hema signed Sign out everywhere.");
  });

  it("ends only this institute's sessions for someone who is more than a student here", async () => {
    // A HOD could add anyone's email as a student of their department. That must not let them sign an admin, or another institute's person, out of Zinny.
    for (const more of ["admin here", "student elsewhere"] as const) {
      const a = await student(`More ${more}`);
      if (more === "admin here") await grant(a.userId, "institute_admin", { universityId: s.uni.id });
      else await grant(a.userId, "student", { universityId: (await setupCourse({ name: uniq("Other Institute") })).uni.id });
      await createSession(a.userId, "password", client);
      await createSession(a.userId, "phone", client, new Date(), { scopeUniversityId: s.uni.id });
      expect(await signOutStudent(s.hod, a.record.id), more).toEqual({ everywhere: false });
      const left = await systemDb().select().from(sessions).where(eq(sessions.userId, a.userId));
      expect(left, more).toHaveLength(1);
      expect((await resolveSession((await createSession(a.userId, "password", client)).token))?.scopeUniversityId, more).toBeUndefined();
    }
  });

  it("is refused to anyone else and to a limited session", async () => {
    const a = await student("Sign Out Denied");
    await createSession(a.userId, "password", client);
    await refusedFor((actor) => signOutStudent(actor, a.record.id), a);
    await expect(signOutStudent({ ...s.admin, limitedSession: "phone" }, a.record.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await systemDb().select().from(sessions).where(eq(sessions.userId, a.userId))).toHaveLength(1);
  });
});

describe("move batch", () => {
  const second = (name: string, days: number[], from: string, to: string, seatLimit = 10) =>
    createBatch(s.hod, { courseId: s.course.id, name, startDate: "2030-11-04", endDate: "2031-01-31", seatLimit, slots: slots(days, from, to), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });

  it("moves a student to another batch of the same course in one action", async () => {
    const a = await student("Move Me");
    const evening = await second(uniq("Evening"), [1, 2, 3, 4, 5], "18:00", "20:00");
    expect((await batchMoveChoices(s.admin, a.userId)).find((c) => c.enrolmentId === a.enrolmentId)?.batches.map((b) => b.id)).toContain(evening.id);
    const moved = await moveStudentToBatch(s.hod, { enrolmentId: a.enrolmentId, toBatchId: evening.id });
    expect(moved).toMatchObject({ from: "Weekday morning", to: evening.name });
    const [e] = await systemDb().select().from(enrolments).where(eq(enrolments.id, a.enrolmentId));
    expect(e).toMatchObject({ batchId: evening.id, status: "active" });
    expect((await audited("enrolment.move", a.enrolmentId)).data).toMatchObject({ fromBatchId: s.batch.id, toBatchId: evening.id, userId: a.userId });
    expect((await eventsOfType("enrolment.switched", s.uni.id))[0].payload).toMatchObject({ enrolmentId: a.enrolmentId, fromBatchId: s.batch.id, toBatchId: evening.id });
    expect((await getStudentPage(s.admin, a.record.id)).happened[0].text).toBe(`Hod Hema moved Move from Data Analytics, Weekday morning to Data Analytics, ${evening.name}.`);
  });

  it("refuses a full batch, a clash, another course's batch and a move to where they already are, each with the reason", async () => {
    const a = await student("Move Refused");
    const full = await second(uniq("Tiny"), [6], "09:00", "11:00", 1);
    const taker = await student("Seat Taker", { seat: false });
    await addStudentToBatch(s.admin, { batchId: full.id, email: taker.email });
    await expect(moveStudentToBatch(s.admin, { enrolmentId: a.enrolmentId, toBatchId: full.id })).rejects.toMatchObject({ code: "batch_full", message: expect.stringContaining("is full") });

    // A second course on Saturday mornings; moving the first course onto Saturday mornings would clash with it.
    const other = await createCourse(s.hod, { departmentId: s.dept.id, title: "Python Basics", pricePaise: 0 });
    const sat = await createBatch(s.hod, { courseId: other.id, name: "Saturday", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 10, slots: slots([6], "09:00", "11:00"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });
    await addStudentToBatch(s.admin, { batchId: sat.id, email: a.email });
    const satMorning = await second(uniq("Sat morning"), [6], "10:00", "12:00");
    const clash = await moveStudentToBatch(s.admin, { enrolmentId: a.enrolmentId, toBatchId: satMorning.id }).then(
      () => null,
      (e: unknown) => e as ConflictError,
    );
    expect(clash).toBeInstanceOf(ConflictError);
    expect(clash).toMatchObject({ code: "clash", message: expect.stringContaining("Python Basics") });

    await expect(moveStudentToBatch(s.admin, { enrolmentId: a.enrolmentId, toBatchId: sat.id })).rejects.toBeInstanceOf(ValidationError);
    await expect(moveStudentToBatch(s.admin, { enrolmentId: a.enrolmentId, toBatchId: s.batch.id })).rejects.toBeInstanceOf(ConflictError);
    expect((await systemDb().select().from(enrolments).where(eq(enrolments.id, a.enrolmentId)))[0].batchId).toBe(s.batch.id);
  });

  it("is refused to anyone else", async () => {
    const a = await student("Move Denied");
    const evening = await second(uniq("Evening"), [1, 2, 3, 4, 5], "18:00", "20:00");
    await refusedFor((actor) => moveStudentToBatch(actor, { enrolmentId: a.enrolmentId, toBatchId: evening.id }), a);
    expect((await systemDb().select().from(enrolments).where(eq(enrolments.id, a.enrolmentId)))[0].batchId).toBe(s.batch.id);
    expect(await batchMoveChoices(outsider, a.userId)).toEqual([]);
  });
});

describe("remove from a batch", () => {
  it("frees the seat and ends the enrolment with the reason; the records stay", async () => {
    const a = await student("Remove Me");
    const before = await withTenant(s.admin, (tx) => seatsTaken(tx, s.batch.id));
    await removeFromBatch(s.hod, { enrolmentId: a.enrolmentId, reason: "Moved to another city" });
    const [e] = await systemDb().select().from(enrolments).where(eq(enrolments.id, a.enrolmentId));
    // "cancelled", with the day they were enrolled kept and no decision date: not "ended", which is a course a graduate finished with.
    expect(e).toMatchObject({ status: "cancelled", decisionNote: "Moved to another city", batchId: s.batch.id, decidedAt: null });
    expect(e.enrolledAt).toBeInstanceOf(Date);
    expect(await withTenant(s.admin, (tx) => seatsTaken(tx, s.batch.id))).toBe(before - 1);
    expect((await audited("enrolment.remove", a.enrolmentId)).data).toMatchObject({ batchId: s.batch.id, userId: a.userId, reason: "Moved to another city" });
    expect((await eventsOfType("enrolment.ended", s.uni.id))[0].payload).toMatchObject({ enrolmentId: a.enrolmentId, userId: a.userId, reason: "cancelled" });
    const page = await getStudentPage(s.admin, a.record.id);
    expect(page.happened[0].text).toBe("Hod Hema removed Remove from Data Analytics, Weekday morning: Moved to another city.");
    expect(page.seats).toEqual([expect.objectContaining({ status: "cancelled", note: "Moved to another city" })]);
    expect(studentJourney(page, { date: "2026-12-03", time: "12:00", certificateOn: null }).find((x) => x.key === "placed")?.state).toBe("done");
    // They are still a student of the institute, and can be given a seat again.
    expect((await systemDb().select().from(students).where(eq(students.id, a.record.id)))[0].status).toBe("active");
    await expect(addStudentToBatch(s.admin, { batchId: s.batch.id, email: a.email })).resolves.toMatchObject({ status: "enrolled" });
  });

  it("leaves a buyer's recordings alone", async () => {
    const a = await student("Recordings Buyer", { seat: false });
    const bought = await buyRecordings(await a.actor(), s.batch.id);
    await systemDb().execute(`update enrolments set status = 'active', enrolled_at = now() where id = '${bought.enrolmentId}'`);
    await expect(removeFromBatch(s.admin, { enrolmentId: bought.enrolmentId, reason: "Not a batch" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("needs a reason, an active seat, and the right person", async () => {
    const a = await student("Remove Denied");
    await expect(removeFromBatch(s.admin, { enrolmentId: a.enrolmentId, reason: "  " })).rejects.toBeInstanceOf(ValidationError);
    await refusedFor((actor) => removeFromBatch(actor, { enrolmentId: a.enrolmentId, reason: "No reason" }), a);
    expect((await systemDb().select().from(enrolments).where(eq(enrolments.id, a.enrolmentId)))[0].status).toBe("active");
    await removeFromBatch(s.admin, { enrolmentId: a.enrolmentId, reason: "Left" });
    await expect(removeFromBatch(s.admin, { enrolmentId: a.enrolmentId, reason: "Again" })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("mark as left and bring back", () => {
  it("closes the institute's portal to the student and keeps every record", async () => {
    const a = await student("Leaving Student");
    await createSession(a.userId, "phone", client, new Date(), { scopeUniversityId: s.uni.id });
    expect(can(await a.actor(), "self.view_learning", { universityId: s.uni.id, ownerUserId: a.userId })).toBe(true);
    expect(await hasLeftInstitute(await a.actor())).toBe(false);

    await markStudentLeft(s.hod, a.record.id);
    expect((await systemDb().select().from(students).where(eq(students.id, a.record.id)))[0].status).toBe("left");
    const gone = await loadActor(a.userId, s.uni.id);
    expect(can(gone, "self.view_learning", { universityId: s.uni.id, ownerUserId: a.userId })).toBe(false);
    // What they see is a plain notice: the portal knows they have left.
    expect(await hasLeftInstitute(gone)).toBe(true);
    // Sessions that count only at this institute are ended.
    expect(await systemDb().select().from(sessions).where(eq(sessions.userId, a.userId))).toHaveLength(0);
    // Every record stays: the seat, the record, the student ID.
    expect((await systemDb().select().from(enrolments).where(eq(enrolments.id, a.enrolmentId)))[0].status).toBe("active");
    const row = (await listStudentRows(s.admin, { search: "Leaving Student" })).rows[0];
    expect(row.record).toMatchObject({ status: "left", studentNo: a.record.studentNo });
    expect((await audited("student.status", a.record.id)).data).toMatchObject({ from: "active", to: "left" });
    expect((await getStudentPage(s.admin, a.record.id)).happened[0].text).toBe("Hod Hema marked Leaving as left.");
    // Doing it twice changes nothing.
    await expect(markStudentLeft(s.admin, a.record.id)).resolves.toMatchObject({ status: "left" });

    await bringStudentBack(s.admin, a.record.id);
    expect((await systemDb().select().from(students).where(eq(students.id, a.record.id)))[0].status).toBe("active");
    const back = await loadActor(a.userId, s.uni.id);
    expect(can(back, "self.view_learning", { universityId: s.uni.id, ownerUserId: a.userId })).toBe(true);
    expect(await hasLeftInstitute(back)).toBe(false);
    expect((await getStudentPage(s.admin, a.record.id)).happened[0].text).toBe("Admin Asha brought Leaving back.");
  });

  it("is refused to anyone else, both ways", async () => {
    const a = await student("Left Denied");
    await refusedFor((actor) => markStudentLeft(actor, a.record.id), a);
    expect((await systemDb().select().from(students).where(eq(students.id, a.record.id)))[0].status).toBe("active");
    await markStudentLeft(s.admin, a.record.id);
    await refusedFor((actor) => bringStudentBack(actor, a.record.id), a);
    expect((await systemDb().select().from(students).where(eq(students.id, a.record.id)))[0].status).toBe("left");
  });

  it("returns the role they had, and never revives a record erased at the person's request", async () => {
    // A marketplace buyer comes back as a buyer, not as a student of the institute.
    const buyer = await person("Buyer Back", "individual_learner", { universityId: s.uni.id });
    const { student: rec } = await withTenant(s.admin, (tx) => ensureStudentRecordTx(tx, s.admin, buyer.user.id, { source: "marketplace" }));
    await markStudentLeft(s.admin, rec.id);
    await bringStudentBack(s.admin, rec.id);
    const roles = await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, buyer.user.id), eq(roleAssignments.universityId, s.uni.id), isNull(roleAssignments.revokedAt)));
    expect(roles.map((r) => r.role)).toEqual(["individual_learner"]);

    // Erased: it reads "left", but "Bring back" is refused, the page says why, and the person is not told "nothing has been deleted".
    const a = await student("To Be Erased");
    await withTenant(s.admin, (tx) => eraseStudentRecordTx(tx, s.admin, a.userId, "Erased user"));
    await expect(bringStudentBack(s.admin, a.record.id)).rejects.toMatchObject({ code: "erased" });
    expect((await getStudentPage(s.admin, a.record.id)).erased).toBe(true);
    expect(await hasLeftInstitute(await loadActor(a.userId, s.uni.id))).toBe(false);
    expect((await systemDb().select().from(students).where(eq(students.id, a.record.id)))[0].status).toBe("left");
  });

  it("is a student again when staff add them again after they left", async () => {
    const a = await student("Added Again");
    await markStudentLeft(s.admin, a.record.id);
    await withTenant(s.admin, (tx) => ensureStudentRoleTx(tx, s.admin, a.userId, { source: "staff" }));
    const [row] = await systemDb().select().from(students).where(eq(students.id, a.record.id));
    expect(row).toMatchObject({ status: "active", studentNo: a.record.studentNo });
    expect(can(await loadActor(a.userId, s.uni.id), "self.view_learning", { universityId: s.uni.id, ownerUserId: a.userId })).toBe(true);
  });

  it("marks a student as left when their student role is removed the old way", async () => {
    const a = await student("Role Removed");
    const [role] = await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, a.userId), eq(roleAssignments.universityId, s.uni.id), eq(roleAssignments.role, "student")));
    await revokeRole(s.admin, role.id);
    expect((await systemDb().select().from(students).where(eq(students.id, a.record.id)))[0].status).toBe("left");
    await bringStudentBack(s.admin, a.record.id);
    expect(can(await loadActor(a.userId, s.uni.id), "self.view_learning", { universityId: s.uni.id, ownerUserId: a.userId })).toBe(true);
  });
});

describe("the student ID format", () => {
  it("is set by people who manage settings, and changes new students only", async () => {
    const shop = await setupCourse({ name: uniq("Prefix Institute") });
    const before = await (async () => {
      const p = await person("Old Student", "student", { universityId: shop.uni.id });
      return (await withTenant(shop.admin, (tx) => ensureStudentRecordTx(tx, shop.admin, p.user.id, { source: "staff" }))).student;
    })();
    await expect(setStudentNoPrefix(shop.hod, "SCC")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getStudentNoPrefix(shop.hod)).rejects.toBeInstanceOf(ForbiddenError);
    await setStudentNoPrefix(shop.admin, "scc");
    expect(await getStudentNoPrefix(shop.admin)).toBe("SCC");
    const p = await person("New Student", "student", { universityId: shop.uni.id });
    const sys = systemActorFor(shop.uni.id);
    const { student: after } = await withTenant(sys, (tx) => ensureStudentRecordTx(tx, sys, p.user.id, { source: "website" }));
    expect(after.studentNo).toMatch(/^SCC\/\d\d\/\d{4}$/);
    expect((await systemDb().select().from(students).where(eq(students.id, before.id)))[0].studentNo).toBe(before.studentNo);
    expect(before.studentNo.startsWith("SCC/")).toBe(false);
  });
});
