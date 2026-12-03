/**
 * Students and their departments. Inside the institute a student only sees the courses
 * and batches of the departments they belong to; a student in no department sees none.
 * The marketplace is separate and stays open to everyone.
 *
 * Admitting a student (from a join request) and changing their departments needs
 * `user.admit`. Admins reach every department; a HOD only their own, checked one
 * department at a time so a HOD can never add or remove someone else's.
 */
import { and, asc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { batches, courses, departments, enrolments, roleAssignments, studentDepartments, students, users, type StudentSource } from "@/db/schema";
import type { StudentRecord } from "@/contracts/core";
import { assertCan, isActive, reach, type Actor } from "../authz/engine";
import { NotFoundError, ValidationError } from "../errors";
import { audit, withTenant } from "../tenant";
import { ensureStudentRecordTx, studentsInReach, type StudentDetails } from "./student-records";

const LEARNER_ROLES = new Set(["student", "alumni", "individual_learner", "parent"]);

function uni(actor: Actor) {
  return actor.universityId!;
}

/**
 * The departments whose courses this actor may see in the learner app, or null when they
 * aren't limited: staff (anyone holding a role other than a learner's) see everything.
 */
export async function learnerDepartmentScope(tx: Tx, actor: Actor): Promise<Set<string> | null> {
  const now = new Date();
  const here = actor.assignments.filter((a) => isActive(a, now) && a.universityId === uni(actor));
  if (here.some((a) => !LEARNER_ROLES.has(a.role))) return null;
  const rows = await tx
    .select({ departmentId: studentDepartments.departmentId })
    .from(studentDepartments)
    .where(eq(studentDepartments.userId, actor.userId));
  return new Set(rows.map((r) => r.departmentId));
}

async function checkDepartments(tx: Tx, actor: Actor, departmentIds: string[]) {
  if (departmentIds.length === 0) return;
  const found = await tx.select({ id: departments.id }).from(departments).where(inArray(departments.id, departmentIds));
  if (found.length !== new Set(departmentIds).size) throw new NotFoundError("Department");
  for (const d of departmentIds) assertCan(actor, "user.admit", { universityId: uni(actor), departmentIds: [d] });
}

/**
 * Gives the person the student role here (if they don't have it) inside an open transaction,
 * and makes the institute's record of them with a student ID (if there isn't one). `source`
 * says how they came in; it, `sourceRef` and `details` are kept only when the record is made
 * now. Returns whether the role is new.
 */
export async function ensureStudentRoleTx(
  tx: Tx,
  actor: Actor,
  userId: string,
  opts: { source?: StudentSource; /** The website's own ID for the student. */ sourceRef?: string | null; /** The institute's copy of the name and contact, when it isn't the login's. */ details?: StudentDetails } = {},
) {
  const isNew = await giveStudentRoleTx(tx, actor, userId);
  await ensureStudentRecordTx(tx, actor, userId, { source: opts.source ?? "staff", sourceRef: opts.sourceRef, details: opts.details });
  return isNew;
}

async function giveStudentRoleTx(tx: Tx, actor: Actor, userId: string) {
  const [has] = await tx
    .select({ id: roleAssignments.id })
    .from(roleAssignments)
    .where(
      and(
        eq(roleAssignments.userId, userId),
        eq(roleAssignments.universityId, uni(actor)),
        eq(roleAssignments.role, "student"),
        isNull(roleAssignments.revokedAt),
      ),
    );
  if (has) return false;
  const [row] = await tx
    .insert(roleAssignments)
    .values({ userId, role: "student", scopeType: "university", universityId: uni(actor), createdBy: actor.userId || null })
    .returning({ id: roleAssignments.id });
  await audit(tx, actor, "role.assign", "role_assignment", row.id, { userId, role: "student" });
  return true;
}

/** Adds departments to a student inside an open transaction. Permission is the caller's job. */
export async function addStudentDepartmentsTx(tx: Tx, actor: Actor, userId: string, departmentIds: string[]) {
  if (departmentIds.length === 0) return;
  await tx
    .insert(studentDepartments)
    .values([...new Set(departmentIds)].map((departmentId) => ({ universityId: uni(actor), userId, departmentId, createdBy: actor.userId || null })))
    .onConflictDoNothing();
  await audit(tx, actor, "student.departments_add", "user", userId, { departmentIds });
}

/**
 * Lets a person in as a student of the given departments (at least one), e.g. when a join
 * request is accepted (`source: "joining_code"`). Staff adding someone is the default source.
 */
export async function admitStudentTx(tx: Tx, actor: Actor, userId: string, departmentIds: string[], opts: { source?: StudentSource } = {}) {
  if (departmentIds.length === 0) throw new ValidationError("Pick at least one department for this student.");
  await checkDepartments(tx, actor, departmentIds);
  await ensureStudentRoleTx(tx, actor, userId, opts);
  await addStudentDepartmentsTx(tx, actor, userId, departmentIds);
}

/**
 * The departments the actor belongs to here, for their profile: the ones they study in, and
 * the ones a department-scoped role (HOD, faculty) ties them to.
 */
export async function myDepartments(actor: Actor): Promise<{ id: string; name: string }[]> {
  const now = new Date();
  const fromRoles = actor.assignments
    .filter((a) => isActive(a, now) && a.universityId === uni(actor) && a.departmentId)
    .map((a) => a.departmentId!);
  return withTenant(actor, async (tx) => {
    const studying = await tx
      .select({ id: studentDepartments.departmentId })
      .from(studentDepartments)
      .where(eq(studentDepartments.userId, actor.userId));
    const ids = [...new Set([...studying.map((r) => r.id), ...fromRoles])];
    if (ids.length === 0) return [];
    return tx.select({ id: departments.id, name: departments.name }).from(departments).where(inArray(departments.id, ids)).orderBy(departments.name);
  });
}

/** The departments of each given student, for the Students page. */
export async function studentDepartmentMap(actor: Actor, userIds: string[]) {
  if (userIds.length === 0) return new Map<string, { id: string; name: string }[]>();
  return withTenant(actor, async (tx) => {
    const rows = await tx
      .select({ userId: studentDepartments.userId, id: departments.id, name: departments.name })
      .from(studentDepartments)
      .innerJoin(departments, eq(departments.id, studentDepartments.departmentId))
      .where(inArray(studentDepartments.userId, userIds))
      .orderBy(departments.name);
    const map = new Map<string, { id: string; name: string }[]>();
    for (const r of rows) map.set(r.userId, [...(map.get(r.userId) ?? []), { id: r.id, name: r.name }]);
    return map;
  });
}

/**
 * Sets a student's departments to exactly `departmentIds`. Only the departments that
 * change are checked, so a HOD can manage their own department on a student who also
 * belongs to others.
 */
export async function setStudentDepartments(actor: Actor, userId: string, departmentIds: string[]) {
  return withTenant(actor, async (tx) => {
    const [person] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId));
    const [student] = await tx
      .select({ id: roleAssignments.id })
      .from(roleAssignments)
      .where(
        and(
          eq(roleAssignments.userId, userId),
          eq(roleAssignments.universityId, uni(actor)),
          inArray(roleAssignments.role, ["student", "alumni"]),
          isNull(roleAssignments.revokedAt),
        ),
      );
    if (!person || !student) throw new NotFoundError("Student");
    const current = new Set(
      (await tx.select({ d: studentDepartments.departmentId }).from(studentDepartments).where(eq(studentDepartments.userId, userId))).map((r) => r.d),
    );
    const wanted = new Set(departmentIds);
    const added = [...wanted].filter((d) => !current.has(d));
    const removed = [...current].filter((d) => !wanted.has(d));
    if (added.length === 0 && removed.length === 0) return { added: 0, removed: 0 };
    await checkDepartments(tx, actor, [...added, ...removed]);
    if (removed.length) {
      await tx.delete(studentDepartments).where(and(eq(studentDepartments.userId, userId), inArray(studentDepartments.departmentId, removed)));
      await audit(tx, actor, "student.departments_remove", "user", userId, { departmentIds: removed });
    }
    await addStudentDepartmentsTx(tx, actor, userId, added);
    return { added: added.length, removed: removed.length };
  });
}

/* ─────────────────────────── The students list (v2 step 3) ─────────────────────────── */

/** The filters above the students list. Each has a count beside it. */
export const STUDENT_VIEWS = ["everyone", "website", "staff", "marketplace", "waiting", "fees_due"] as const;
export type StudentView = (typeof STUDENT_VIEWS)[number];

export type StudentRow = {
  record: StudentRecord;
  /** The batches on their timetable now. */
  seats: { enrolmentId: string; batchId: string; batchName: string; courseTitle: string }[];
  /** They paid and have no seat yet. */
  waiting: boolean;
};

export type StudentListInput = {
  view?: StudentView;
  /** Part of a name, a mobile number or a student ID (an email or a website ID works too). */
  search?: string;
  /**
   * Students who paid and have no seat yet, by record id. Who is waiting is known by whoever
   * holds the orders (the website connection), so the page passes it in.
   */
  waitingStudentIds?: readonly string[];
  /** People with a fee due, by user id. The payments module knows; the page passes it in. */
  feesDueUserIds?: readonly string[];
  limit?: number;
  offset?: number;
};

export type StudentList = { rows: StudentRow[]; counts: Record<StudentView, number>; /** How many match the chosen view, before `limit`. */ total: number };

const NO_COUNTS: Record<StudentView, number> = { everyone: 0, website: 0, staff: 0, marketplace: 0, waiting: 0, fees_due: 0 };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `id in (…)` that is simply false for an empty list, instead of invalid SQL. */
const among = (column: Parameters<typeof inArray>[0], ids: readonly string[]): SQL => (ids.length ? inArray(column, [...ids]) : sql`false`);

/**
 * The students list: who they are, the batch they are in, and whether they wait for a seat.
 * Limited to what the viewer's `user.view` reaches (an admin sees everyone, a HOD their
 * department's students, faculty their batches' students); anyone else gets an empty list.
 * The counts beside the filters follow the search, so they always add up to what is listed.
 */
export async function listStudentRows(actor: Actor, input: StudentListInput = {}): Promise<StudentList> {
  const universityId = uni(actor);
  const r = reach(actor, "user.view", universityId);
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0) return { rows: [], counts: { ...NO_COUNTS }, total: 0 };
  const view: StudentView = STUDENT_VIEWS.includes(input.view as StudentView) ? (input.view as StudentView) : "everyone";
  const limit = Math.min(Math.max(1, Math.trunc(input.limit ?? 100)), 5000);
  const offset = Math.max(0, Math.trunc(input.offset ?? 0));
  const waitingIds = (input.waitingStudentIds ?? []).filter((id) => UUID_RE.test(id));
  const dueIds = (input.feesDueUserIds ?? []).filter((id) => UUID_RE.test(id));
  const q = (input.search ?? "").trim().slice(0, 100);
  const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  // "98200 11001" finds +919820011001: a number is matched on its digits.
  const digits = /^[+\d\s().-]{4,}$/.test(q) ? q.replace(/\D/g, "") : "";

  return withTenant(actor, async (tx) => {
    const visible = r.all ? null : [...(await studentsInReach(tx, universityId, r))];
    if (visible && visible.length === 0) return { rows: [], counts: { ...NO_COUNTS }, total: 0 };
    const base = and(
      eq(students.universityId, universityId),
      visible ? inArray(students.userId, visible) : undefined,
      like
        ? or(
            ilike(students.displayName, like),
            ilike(students.studentNo, like),
            ilike(students.contactPhone, like),
            ilike(students.contactEmail, like),
            ilike(students.sourceRef, like),
            digits.length >= 4 ? sql`regexp_replace(coalesce(${students.contactPhone}, ''), '\\D', '', 'g') like ${`%${digits}%`}` : undefined,
          )
        : undefined,
    );
    const inView: Record<StudentView, SQL | undefined> = {
      everyone: undefined,
      website: eq(students.source, "website"),
      // Typed in one at a time or loaded from a file: either way, staff put them there.
      staff: inArray(students.source, ["staff", "import"]),
      marketplace: eq(students.source, "marketplace"),
      waiting: among(students.id, waitingIds),
      fees_due: among(students.userId, dueIds),
    };
    const [c] = await tx
      .select({
        everyone: sql<number>`count(*)::int`,
        website: sql<number>`count(*) filter (where ${inView.website})::int`,
        staff: sql<number>`count(*) filter (where ${inView.staff})::int`,
        marketplace: sql<number>`count(*) filter (where ${inView.marketplace})::int`,
        waiting: sql<number>`count(*) filter (where ${inView.waiting})::int`,
        fees_due: sql<number>`count(*) filter (where ${inView.fees_due})::int`,
      })
      .from(students)
      .where(base);
    const counts: Record<StudentView, number> = { ...NO_COUNTS, ...c };
    const records = await tx
      .select()
      .from(students)
      .where(and(base, inView[view]))
      .orderBy(asc(students.displayName), asc(students.studentNo))
      .limit(limit)
      .offset(offset);
    const seats = records.length
      ? await tx
          .select({ enrolmentId: enrolments.id, userId: enrolments.userId, batchId: batches.id, batchName: batches.name, courseTitle: courses.title })
          .from(enrolments)
          .innerJoin(batches, eq(batches.id, enrolments.batchId))
          .innerJoin(courses, eq(courses.id, enrolments.courseId))
          .where(and(eq(enrolments.universityId, universityId), eq(enrolments.status, "active"), eq(batches.recorded, false), inArray(enrolments.userId, records.map((s) => s.userId))))
          .orderBy(asc(courses.title), asc(batches.name))
      : [];
    const waiting = new Set(waitingIds);
    return {
      rows: records.map((record) => ({
        record,
        seats: seats.filter((s) => s.userId === record.userId).map(({ enrolmentId, batchId, batchName, courseTitle }) => ({ enrolmentId, batchId, batchName, courseTitle })),
        waiting: waiting.has(record.id),
      })),
      counts,
      total: counts[view],
    };
  });
}
