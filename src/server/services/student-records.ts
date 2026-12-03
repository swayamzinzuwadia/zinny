/**
 * The student record (v2 first release, step 1): an institute's own record of each of its
 * students. It holds the student ID, the name and contact details as the institute keeps
 * them, where the student came from, and the website's own ID for them.
 *
 *  - A record is made wherever a person becomes a student (students.ts, users.ts, the
 *    marketplace's buyer role, a website order), by `ensureStudentRecordTx`. One per person
 *    per institute; asking again changes nothing.
 *  - The student ID is given then: prefix, two-digit year, running number ("SCC/26/0042").
 *    The prefix is the institute's (`universities.student_no_prefix`, or its invoice prefix);
 *    the number runs per institute and year in `student_no_counters`, with no gaps.
 *  - The name and contact here are the institute's copy. Nothing in this file writes `users`.
 *  - Reading follows `user.view`: admins see every student, a HOD their department's, faculty
 *    the students of their batches, and a student their own record.
 *  - Changing the details needs `user.admit` for one of the student's departments (admins
 *    everywhere, a HOD in their own department), as the Students page's other edits do.
 */
import { and, asc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { systemDb, type Tx } from "@/db/client";
import { auditLog, batches, courses, enrolments, orders, roleAssignments, studentDepartments, studentNoCounters, students, universities, users, type StudentSource, type StudentStatus } from "@/db/schema";
import type { StudentRecord } from "@/contracts/core";
import { assertCan, reach, type Actor } from "../authz/engine";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { emit } from "../events";
import { todayIn } from "../lib/dates";
import { audit, withTenant } from "../tenant";

export const STUDENT_SOURCES = ["website", "staff", "import", "joining_code", "marketplace"] as const satisfies readonly StudentSource[];
export const STUDENT_STATUSES = ["active", "left", "alumni"] as const satisfies readonly StudentStatus[];

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PREFIX_RE = /^[A-Z0-9]{1,6}$/;

function uni(actor: Actor) {
  if (!actor.universityId) throw new ForbiddenError("No institute selected.");
  return actor.universityId;
}

/* ─────────────────────────── The student ID ─────────────────────────── */

/** "SCC/26/0042": the running number has four digits, and more once it passes 9,999. */
export function formatStudentNo(prefix: string, year: string, seq: number) {
  return `${prefix}/${year}/${String(seq).padStart(4, "0")}`;
}

/** The prefix this institute's student IDs start with: its own, or its invoice prefix. */
export async function studentNoPrefix(tx: Tx, universityId: string) {
  const [u] = await tx
    .select({ own: universities.studentNoPrefix, invoice: universities.invoicePrefix })
    .from(universities)
    .where(eq(universities.id, universityId));
  if (!u) throw new NotFoundError("Institute");
  return u.own ?? u.invoice;
}

/** The prefix new student IDs start with, for the Settings page. Needs `settings.manage`. */
export async function getStudentNoPrefix(actor: Actor): Promise<string> {
  assertCan(actor, "settings.manage", { universityId: uni(actor) });
  return withTenant(actor, (tx) => studentNoPrefix(tx, uni(actor)));
}

/**
 * Sets the start of the institute's student IDs: 1 to 6 letters or digits. Needs
 * `settings.manage`. Only IDs given from now on change; nobody is renumbered.
 */
export async function setStudentNoPrefix(actor: Actor, prefix: string) {
  assertCan(actor, "settings.manage", { universityId: uni(actor) });
  const next = prefix.trim().toUpperCase();
  if (!PREFIX_RE.test(next)) throw new ValidationError("The student ID prefix is 1 to 6 letters or digits, like SCC.");
  return withTenant(actor, async (tx) => {
    const before = await studentNoPrefix(tx, uni(actor));
    if (before === next) return { prefix: next, changed: false };
    await tx.update(universities).set({ studentNoPrefix: next }).where(eq(universities.id, uni(actor)));
    await audit(tx, actor, "settings.student_no_prefix", "university", uni(actor), { from: before, to: next });
    return { prefix: next, changed: true };
  });
}

/** The next running number for the institute and year. Locks the counter until the transaction ends. */
async function takeStudentSeq(tx: Tx, universityId: string, year: string) {
  const [row] = await tx
    .insert(studentNoCounters)
    .values({ universityId, year, lastSeq: 1 })
    .onConflictDoUpdate({ target: [studentNoCounters.universityId, studentNoCounters.year], set: { lastSeq: sql`${studentNoCounters.lastSeq} + 1` } })
    .returning();
  return row.lastSeq;
}

/* ─────────────────────────── Creating ─────────────────────────── */

/** What the institute keeps about a student besides the ID. Every field is its own copy. */
export type StudentDetails = {
  displayName?: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  guardianName?: string | null;
  guardianPhone?: string | null;
  school?: string | null;
  city?: string | null;
  extra?: Record<string, unknown>;
};

export type EnsureStudentInput = {
  source: StudentSource;
  /** The website's own ID for this student. */
  sourceRef?: string | null;
  /** "alumni" for a person added straight as alumni. Default "active". */
  status?: "active" | "alumni";
  /** Left out, the name and contact start as a copy of the person's login details. */
  details?: StudentDetails;
};

const clean = (v: string | null | undefined, max: number) => {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
};

/** Checks and tidies details. Only the keys present in `d` come back. */
function checkDetails(d: StudentDetails): Partial<typeof students.$inferInsert> {
  const out: Partial<typeof students.$inferInsert> = {};
  if (d.displayName !== undefined) {
    const name = clean(d.displayName, 200);
    if (!name || name.length < 2) throw new ValidationError("Enter the student's full name.");
    out.displayName = name;
  }
  if (d.contactEmail !== undefined) {
    const email = clean(d.contactEmail, 320)?.toLowerCase() ?? null;
    if (email && !emailRe.test(email)) throw new ValidationError("Enter a valid email for the student, or leave it empty.");
    out.contactEmail = email;
  }
  if (d.contactPhone !== undefined) out.contactPhone = clean(d.contactPhone, 20);
  if (d.guardianName !== undefined) out.guardianName = clean(d.guardianName, 200);
  if (d.guardianPhone !== undefined) out.guardianPhone = clean(d.guardianPhone, 20);
  if (d.school !== undefined) out.school = clean(d.school, 200);
  if (d.city !== undefined) out.city = clean(d.city, 120);
  if (d.extra !== undefined) {
    if (d.extra === null || typeof d.extra !== "object" || Array.isArray(d.extra)) throw new ValidationError("Extra details must be a set of named values.");
    if (JSON.stringify(d.extra).length > 20_000) throw new ValidationError("The extra details are too long. Keep them under 20,000 characters.");
    out.extra = d.extra;
  }
  return out;
}

const cleanRef = (ref: string | null | undefined) => clean(ref, 200);

/**
 * Makes the institute's record of this student, with their student ID, if there isn't one.
 * Runs inside the caller's transaction; the caller has checked permission. The person must
 * already hold a role at the institute (so the institute may see them). Returns the record
 * and whether it was made now. Emits `student.created` when it was.
 */
export async function ensureStudentRecordTx(tx: Tx, actor: Actor, userId: string, input: EnsureStudentInput): Promise<{ student: StudentRecord; created: boolean }> {
  const universityId = uni(actor);
  const mine = and(eq(students.universityId, universityId), eq(students.userId, userId));
  const [existing] = await tx.select().from(students).where(mine);
  if (existing) {
    // Let in again after having left (added again, a join request accepted, a list imported):
    // the record says so too. A record erased at the person's request is never revived this way.
    if (existing.status === "left" && (await holdsStudentRoleTx(tx, universityId, userId)) && !(await wasErasedTx(tx, universityId, existing.id))) {
      const back = await setStudentStatusTx(tx, actor, userId, input.status ?? "active");
      return { student: back ?? existing, created: false };
    }
    return { student: existing, created: false };
  }

  const [person] = await tx.select({ name: users.name, email: users.email, phone: users.phone }).from(users).where(eq(users.id, userId));
  if (!person) throw new NotFoundError("Person");
  const sourceRef = cleanRef(input.sourceRef);
  if (sourceRef) {
    const [taken] = await tx.select({ id: students.id }).from(students).where(and(eq(students.universityId, universityId), eq(students.sourceRef, sourceRef)));
    if (taken) throw new ConflictError("Another student already has this website ID.", "source_ref_taken");
  }
  const details = checkDetails(input.details ?? {});
  const [u] = await tx.select({ timezone: universities.timezone }).from(universities).where(eq(universities.id, universityId));
  const year = todayIn(u?.timezone ?? "Asia/Kolkata").slice(2, 4);
  const prefix = await studentNoPrefix(tx, universityId);
  const seq = await takeStudentSeq(tx, universityId, year);
  const [row] = await tx
    .insert(students)
    .values({
      universityId,
      userId,
      studentNo: formatStudentNo(prefix, year, seq),
      displayName: person.name,
      contactEmail: person.email,
      contactPhone: person.phone,
      ...details,
      source: input.source,
      sourceRef,
      status: input.status ?? "active",
    })
    .onConflictDoNothing({ target: [students.universityId, students.userId] })
    .returning();
  if (!row) {
    // Another request made the record while this one waited for the counter. The counter is
    // still locked by this transaction, so handing the number back leaves no gap.
    await tx
      .update(studentNoCounters)
      .set({ lastSeq: sql`${studentNoCounters.lastSeq} - 1` })
      .where(and(eq(studentNoCounters.universityId, universityId), eq(studentNoCounters.year, year)));
    const [theirs] = await tx.select().from(students).where(mine);
    return { student: theirs, created: false };
  }
  await audit(tx, actor, "student.create", "student", row.id, { userId, studentNo: row.studentNo, source: row.source });
  await emit(tx, actor, "student.created", { studentId: row.id, userId, studentNo: row.studentNo, source: row.source });
  return { student: row, created: true };
}

/* ─────────────────────────── Changing ─────────────────────────── */

export type StudentPatch = StudentDetails & { sourceRef?: string | null };

/**
 * Changes the institute's copy of a student's details inside an open transaction. Permission
 * is the caller's job. Never touches the person's login. Emits `student.updated` naming the
 * fields that really changed; the audit entry names them too, without their values.
 */
export async function updateStudentTx(tx: Tx, actor: Actor, studentId: string, patch: StudentPatch): Promise<StudentRecord> {
  const universityId = uni(actor);
  const [before] = await tx.select().from(students).where(and(eq(students.universityId, universityId), eq(students.id, studentId))).for("update");
  if (!before) throw new NotFoundError("Student");
  const set: Partial<typeof students.$inferInsert> = checkDetails(patch);
  if (patch.sourceRef !== undefined) {
    const ref = cleanRef(patch.sourceRef);
    if (ref && ref !== before.sourceRef) {
      const [taken] = await tx.select({ id: students.id }).from(students).where(and(eq(students.universityId, universityId), eq(students.sourceRef, ref)));
      if (taken) throw new ConflictError("Another student already has this website ID.", "source_ref_taken");
    }
    set.sourceRef = ref;
  }
  const changed = (Object.keys(set) as (keyof typeof set)[]).filter((k) => JSON.stringify(set[k] ?? null) !== JSON.stringify(before[k as keyof typeof before] ?? null));
  if (changed.length === 0) return before;
  const [after] = await tx
    .update(students)
    .set({ ...Object.fromEntries(changed.map((k) => [k, set[k]])), updatedAt: new Date() })
    .where(eq(students.id, studentId))
    .returning();
  await audit(tx, actor, "student.update", "student", studentId, { userId: before.userId, changed });
  await emit(tx, actor, "student.updated", { studentId, userId: before.userId, changed: changed as string[] });
  return after;
}

/** The departments a student belongs to, for permission checks on their record. */
async function departmentsOf(tx: Tx, universityId: string, userId: string) {
  const rows = await tx
    .select({ departmentId: studentDepartments.departmentId })
    .from(studentDepartments)
    .where(and(eq(studentDepartments.universityId, universityId), eq(studentDepartments.userId, userId)));
  return rows.map((r) => r.departmentId);
}

/**
 * Staff change the institute's copy of a student's name, contact, guardian, school, city,
 * extra details or website ID. Needs `user.admit` for one of the student's departments:
 * admins for anyone, a HOD for students of their own department.
 */
export async function updateStudent(actor: Actor, studentId: string, patch: StudentPatch): Promise<StudentRecord> {
  return withTenant(actor, async (tx) => {
    const [s] = await tx.select({ userId: students.userId }).from(students).where(and(eq(students.universityId, uni(actor)), eq(students.id, studentId)));
    if (!s) throw new NotFoundError("Student");
    assertCan(actor, "user.admit", { universityId: uni(actor), departmentIds: await departmentsOf(tx, uni(actor), s.userId) });
    return updateStudentTx(tx, actor, studentId, patch);
  });
}

/**
 * Lets the institute's website sign this student in with a one-time link, inside an open
 * transaction. Call it only where the person behind the login is known to be this student:
 * the website's own call has just made the login (nobody else has ever used it), or the person
 * is signed in as themselves and has opened this institute. Never for a login that already
 * existed and has not done so: a link would then open somebody's account on the website's word.
 */
export async function allowWebsiteSignInTx(tx: Tx, actor: Actor, studentId: string) {
  const [row] = await tx
    .update(students)
    .set({ websiteSignIn: true })
    .where(and(eq(students.universityId, uni(actor)), eq(students.id, studentId), eq(students.websiteSignIn, false)))
    .returning({ id: students.id, userId: students.userId });
  if (row) await audit(tx, actor, "student.website_sign_in", "student", row.id, { userId: row.userId });
  return !!row;
}

/* ─────────────────────────── The first visit ─────────────────────────── */

/**
 * The actor's own student record here, and whether their first visit is due: they have a
 * website ID (they came, or will come, through the institute's website) and have not yet
 * confirmed their mobile and accepted how their details are used. Null for someone with no
 * student record. A Super Admin looking as the student is never asked to do it for them.
 */
export async function firstVisitState(actor: Actor): Promise<{ student: StudentRecord; due: boolean; /** The login has a password: somebody holds this account in their own right. */ hasPassword: boolean } | null> {
  if (!actor.userId || !actor.universityId) return null;
  assertCan(actor, "self.profile", { universityId: uni(actor), ownerUserId: actor.userId });
  const [row] = await withTenant(actor, (tx) =>
    tx
      .select({ student: students, passwordHash: users.passwordHash })
      .from(students)
      .innerJoin(users, eq(users.id, students.userId))
      .where(and(eq(students.universityId, uni(actor)), eq(students.userId, actor.userId))),
  );
  if (!row) return null;
  const { student } = row;
  const due = !!student.sourceRef && !student.welcomedAt && student.status !== "left" && !actor.viewedBy && !actor.impersonatedBy;
  return { student, due, hasPassword: !!row.passwordHash };
}

/**
 * Marks the actor's own first visit as done. The caller has recorded their consent first.
 *
 *  - They must be able to sign in without the website from now on: a confirmed mobile number
 *    or a password on their login.
 *  - Done from a full session (the person signed in to Zinny with their own password), it
 *    also lets the institute's website sign them in by link from now on: they have shown the
 *    account is theirs and that they belong here. Done from a session limited to this
 *    institute (the website's link, or a code to a mobile number that staff may have typed),
 *    it changes nothing about that.
 *  - Only a student with a website ID has a first visit, and one who has left has none.
 */
export async function completeFirstVisit(actor: Actor): Promise<void> {
  if (!actor.userId) throw new ForbiddenError("Sign in first.");
  assertCan(actor, "self.profile", { universityId: uni(actor), ownerUserId: actor.userId });
  if (actor.impersonatedBy || actor.viewedBy) throw new ForbiddenError("Only the student can do their first visit.");
  await withTenant(actor, async (tx) => {
    const [student] = await tx.select().from(students).where(and(eq(students.universityId, uni(actor)), eq(students.userId, actor.userId))).for("update");
    if (!student || !student.sourceRef || student.status === "left") throw new NotFoundError("Student");
    if (student.welcomedAt) return;
    const [login] = await tx.select({ phone: users.phone, passwordHash: users.passwordHash }).from(users).where(eq(users.id, actor.userId));
    if (!login?.phone && !login?.passwordHash) throw new ValidationError("Confirm your mobile number first, so you can sign in next time.");
    const own = !actor.limitedSession;
    await tx
      .update(students)
      .set({ welcomedAt: new Date(), ...(own ? { websiteSignIn: true } : {}) })
      .where(eq(students.id, student.id));
    await audit(tx, actor, "student.first_visit", "student", student.id, { userId: actor.userId, ownSession: own });
  });
}

/** Sets the record's status inside an open transaction (graduation makes a student alumni). Permission is the caller's job. */
export async function setStudentStatusTx(tx: Tx, actor: Actor, userId: string, status: StudentStatus) {
  const [before] = await tx.select().from(students).where(and(eq(students.universityId, uni(actor)), eq(students.userId, userId))).for("update");
  if (!before || before.status === status) return before ?? null;
  const [after] = await tx.update(students).set({ status, updatedAt: new Date() }).where(eq(students.id, before.id)).returning();
  await audit(tx, actor, "student.status", "student", before.id, { userId, from: before.status, to: status });
  await emit(tx, actor, "student.updated", { studentId: before.id, userId, changed: ["status"] });
  return after;
}

/**
 * Erasure (privacy module): removes everything personal from the institute's record of this
 * person and marks them as left. The record and its student ID stay, because invoices point
 * at the student. Permission is the caller's job.
 */
export async function eraseStudentRecordTx(tx: Tx, actor: Actor, userId: string, erasedName: string) {
  const [row] = await tx
    .update(students)
    .set({ displayName: erasedName, contactEmail: null, contactPhone: null, guardianName: null, guardianPhone: null, school: null, city: null, extra: {}, sourceRef: null, status: "left", updatedAt: new Date() })
    .where(and(eq(students.universityId, uni(actor)), eq(students.userId, userId)))
    .returning({ id: students.id });
  if (row) await audit(tx, actor, "student.erase", "student", row.id, { userId });
  return !!row;
}

/**
 * The owner of a login took it over: they set its first password (a reset, or accepting an
 * invitation). From now on it is theirs, not any website's: no institute's website may open
 * it with a link on its own word (`students.website_sign_in` goes off at every institute), and
 * a mobile number a website session put on it is dropped (the owner confirms their own from
 * their profile). Call it once the transaction that set the password has committed: it
 * works on the system connection, across every institute, as sign-in does.
 */
export async function ownerClaimedLogin(userId: string): Promise<void> {
  const db = systemDb();
  await db.update(students).set({ websiteSignIn: false, updatedAt: new Date() }).where(and(eq(students.userId, userId), eq(students.websiteSignIn, true)));
  await db.update(users).set({ phone: null, phoneBoundUniversityId: null, phoneBoundBy: null }).where(and(eq(users.id, userId), eq(users.phoneBoundBy, "website")));
}

/** Whether this record was erased at the person's request (privacy). Such a record reads "left" and must stay that way. */
export async function wasErasedTx(tx: Tx, universityId: string, studentId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(and(eq(auditLog.universityId, universityId), eq(auditLog.action, "student.erase"), eq(auditLog.entity, "student"), eq(auditLog.entityId, studentId)))
    .limit(1);
  return !!row;
}

/** The roles that make someone a student of an institute. */
export const STUDENT_ROLES = ["student", "alumni", "individual_learner"] as const;

async function holdsStudentRoleTx(tx: Tx, universityId: string, userId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: roleAssignments.id })
    .from(roleAssignments)
    .where(and(eq(roleAssignments.universityId, universityId), eq(roleAssignments.userId, userId), inArray(roleAssignments.role, [...STUDENT_ROLES]), isNull(roleAssignments.revokedAt)))
    .limit(1);
  return !!row;
}

/* ─────────────────────────── Reading ─────────────────────────── */

type Reach = ReturnType<typeof reach>;

/**
 * Of the given people (or of everyone, when `userIds` is left out), those whose student
 * record the viewer may see without being an admin: students of the viewer's departments
 * (by department or by a seat in one of its batches) and of the viewer's batches.
 */
export async function studentsInReach(tx: Tx, universityId: string, r: Reach, userIds?: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (r.departmentIds.size === 0 && r.batchIds.size === 0) return out;
  if (userIds && userIds.length === 0) return out;
  const scope: SQL[] = [];
  if (r.departmentIds.size > 0) scope.push(inArray(batches.departmentId, [...r.departmentIds]));
  if (r.batchIds.size > 0) scope.push(inArray(batches.id, [...r.batchIds]));
  const seated = await tx
    .selectDistinct({ userId: enrolments.userId })
    .from(enrolments)
    .innerJoin(batches, eq(batches.id, enrolments.batchId))
    .where(and(eq(enrolments.universityId, universityId), inArray(enrolments.status, ["held", "active", "completed"]), or(...scope), userIds ? inArray(enrolments.userId, userIds) : undefined));
  seated.forEach((s) => out.add(s.userId));
  if (r.departmentIds.size > 0) {
    // Paid on the website for a course of the department, and no seat yet: theirs to place, so theirs to see.
    const waiting = await tx
      .selectDistinct({ userId: orders.userId })
      .from(orders)
      .innerJoin(courses, eq(courses.id, orders.courseId))
      .where(
        and(
          eq(orders.universityId, universityId),
          eq(orders.channel, "website"),
          eq(orders.status, "paid"),
          isNull(orders.enrolmentId),
          inArray(courses.departmentId, [...r.departmentIds]),
          userIds ? inArray(orders.userId, userIds) : undefined,
        ),
      );
    waiting.forEach((s) => out.add(s.userId));
    const placed = await tx
      .select({ userId: studentDepartments.userId })
      .from(studentDepartments)
      .where(and(eq(studentDepartments.universityId, universityId), inArray(studentDepartments.departmentId, [...r.departmentIds]), userIds ? inArray(studentDepartments.userId, userIds) : undefined));
    placed.forEach((s) => out.add(s.userId));
  }
  return out;
}

async function visibleOne(tx: Tx, actor: Actor, row: StudentRecord | undefined): Promise<StudentRecord> {
  if (!row) throw new NotFoundError("Student");
  if (row.userId === actor.userId) return row;
  const r = reach(actor, "user.view", uni(actor));
  if (r.all) return row;
  // Outside the viewer's reach is "not found", so a student ID can't be probed for.
  if (!(await studentsInReach(tx, uni(actor), r, [row.userId])).has(row.userId)) throw new NotFoundError("Student");
  return row;
}

/** One student record by its id. Needs `user.view` reaching the student (or it is the viewer's own). */
export async function getStudent(actor: Actor, studentId: string): Promise<StudentRecord> {
  return withTenant(actor, async (tx) => visibleOne(tx, actor, (await tx.select().from(students).where(and(eq(students.universityId, uni(actor)), eq(students.id, studentId))))[0]));
}

/** One student record by student ID ("SCC/26/0042"; letter case doesn't matter). */
export async function getStudentByNo(actor: Actor, studentNo: string): Promise<StudentRecord> {
  const no = studentNo.trim().toUpperCase();
  return withTenant(actor, async (tx) => visibleOne(tx, actor, (await tx.select().from(students).where(and(eq(students.universityId, uni(actor)), eq(students.studentNo, no))))[0]));
}

/** One student record by the website's own ID for the student. */
export async function getStudentBySourceRef(actor: Actor, sourceRef: string): Promise<StudentRecord> {
  const ref = cleanRef(sourceRef) ?? "";
  return withTenant(actor, async (tx) => visibleOne(tx, actor, (await tx.select().from(students).where(and(eq(students.universityId, uni(actor)), eq(students.sourceRef, ref))))[0]));
}

/** A person's student record here, or null. Same visibility as getStudent. */
export async function getStudentOfUser(actor: Actor, userId: string): Promise<StudentRecord | null> {
  return withTenant(actor, async (tx) => {
    const [row] = await tx.select().from(students).where(and(eq(students.universityId, uni(actor)), eq(students.userId, userId)));
    return row ? visibleOne(tx, actor, row) : null;
  });
}

/** A person's student record inside an open transaction, or null. No permission check: for services that already checked theirs. */
export async function studentOfUserTx(tx: Tx, universityId: string, userId: string): Promise<StudentRecord | null> {
  const [row] = await tx.select().from(students).where(and(eq(students.universityId, universityId), eq(students.userId, userId)));
  return row ?? null;
}

export type StudentFilter = {
  status?: StudentStatus;
  source?: StudentSource;
  /** Part of a name, email, mobile number, student ID or website ID. */
  search?: string;
  limit?: number;
  offset?: number;
};

/**
 * The institute's students, by name, limited to what the viewer's `user.view` reaches: an
 * admin sees everyone, a HOD their department's students, faculty their batches' students.
 * Anyone else gets an empty list.
 */
export async function listStudents(actor: Actor, filter: StudentFilter = {}): Promise<StudentRecord[]> {
  const universityId = uni(actor);
  const r = reach(actor, "user.view", universityId);
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0) return [];
  const limit = Math.min(Math.max(1, Math.trunc(filter.limit ?? 200)), 500);
  const offset = Math.max(0, Math.trunc(filter.offset ?? 0));
  const q = filter.search?.trim();
  const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  return withTenant(actor, async (tx) => {
    const visible = r.all ? null : [...(await studentsInReach(tx, universityId, r))];
    if (visible && visible.length === 0) return [];
    return tx
      .select()
      .from(students)
      .where(
        and(
          eq(students.universityId, universityId),
          visible ? inArray(students.userId, visible) : undefined,
          filter.status ? eq(students.status, filter.status) : undefined,
          filter.source ? eq(students.source, filter.source) : undefined,
          like ? or(ilike(students.displayName, like), ilike(students.contactEmail, like), ilike(students.contactPhone, like), ilike(students.studentNo, like), ilike(students.sourceRef, like)) : undefined,
        ),
      )
      .orderBy(asc(students.displayName), asc(students.studentNo))
      .limit(limit)
      .offset(offset);
  });
}
