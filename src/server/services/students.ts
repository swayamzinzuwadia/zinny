/**
 * Students and their departments. Inside the institute a student only sees the courses
 * and batches of the departments they belong to; a student in no department sees none.
 * The marketplace is separate and stays open to everyone.
 *
 * Admitting a student (from a join request) and changing their departments needs
 * `user.admit`. Admins reach every department; a HOD only their own, checked one
 * department at a time so a HOD can never add or remove someone else's.
 */
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { auditLog, batches, courses, departments, enrolments, invoices, orders, parentLinks, roleAssignments, signInLinks, studentDepartments, students, universities, users, type StudentSource } from "@/db/schema";
import type { StudentRecord } from "@/contracts/core";
import { systemActorFor } from "../actor";
import { revokeSessionsForStudentOf, revokeSessionsLimitedTo } from "../auth/session";
import { createSignInLinkTx } from "../auth/sign-in-links";
import { assertCan, can, isActive, reach, type Actor } from "../authz/engine";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { emit } from "../events";
import { normaliseTime, todayIn } from "../lib/dates";
import { sendEmail } from "../messaging";
import { audit, withTenant } from "../tenant";
import { scheduledBatches } from "./batches";
import { batchSessions } from "./schedule";
import { STUDENT_ROLES, ensureStudentRecordTx, studentsInReach, wasErasedTx, type StudentDetails } from "./student-records";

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

/** Only the batches a viewer's reach covers: a HOD's departments, a teacher's own batches. A student they may see can sit in others; those are not theirs to be told. */
function batchesInReach(r: ReturnType<typeof reach>): SQL | undefined {
  if (r.all) return undefined;
  const parts: SQL[] = [];
  if (r.departmentIds.size > 0) parts.push(inArray(batches.departmentId, [...r.departmentIds]));
  if (r.batchIds.size > 0) parts.push(inArray(batches.id, [...r.batchIds]));
  return parts.length ? or(...parts) : sql`false`;
}

/** The same for orders, by their course's department (an order may have no batch yet) or their batch. Joined to `courses`. */
function ordersInReach(r: ReturnType<typeof reach>): SQL | undefined {
  if (r.all) return undefined;
  const parts: SQL[] = [];
  if (r.departmentIds.size > 0) parts.push(inArray(courses.departmentId, [...r.departmentIds]));
  if (r.batchIds.size > 0) parts.push(inArray(orders.batchId, [...r.batchIds]));
  return parts.length ? or(...parts) : sql`false`;
}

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
  // A page number typed into the address can be anything: keep both to whole numbers Postgres takes.
  const whole = (v: number | undefined, fallback: number) => (Number.isFinite(v) ? Math.trunc(v as number) : fallback);
  const limit = Math.min(Math.max(1, whole(input.limit, 100)), 5000);
  const offset = Math.min(Math.max(0, whole(input.offset, 0)), 10_000_000);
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
          .where(and(eq(enrolments.universityId, universityId), eq(enrolments.status, "active"), eq(batches.recorded, false), inArray(enrolments.userId, records.map((s) => s.userId)), batchesInReach(r)))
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

export type ParentRow = { userId: string; name: string; email: string; assignmentId: string };

/** The parents of the institute, by name, for the card under the students list. For people who see everyone (`user.view` everywhere); anyone else gets none. */
export async function listParents(actor: Actor): Promise<ParentRow[]> {
  const universityId = uni(actor);
  if (!reach(actor, "user.view", universityId).all) return [];
  return withTenant(actor, (tx) =>
    tx
      .select({ userId: users.id, name: users.name, email: users.email, assignmentId: roleAssignments.id })
      .from(roleAssignments)
      .innerJoin(users, eq(users.id, roleAssignments.userId))
      .where(and(eq(roleAssignments.universityId, universityId), eq(roleAssignments.role, "parent"), isNull(roleAssignments.revokedAt)))
      .orderBy(asc(users.name))
      .limit(500),
  );
}

export type ParentWithChildren = ParentRow & {
  phone: string | null;
  /** The students they follow here: the institute's record of each (its page is /admin/users/students/[recordId]). */
  children: { userId: string; recordId: string | null; name: string; studentNo: string | null }[];
};

/**
 * People › Parents (admin redesign 4.5, part 12a): every parent here and the students they follow.
 * For people who see everyone (`user.view` across the institute); anyone else gets none.
 */
export async function listParentsWithChildren(actor: Actor): Promise<ParentWithChildren[]> {
  const universityId = uni(actor);
  if (!reach(actor, "user.view", universityId).all) return [];
  return withTenant(actor, async (tx) => {
    const parents = await tx
      .select({ userId: users.id, name: users.name, email: users.email, phone: users.phone, assignmentId: roleAssignments.id })
      .from(roleAssignments)
      .innerJoin(users, eq(users.id, roleAssignments.userId))
      .where(and(eq(roleAssignments.universityId, universityId), eq(roleAssignments.role, "parent"), isNull(roleAssignments.revokedAt)))
      .orderBy(asc(users.name))
      .limit(1000);
    if (parents.length === 0) return [];
    const links = await tx
      .select({ parentUserId: parentLinks.parentUserId, userId: parentLinks.studentUserId, recordId: students.id, name: sql<string>`coalesce(${students.displayName}, ${users.name})`, studentNo: students.studentNo })
      .from(parentLinks)
      .innerJoin(users, eq(users.id, parentLinks.studentUserId))
      .leftJoin(students, and(eq(students.userId, parentLinks.studentUserId), eq(students.universityId, universityId)))
      .where(inArray(parentLinks.parentUserId, parents.map((p) => p.userId)))
      .orderBy(asc(users.name));
    return parents.map((p) => ({ ...p, children: links.filter((l) => l.parentUserId === p.userId).map((l) => ({ userId: l.userId, recordId: l.recordId, name: l.name, studentNo: l.studentNo })) }));
  });
}

/* ─────────────────────────── The student page (v2 step 3) ─────────────────────────── */

export type StudentSeat = {
  enrolmentId: string;
  batchId: string;
  batchName: string;
  courseId: string;
  courseTitle: string;
  departmentId: string;
  status: (typeof enrolments.$inferSelect)["status"];
  enrolledAt: Date | null;
  /** Why the seat ended, when staff removed the student from the batch. */
  note: string | null;
  recorded: boolean;
  /** Their first class in this batch: the first on or after the day they got the seat. */
  firstClass: { date: string; startTime: string; endTime: string } | null;
};

export type StudentOrder = {
  id: string;
  courseTitle: string;
  /** Empty for a paid website order that still waits for a seat. */
  batchName: string | null;
  channel: (typeof orders.$inferSelect)["channel"];
  status: (typeof orders.$inferSelect)["status"];
  paidAt: Date | null;
  /** Null for a viewer who may not see money. */
  totalPaise: number | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
};

/** One line of "What has happened". */
export type StudentHappening = { id: string; at: Date; action: string; text: string };

export type StudentPage = {
  record: StudentRecord;
  /** The institute's time zone: dates on the page are days there. */
  timezone: string;
  departments: { id: string; name: string }[];
  /** Every seat they hold or held, the newest first. Requests and lapsed holds are left out. */
  seats: StudentSeat[];
  /** Paid (or refunded) orders, the newest first. */
  orders: StudentOrder[];
  happened: StudentHappening[];
  /** There are older entries than the ones told here. */
  moreHappened: boolean;
  /** The viewer holds `finance.view`: amounts and invoices are filled in. */
  seesMoney: boolean;
  /** The record was erased at the person's request. It reads "left" and can't be brought back. */
  erased: boolean;
};

/** The records of a module whose audit entries the page may ask to have told (`also`). */
const ALSO_ENTITIES = ["certificate", "conn_order"] as const;
/** How many entries "What has happened" shows. */
const HAPPENED_MOST = 80;
const SEAT_STATUSES = ["active", "completed", "ended", "cancelled"] as const;
const PAID_STATUSES = ["paid", "refund_due", "refunded"] as const;

/** The audit entries the page tells, and the kind of record each is about. Anything else stays in the audit log. */
const TOLD: Record<string, "student" | "user" | "enrolment" | "order" | "other"> = {
  "student.create": "student",
  "student.update": "student",
  "student.first_visit": "student",
  "student.status": "student",
  "student.sign_in_link_sent": "student",
  "student.sign_out": "student",
  "student.departments_add": "user",
  "student.departments_remove": "user",
  "user.link_parent": "user",
  "enrolment.create": "enrolment",
  "enrolment.add_by_staff": "enrolment",
  "enrolment.request": "enrolment",
  "enrolment.accept": "enrolment",
  "enrolment.decline": "enrolment",
  "enrolment.complete": "enrolment",
  "enrolment.move": "enrolment",
  "enrolment.remove": "enrolment",
  "order.external_record": "order",
  "order.external_place": "order",
  "payment.confirmed": "order",
  "payment.refund_processed": "order",
  "order.refunded": "order",
  "certificate.issue": "other",
  "connect.order": "other",
};

const FIELD_WORDS: [string, string][] = [
  ["displayName", "name"],
  ["contactPhone", "mobile"],
  ["contactEmail", "email"],
  ["guardianName", "guardian"],
  ["guardianPhone", "guardian"],
  ["school", "school"],
  ["city", "city"],
  ["extra", "other details"],
  ["sourceRef", "website ID"],
];

/** "a", "a and b", "a, b and c". */
const listed = (words: string[]) => (words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);
const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
const str = (v: unknown) => (typeof v === "string" ? v : "");

type Telling = {
  first: string;
  studentNo: string;
  source: StudentSource;
  /** The person who did it; null when it was the student, the website or Zinny. */
  who: string | null;
  /** The student did it themself. */
  self: boolean;
  data: Record<string, unknown>;
  entityId: string | null;
  seesMoney: boolean;
  batch: (id: unknown) => string | null;
  course: (id: unknown) => string | null;
  department: (id: unknown) => string | null;
  seatBatch: (enrolmentId: string | null) => string | null;
  order: (orderId: string | null) => { courseTitle: string; totalPaise: number } | null;
};

/** One audit entry as a sentence, or null when there is nothing worth telling. */
function tell(action: string, t: Telling): string | null {
  const { first, who, data } = t;
  const staff = who ?? "Staff";
  const amount = (paise: unknown) => (t.seesMoney && typeof paise === "number" ? ` ${inr(paise)}` : "");
  switch (action) {
    case "student.create": {
      const given = `Student ID ${t.studentNo} given.`;
      if (t.source === "website") return `Signed up on your website. ${given}`;
      if (t.source === "joining_code") return `${first} joined with your joining code. ${given}`;
      if (t.source === "marketplace") return `${first} bought a course on the marketplace. ${given}`;
      return `${staff} added ${first}${t.source === "import" ? " from a list" : ""}. ${given}`;
    }
    case "student.update": {
      const changed = Array.isArray(data.changed) ? (data.changed as unknown[]).map(str) : [];
      const words = [...new Set(FIELD_WORDS.filter(([k]) => changed.includes(k)).map(([, w]) => w))];
      if (words.length === 0) return null;
      return `${who ?? "Your website"} changed ${first}'s ${listed(words)}.`;
    }
    case "student.first_visit":
      return `${first} opened the portal for the first time.`;
    case "student.status":
      if (data.to === "left") return `${staff} marked ${first} as left.`;
      if (data.from === "left") return `${staff} brought ${first} back.`;
      if (data.to === "alumni") return `${first} moved to alumni.`;
      return null;
    case "student.sign_in_link_sent":
      return `${staff} sent ${first} a sign-in link.`;
    case "student.sign_out":
      return `${staff} signed ${first} out everywhere.`;
    case "student.departments_add":
    case "student.departments_remove": {
      const names = (Array.isArray(data.departmentIds) ? data.departmentIds : []).map(t.department).filter((x): x is string => !!x);
      if (names.length === 0) return null;
      return action.endsWith("add") ? `${t.self ? first : staff} added ${t.self ? "themself" : first} to ${listed(names)}.` : `${staff} removed ${first} from ${listed(names)}.`;
    }
    case "user.link_parent":
      return `${staff} linked a parent to ${first}.`;
    case "enrolment.create": {
      const batch = t.batch(data.batchId) ?? t.seatBatch(t.entityId);
      if (!batch) return null;
      return t.self ? `${first} joined ${batch}.` : who ? `${who} placed ${first} in ${batch}.` : `Placed in ${batch}.`;
    }
    case "enrolment.add_by_staff": {
      const batch = t.batch(data.batchId) ?? t.seatBatch(t.entityId);
      return batch ? `${staff} added ${first} to ${batch}.` : null;
    }
    case "enrolment.request": {
      const batch = t.batch(data.batchId) ?? t.seatBatch(t.entityId);
      return batch ? `${first} asked to join ${batch}.` : null;
    }
    case "enrolment.accept":
    case "enrolment.decline": {
      const batch = t.seatBatch(t.entityId);
      return batch ? `${staff} ${action.endsWith("accept") ? "accepted" : "declined"} ${first}'s request to join ${batch}.` : null;
    }
    case "enrolment.complete":
      return `${first} finished ${t.course(data.courseId) ?? "a course"}.`;
    case "enrolment.move": {
      const from = t.batch(data.fromBatchId);
      const to = t.batch(data.toBatchId);
      return from && to ? `${staff} moved ${first} from ${from} to ${to}.` : null;
    }
    case "enrolment.remove": {
      const batch = t.batch(data.batchId);
      const reason = str(data.reason).replace(/[.\s]+$/, "");
      return batch ? `${staff} removed ${first} from ${batch}${reason ? `: ${reason}` : ""}.` : null;
    }
    case "order.external_record": {
      const paid = `Paid${amount(data.totalPaise)} on your website`;
      const batch = t.batch(data.batchId);
      return data.waiting || !batch ? `${paid}. Waiting for a seat.` : `${paid} and got a seat in ${batch}.`;
    }
    case "order.external_place": {
      const batch = t.batch(data.batchId);
      if (!batch) return null;
      return who ? `${who} placed ${first} in ${batch}.` : `Placed in ${batch} by your website's rule.`;
    }
    case "payment.confirmed": {
      const order = t.order(t.entityId);
      return order ? `Paid${amount(order.totalPaise)} for ${order.courseTitle}.` : null;
    }
    case "order.refunded": {
      const order = t.order(t.entityId);
      return `The payment${order ? ` for ${order.courseTitle}` : ""} was refunded${amount(data.totalPaise) ? `:${amount(data.totalPaise)}` : ""}.`;
    }
    case "payment.refund_processed":
      return `A refund${t.seesMoney && typeof data.amountPaise === "number" ? ` of ${inr(data.amountPaise)}` : ""} was sent back.`;
    case "connect.order":
      // Once the payment is an order, the order's own entry tells it.
      return data.orderId ? null : `Paid${amount(data.totalPaise)} on your website for a course that matches nothing in Zinny yet.`;
    case "certificate.issue":
      return `A certificate was issued for ${t.course(data.courseId) ?? "a course"}.`;
    default:
      return null;
  }
}

/**
 * Everything the student page shows that core holds: the record, their departments, every
 * seat with its first class, what they paid, and what has happened to them as sentences
 * made from the audit trail. For staff whose `user.view` reaches the student; to anyone else
 * (the student included) there is no such page. Amounts and invoices are filled in only for
 * a viewer with `finance.view`.
 *
 * `also` names records a module holds about this student (a certificate, say), so their audit
 * entries are told too: core can't know a module's ids, the page passes them in.
 */
export async function getStudentPage(actor: Actor, studentId: string, opts: { also?: { entity: string; ids: readonly string[] }[] } = {}): Promise<StudentPage> {
  const universityId = uni(actor);
  const r = reach(actor, "user.view", universityId);
  if (!UUID_RE.test(studentId) || (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0)) throw new NotFoundError("Student");
  const seesMoney = can(actor, "finance.view", { universityId });

  return withTenant(actor, async (tx) => {
    const [record] = await tx.select().from(students).where(and(eq(students.universityId, universityId), eq(students.id, studentId)));
    // Outside the viewer's reach is "not found", so an id can't be probed for.
    if (!record || (!r.all && !(await studentsInReach(tx, universityId, r, [record.userId])).has(record.userId))) throw new NotFoundError("Student");
    const [u] = await tx.select({ timezone: universities.timezone }).from(universities).where(eq(universities.id, universityId));
    const timezone = u?.timezone ?? "Asia/Kolkata";

    const depts = await tx
      .select({ id: departments.id, name: departments.name })
      .from(studentDepartments)
      .innerJoin(departments, eq(departments.id, studentDepartments.departmentId))
      .where(and(eq(studentDepartments.universityId, universityId), eq(studentDepartments.userId, record.userId)))
      .orderBy(asc(departments.name));

    const seatRows = await tx
      .select({ e: enrolments, batchName: batches.name, recorded: batches.recorded, departmentId: batches.departmentId, startDate: batches.startDate, courseTitle: courses.title })
      .from(enrolments)
      .innerJoin(batches, eq(batches.id, enrolments.batchId))
      .innerJoin(courses, eq(courses.id, enrolments.courseId))
      .where(and(eq(enrolments.universityId, universityId), eq(enrolments.userId, record.userId), batchesInReach(r)))
      .orderBy(desc(enrolments.createdAt));
    const held = seatRows.filter((s) => (SEAT_STATUSES as readonly string[]).includes(s.e.status) && (s.e.enrolledAt || s.e.status === "active"));
    const live = held.filter((s) => (s.e.status === "active" || s.e.status === "completed") && !s.recorded);
    const sched = new Map((await scheduledBatches(tx, [...new Set(live.map((s) => s.e.batchId))])).map((b) => [b.batchId, b]));
    const seats: StudentSeat[] = held.map((s) => {
      const batch = sched.get(s.e.batchId);
      const since = s.e.enrolledAt ?? s.e.createdAt;
      const from = todayIn(timezone, since);
      const fromTime = since.toLocaleTimeString("en-GB", { timeZone: timezone, hour12: false }).slice(0, 5);
      // On the day they got the seat, a class that had already started is not theirs.
      const first = batch ? batchSessions(batch).find((c) => c.date > from || (c.date === from && normaliseTime(c.startTime) >= fromTime)) : undefined;
      return {
        enrolmentId: s.e.id,
        batchId: s.e.batchId,
        batchName: s.batchName,
        courseId: s.e.courseId,
        courseTitle: s.courseTitle,
        departmentId: s.departmentId,
        status: s.e.status,
        enrolledAt: s.e.enrolledAt,
        note: s.e.decisionNote,
        recorded: s.recorded,
        firstClass: first ? { date: first.date, startTime: normaliseTime(first.startTime), endTime: normaliseTime(first.endTime) } : null,
      };
    });

    const orderRows = await tx
      .select({ o: orders, courseTitle: courses.title, batchName: batches.name, invoiceId: invoices.id, invoiceNumber: invoices.number })
      .from(orders)
      .innerJoin(courses, eq(courses.id, orders.courseId))
      .leftJoin(batches, eq(batches.id, orders.batchId))
      .leftJoin(invoices, eq(invoices.orderId, orders.id))
      // A payment for another department's course is not this viewer's to be told, any more than the seat is.
      .where(and(eq(orders.universityId, universityId), eq(orders.userId, record.userId), inArray(orders.status, [...PAID_STATUSES]), ordersInReach(r)))
      .orderBy(desc(orders.paidAt), desc(orders.createdAt));
    const paid: StudentOrder[] = orderRows.map((x) => ({
      id: x.o.id,
      courseTitle: x.courseTitle,
      batchName: x.batchName,
      channel: x.o.channel,
      status: x.o.status,
      paidAt: x.o.paidAt,
      totalPaise: seesMoney ? x.o.totalPaise : null,
      invoiceId: seesMoney ? x.invoiceId : null,
      invoiceNumber: seesMoney ? x.invoiceNumber : null,
    }));

    // What has happened: the audit entries about this student, their seats and their orders.
    const about: SQL[] = [
      and(eq(auditLog.entity, "student"), eq(auditLog.entityId, record.id))!,
      and(eq(auditLog.entity, "user"), eq(auditLog.entityId, record.userId))!,
    ];
    if (seatRows.length) about.push(and(eq(auditLog.entity, "enrolment"), inArray(auditLog.entityId, seatRows.map((s) => s.e.id)))!);
    if (orderRows.length) about.push(and(eq(auditLog.entity, "order"), inArray(auditLog.entityId, orderRows.map((x) => x.o.id)))!);
    for (const more of opts.also ?? []) {
      // Only the kinds of record a module holds: core's own (a seat, an order, a student) are found above, for this student alone.
      if (!(ALSO_ENTITIES as readonly string[]).includes(more.entity)) continue;
      const ids = more.ids.filter((id) => UUID_RE.test(id));
      if (ids.length) about.push(and(eq(auditLog.entity, more.entity), inArray(auditLog.entityId, ids))!);
    }
    const entries = await tx
      .select({ id: auditLog.id, at: auditLog.at, action: auditLog.action, entity: auditLog.entity, entityId: auditLog.entityId, data: auditLog.data, actorUserId: auditLog.actorUserId, actorName: users.name })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.actorUserId))
      .where(and(eq(auditLog.universityId, universityId), inArray(auditLog.action, Object.keys(TOLD)), or(...about)))
      .orderBy(desc(auditLog.at), desc(auditLog.id))
      .limit(HAPPENED_MOST + 1);
    const moreHappened = entries.length > HAPPENED_MOST;
    entries.length = Math.min(entries.length, HAPPENED_MOST);
    // Entries written in one transaction share their moment: among those, the story's own order (TOLD's) decides.
    const order = Object.keys(TOLD);
    entries.sort((a, b) => b.at.getTime() - a.at.getTime() || order.indexOf(b.action) - order.indexOf(a.action));

    // The names behind the ids the entries carry.
    const dataOf = (e: (typeof entries)[number]) => (e.data && typeof e.data === "object" ? (e.data as Record<string, unknown>) : {});
    const ids = (keys: string[]) => [...new Set(entries.flatMap((e) => keys.flatMap((k) => dataOf(e)[k])).filter((v): v is string => typeof v === "string" && UUID_RE.test(v)))];
    const batchIds = ids(["batchId", "fromBatchId", "toBatchId"]);
    const courseIds = ids(["courseId"]);
    const deptIds = [...new Set(entries.flatMap((e) => (Array.isArray(dataOf(e).departmentIds) ? (dataOf(e).departmentIds as unknown[]) : [])).filter((v): v is string => typeof v === "string" && UUID_RE.test(v)))];
    const batchNames = new Map(
      (batchIds.length
        ? await tx.select({ id: batches.id, name: batches.name, courseTitle: courses.title }).from(batches).innerJoin(courses, eq(courses.id, batches.courseId)).where(and(eq(batches.universityId, universityId), inArray(batches.id, batchIds), batchesInReach(r)))
        : []
      ).map((b) => [b.id, `${b.courseTitle}, ${b.name}`]),
    );
    const courseNames = new Map((courseIds.length ? await tx.select({ id: courses.id, title: courses.title }).from(courses).where(and(eq(courses.universityId, universityId), inArray(courses.id, courseIds))) : []).map((c) => [c.id, c.title]));
    // A department the viewer has no part in is not named to them.
    const namedDepts = r.all ? deptIds : deptIds.filter((id) => r.departmentIds.has(id));
    const deptNames = new Map((namedDepts.length ? await tx.select({ id: departments.id, name: departments.name }).from(departments).where(and(eq(departments.universityId, universityId), inArray(departments.id, namedDepts))) : []).map((d) => [d.id, d.name]));
    const seatBatch = new Map(seatRows.map((s) => [s.e.id, `${s.courseTitle}, ${s.batchName}`]));
    const orderOf = new Map(orderRows.map((x) => [x.o.id, { courseTitle: x.courseTitle, totalPaise: x.o.totalPaise }]));
    const first = record.displayName.trim().split(/\s+/)[0] || record.displayName;
    const name = (map: Map<string, string>) => (id: unknown) => (typeof id === "string" ? (map.get(id) ?? null) : null);

    // A seat puts the student in the batch's department in the same moment: the seat is the news, not that.
    const seatMoments = new Set(entries.filter((e) => e.entity === "enrolment" || e.entity === "order").map((e) => e.at.getTime()));
    const happened: StudentHappening[] = [];
    for (const e of entries) {
      if (e.action === "student.departments_add" && seatMoments.has(e.at.getTime())) continue;
      const text = tell(e.action, {
        first,
        studentNo: record.studentNo,
        source: record.source,
        who: e.actorUserId && e.actorUserId !== record.userId ? (e.actorName ?? null) : null,
        self: e.actorUserId === record.userId,
        data: dataOf(e),
        entityId: e.entityId,
        seesMoney,
        batch: name(batchNames),
        course: name(courseNames),
        department: name(deptNames),
        seatBatch: (id) => (id ? (seatBatch.get(id) ?? null) : null),
        order: (id) => (id ? (orderOf.get(id) ?? null) : null),
      });
      if (text) happened.push({ id: e.id, at: e.at, action: e.action, text });
    }

    // Why a seat ended is what the removal said, not whatever note the seat carried before.
    const reasons = new Map(entries.filter((e) => e.action === "enrolment.remove" && e.entityId).map((e) => [e.entityId!, str(dataOf(e).reason) || null]));
    for (const seat of seats) seat.note = seat.status === "ended" || seat.status === "cancelled" ? (reasons.get(seat.enrolmentId) ?? null) : null;
    const erased = record.status === "left" && (await wasErasedTx(tx, universityId, record.id));
    return { record, timezone, departments: depts, seats, orders: paid, happened, moreHappened, seesMoney, erased };
  });
}

export type JourneyStep = {
  key: "signed_up" | "paid" | "placed" | "first_class" | "certificate";
  /** done: behind them. now: the step they are on (shown in gold). ahead: still to come. skipped: never happened, and they are past it. */
  state: "done" | "now" | "ahead" | "skipped";
  /** The day it happened, or will (a first class to come), in the institute's time zone. */
  on: string | null;
  /** The first class's start time. */
  time?: string | null;
  /** What was paid; null for a viewer who may not see money. */
  paise?: number | null;
};

/**
 * The journey line of the student page: signed up, paid, placed, first class, certificate.
 * The step they are on is the one after the last they finished. `now` is the moment in the
 * institute's time zone; the certificate's date comes from whoever issues certificates.
 */
export function studentJourney(
  page: StudentPage,
  now: {
    date: string;
    time: string;
    certificateOn: string | null;
    /** A class they are known to have been in, when the register says so before the timetable does. */
    attendedOn?: string | null;
    /** A payment core holds no order for yet: paid on the website for a course that matches nothing in Zinny. */
    alsoPaid?: { at: Date; paise: number | null } | null;
  },
): JourneyStep[] {
  const day = (d: Date | null | undefined) => (d ? todayIn(page.timezone, d) : null);
  const payments = [...page.orders.filter((o) => o.paidAt).map((o) => ({ at: o.paidAt!, paise: o.totalPaise })), ...(now.alsoPaid ? [now.alsoPaid] : [])];
  const firstPaid = payments.sort((a, b) => a.at.getTime() - b.at.getTime())[0];
  // The seat the journey follows: the first live batch they hold or finished, else recordings, else a seat that has since ended.
  const byDate = (a: StudentSeat, b: StudentSeat) => (a.enrolledAt?.getTime() ?? 0) - (b.enrolledAt?.getTime() ?? 0);
  const held = page.seats.filter((s) => s.status === "active" || s.status === "completed");
  const seat = held.filter((s) => !s.recorded).sort(byDate)[0] ?? held.sort(byDate)[0] ?? page.seats.filter((s) => s.status === "ended" || s.status === "cancelled").sort(byDate)[0];
  const cls = seat?.firstClass ?? null;
  const classHeld = !!cls && (cls.date < now.date || (cls.date === now.date && cls.endTime <= now.time));
  const attended = classHeld || (!!seat && !!now.attendedOn);
  // Recordings have no class to go to.
  const noClass = !!seat && seat.recorded;
  const raw: (Omit<JourneyStep, "state"> & { done: boolean; never?: boolean })[] = [
    { key: "signed_up", done: true, on: day(page.record.createdAt) },
    { key: "paid", done: !!firstPaid, on: day(firstPaid?.at), paise: firstPaid?.paise ?? null },
    { key: "placed", done: !!seat, on: day(seat?.enrolledAt) },
    { key: "first_class", done: attended, never: noClass && !attended, on: classHeld || !now.attendedOn ? (cls?.date ?? null) : now.attendedOn, time: cls?.startTime ?? null },
    { key: "certificate", done: !!now.certificateOn, on: now.certificateOn },
  ];
  const last = raw.map((s) => s.done).lastIndexOf(true);
  // Someone who has left, or is alumni, is not on the way anywhere: nothing is gold.
  const onTheWay = page.record.status === "active";
  const current = onTheWay ? raw.findIndex((s, i) => i > last && !s.done && !s.never) : -1;
  return raw.map(({ done, never, ...step }, i) => ({ ...step, state: done ? "done" : i === current ? "now" : never || i < last ? "skipped" : "ahead" }));
}

/* ─────────────────────────── What staff can do (v2 step 3) ─────────────────────────── */

/**
 * The student's record, locked, for an action only the people who admit students may take:
 * an admin for anyone, a HOD for students of their own department (`user.admit` for one of
 * the student's departments). Anyone else is refused before anything is changed.
 */
async function managedStudentTx(tx: Tx, actor: Actor, studentId: string, opts: { everyDepartment?: boolean } = {}): Promise<StudentRecord> {
  const universityId = uni(actor);
  if (!UUID_RE.test(studentId)) throw new NotFoundError("Student");
  const [record] = await tx.select().from(students).where(and(eq(students.universityId, universityId), eq(students.id, studentId))).for("update");
  if (!record) throw new NotFoundError("Student");
  const depts = await tx
    .select({ departmentId: studentDepartments.departmentId })
    .from(studentDepartments)
    .where(and(eq(studentDepartments.universityId, universityId), eq(studentDepartments.userId, record.userId)));
  assertCan(actor, "user.admit", { universityId, departmentIds: depts.map((d) => d.departmentId) });
  // What changes the student's place in the whole institute (leaving, coming back) is for
  // someone who admits students to every department they are in: one HOD doesn't decide for another.
  if (opts.everyDepartment) for (const d of depts) assertCan(actor, "user.admit", { universityId, departmentIds: [d.departmentId] });
  return record;
}

const escHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The email that carries a sign-in link: plain text first, with a simple HTML version in the brand colours. */
function signInLinkEmail(o: { name: string; institute: string; sender: string; url: string; until: string }) {
  const first = o.name.trim().split(/\s+/)[0] || o.name;
  const subject = `Your sign-in link for ${o.institute}`;
  const lines = [
    `Hi ${first},`,
    `${o.sender} at ${o.institute} sent you this link. It signs you in to ${o.institute} on Zinny, with no password to type.`,
    o.url,
    `The link works once, until ${o.until}. If you were not expecting it, ignore this email: nothing happens unless the link is opened.`,
  ];
  const p = (t: string) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#14261f">${t}</p>`;
  const html = `<!doctype html><html><body style="margin:0;background:#faf6ea;font-family:Lexend,'Segoe UI',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf6ea;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fffdf7;border:1px solid #e8e0cc;border-radius:22px;padding:32px"><tr><td>
<p style="margin:0 0 24px;font-size:18px;font-weight:600;color:#0b5e4c">zinny</p>
${p(escHtml(lines[0]))}${p(escHtml(lines[1]))}
<p style="margin:24px 0"><a href="${escHtml(o.url)}" style="display:inline-block;background:#0b5e4c;color:#faf6ea;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:999px">Sign in to ${escHtml(o.institute)}</a></p>
<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#5d6b64">Or copy this link into your browser:<br><span style="word-break:break-all;color:#0b5e4c">${escHtml(o.url)}</span></p>
${p(escHtml(lines[3]))}
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text: lines.join("\n\n"), html };
}

/**
 * Emails the student a link that signs them in to this institute, once, within a day. For
 * the people who admit students: an admin for anyone, a HOD for their own department's.
 *
 * The link goes to the login's own email address and nowhere else, never to the institute's
 * copy of the email (which staff can edit), and it is never shown to the person who asked
 * for it: whoever holds a link can act as the student. It is made by the institute's system
 * actor, as every sign-in link is. A limited session can't ask for one, and a student who
 * has left gets none.
 */
export async function sendStudentSignInLink(actor: Actor, studentId: string): Promise<{ sentTo: string }> {
  if (actor.limitedSession) throw new ForbiddenError("Sign in with your password to send a sign-in link.");
  const universityId = uni(actor);
  const made = await withTenant(actor, async (tx) => {
    const record = await managedStudentTx(tx, actor, studentId);
    if (record.status === "left") throw new ConflictError(`${record.displayName} has left the institute. Bring them back first.`, "student_left");
    const [login] = await tx.select({ email: users.email }).from(users).where(eq(users.id, record.userId));
    if (!login?.email || /\.invalid$/i.test(login.email)) throw new ConflictError(`${record.displayName}'s login has no email address to send a link to.`, "no_email");
    const [u] = await tx.select({ name: universities.name, timezone: universities.timezone }).from(universities).where(eq(universities.id, universityId));
    // One link at a time, and not one a second: an earlier emailed link stops working when a new one is sent.
    const earlier = await tx
      .select({ id: signInLinks.id, createdAt: signInLinks.createdAt })
      .from(signInLinks)
      .where(and(eq(signInLinks.universityId, universityId), eq(signInLinks.studentId, record.id), eq(signInLinks.emailed, true), isNull(signInLinks.usedAt)));
    const now = new Date();
    if (earlier.some((l) => now.getTime() - l.createdAt.getTime() < SIGN_IN_LINK_PAUSE_MS)) {
      throw new ConflictError(`A link was sent to ${record.displayName} a moment ago. Wait a minute before sending another.`, "too_soon");
    }
    if (earlier.length) await tx.update(signInLinks).set({ usedAt: now }).where(inArray(signInLinks.id, earlier.map((l) => l.id)));
    const link = await createSignInLinkTx(tx, systemActorFor(universityId), record.id, { emailed: true, now });
    const until = new Intl.DateTimeFormat("en-IN", { timeZone: u?.timezone ?? "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(link.expiresAt).toLowerCase();
    // Sent before the trail says so: if the email can't go, nothing is saved and staff are told.
    await sendEmail({ to: login.email, ...signInLinkEmail({ name: record.displayName, institute: u?.name ?? "your institute", sender: actor.name, url: link.url, until }), kind: "security.sign_in_link", universityId });
    await audit(tx, actor, "student.sign_in_link_sent", "student", record.id, { userId: record.userId, expiresAt: link.expiresAt.toISOString() });
    return { to: login.email };
  });
  return { sentTo: maskEmail(made.to) };
}

/** How soon another link may be sent to the same student. A new link ends the one before it. */
const SIGN_IN_LINK_PAUSE_MS = 60_000;

/** The address a person signs in with is theirs, not the institute's copy: staff are shown enough to recognise it. "sneha@demo.edu" reads "sn•••@demo.edu". */
function maskEmail(email: string) {
  const at = email.lastIndexOf("@");
  if (at < 1) return "their email";
  return `${email.slice(0, Math.min(2, at))}•••${email.slice(at)}`;
}

/**
 * Signs the student out: any phone or browser they are signed in on asks them to sign in
 * again. For the people who admit students; a limited session can't.
 *
 * Every session ends when all this person is on Zinny is a learner at this institute. If
 * they are anything more (staff here, a parent, someone at another institute), only the
 * sessions that count inside this institute end, and `everywhere` is false: an institute
 * does not sign people out of the rest of Zinny.
 */
export async function signOutStudent(actor: Actor, studentId: string): Promise<{ everywhere: boolean }> {
  if (actor.limitedSession) throw new ForbiddenError("Sign in with your password to sign someone out.");
  const record = await withTenant(actor, async (tx) => {
    const r = await managedStudentTx(tx, actor, studentId);
    await audit(tx, actor, "student.sign_out", "student", r.id, { userId: r.userId });
    return r;
  });
  return revokeSessionsForStudentOf(record.userId, uni(actor));
}

/**
 * Marks a student as left: they can no longer open this institute's portal, and every record
 * (seats, attendance, marks, invoices, the student ID) stays as it is. Their student role
 * here is taken away, which is what closes the portal, and sessions that count only at this
 * institute end. For the people who admit students. Doing it twice changes nothing.
 */
export async function markStudentLeft(actor: Actor, studentId: string): Promise<StudentRecord> {
  const universityId = uni(actor);
  const out = await withTenant(actor, async (tx) => {
    const record = await managedStudentTx(tx, actor, studentId, { everyDepartment: true });
    if (record.status === "left") return { record, changed: false };
    const roles = await tx
      .update(roleAssignments)
      .set({ revokedAt: new Date() })
      .where(and(eq(roleAssignments.universityId, universityId), eq(roleAssignments.userId, record.userId), inArray(roleAssignments.role, [...STUDENT_ROLES]), isNull(roleAssignments.revokedAt)))
      .returning({ role: roleAssignments.role });
    const [after] = await tx.update(students).set({ status: "left", updatedAt: new Date() }).where(eq(students.id, record.id)).returning();
    await audit(tx, actor, "student.status", "student", record.id, { userId: record.userId, from: record.status, to: "left", roles: roles.map((r) => r.role) });
    await emit(tx, actor, "student.updated", { studentId: record.id, userId: record.userId, changed: ["status"] });
    return { record: after, changed: true };
  });
  if (out.changed) await revokeSessionsLimitedTo(out.record.userId, universityId);
  return out.record;
}

/**
 * Brings back a student who was marked as left: they are a student here again (or alumni, if
 * that is what they were), and the portal opens for them. For the people who admit students.
 */
export async function bringStudentBack(actor: Actor, studentId: string): Promise<StudentRecord> {
  const universityId = uni(actor);
  return withTenant(actor, async (tx) => {
    const record = await managedStudentTx(tx, actor, studentId, { everyDepartment: true });
    if (record.status !== "left") return record;
    // Erased at their own request: bringing back would undo it. They can be added afresh, as a new student.
    if (await wasErasedTx(tx, universityId, record.id)) {
      throw new ConflictError("This person's details were erased at their request, so they can't be brought back. Add them as a new student if they join again.", "erased");
    }
    // What they were before they left: the student role taken from them last.
    const [lost] = await tx
      .select({ role: roleAssignments.role })
      .from(roleAssignments)
      .where(and(eq(roleAssignments.universityId, universityId), eq(roleAssignments.userId, record.userId), inArray(roleAssignments.role, [...STUDENT_ROLES]), sql`${roleAssignments.revokedAt} is not null`))
      .orderBy(desc(roleAssignments.revokedAt))
      .limit(1);
    const role = (lost?.role ?? "student") as (typeof STUDENT_ROLES)[number];
    const was = role === "alumni" ? ("alumni" as const) : ("active" as const);
    const [has] = await tx
      .select({ id: roleAssignments.id })
      .from(roleAssignments)
      .where(and(eq(roleAssignments.universityId, universityId), eq(roleAssignments.userId, record.userId), inArray(roleAssignments.role, [...STUDENT_ROLES]), isNull(roleAssignments.revokedAt)));
    if (!has) {
      const [row] = await tx.insert(roleAssignments).values({ userId: record.userId, role, scopeType: "university", universityId, createdBy: actor.userId || null }).returning({ id: roleAssignments.id });
      await audit(tx, actor, "role.assign", "role_assignment", row.id, { userId: record.userId, role });
    }
    const [after] = await tx.update(students).set({ status: was, updatedAt: new Date() }).where(eq(students.id, record.id)).returning();
    await audit(tx, actor, "student.status", "student", record.id, { userId: record.userId, from: "left", to: was });
    await emit(tx, actor, "student.updated", { studentId: record.id, userId: record.userId, changed: ["status"] });
    return after;
  });
}

/** Whether the signed-in person was a student of this institute and has been marked as left: the portal shows them a plain notice. */
export async function hasLeftInstitute(actor: Actor): Promise<boolean> {
  if (!actor.universityId || !actor.userId) return false;
  return withTenant(actor, async (tx) => {
    const [r] = await tx.select({ id: students.id, status: students.status }).from(students).where(and(eq(students.universityId, actor.universityId!), eq(students.userId, actor.userId)));
    // Someone whose details were erased at their own request is not told "nothing has been deleted".
    return r?.status === "left" && !(await wasErasedTx(tx, actor.universityId!, r.id));
  });
}
