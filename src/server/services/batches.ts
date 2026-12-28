/**
 * Batches (PRD pages 5 and 7). Each batch needs a name, days and timings, start and
 * end date, seat limit and at least one faculty member. Faculty are assigned to
 * batches, not whole courses.
 */
import { and, asc, eq, exists, gt, gte, inArray, isNull, lt, lte, ne, or, sql, type SQL } from "drizzle-orm";
import type { Tx } from "@/db/client";
import {
  batchPastSlots,
  batchSlots,
  batchSwitchRequests,
  batches,
  courses,
  departments,
  enrolments,
  notifications,
  orders,
  roleAssignments,
  sessionOverrides,
  students,
  universities,
  users,
} from "@/db/schema";
import { assertCan, can, reach, type Actor, type Target } from "../authz/engine";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { addDays, earliestStart, formatDate, formatTime, isoWeekday, minutesNowIn, normaliseTime, timesOverlap, todayIn, toMinutes } from "../lib/dates";
import { audit, withTenant } from "../tenant";
import { batchDeleteBlockers } from "../registry";
import { clearFacultyFromSectionsTx } from "./batch-plan";
import { loadCourse } from "./courses";
import { hodsOf, notify } from "./notifications";
import { clashSentence } from "../lib/clashes";
import {
  changeOptions,
  changeTimingsFrom,
  classAhead,
  classNotOver,
  describeSlots,
  expandSessions,
  findClashes,
  latestOverrides,
  pastTimings,
  usualClasses,
  validateSlots,
  weeklyClashes,
  type Clash,
  type PastTimings,
  type ScheduledBatch,
  type Slot,
} from "./schedule";

const TEACHING_ROLES = ["hod", "permanent_faculty", "visiting_faculty"] as const;

function uni(actor: Actor) {
  return actor.universityId!;
}

export async function loadBatch(tx: Tx, universityId: string, batchId: string, opts: { lock?: boolean } = {}) {
  const q = tx.select().from(batches).where(eq(batches.id, batchId));
  const [batch] = opts.lock ? await q.for("update") : await q;
  if (!batch) throw new NotFoundError("Batch");
  const target: Target = { universityId, departmentIds: [batch.departmentId], batchIds: [batch.id] };
  return { batch, target };
}

/** Seats in use: paid students, holds that haven't run out yet, and accepted seats waiting for payment. */
export async function seatsTaken(tx: Tx, batchId: string, excludeEnrolmentId?: string): Promise<number> {
  const [{ n }] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(enrolments)
    .where(
      and(
        eq(enrolments.batchId, batchId),
        or(inArray(enrolments.status, ["active", "approved"]), and(eq(enrolments.status, "held"), gt(enrolments.holdExpiresAt, sql`now()`))),
        excludeEnrolmentId ? sql`${enrolments.id} <> ${excludeEnrolmentId}` : undefined,
      ),
    );
  return n;
}

/**
 * The weekly timings each batch had before its latest ones, oldest first (see PastTimings).
 * Anything that builds a ScheduledBatch for dated work (a timetable, a clash check) passes
 * these on as `earlier`; a label of the batch's timings needs only `batch_slots`.
 */
export async function pastTimingsOf(tx: Tx, batchIds: string[]): Promise<Map<string, PastTimings[]>> {
  if (batchIds.length === 0) return new Map();
  return pastTimings(await tx.select().from(batchPastSlots).where(inArray(batchPastSlots.batchId, batchIds)));
}

/** Batches with their timings, overrides and faculty — the input the timetable and clash check need. */
export async function scheduledBatches(tx: Tx, batchIds: string[]): Promise<(ScheduledBatch & { seatLimit: number; status: string; departmentId: string })[]> {
  if (batchIds.length === 0) return [];
  const rows = await tx
    .select({ batch: batches, courseTitle: courses.title })
    .from(batches)
    .innerJoin(courses, eq(courses.id, batches.courseId))
    .where(inArray(batches.id, batchIds))
    // A fixed order: classes at the same time list their batches the same way on every load.
    .orderBy(asc(batches.startDate), asc(courses.title), asc(batches.name), asc(batches.id));
  // In week order: clashes, timetables and timing labels walk the slots in this order, and a
  // table without ORDER BY comes back in whatever order its rows sit on disk.
  const slots = await tx.select().from(batchSlots).where(inArray(batchSlots.batchId, batchIds)).orderBy(asc(batchSlots.weekday), asc(batchSlots.startTime));
  const earlier = await pastTimingsOf(tx, batchIds);
  // The latest cancel or move for each date, and every extra class (see latestOverrides).
  const overrides = latestOverrides(await tx.select().from(sessionOverrides).where(inArray(sessionOverrides.batchId, batchIds)));
  const now = new Date();
  const faculty = await tx
    .select({ batchId: roleAssignments.batchId, name: users.name, endsAt: roleAssignments.endsAt })
    .from(roleAssignments)
    .innerJoin(users, eq(users.id, roleAssignments.userId))
    .where(and(inArray(roleAssignments.batchId, batchIds), isNull(roleAssignments.revokedAt)))
    // By name: "with A and B" reads the same every time, and the first named is always the same person.
    .orderBy(asc(users.name), asc(roleAssignments.createdAt));

  return rows.map(({ batch, courseTitle }) => ({
    batchId: batch.id,
    batchName: batch.name,
    courseId: batch.courseId,
    courseTitle,
    startDate: batch.startDate,
    endDate: batch.endDate,
    seatLimit: batch.seatLimit,
    status: batch.status,
    departmentId: batch.departmentId,
    joinUrl: batch.meetingUrl,
    slots: slots.filter((s) => s.batchId === batch.id).map((s) => ({ weekday: s.weekday, startTime: s.startTime, endTime: s.endTime })),
    earlier: earlier.get(batch.id) ?? [],
    overrides: overrides
      .filter((o) => o.batchId === batch.id)
      .map((o) => ({ date: o.date, kind: o.kind, newDate: o.newDate, startTime: o.startTime, endTime: o.endTime, note: o.note })),
    faculty: faculty.filter((f) => f.batchId === batch.id && (!f.endsAt || f.endsAt > now)).map((f) => f.name),
  }));
}

/** Students currently in a batch (for notifications). */
export async function studentsIn(tx: Tx, batchId: string): Promise<string[]> {
  const rows = await tx
    .select({ userId: enrolments.userId })
    .from(enrolments)
    .where(and(eq(enrolments.batchId, batchId), inArray(enrolments.status, ["active", "held"])));
  return rows.map((r) => r.userId);
}

/* ─────────────────────────── Students in two classes at once ─────────────────────────── */

/** A student of a batch whose weekly classes overlap another batch they are in. */
/**
 * A student's seats change one request at a time. Every transaction that gives a student a
 * seat takes this lock before it reads the seats they have, so two requests at the same
 * moment (two tabs, or staff and the student) can't each miss the other's seat and put the
 * student in two classes at once. Held until the transaction ends. Several students are
 * locked in one fixed order, so two bulk adds can't wait on each other.
 */
export async function lockStudentSeatsTx(tx: Tx, userIds: string | string[]) {
  const ids = [...new Set(typeof userIds === "string" ? [userIds] : userIds)].sort();
  for (const id of ids) await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`seats:${id}`}, 0))`);
}

export type DoubleBooked = {
  userId: string;
  name: string;
  /** The other batch, and when the two meet at the same time. */
  otherBatchId: string;
  otherBatchName: string;
  otherCourseTitle: string;
  clashes: Clash[];
};

/**
 * For every student with a seat in `batch` (active, or held and not run out), their other
 * live batches in other courses, with timings. One query per kind of thing, not per student.
 */
async function othersOfStudentsTx(tx: Tx, batch: { id: string; courseId: string; universityId: string }, opts: { lock?: boolean } = {}) {
  const [u] = await tx.select({ tz: universities.timezone }).from(universities).where(eq(universities.id, batch.universityId));
  const today = todayIn(u?.tz ?? "Asia/Kolkata");
  const live = or(eq(enrolments.status, "active"), and(eq(enrolments.status, "held"), gt(enrolments.holdExpiresAt, sql`now()`)));
  const here = await tx
    .select({ userId: enrolments.userId, name: users.name })
    .from(enrolments)
    .innerJoin(users, eq(users.id, enrolments.userId))
    .where(and(eq(enrolments.batchId, batch.id), live))
    .orderBy(asc(users.name));
  if (here.length === 0) return { here, pairs: [], sched: new Map<string, ScheduledBatch>(), today };
  // Before a change to this batch's timings is judged, its students' seats stand still (see lockStudentSeatsTx).
  if (opts.lock) await lockStudentSeatsTx(tx, here.map((h) => h.userId));
  const elsewhere = await tx
    .select({ userId: enrolments.userId, batchId: enrolments.batchId })
    .from(enrolments)
    .where(and(inArray(enrolments.userId, here.map((h) => h.userId)), live, sql`${enrolments.courseId} <> ${batch.courseId}`));
  const sched = new Map((await scheduledBatches(tx, [...new Set(elsewhere.map((e) => e.batchId))])).map((b) => [b.batchId, b as ScheduledBatch]));
  return { here, pairs: elsewhere, sched, today };
}

/**
 * Which of the batch's students clash, weekly, with which of their other batches, for the
 * batch timed as `timed`. Overlap that is already over doesn't count.
 */
function doubleBooked(timed: ScheduledBatch, data: Awaited<ReturnType<typeof othersOfStudentsTx>>): DoubleBooked[] {
  const nameOf = new Map(data.here.map((h) => [h.userId, h.name]));
  const out: DoubleBooked[] = [];
  for (const p of data.pairs) {
    const other = data.sched.get(p.batchId);
    if (!other) continue;
    const clashes = weeklyClashes(findClashes(timed, [other], { from: data.today }));
    if (clashes.length) out.push({ userId: p.userId, name: nameOf.get(p.userId) ?? "", otherBatchId: other.batchId, otherBatchName: other.batchName, otherCourseTitle: other.courseTitle, clashes });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.otherBatchName.localeCompare(b.otherBatchName));
}

/**
 * The batch's students who are also in another batch that meets at the same time. Nobody
 * can get into that position any more; these are students who were in both batches before
 * clashes became a firm rule (or whose other batch moved before that). Nobody is removed
 * automatically: the batch page lists them for staff to sort out. Needs `batch.update`.
 */
export async function studentsInTwoClasses(actor: Actor, batchId: string): Promise<DoubleBooked[]> {
  return withTenant(actor, async (tx) => {
    const { batch, target } = await loadBatch(tx, uni(actor), batchId);
    assertCan(actor, "batch.update", target);
    if (batch.recorded) return [];
    const [timed] = await scheduledBatches(tx, [batchId]);
    return doubleBooked(timed, await othersOfStudentsTx(tx, batch));
  });
}

export type FacultyInput = { userId: string; role: "permanent_faculty" | "visiting_faculty"; endsAt?: Date | null };

export async function addFacultyTx(tx: Tx, actor: Actor, batch: typeof batches.$inferSelect, f: FacultyInput) {
  // Must already teach in this department (added under Users → Teaching).
  const now = new Date();
  const roles = await tx
    .select()
    .from(roleAssignments)
    .where(
      and(
        eq(roleAssignments.userId, f.userId),
        eq(roleAssignments.departmentId, batch.departmentId),
        inArray(roleAssignments.role, [...TEACHING_ROLES]),
        isNull(roleAssignments.revokedAt),
      ),
    );
  const membership = roles.find((r) => !r.endsAt || r.endsAt > now);
  if (!membership) throw new ValidationError("Add this person to the department's teaching staff first.");
  // A visiting teacher stays visiting on the batch, with their end date, whatever a form sent
  // (admin redesign 4.4: the batch page's Faculty card always posted permanent_faculty).
  const role: FacultyInput["role"] = membership.role === "visiting_faculty" ? "visiting_faculty" : f.role;
  f = { ...f, role };
  // Visiting faculty can't outlast their department access.
  let endsAt = f.endsAt ?? null;
  if (f.role === "visiting_faculty") {
    endsAt = endsAt ?? membership.endsAt;
    if (!endsAt) throw new ValidationError("Visiting faculty need an access end date.");
    if (membership.endsAt && endsAt > membership.endsAt) endsAt = membership.endsAt;
  }
  const [existing] = await tx
    .select()
    .from(roleAssignments)
    .where(and(eq(roleAssignments.userId, f.userId), eq(roleAssignments.batchId, batch.id), isNull(roleAssignments.revokedAt)));
  if (existing) return existing;
  const [a] = await tx
    .insert(roleAssignments)
    .values({
      userId: f.userId,
      role: f.role,
      scopeType: "batch",
      universityId: batch.universityId,
      batchId: batch.id,
      endsAt,
      createdBy: actor.userId,
    })
    .returning();
  await audit(tx, actor, "batch.assign_faculty", "batch", batch.id, { userId: f.userId, role: f.role });
  return a;
}

export type BatchInput = {
  courseId: string;
  name: string;
  startDate: string;
  endDate: string;
  seatLimit: number;
  slots: Slot[];
  faculty: FacultyInput[];
  meetingUrl?: string | null;
  /** Faculty accept each student before they get a seat (the batch form ticks this by default). */
  approvalRequired?: boolean;
};

function validateBatch(input: Pick<BatchInput, "name" | "startDate" | "endDate" | "seatLimit">) {
  if (input.name.trim().length < 2) throw new ValidationError("Give the batch a name, like Weekday morning.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(input.endDate))
    throw new ValidationError("Pick a start and end date.");
  if (input.endDate < input.startDate) throw new ValidationError("End date must be on or after the start date.");
  if (!Number.isInteger(input.seatLimit) || input.seatLimit < 1) throw new ValidationError("Seat limit must be at least 1.");
}

/** Dates and size of a recorded batch: open-ended, so drip rules and seat counts never get in a buyer's way. */
const RECORDED = { name: "Recorded lessons", startDate: "2000-01-01", endDate: "2099-12-31", seatLimit: 2_147_483_647 };

/**
 * The hidden batch that marketplace buyers of a course are enrolled in. It has no classes
 * and is never offered for enrolment. The caller has checked permission on the course.
 */
export async function ensureRecordedBatch(tx: Tx, actor: Actor, course: { id: string; departmentId: string }) {
  const [existing] = await tx.select().from(batches).where(and(eq(batches.courseId, course.id), eq(batches.recorded, true)));
  if (existing) return existing;
  const [batch] = await tx
    .insert(batches)
    .values({ universityId: uni(actor), courseId: course.id, departmentId: course.departmentId, status: "closed", recorded: true, ...RECORDED })
    .returning();
  await audit(tx, actor, "batch.create", "batch", batch.id, { courseId: course.id, recorded: true });
  return batch;
}

export async function createBatch(actor: Actor, input: BatchInput) {
  checkBatchInput(input);
  return withTenant(actor, (tx) => createBatchTx(tx, actor, input));
}

/** Everything about a new batch that can be checked before touching the database. */
export function checkBatchInput(input: BatchInput) {
  validateBatch(input);
  const slotError = validateSlots(input.slots);
  if (slotError) throw new ValidationError(slotError);
  if (input.faculty.length === 0) throw new ValidationError("Assign at least one faculty member.");
}

/** createBatch inside a transaction the caller already holds (the quick course flow). */
export async function createBatchTx(tx: Tx, actor: Actor, input: BatchInput) {
  checkBatchInput(input);
  const { course } = await loadCourse(tx, uni(actor), input.courseId);
  assertCan(actor, "batch.create", { universityId: uni(actor), departmentIds: [course.departmentId] });
  const [batch] = await tx
    .insert(batches)
    .values({
      universityId: uni(actor),
      courseId: course.id,
      departmentId: course.departmentId,
      name: input.name.trim(),
      startDate: input.startDate,
      endDate: input.endDate,
      seatLimit: input.seatLimit,
      meetingUrl: input.meetingUrl?.trim() || null,
      approvalRequired: input.approvalRequired ?? false,
      status: "open",
    })
    .returning();
  await tx.insert(batchSlots).values(
    input.slots.map((s) => ({
      universityId: uni(actor),
      batchId: batch.id,
      weekday: s.weekday,
      startTime: normaliseTime(s.startTime),
      endTime: normaliseTime(s.endTime),
    })),
  );
  for (const f of input.faculty) await addFacultyTx(tx, actor, batch, f);
  await audit(tx, actor, "batch.create", "batch", batch.id, {
    courseId: course.id,
    name: batch.name,
    seatLimit: batch.seatLimit,
    timings: describeSlots(input.slots),
  });
  return batch;
}

export type BatchPatch = Partial<Pick<BatchInput, "name" | "startDate" | "endDate" | "seatLimit" | "slots" | "meetingUrl" | "approvalRequired">> & {
  status?: "open" | "closed" | "archived";
  /**
   * The day new weekly timings (`slots`) start, for a batch that is already running. Classes
   * before it keep the times they had. Left out: today, or tomorrow once one of today's
   * classes has started. A batch that hasn't begun has its timings replaced outright.
   */
  slotsFrom?: string;
};

/** The batch's usual classes that have started, oldest first. */
function heldClasses(b: ScheduledBatch, at: Now) {
  return expandSessions([b], b.startDate, at.today).filter((x) => x.kind === "regular" && !classAhead(x.date, x.startTime, at.today, at.minutes));
}

/**
 * For the timings form: the earliest day new weekly timings may start, or null while no class
 * has been held (new timings then simply replace the old ones). Needs `batch.update`.
 */
export async function timingsChangeDay(actor: Actor, batchId: string, opts: { now?: Date } = {}): Promise<string | null> {
  return withTenant(actor, async (tx) => {
    const { batch, target } = await loadBatch(tx, uni(actor), batchId);
    assertCan(actor, "batch.update", target);
    if (batch.recorded) return null;
    const [b] = await scheduledBatches(tx, [batchId]);
    const at = await nowAt(tx, uni(actor), opts.now);
    return heldClasses(b, at).length > 0 ? earliestTimingsChange(b, at) : null;
  });
}

/** The day new timings start when nobody picked one, and the earliest day that may be picked. */
export function earliestTimingsChange(b: ScheduledBatch, at: Now): string {
  const startedToday = usualClasses(b, at.today).some((s) => toMinutes(s.startTime) <= at.minutes);
  return startedToday ? addDays(at.today, 1) : at.today;
}

const slotKey = (s: Slot) => `${s.weekday}|${normaliseTime(s.startTime)}|${normaliseTime(s.endTime)}`;

/**
 * Changing timings or dates notifies every student in the batch; their timetable updates by
 * itself. A change that would put any of its students in two classes at once is refused
 * (code "clash"), naming them and the batch each would clash with, so staff can move them or
 * pick another time. Only clashes the change would create count: a student who is already in
 * two clashing batches doesn't stop an edit that leaves that as it was. Moving or adding a
 * single class (`addSessionOverride`) is never refused.
 *
 * Classes already held are never rewritten, because attendance is kept against a class's date
 * and start time. New timings for a running batch start on a day (`slotsFrom`, today at the
 * earliest) and every class before it keeps the times it had; and the batch's dates can't
 * move so that a class already held falls outside them.
 */
export async function updateBatch(actor: Actor, batchId: string, patch: BatchPatch, opts: { now?: Date } = {}) {
  if (patch.slots) {
    const e = validateSlots(patch.slots);
    if (e) throw new ValidationError(e);
  }
  return withTenant(actor, async (tx) => {
    const { batch, target } = await loadBatch(tx, uni(actor), batchId, { lock: true });
    assertCan(actor, "batch.update", target);
    const next = {
      name: patch.name ?? batch.name,
      startDate: patch.startDate ?? batch.startDate,
      endDate: patch.endDate ?? batch.endDate,
      seatLimit: patch.seatLimit ?? batch.seatLimit,
    };
    validateBatch(next);
    if (patch.seatLimit !== undefined) {
      const taken = await seatsTaken(tx, batchId);
      if (patch.seatLimit < taken) throw new ConflictError(`${taken} seats are already taken. The limit can't go below that.`);
    }
    await tx
      .update(batches)
      .set({
        ...next,
        ...(patch.meetingUrl !== undefined && { meetingUrl: patch.meetingUrl || null }),
        ...(patch.status && { status: patch.status }),
        ...(patch.approvalRequired !== undefined && { approvalRequired: patch.approvalRequired }),
      })
      .where(eq(batches.id, batchId));

    // The form always sends the timings: only a real change replaces them and tells students.
    if (patch.slots) {
      const old = await tx.select().from(batchSlots).where(eq(batchSlots.batchId, batchId));
      const same = old.length === patch.slots.length && old.map(slotKey).sort().join() === patch.slots.map(slotKey).sort().join();
      if (same) patch = { ...patch, slots: undefined };
    }
    const scheduleChanged = !!patch.slots || next.startDate !== batch.startDate || next.endDate !== batch.endDate;
    let timings: { slots: Slot[]; earlier: PastTimings[] } | null = null;
    let timingsFrom: string | null = null;
    if (scheduleChanged && !batch.recorded) {
      // The dates were just written above, the timings not yet: put the batch back as it was to compare.
      const [loaded] = await scheduledBatches(tx, [batchId]);
      const now: ScheduledBatch = { ...loaded, startDate: batch.startDate, endDate: batch.endDate };
      const at = await nowAt(tx, uni(actor), opts.now);

      // A class that has started keeps its place: the dates can't move to leave it outside them.
      const held = heldClasses(now, at);
      const dropped = held.filter((x) => x.date < next.startDate || x.date > next.endDate);
      if (dropped.length > 0) {
        const first = held[0].date;
        const last = held[held.length - 1].date;
        throw new ConflictError(
          dropped[0].date < next.startDate
            ? `This batch has held classes since ${formatDate(first)}, so it can't start later than that.`
            : `This batch has held classes up to ${formatDate(last)}, so it can't end before that.`,
          "classes_held",
        );
      }

      if (patch.slots) {
        const earliest = earliestTimingsChange(now, at);
        if (held.length === 0 && !patch.slotsFrom) {
          // Nothing has been held: the new timings are simply the batch's timings.
          timings = { slots: patch.slots, earlier: [] };
        } else {
          timingsFrom = patch.slotsFrom ?? earliest;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(timingsFrom)) throw new ValidationError("Choose the day the new timings start.");
          if (timingsFrom < earliest) {
            throw new ValidationError(
              earliest === at.today
                ? `New timings can start today (${formatDate(at.today)}) or later. Classes already held keep their times.`
                : `Today's class has already started, so new timings can start tomorrow (${formatDate(earliest)}) or later.`,
            );
          }
          if (timingsFrom > next.endDate) throw new ValidationError(`The batch ends on ${formatDate(next.endDate)}. Choose a day on or before that for the new timings to start.`);
          timings = changeTimingsFrom({ ...now, startDate: next.startDate, endDate: next.endDate }, patch.slots, timingsFrom);
        }
      }

      const then: ScheduledBatch = { ...loaded, startDate: next.startDate, endDate: next.endDate, ...(timings ?? {}) };
      const others = await othersOfStudentsTx(tx, batch, { lock: true });
      // A student who is in two clashing batches already doesn't stop an edit, unless it adds a day of overlap they didn't have.
      const already = new Set(doubleBooked(now, others).flatMap((d) => d.clashes.map((c) => `${d.userId} ${d.otherBatchId} ${c.weekday}`)));
      const created = doubleBooked(then, others)
        .map((d) => ({ ...d, clashes: d.clashes.filter((c) => !already.has(`${d.userId} ${d.otherBatchId} ${c.weekday}`)) }))
        .filter((d) => d.clashes.length > 0);
      if (created.length > 0) {
        const shown = created.slice(0, 8).map((d) => `${d.name} (${clashSentence(d.clashes, "it").replace(/^it clashes with /, "").replace(/\.$/, "")})`);
        const more = created.length > shown.length ? `; and ${created.length - shown.length} more` : "";
        const who = created.length === 1 ? "1 student" : `${created.length} students`;
        throw new ConflictError(
          `These ${patch.slots ? "timings" : "dates"} would put ${who} in two classes at once: ${shown.join("; ")}${more}. ${patch.slots ? "Pick another time" : "Pick other dates"}, or ask them to switch batch first.`,
          "clash",
          { students: created.map((d) => ({ userId: d.userId, name: d.name, clashesWith: `${d.otherCourseTitle} – ${d.otherBatchName}` })) },
        );
      }
    }
    if (patch.slots) {
      const stored = timings ?? { slots: patch.slots, earlier: [] };
      await tx.delete(batchSlots).where(eq(batchSlots.batchId, batchId));
      await tx.insert(batchSlots).values(
        stored.slots.map((s) => ({
          universityId: uni(actor),
          batchId,
          weekday: s.weekday,
          startTime: normaliseTime(s.startTime),
          endTime: normaliseTime(s.endTime),
        })),
      );
      await tx.delete(batchPastSlots).where(eq(batchPastSlots.batchId, batchId));
      const past = stored.earlier.flatMap((e) =>
        e.slots.map((x) => ({ universityId: uni(actor), batchId, until: e.until, weekday: x.weekday, startTime: normaliseTime(x.startTime), endTime: normaliseTime(x.endTime) })),
      );
      if (past.length > 0) await tx.insert(batchPastSlots).values(past);
    }
    if (scheduleChanged) {
      const [course] = await tx.select().from(courses).where(eq(courses.id, batch.courseId));
      await notify(tx, uni(actor), await studentsIn(tx, batchId), {
        kind: "timetable.changed",
        title: `${course.title}: ${next.name} timings changed`,
        body: patch.slots
          ? `New timings${timingsFrom ? ` from ${formatDate(timingsFrom)}` : ""}: ${describeSlots(patch.slots)}.`
          : `New dates: ${formatDate(next.startDate)} to ${formatDate(next.endDate)}.`,
        data: { batchId },
      });
    }
    await audit(tx, actor, "batch.update", "batch", batchId, { ...(patch as Record<string, unknown>), ...(timingsFrom ? { slotsFrom: timingsFrom } : {}) });
    return { timingsFrom };
  });
}

/**
 * Changes only the seat limit, at any point in the batch's life (even after it started or
 * ended). It can't go below the seats already taken.
 */
export async function setSeatLimit(actor: Actor, batchId: string, seatLimit: number) {
  if (!Number.isInteger(seatLimit) || seatLimit < 1) throw new ValidationError("Seat limit must be at least 1.");
  return withTenant(actor, async (tx) => {
    const { batch, target } = await loadBatch(tx, uni(actor), batchId, { lock: true });
    assertCan(actor, "batch.update", target);
    if (batch.recorded) throw new ConflictError("Marketplace buyers have no seat limit.");
    const taken = await seatsTaken(tx, batchId);
    if (seatLimit < taken) throw new ConflictError(`${taken} seats are already taken. The limit can't go below that.`);
    if (seatLimit === batch.seatLimit) return { seatLimit, taken };
    await tx.update(batches).set({ seatLimit }).where(eq(batches.id, batchId));
    await audit(tx, actor, "batch.seats", "batch", batchId, { from: batch.seatLimit, to: seatLimit });
    return { seatLimit, taken };
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Serialises changes to one batch's classes, so two saves at once can't both stand for a date. */
export async function lockOverrides(tx: Tx, batchId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`session_overrides:${batchId}`}, 0))`);
}

const day = (d: string) => formatDate(d, { weekday: true });
const span = (s: { startTime: string | null; endTime: string | null }) => `${formatTime(s.startTime ?? "")}–${formatTime(s.endTime ?? "")}`;
const spans = (slots: { startTime: string; endTime: string }[]) => slots.map(span).join(" and ");

type OverrideInput = { date: string; kind: "cancelled" | "rescheduled" | "extra"; newDate?: string; startTime?: string; endTime?: string; note?: string };
export type OverrideRow = typeof sessionOverrides.$inferSelect;
/** The institute's today and the minutes since its midnight. */
export type Now = { today: string; minutes: number };

/** The weekly timings a batch had before its latest ones, oldest first. */
export async function earlierOf(tx: Tx, batchId: string): Promise<PastTimings[]> {
  return (await pastTimingsOf(tx, [batchId])).get(batchId) ?? [];
}

/** A batch's dates and weekly timings, with the timings it had before: what `usualClasses` needs for any date. */
export async function timedOf(tx: Tx, batch: { id: string; startDate: string; endDate: string }) {
  return { startDate: batch.startDate, endDate: batch.endDate, slots: await slotsOf(tx, batch.id), earlier: await earlierOf(tx, batch.id) };
}

/** A batch's weekly slots, earliest first. */
export async function slotsOf(tx: Tx, batchId: string): Promise<Slot[]> {
  const rows = await tx.select().from(batchSlots).where(eq(batchSlots.batchId, batchId)).orderBy(asc(batchSlots.weekday), asc(batchSlots.startTime));
  return rows.map((s) => ({ weekday: s.weekday, startTime: s.startTime, endTime: s.endTime }));
}

/** The changes standing for one batch: the latest cancel or move per date, and every extra class. */
export async function standingChanges(tx: Tx, batchId: string): Promise<OverrideRow[]> {
  return latestOverrides(await tx.select().from(sessionOverrides).where(eq(sessionOverrides.batchId, batchId)));
}

export async function nowAt(tx: Tx, universityId: string, now = new Date()): Promise<Now> {
  const [u] = await tx.select({ timezone: universities.timezone }).from(universities).where(eq(universities.id, universityId));
  return { today: todayIn(u.timezone, now), minutes: minutesNowIn(u.timezone, now) };
}

const ahead = (now: Now, date: string, start: string) => classAhead(date, start, now.today, now.minutes);
const notOver = (now: Now, date: string, c: { startTime: string | null; endTime: string | null }) =>
  classNotOver(date, c.startTime ?? "00:00", c.endTime ?? "00:00", now.today, now.minutes);
const ended = (now: Now, date: string) => (date < now.today ? "has gone by" : "has ended");

/** A change that was taken back or replaced in the meantime. */
export class ChangeGoneError extends NotFoundError {
  constructor() {
    super("Change");
    this.message = "This change was taken back or replaced in the meantime. The list below shows the changes that stand.";
  }
}

/**
 * Cancel a date's class, move it, or add an extra one (holidays, make-up classes). A cancel or
 * move takes all of the date's usual classes, and replaces an earlier cancel or move of that
 * date: the latest change to a class is the one that stands, and students are told the class's
 * new state. Extra classes stand side by side. A cancel or move given the date a class was
 * moved to, on a day with no usual class, changes that moved class. A class can be cancelled or
 * moved until it has ended (a teacher who doesn't turn up), and a moved or extra class must be
 * ahead.
 */
export async function addSessionOverride(actor: Actor, batchId: string, input: OverrideInput) {
  if (input.kind !== "cancelled" && (!input.startTime || !input.endTime)) throw new ValidationError("Pick the new time.");
  if (input.kind !== "cancelled" && toMinutes(input.endTime!) <= toMinutes(input.startTime!))
    throw new ValidationError("The class must end after it starts. Check the times, for example 2 pm to 4 pm.");
  if (input.kind === "rescheduled" && !input.newDate) throw new ValidationError("Pick the new date.");
  return withTenant(actor, async (tx) => {
    const { batch, target } = await loadBatch(tx, uni(actor), batchId);
    assertCan(actor, "batch.update", target);
    await lockOverrides(tx, batch.id);
    const o = await addOverrideTx(tx, actor, batch, input);
    // A class moved or added on one date may overlap another class of a student (rule 13 is for
    // weekly timings only): it is never refused, only noted, and their timetable marks it.
    const on = o.kind === "rescheduled" ? o.newDate : o.kind === "extra" ? o.date : null;
    const overlaps = on && o.startTime && o.endTime ? await oneOffOverlapsTx(tx, batch, on, o.startTime, o.endTime) : [];
    return { ...o, overlaps };
  });
}

/** A student of the batch with another class at the same time as a one-off class, and that class. */
export type OneOffOverlap = { userId: string; name: string; with: string };

/** The batch's students who have another class (in another course) overlapping a one-off class on `date` from `start` to `end`. */
export async function oneOffOverlapsTx(tx: Tx, batch: typeof batches.$inferSelect, date: string, start: string, end: string): Promise<OneOffOverlap[]> {
  const data = await othersOfStudentsTx(tx, batch);
  const nameOf = new Map(data.here.map((h) => [h.userId, h.name]));
  const out: OneOffOverlap[] = [];
  for (const p of data.pairs) {
    const other = data.sched.get(p.batchId);
    if (!other) continue;
    const hit = expandSessions([other], date, date).find((x) => timesOverlap(x.startTime, x.endTime, start, end));
    if (hit) out.push({ userId: p.userId, name: nameOf.get(p.userId) ?? "", with: `${other.courseTitle}, ${other.batchName}` });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** "Riya Shah has another class then (Physics, Morning); their timetable marks it." for an action's message; "" with none. */
export function overlapNote(overlaps: OneOffOverlap[]): string {
  if (overlaps.length === 0) return "";
  const first = overlaps[0];
  if (overlaps.length === 1) return ` ${first.name} has another class then (${first.with}); their timetable marks it.`;
  return ` ${overlaps.length} students have another class then, ${first.name} among them (${first.with}); their timetables mark it.`;
}

/**
 * The work of addSessionOverride, with the batch's change lock held. `exact`: change this very
 * date (the original date of a moved class), without looking for a class moved there.
 */
async function addOverrideTx(tx: Tx, actor: Actor, batch: typeof batches.$inferSelect, input: OverrideInput, opts: { exact?: boolean } = {}) {
  const batchId = batch.id;
  const sched = await timedOf(tx, batch);
  const standing = await standingChanges(tx, batchId);
  const now = await nowAt(tx, uni(actor));
  const verb = input.kind === "cancelled" ? "cancel" : "move";
  let date = input.date;
  // The date's own standing cancel or move, if any.
  const own = (d: string) => standing.find((o) => o.kind !== "extra" && o.date === d);
  if (input.kind !== "extra" && !opts.exact && usualClasses(sched, date).length === 0) {
    // No usual class that day: the class meant is one moved there, changed by its original date,
    // or the date's own class if it was moved before the batch stopped meeting that day.
    // Classes moved here from another day (a class moved within its own day is the day's own change).
    const movedHere = standing.filter((o) => o.kind === "rescheduled" && o.newDate === date && o.date !== date);
    const mine = own(date);
    const ownMove = mine?.kind === "rescheduled" && mine.newDate ? mine : undefined;
    if (movedHere.length > 1)
      throw new ValidationError(`Classes from ${movedHere.map((o) => day(o.date)).join(" and ")} were moved to ${day(date)}. To ${verb} one, pick its original date.`);
    if (movedHere.length === 1 && ownMove) {
      const both = `${day(date)} has two changed classes: its own, moved to ${day(ownMove.newDate!)}, and the one moved there from ${day(movedHere[0].date)}.`;
      throw new ValidationError(
        input.kind === "cancelled"
          ? `${both} Use Cancel this class on the one you mean under Changes made.`
          : `${both} To move the one from ${day(movedHere[0].date)}, pick ${day(movedHere[0].date)} as the date.`,
      );
    }
    if (movedHere.length === 1) date = movedHere[0].date;
    else if (!ownMove) {
      const extras = standing.filter((o) => o.kind === "extra" && o.date === date);
      const open = extras.filter((o) => notOver(now, o.date, o));
      if (extras.length > 0 && open.length === 0)
        throw new ValidationError(`${day(date)} has only ${extras.length > 1 ? "extra classes, and they have" : "an extra class, and it has"} ${ended(now, date).replace("has ", "")}.`);
      if (open.length > 0) {
        const what = open.length > 1 ? "extra classes" : "an extra class";
        const it = open.length > 1 ? "one" : "it";
        throw new ValidationError(
          input.kind === "cancelled"
            ? `${day(date)} has only ${what}. To call ${it} off, take it back under Changes made.`
            : `${day(date)} has only ${what}. To move ${it}, take it back under Changes made and add an extra class at the new time.`,
        );
      }
      if (mine) throw new ValidationError(`The batch no longer meets on ${day(date)}, and that day is already cancelled.`);
      throw new ValidationError(`This batch has no class on ${day(date)} to ${verb}. Pick a date it has a class on.`);
    }
  }

  // A class can be taken off until it has ended; after that it stays as it is (its register may
  // be taken, and the plan's day numbers for days already taught would shift). A new class
  // (moved or extra) must be ahead.
  const usual = usualClasses(sched, date);
  const several = usual.length > 1;
  const current = own(date);
  if (input.kind === "extra") {
    if (!ahead(now, date, input.startTime!)) throw new ValidationError("Pick a date and time for the extra class that are still ahead.");
  } else {
    const done = verb === "cancel" ? "cancelled" : "moved";
    if (current?.kind === "rescheduled" && current.newDate) {
      if (!notOver(now, current.newDate, current))
        throw new ValidationError(`The class moved to ${day(current.newDate)} ${ended(now, current.newDate)}, so it can't be ${done} now.`);
    } else if (current?.kind === "cancelled") {
      // Already cancelled: a move makes it up later; a second cancel (a new note) only before its time has passed.
      const over = usual.filter((c) => !notOver(now, date, c));
      if (input.kind === "cancelled" && over.length > 0)
        throw new ValidationError(
          `${several ? "The classes" : "The class"} on ${day(date)} ${several ? "are" : "is"} already cancelled, and ${
            several ? `the ${formatTime(over[0].startTime)} class` : "it"
          } ${ended(now, date)}. To make it up, choose Move class for this date and a new time.`,
        );
    } else {
      const over = usual.filter((c) => !notOver(now, date, c));
      if (over.length > 0)
        throw new ValidationError(
          date < now.today
            ? `${several ? "The classes" : "The class"} on ${day(date)} ${several ? "have" : "has"} gone by, so ${several ? "they" : "it"} can't be ${done} now.`
            : several
              ? `The ${formatTime(over[0].startTime)} class on ${day(date)} has ended, and a ${verb} takes all of that day's classes, so they can't be ${done} now.`
              : `The class on ${day(date)} has ended, so it can't be ${done} now.`,
        );
    }
    if (input.kind === "rescheduled" && !ahead(now, input.newDate!, input.startTime!)) throw new ValidationError("Pick a new date and time that are still ahead.");
  }

  // A cancel or move replaces the earlier cancel or move of the same date.
  const replaced =
    input.kind === "extra"
      ? []
      : await tx
          .delete(sessionOverrides)
          .where(and(eq(sessionOverrides.batchId, batchId), eq(sessionOverrides.date, date), sql`${sessionOverrides.kind} <> 'extra'`))
          .returning();
  const [o] = await tx
    .insert(sessionOverrides)
    .values({
      universityId: uni(actor),
      batchId,
      date,
      kind: input.kind,
      newDate: input.newDate ?? null,
      startTime: input.startTime ? normaliseTime(input.startTime) : null,
      endTime: input.endTime ? normaliseTime(input.endTime) : null,
      note: input.note ?? null,
      createdBy: actor.userId,
    })
    .returning();

  const [course] = await tx.select().from(courses).where(eq(courses.id, batch.courseId));
  const [before] = latestOverrides(replaced);
  const movedBefore = before?.kind === "rescheduled" && before.newDate ? before.newDate : null;
  const cls = several ? "classes" : "class";
  const title =
    input.kind === "cancelled"
      ? movedBefore
        ? `${course.title}: the class moved to ${day(movedBefore)} is cancelled`
        : `${course.title}: ${cls} on ${day(date)} ${several ? "are" : "is"} cancelled`
      : input.kind === "rescheduled"
        ? `${course.title}: ${cls} on ${day(date)} moved to ${day(input.newDate!)}, ${span(o)}`
        : `${course.title}: extra class on ${day(date)}, ${span(o)}`;
  const was = input.kind === "rescheduled" && movedBefore && movedBefore !== input.newDate ? `It is no longer on ${day(movedBefore)}.` : "";
  // The day students may now think is off (the day the class was on until now): name the
  // classes that still run then, so nobody skips them.
  const offDay = input.kind === "extra" ? null : (movedBefore ?? date);
  const stillOn: string[] = [];
  if (offDay && offDay >= now.today) {
    const gone = new Set(replaced.map((r) => r.id));
    const offUsual = usualClasses(sched, offDay);
    const usualOn = offUsual.filter((c) => notOver(now, offDay, c));
    if (offDay !== date && usualOn.length > 0 && !standing.some((s) => s.kind !== "extra" && s.date === offDay))
      stillOn.push(`the usual ${usualOn.length > 1 ? "classes" : "class"}, ${spans(usualOn)}`);
    for (const s of standing) {
      if (gone.has(s.id) || !notOver(now, offDay, s)) continue;
      if (s.kind === "rescheduled" && s.newDate === offDay && s.date !== date) stillOn.push(`the class moved from ${day(s.date)}, ${span(s)}`);
      if (s.kind === "extra" && s.date === offDay) stillOn.push(`the extra class, ${span(s)}`);
    }
  }
  const body = [was, stillOn.length ? `Still on for ${day(offDay!)}: ${stillOn.join(" and ")}.` : "", input.note ?? ""].filter(Boolean).join(" ");
  await notify(tx, uni(actor), await studentsIn(tx, batchId), { kind: "timetable.changed", title, body, data: { batchId } });
  await audit(tx, actor, "batch.override", "batch", batchId, {
    id: o.id,
    ...(input as Record<string, unknown>),
    date,
    ...(date !== input.date ? { askedFor: input.date } : {}),
    ...(replaced.length > 0
      ? { replaced: replaced.map((r) => ({ id: r.id, date: r.date, kind: r.kind, newDate: r.newDate, startTime: r.startTime, endTime: r.endTime, note: r.note })) }
      : {}),
  });
  return o;
}

export type SessionChange = {
  id: string;
  date: string;
  kind: "cancelled" | "rescheduled" | "extra";
  newDate: string | null;
  startTime: string | null;
  endTime: string | null;
  note: string | null;
  createdAt: Date;
  /** The date's usual classes, which a cancel or move takes. */
  usual: { startTime: string; endTime: string }[];
  /** None of the classes it touches has ended, so it can be taken back. */
  takeBack: boolean;
  /** A moved class that hasn't ended, which can be called off. */
  cancelMoved: boolean;
  /** Why it can't be taken back, when it can't. */
  whyItStays: string | null;
};

/** The changes standing for a batch's classes (the latest per date, and extra classes), by date. Needs `batch.update`. */
export async function listSessionChanges(actor: Actor, batchId: string): Promise<SessionChange[]> {
  return withTenant(actor, async (tx) => {
    const { batch, target } = await loadBatch(tx, uni(actor), batchId);
    assertCan(actor, "batch.update", target);
    const sched = await timedOf(tx, batch);
    const now = await nowAt(tx, uni(actor));
    return (await standingChanges(tx, batch.id))
      .map((o) => {
        const usual = usualClasses(sched, o.date);
        const options = changeOptions(o, usual, now.today, now.minutes);
        return {
          id: o.id,
          date: o.date,
          kind: o.kind,
          newDate: o.newDate,
          startTime: o.startTime,
          endTime: o.endTime,
          note: o.note,
          createdAt: o.createdAt,
          usual: usual.map((s) => ({ startTime: s.startTime, endTime: s.endTime })),
          ...options,
          whyItStays: options.takeBack ? null : whyItStays(o, usual, now, options.cancelMoved),
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? ""));
  });
}

/** Loads a standing change of this batch for taking back or calling off, with the lock held. */
async function changeToUndo(tx: Tx, batch: typeof batches.$inferSelect, changeId: string, universityId: string) {
  const [change] = UUID.test(changeId)
    ? await tx.select().from(sessionOverrides).where(and(eq(sessionOverrides.id, changeId), eq(sessionOverrides.batchId, batch.id)))
    : [];
  // Only a change that still stands: one replaced by a later change to its date is gone.
  if (!change || !(await standingChanges(tx, batch.id)).some((o) => o.id === change.id)) throw new ChangeGoneError();
  const usual = usualClasses(await timedOf(tx, batch), change.date);
  const now = await nowAt(tx, universityId);
  return { change, usual, now, ...changeOptions(change, usual, now.today, now.minutes) };
}

/** Why a standing change can't be taken back now, for its row and for a refusal. */
export function whyItStays(change: OverrideRow, usual: Slot[], now: Now, cancelMoved: boolean): string {
  const on = day(change.date);
  if (change.kind === "extra") return `The extra class on ${on} ${ended(now, change.date)}, so it can't be taken off.`;
  const moved = change.kind === "rescheduled" ? change.newDate : null;
  if (moved && !cancelMoved) return `The class moved to ${day(moved)} ${ended(now, moved)}, so this change can't be taken back.`;
  // The date's usual classes can't come back: there are none, or one of them has ended.
  const over = usual.filter((c) => !notOver(now, change.date, c));
  const why =
    usual.length === 0
      ? `The batch no longer has a usual class on ${on}`
      : change.date < now.today || over.length === usual.length
        ? `The usual ${usual.length > 1 ? "class times" : "class time"} on ${on} ${usual.length > 1 ? "have" : "has"} passed`
        : `The ${formatTime(over[0].startTime)} class on ${on} has ended, and taking back brings the whole day back`;
  return moved
    ? `${why}, so the class can't go back to that day. You can still cancel the class moved to ${day(moved)}.`
    : `${why}, so its cancel can't be taken back.`;
}

/**
 * Takes a change back, before the classes it touches have ended. A cancel or move: the
 * date's usual classes are back (any earlier change to that date goes too). An extra class: it
 * is off. Students are told. Returns the change taken back, with how many usual classes came
 * back. Needs `batch.update`.
 */
export async function removeSessionChange(actor: Actor, batchId: string, changeId: string): Promise<OverrideRow & { usualCount: number }> {
  return withTenant(actor, async (tx) => {
    const { batch, target } = await loadBatch(tx, uni(actor), batchId);
    assertCan(actor, "batch.update", target);
    await lockOverrides(tx, batch.id);
    const { change, usual, now, takeBack, cancelMoved } = await changeToUndo(tx, batch, changeId, uni(actor));
    if (!takeBack) throw new ValidationError(whyItStays(change, usual, now, cancelMoved));
    const removed =
      change.kind === "extra"
        ? await tx.delete(sessionOverrides).where(eq(sessionOverrides.id, change.id)).returning()
        : await tx
            .delete(sessionOverrides)
            .where(and(eq(sessionOverrides.batchId, batch.id), eq(sessionOverrides.date, change.date), sql`${sessionOverrides.kind} <> 'extra'`))
            .returning();
    const [course] = await tx.select().from(courses).where(eq(courses.id, batch.courseId));
    const back = usual.length > 1 ? `classes on ${day(change.date)} are back on as usual` : `class on ${day(change.date)} is back on as usual`;
    const title =
      change.kind === "extra"
        ? `${course.title}: the extra class on ${day(change.date)} is off`
        : change.kind === "rescheduled" && change.newDate
          ? `${course.title}: ${back}, not on ${day(change.newDate)}`
          : `${course.title}: ${back}`;
    await notify(tx, uni(actor), await studentsIn(tx, batch.id), { kind: "timetable.changed", title, body: "", data: { batchId: batch.id } });
    await audit(tx, actor, "batch.override_remove", "batch", batch.id, {
      removed: removed.map((r) => ({ id: r.id, date: r.date, kind: r.kind, newDate: r.newDate, startTime: r.startTime, endTime: r.endTime, note: r.note })),
    });
    return { ...change, usualCount: usual.length };
  });
}

/**
 * Calls off a moved class until it has ended, even once its original date is past: stored as a
 * cancel of the original date, which replaces the move. Students are told. Needs `batch.update`.
 */
export async function cancelMovedClass(actor: Actor, batchId: string, changeId: string): Promise<OverrideRow> {
  return withTenant(actor, async (tx) => {
    const { batch, target } = await loadBatch(tx, uni(actor), batchId);
    assertCan(actor, "batch.update", target);
    await lockOverrides(tx, batch.id);
    const { change, now, cancelMoved } = await changeToUndo(tx, batch, changeId, uni(actor));
    if (change.kind !== "rescheduled" || !change.newDate) throw new ValidationError("Only a moved class can be cancelled here.");
    if (!cancelMoved) throw new ValidationError(`The class moved to ${day(change.newDate)} ${ended(now, change.newDate)}, so it can't be cancelled now.`);
    // This very date: its own usual classes may have changed since the move.
    await addOverrideTx(tx, actor, batch, { date: change.date, kind: "cancelled" }, { exact: true });
    return change;
  });
}

export async function assignFaculty(actor: Actor, batchId: string, f: FacultyInput) {
  return withTenant(actor, async (tx) => {
    const { batch, target } = await loadBatch(tx, uni(actor), batchId);
    assertCan(actor, "batch.assign_faculty", target);
    return addFacultyTx(tx, actor, batch, f);
  });
}

/**
 * A batch always keeps at least one faculty member. Sections this person taught are left
 * without faculty; their titles come back so the caller can say so.
 */
export async function removeFaculty(actor: Actor, batchId: string, userId: string) {
  return withTenant(actor, async (tx) => {
    const { target } = await loadBatch(tx, uni(actor), batchId);
    assertCan(actor, "batch.assign_faculty", target);
    const left = await teacherLeavesBatchTx(tx, batchId, userId);
    if (!left) throw new NotFoundError("Faculty on this batch");
    await tx
      .update(roleAssignments)
      .set({ revokedAt: new Date() })
      .where(and(eq(roleAssignments.batchId, batchId), eq(roleAssignments.userId, userId), isNull(roleAssignments.revokedAt)));
    await audit(tx, actor, "batch.remove_faculty", "batch", batchId, { userId, ...(left.sections.length > 0 && { sectionsLeftWithoutFaculty: left.sections }) });
    return { sectionsWithoutFaculty: left.sections };
  });
}

/** The refusal when the last teacher would leave a batch. */
export const LAST_TEACHER = "A batch needs at least one teacher. Add someone else to the batch first, then take this teacher off.";

/**
 * Before a teacher leaves a batch, whichever page does it (the batch's Faculty, or People's
 * Remove role through revokeRole): the batch keeps at least one current teacher (ConflictError
 * "last_teacher"), and the sections this person taught are left without a teacher. Locks the
 * batch row, so two removals at once can't take off both of its last two teachers. Returns
 * null when the person isn't a current teacher of the batch (nothing to keep), else the titles
 * of the sections left without a teacher. The caller revokes the assignment.
 */
export async function teacherLeavesBatchTx(tx: Tx, batchId: string, userId: string): Promise<{ sections: string[] } | null> {
  const [batch] = await tx.select().from(batches).where(eq(batches.id, batchId)).for("update");
  if (!batch) return null;
  const now = new Date();
  const current = (await tx.select().from(roleAssignments).where(and(eq(roleAssignments.batchId, batchId), isNull(roleAssignments.revokedAt)))).filter(
    (a) => !a.endsAt || a.endsAt > now,
  );
  if (!current.some((a) => a.userId === userId)) return null;
  if (!current.some((a) => a.userId !== userId)) throw new ConflictError(LAST_TEACHER, "last_teacher");
  const cleared = await clearFacultyFromSectionsTx(tx, batch, userId);
  return { sections: cleared.sections };
}

/** Batches of one course for the admin panel: timings, seats left and faculty. */
export async function listBatches(actor: Actor, courseId: string) {
  return withTenant(actor, async (tx) => {
    const { target } = await loadCourse(tx, uni(actor), courseId);
    const r = reach(actor, "batch.view", uni(actor));
    const all = await tx.select({ id: batches.id }).from(batches).where(and(eq(batches.courseId, courseId), eq(batches.recorded, false))).orderBy(asc(batches.startDate));
    // Faculty only see their own batches; HOD and admin see all of them.
    const ids = all
      .map((b) => b.id)
      .filter((id) => r.all || target.departmentIds!.some((d) => r.departmentIds.has(d)) || r.batchIds.has(id));
    if (ids.length === 0) assertCan(actor, "batch.view", target);
    const sched = await scheduledBatches(tx, ids);
    const incharges = ids.length
      ? await tx.select({ batchId: batches.id, name: users.name }).from(batches).innerJoin(users, eq(users.id, batches.inchargeUserId)).where(inArray(batches.id, ids))
      : [];
    const out = [];
    for (const b of sched) {
      const taken = await seatsTaken(tx, b.batchId);
      const incharge = incharges.find((i) => i.batchId === b.batchId)?.name ?? null;
      out.push({ ...b, timings: describeSlots(b.slots), seatsTaken: taken, seatsLeft: Math.max(0, b.seatLimit - taken), incharge });
    }
    return out.sort(
      (a, b) => a.startDate.localeCompare(b.startDate) || earliestStart(a.slots).localeCompare(earliestStart(b.slots)) || a.batchName.localeCompare(b.batchName),
    );
  });
}

/** Students in a batch (faculty "own students"). */
export async function batchRoster(actor: Actor, batchId: string) {
  return withTenant(actor, async (tx) => {
    const { target } = await loadBatch(tx, uni(actor), batchId);
    assertCan(actor, "enrolment.view", target);
    return tx
      .select({ userId: users.id, name: users.name, email: users.email, status: enrolments.status, enrolledAt: enrolments.enrolledAt })
      .from(enrolments)
      .innerJoin(users, eq(users.id, enrolments.userId))
      .where(and(eq(enrolments.batchId, batchId), inArray(enrolments.status, ["active", "held", "approved", "completed"])))
      .orderBy(users.name);
  });
}

/**
 * Daily job: warn HODs when a batch is about to lose all its faculty because visiting
 * faculty access is ending. Runs per university under row-level security.
 */
export async function facultyExpiryAlerts(actor: Actor, withinDays = 14) {
  return withTenant(actor, async (tx) => {
    const now = new Date();
    const horizon = new Date(now.getTime() + withinDays * 86_400_000);
    const [u] = await tx.select({ tz: universities.timezone }).from(universities).where(eq(universities.id, uni(actor)));
    const open = await tx.select().from(batches).where(inArray(batches.status, ["open", "closed"]));
    const alerts: { batchId: string; batchName: string; lastAccessEnds: Date }[] = [];
    // One query for every batch's faculty, instead of one per batch.
    const assignments = open.length
      ? await tx
          .select()
          .from(roleAssignments)
          .where(and(inArray(roleAssignments.batchId, open.map((b) => b.id)), isNull(roleAssignments.revokedAt)))
      : [];
    const facultyOf = new Map<string, typeof assignments>();
    for (const a of assignments) facultyOf.set(a.batchId!, [...(facultyOf.get(a.batchId!) ?? []), a]);
    for (const b of open) {
      const fac = (facultyOf.get(b.id) ?? []).filter((a) => !a.endsAt || a.endsAt > now);
      if (fac.length === 0 || fac.some((a) => !a.endsAt || a.endsAt > horizon)) continue;
      const last = new Date(Math.max(...fac.map((a) => a.endsAt!.getTime())));
      // The last day of access is a day where the institute is, like the batch's own dates.
      const lastDay = todayIn(u?.tz ?? "Asia/Kolkata", last);
      if (b.endDate < lastDay) continue; // batch ends first — fine
      alerts.push({ batchId: b.id, batchName: b.name, lastAccessEnds: last });
      // Remind at most once a week per batch.
      const [recent] = await tx
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.kind, "batch.faculty_expiring"),
            sql`${notifications.data}->>'batchId' = ${b.id}`,
            gt(notifications.createdAt, new Date(now.getTime() - 7 * 86_400_000)),
          ),
        )
        .limit(1);
      if (recent) continue;
      const [course] = await tx.select().from(courses).where(eq(courses.id, b.courseId));
      await notify(tx, uni(actor), await hodsOf(tx, b.departmentId), {
        kind: "batch.faculty_expiring",
        title: `${course.title}: ${b.name} needs a new faculty member`,
        body: `Visiting faculty access ends on ${formatDate(lastDay)}, before the batch ends on ${formatDate(b.endDate)}.`,
        data: { batchId: b.id },
      });
    }
    return alerts;
  });
}

/** Everything the batch page needs. */
export async function getBatchDetail(actor: Actor, batchId: string) {
  return withTenant(actor, async (tx) => {
    const { batch, target } = await loadBatch(tx, uni(actor), batchId);
    assertCan(actor, "batch.view", target);
    const [course] = await tx.select().from(courses).where(eq(courses.id, batch.courseId));
    const [sched] = await scheduledBatches(tx, [batchId]);
    const now = new Date();
    const [u] = await tx.select({ tz: universities.timezone }).from(universities).where(eq(universities.id, uni(actor)));
    // `endsOn`: the last day of a teacher's access (visiting faculty), as a day where the institute is.
    const faculty = (
      await tx
        .select({ userId: users.id, name: users.name, role: roleAssignments.role, endsAt: roleAssignments.endsAt })
        .from(roleAssignments)
        .innerJoin(users, eq(users.id, roleAssignments.userId))
        .where(and(eq(roleAssignments.batchId, batchId), isNull(roleAssignments.revokedAt)))
        .orderBy(asc(users.name))
    )
      .filter((f) => !f.endsAt || f.endsAt > now)
      .map((f) => ({ ...f, endsOn: f.endsAt ? todayIn(u?.tz ?? "Asia/Kolkata", f.endsAt) : null }));
    const taken = await seatsTaken(tx, batchId);
    const [incharge] = batch.inchargeUserId ? await tx.select({ userId: users.id, name: users.name }).from(users).where(eq(users.id, batch.inchargeUserId)) : [];
    return { batch, course, schedule: sched, faculty, seatsTaken: taken, target, incharge: incharge ?? null };
  });
}

/* ─────────────────────────── Every batch in reach (admin redesign, part 6) ─────────────────────────── */

/** Where a batch is in its dates, in the institute's time zone. */
export type BatchPhase = "upcoming" | "running" | "ended";

export type InstituteBatchFilters = {
  /** Course title or batch name. */
  q?: string;
  phase?: BatchPhase;
  departmentId?: string;
  courseId?: string;
  /** Batches this person teaches. */
  teacherId?: string;
  /** Archived batches are left out unless asked for. */
  includeArchived?: boolean;
};

export type BatchTeacher = { userId: string; name: string; role: "permanent_faculty" | "visiting_faculty"; endsAt: Date | null };

export type InstituteBatch = {
  batchId: string;
  name: string;
  courseId: string;
  courseTitle: string;
  departmentId: string;
  departmentName: string;
  startDate: string;
  endDate: string;
  status: "draft" | "open" | "closed" | "archived";
  phase: BatchPhase;
  slots: Slot[];
  /** "Mon, Wed 9 am to 11 am". */
  timings: string;
  seatLimit: number;
  /** Students with a seat (active). */
  taken: number;
  /** Seats held while someone pays, or accepted and waiting for payment. */
  held: number;
  teachers: BatchTeacher[];
  /** The batch has a class link of its own. */
  hasLink: boolean;
  approvalRequired: boolean;
};

const FACULTY_ROLES = ["permanent_faculty", "visiting_faculty"] as const;

/**
 * Live classes › Batches: every batch the person can see (`reach("batch.view")`: the admin and
 * the Board everything, a HOD their departments, faculty their own batches), across all
 * courses, with timings, seats and teachers. A course's recorded batch (marketplace buyers)
 * has no classes and is left out. A fixed number of queries, however many batches.
 */
export async function instituteBatches(actor: Actor, filters: InstituteBatchFilters = {}): Promise<{ today: string; batches: InstituteBatch[] }> {
  const universityId = uni(actor);
  const r = reach(actor, "batch.view", universityId);
  return withTenant(actor, async (tx) => {
    const [u] = await tx.select({ tz: universities.timezone }).from(universities).where(eq(universities.id, universityId));
    const today = todayIn(u?.tz ?? "Asia/Kolkata");
    if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0) return { today, batches: [] };
    // A typed % or _ means itself, not "anything".
    const q = filters.q?.trim().toLowerCase().replace(/[\\%_]/g, "\\$&");
    const now = new Date();
    const conds: (SQL | undefined)[] = [
      eq(batches.recorded, false),
      filters.includeArchived ? undefined : ne(batches.status, "archived"),
      filters.departmentId ? eq(batches.departmentId, filters.departmentId) : undefined,
      filters.courseId ? eq(batches.courseId, filters.courseId) : undefined,
      filters.phase === "upcoming" ? gt(batches.startDate, today) : undefined,
      filters.phase === "running" ? and(lte(batches.startDate, today), gte(batches.endDate, today)) : undefined,
      filters.phase === "ended" ? lt(batches.endDate, today) : undefined,
      q ? or(sql`lower(${courses.title}) like ${`%${q}%`}`, sql`lower(${batches.name}) like ${`%${q}%`}`) : undefined,
      filters.teacherId
        ? exists(
            tx
              .select({ one: sql`1` })
              .from(roleAssignments)
              .where(
                and(
                  eq(roleAssignments.batchId, batches.id),
                  eq(roleAssignments.userId, filters.teacherId),
                  inArray(roleAssignments.role, [...FACULTY_ROLES]),
                  isNull(roleAssignments.revokedAt),
                  or(isNull(roleAssignments.endsAt), gt(roleAssignments.endsAt, now)),
                ),
              ),
          )
        : undefined,
      r.all
        ? undefined
        : or(r.departmentIds.size ? inArray(batches.departmentId, [...r.departmentIds]) : undefined, r.batchIds.size ? inArray(batches.id, [...r.batchIds]) : undefined),
    ];
    const rows = await tx
      .select({ batch: batches, courseTitle: courses.title, departmentName: departments.name })
      .from(batches)
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .innerJoin(departments, eq(departments.id, batches.departmentId))
      .where(and(...conds))
      .orderBy(asc(courses.title), asc(batches.startDate), asc(batches.name), asc(batches.id));
    if (rows.length === 0) return { today, batches: [] };
    const ids = rows.map((x) => x.batch.id);
    const [slots, counts, faculty] = await Promise.all([
      tx.select().from(batchSlots).where(inArray(batchSlots.batchId, ids)).orderBy(asc(batchSlots.weekday), asc(batchSlots.startTime)),
      tx
        .select({
          batchId: enrolments.batchId,
          active: sql<number>`count(*) filter (where ${enrolments.status} = 'active')::int`,
          held: sql<number>`count(*) filter (where ${enrolments.status} = 'approved' or (${enrolments.status} = 'held' and ${enrolments.holdExpiresAt} > now()))::int`,
        })
        .from(enrolments)
        .where(inArray(enrolments.batchId, ids))
        .groupBy(enrolments.batchId),
      tx
        .select({ batchId: roleAssignments.batchId, userId: users.id, name: users.name, role: roleAssignments.role, endsAt: roleAssignments.endsAt })
        .from(roleAssignments)
        .innerJoin(users, eq(users.id, roleAssignments.userId))
        .where(and(inArray(roleAssignments.batchId, ids), inArray(roleAssignments.role, [...FACULTY_ROLES]), isNull(roleAssignments.revokedAt)))
        .orderBy(asc(users.name), asc(roleAssignments.createdAt)),
    ]);
    const slotsOf = new Map<string, Slot[]>();
    for (const s of slots) slotsOf.set(s.batchId, [...(slotsOf.get(s.batchId) ?? []), { weekday: s.weekday, startTime: s.startTime, endTime: s.endTime }]);
    const countOf = new Map(counts.map((c) => [c.batchId, c]));
    const teachersOf = new Map<string, BatchTeacher[]>();
    for (const f of faculty) {
      if (f.endsAt && f.endsAt <= now) continue;
      const list = teachersOf.get(f.batchId!) ?? [];
      if (!list.some((t) => t.userId === f.userId)) list.push({ userId: f.userId, name: f.name, role: f.role as BatchTeacher["role"], endsAt: f.endsAt });
      teachersOf.set(f.batchId!, list);
    }
    return {
      today,
      batches: rows.map(({ batch, courseTitle, departmentName }) => {
        const own = slotsOf.get(batch.id) ?? [];
        const c = countOf.get(batch.id);
        return {
          batchId: batch.id,
          name: batch.name,
          courseId: batch.courseId,
          courseTitle,
          departmentId: batch.departmentId,
          departmentName,
          startDate: batch.startDate,
          endDate: batch.endDate,
          status: batch.status,
          phase: batch.startDate > today ? "upcoming" : batch.endDate < today ? "ended" : "running",
          slots: own,
          timings: own.length ? describeSlots(own) : "",
          seatLimit: batch.seatLimit,
          taken: c?.active ?? 0,
          held: c?.held ?? 0,
          teachers: teachersOf.get(batch.id) ?? [],
          hasLink: !!batch.meetingUrl?.trim(),
          approvalRequired: batch.approvalRequired,
        };
      }),
    };
  });
}

/** A teacher the New batch sheet offers: department teaching staff, visiting ones with their access end date. */
export type BatchFormTeacher = { id: string; name: string; visiting: boolean; endsOn: string | null };

export type NewBatchOptions = {
  today: string;
  /** Courses this person may add a batch to (batch.create on the course's department). */
  courses: { id: string; title: string; departmentId: string; departmentName: string }[];
  /** Each of those departments' teaching staff, and whether this person may add teachers there. */
  departments: { id: string; staff: BatchFormTeacher[]; canAddTeachers: boolean }[];
  defaults: { startDate: string; endDate: string };
};

/**
 * What Live classes › Batches' New batch sheet offers (admin redesign 4.4): the courses this
 * person may add a batch to, each department's teaching staff (visiting faculty with the day
 * their access ends), and dates starting next Monday for 12 weeks. The batch itself is made by
 * createBatchWithTeachers, the course page's own service.
 */
export async function newBatchOptions(actor: Actor): Promise<NewBatchOptions> {
  const universityId = uni(actor);
  const r = reach(actor, "batch.create", universityId);
  return withTenant(actor, async (tx) => {
    const [u] = await tx.select({ tz: universities.timezone }).from(universities).where(eq(universities.id, universityId));
    const today = todayIn(u?.tz ?? "Asia/Kolkata");
    // Next Monday, for 12 weeks (the course page's defaults).
    const start = addDays(today, (8 - isoWeekday(today)) % 7 || 7);
    const defaults = { startDate: start, endDate: addDays(start, 12 * 7 - 1) };
    if (!r.all && r.departmentIds.size === 0) return { today, courses: [], departments: [], defaults };
    const list = await tx
      .select({ id: courses.id, title: courses.title, departmentId: courses.departmentId, departmentName: departments.name })
      .from(courses)
      .innerJoin(departments, eq(departments.id, courses.departmentId))
      .where(and(ne(courses.status, "archived"), r.all ? undefined : inArray(courses.departmentId, [...r.departmentIds])))
      .orderBy(asc(courses.title));
    const deptIds = [...new Set(list.map((c) => c.departmentId))];
    const now = new Date();
    const staff = deptIds.length
      ? (
          await tx
            .select({ departmentId: roleAssignments.departmentId, id: users.id, name: users.name, role: roleAssignments.role, endsAt: roleAssignments.endsAt })
            .from(roleAssignments)
            .innerJoin(users, eq(users.id, roleAssignments.userId))
            .where(and(isNull(roleAssignments.revokedAt), eq(roleAssignments.scopeType, "department"), inArray(roleAssignments.role, [...TEACHING_ROLES]), inArray(roleAssignments.departmentId, deptIds)))
            .orderBy(asc(users.name))
        ).filter((s) => !s.endsAt || s.endsAt > now)
      : [];
    const manages = (departmentId: string) => can(actor, "user.manage_roles", { universityId }) || can(actor, "user.manage_roles", { universityId, departmentIds: [departmentId] });
    return {
      today,
      courses: list,
      departments: deptIds.map((id) => {
        const people = new Map<string, BatchFormTeacher>();
        for (const s of staff.filter((x) => x.departmentId === id)) {
          const prev = people.get(s.id);
          // Visiting only when every teaching role they hold here is visiting; then the latest end date.
          const visiting = (prev?.visiting ?? true) && s.role === "visiting_faculty";
          const ends = visiting ? [prev?.endsOn ?? null, s.endsAt ? todayIn(u?.tz ?? "Asia/Kolkata", s.endsAt) : null].filter(Boolean).sort().pop() ?? null : null;
          people.set(s.id, { id: s.id, name: s.name, visiting, endsOn: ends });
        }
        return { id, staff: [...people.values()], canAddTeachers: manages(id) };
      }),
      defaults,
    };
  });
}


/* ─────────────────────────── The batch workspace (admin redesign, part 8) ─────────────────────────── */

export type RosterStudent = {
  enrolmentId: string;
  userId: string;
  /** The institute's own copy of the name (rule 11), else the account's. */
  name: string;
  email: string;
  studentNo: string | null;
  /** How they became a student here: website, staff, import, joining code or marketplace. */
  source: string | null;
  status: "active" | "held" | "approved" | "completed";
  enrolledAt: Date | null;
};

/**
 * The batch's students for the workspace's Students tab, each with the seat (enrolment) that
 * Move to another batch and Remove from batch act on, their student ID and how they became a
 * student. Needs `enrolment.view` on the batch.
 */
export async function batchStudents(actor: Actor, batchId: string): Promise<RosterStudent[]> {
  return withTenant(actor, async (tx) => {
    const { target } = await loadBatch(tx, uni(actor), batchId);
    assertCan(actor, "enrolment.view", target);
    const rows = await tx
      .select({
        enrolmentId: enrolments.id,
        userId: users.id,
        account: users.name,
        email: users.email,
        status: enrolments.status,
        enrolledAt: enrolments.enrolledAt,
        record: students.displayName,
        studentNo: students.studentNo,
        source: students.source,
        contactEmail: students.contactEmail,
      })
      .from(enrolments)
      .innerJoin(users, eq(users.id, enrolments.userId))
      .leftJoin(students, and(eq(students.userId, enrolments.userId), eq(students.universityId, enrolments.universityId)))
      .where(and(eq(enrolments.batchId, batchId), inArray(enrolments.status, ["active", "held", "approved", "completed"])));
    return rows
      .map((r) => ({
        enrolmentId: r.enrolmentId,
        userId: r.userId,
        name: r.record ?? r.account,
        email: r.contactEmail ?? r.email,
        studentNo: r.studentNo,
        source: r.source,
        status: r.status as RosterStudent["status"],
        enrolledAt: r.enrolledAt,
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId));
  });
}

/**
 * Deletes a batch that never had a student: no seat, request or order of any kind ever pointed
 * at it. Anything else is archived instead, so attendance, marks and invoices keep their batch.
 * Needs `batch.delete` on the batch.
 */
export async function deleteBatch(actor: Actor, batchId: string): Promise<{ name: string; courseId: string }> {
  return withTenant(actor, async (tx) => {
    const { batch, target } = await loadBatch(tx, uni(actor), batchId, { lock: true });
    assertCan(actor, "batch.delete", target);
    if (batch.recorded) throw new ConflictError("This is how marketplace buyers hold the recordings. It can't be deleted.", "recorded");
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(enrolments).where(eq(enrolments.batchId, batchId));
    if (n > 0)
      throw new ConflictError(
        `${n === 1 ? "A student has" : `${n} students have`} been in this batch, so it can't be deleted: their attendance and records point to it. Archive it instead.`,
        "has_students",
      );
    const [{ paid }] = await tx.select({ paid: sql<number>`count(*)::int` }).from(orders).where(eq(orders.batchId, batchId));
    if (paid > 0) throw new ConflictError("An order points to this batch, so it can't be deleted. Archive it instead.", "has_orders");
    const [{ asked }] = await tx
      .select({ asked: sql<number>`count(*)::int` })
      .from(batchSwitchRequests)
      .where(or(eq(batchSwitchRequests.fromBatchId, batchId), eq(batchSwitchRequests.toBatchId, batchId)));
    if (asked > 0)
      throw new ConflictError(
        `${asked === 1 ? "A student has" : `${asked} students have`} asked to switch into or out of this batch, so it can't be deleted. Archive it instead.`,
        "has_requests",
      );
    // Modules' records that hang on the batch (a listing, a fee plan, a test set for it) would
    // go with it: each module says why it can't go, and core never reads their tables.
    const reasons: string[] = [];
    for (const b of batchDeleteBlockers()) {
      const why = await b.reason(tx, { id: batchId, courseId: batch.courseId });
      if (why) reasons.push(why);
    }
    if (reasons.length > 0) throw new ConflictError(`This batch can't be deleted: ${listAnd(reasons)}. Archive it instead.`, "in_use");
    await tx.delete(batches).where(eq(batches.id, batchId));
    await audit(tx, actor, "batch.delete", "batch", batchId, { name: batch.name, courseId: batch.courseId });
    return { name: batch.name, courseId: batch.courseId };
  });
}

function listAnd(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/* ─────────────────────────── Teachers in two classes at once (admin redesign, part 8) ─────────────────────────── */

export type TeacherClash = {
  userId: string;
  name: string;
  /** The two batches, and when they meet at the same time. */
  batches: [{ batchId: string; label: string; departmentId: string }, { batchId: string; label: string; departmentId: string }];
  clashes: Clash[];
};

/**
 * Teachers booked in two classes at once: a current teacher of two batches (in reach for
 * `batch.view`) whose weekly timings overlap on days both still meet, or whose one-off class
 * (moved or extra) lands on the other's class from today on. A warning only, never a refusal:
 * rule 13 covers students, and appendix B (19) leaves teachers to the owner. Each pair once.
 */
export async function teacherClashes(actor: Actor, opts: { batchId?: string } = {}): Promise<TeacherClash[]> {
  return withTenant(actor, async (tx) => {
    const r = reach(actor, "batch.view", uni(actor));
    if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0) return [];
    const [u] = await tx.select({ tz: universities.timezone }).from(universities).where(eq(universities.id, uni(actor)));
    const today = todayIn(u?.tz ?? "Asia/Kolkata");
    const list = (
      await tx
        .select({ id: batches.id, departmentId: batches.departmentId })
        .from(batches)
        .where(and(eq(batches.universityId, uni(actor)), eq(batches.recorded, false), ne(batches.status, "archived")))
    ).filter((b) => r.all || r.departmentIds.has(b.departmentId) || r.batchIds.has(b.id));
    if (list.length < 2) return [];
    const dept = new Map(list.map((b) => [b.id, b.departmentId]));
    const now = new Date();
    const teaching = (
      await tx
        .select({ userId: roleAssignments.userId, batchId: roleAssignments.batchId, endsAt: roleAssignments.endsAt, name: users.name })
        .from(roleAssignments)
        .innerJoin(users, eq(users.id, roleAssignments.userId))
        .where(and(inArray(roleAssignments.batchId, list.map((b) => b.id)), isNull(roleAssignments.revokedAt)))
    ).filter((a) => !a.endsAt || a.endsAt > now);
    const byTeacher = new Map<string, { name: string; batchIds: Set<string> }>();
    for (const a of teaching) {
      const t = byTeacher.get(a.userId) ?? { name: a.name, batchIds: new Set<string>() };
      t.batchIds.add(a.batchId!);
      byTeacher.set(a.userId, t);
    }
    const busy = [...byTeacher.values()].filter((t) => t.batchIds.size > 1);
    if (busy.length === 0) return [];
    const sched = new Map((await scheduledBatches(tx, [...new Set(busy.flatMap((t) => [...t.batchIds]))])).map((b) => [b.batchId, b]));
    const out: TeacherClash[] = [];
    for (const [userId, t] of byTeacher) {
      // In a fixed order (course, then batch): each pair reads the same way every time, its times the
      // second batch's (narrowed to one batch: the other batch's, so the page can say "which meets …").
      const name = (id: string) => `${sched.get(id)!.courseTitle}\u0000${sched.get(id)!.batchName}\u0000${id}`;
      const ids = [...t.batchIds].filter((id) => sched.has(id) && sched.get(id)!.endDate >= today).sort((x, y) => name(x).localeCompare(name(y)));
      for (let i = 0; i < ids.length; i++)
        for (let j = i + 1; j < ids.length; j++) {
          const a = sched.get(ids[i])!;
          const b = sched.get(ids[j])!;
          if (opts.batchId && a.batchId !== opts.batchId && b.batchId !== opts.batchId) continue;
          // The times are the other batch's: the second's, or, narrowed to the second, the first's.
          const [mine, other] = opts.batchId === b.batchId ? [b, a] : [a, b];
          const clashes = findClashes(mine, [other], { from: today }).filter((c) => !c.date || c.date >= today);
          if (clashes.length === 0) continue;
          const label = (x: ScheduledBatch) => ({ batchId: x.batchId, label: `${x.courseTitle}, ${x.batchName}`, departmentId: dept.get(x.batchId)! });
          out.push({ userId, name: t.name, batches: [label(a), label(b)], clashes });
        }
    }
    return out.sort((x, y) => x.name.localeCompare(y.name) || x.batches[0].label.localeCompare(y.batches[0].label));
  });
}
