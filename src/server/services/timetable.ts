/**
 * Student timetable (PRD page 6): built automatically from the batches a student
 * picked. Nothing is stored — it is computed on every request, so a batch switch
 * or a timing change shows up instantly.
 */
import { and, eq, exists, gt, gte, inArray, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { batches, enrolments, parentLinks, roleAssignments, sessionOverrides, universities, users } from "@/db/schema";
import { assertCan, can, isActive, reach, type Actor } from "../authz/engine";
import { NotFoundError } from "../errors";
import { addDays, minutesNowIn, toMinutes, todayIn, weekStart } from "../lib/dates";
import { withTenant } from "../tenant";
import { annotateWithPlansTx } from "./batch-plan";
import { scheduledBatches } from "./batches";
import { expandSessions, markClashes, usualClasses, type Session } from "./schedule";

async function tzOf(tx: Tx, universityId: string) {
  const [u] = await tx.select({ tz: universities.timezone }).from(universities).where(eq(universities.id, universityId));
  return u?.tz ?? "Asia/Kolkata";
}

export async function studentTimetable(actor: Actor, range?: { from: string; to: string }, forUserId?: string) {
  const ownerUserId = forUserId ?? actor.userId;
  if (ownerUserId === actor.userId) {
    assertCan(actor, "self.view_learning", { universityId: actor.universityId!, ownerUserId });
  } else {
    assertCan(actor, "parent.view_child", { universityId: actor.universityId! });
  }
  return withTenant(actor, async (tx) => {
    if (ownerUserId !== actor.userId) {
      const [link] = await tx
        .select()
        .from(parentLinks)
        .where(and(eq(parentLinks.parentUserId, actor.userId), eq(parentLinks.studentUserId, ownerUserId)));
      if (!link) throw new NotFoundError("Student");
    }
    const tz = await tzOf(tx, actor.universityId!);
    const today = todayIn(tz);
    const from = range?.from ?? weekStart(today);
    const to = range?.to ?? addDays(from, 6);
    const rows = await tx
      .select({ batchId: enrolments.batchId })
      .from(enrolments)
      .where(and(eq(enrolments.userId, ownerUserId), eq(enrolments.status, "active")));
    const sched = await scheduledBatches(tx, rows.map((r) => r.batchId));
    // Classes of two batches at the same time are marked: a class moved or added on one date, or batches joined before clashes became a firm rule.
    return { today, nowMinutes: minutesNowIn(tz), from, to, sessions: markClashes(await annotateWithPlansTx(tx, actor.universityId!, sched, expandSessions(sched, from, to))) };
  });
}

/** The classes still to come: later days, and today's classes that haven't ended yet (institute time). */
export function stillToCome<S extends Pick<Session, "date" | "endTime">>(sessions: S[], today: string, nowMinutes: number): S[] {
  return sessions.filter((s) => s.date > today || (s.date === today && toMinutes(s.endTime) > nowMinutes));
}

/** Faculty see the classes of the batches they teach, each with its section; `taughtByMe` marks their own sections. */
export async function facultyTimetable(actor: Actor, range?: { from: string; to: string }) {
  return withTenant(actor, async (tx) => {
    const now = new Date();
    const mine = (
      await tx
        .select()
        .from(roleAssignments)
        .where(
          and(
            eq(roleAssignments.userId, actor.userId),
            eq(roleAssignments.scopeType, "batch"),
            inArray(roleAssignments.role, ["permanent_faculty", "visiting_faculty"]),
            isNull(roleAssignments.revokedAt),
          ),
        )
    ).filter((a) => !a.endsAt || a.endsAt > now);
    const today = todayIn(await tzOf(tx, actor.universityId!));
    const from = range?.from ?? weekStart(today);
    const to = range?.to ?? addDays(from, 6);
    // Only batches they may still open: a role that hasn't started yet or lost "view" shows nothing.
    const sched = (await scheduledBatches(tx, [...new Set(mine.map((a) => a.batchId!))])).filter((b) =>
      can(actor, "batch.view", { universityId: actor.universityId!, departmentIds: [b.departmentId], batchIds: [b.batchId] }),
    );
    return { today, from, to, sessions: await annotateWithPlansTx(tx, actor.universityId!, sched, expandSessions(sched, from, to), actor.userId) };
  });
}

/* ─────────────── The whole institute's timetable (admin redesign, part 6) ─────────────── */

export type TimetableFilters = {
  departmentId?: string;
  courseId?: string;
  batchId?: string;
  /** Batches this person teaches. */
  teacherId?: string;
  /** Only the classes the person teaches: the batches they teach, less sections another teacher takes. */
  mine?: boolean;
};

/** A usual class that won't happen on its date: cancelled, or moved to another day. */
export type OffClass = {
  batchId: string;
  batchName: string;
  courseId: string;
  courseTitle: string;
  date: string;
  startTime: string;
  endTime: string;
  kind: "cancelled" | "moved";
  /** The day it moved to. */
  movedTo: string | null;
  note: string | null;
};

export type InstituteTimetable = { today: string; from: string; to: string; sessions: Session[]; off: OffClass[] };

/** Batch roles that make someone a batch's teacher. */
const TEACHES = new Set(["permanent_faculty", "visiting_faculty"]);

/**
 * Live classes › Timetable: every class of every batch in reach for `batch.view` (the admin and
 * the Board everything, a HOD their departments, faculty their own batches), generalised from
 * facultyTimetable. Each class carries its plan (day number, section, topic, who teaches it),
 * and `off` lists the usual classes cancelled or moved away, so a week can show them struck
 * through. Recorded batches (marketplace buyers) have no classes and are left out. The default
 * range is this week, Monday to Sunday, in the institute's time zone.
 */
export async function instituteTimetable(actor: Actor, range?: { from: string; to: string }, filters: TimetableFilters = {}): Promise<InstituteTimetable> {
  const universityId = actor.universityId!;
  const r = reach(actor, "batch.view", universityId);
  return withTenant(actor, async (tx) => {
    const today = todayIn(await tzOf(tx, universityId));
    const from = range?.from ?? weekStart(today);
    const to = range?.to ?? addDays(from, 6);
    const empty = { today, from, to, sessions: [], off: [] };
    if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0) return empty;
    const now = new Date();
    // The batches they teach, from the roles they hold right now.
    const taught = filters.mine
      ? [...new Set(actor.assignments.filter((a) => isActive(a, now) && a.universityId === universityId && a.scopeType === "batch" && TEACHES.has(a.role) && a.batchId).map((a) => a.batchId!))]
      : null;
    if (taught && taught.length === 0) return empty;
    const conds: (SQL | undefined)[] = [
      eq(batches.recorded, false),
      ne(batches.status, "archived"),
      // A batch meets in the range by its own dates, or through a class moved or added there,
      // which may fall after its last day (addSessionOverride allows later dates).
      or(and(lte(batches.startDate, to), gte(batches.endDate, from)), overridesIn(tx, from, to)),
      filters.departmentId ? eq(batches.departmentId, filters.departmentId) : undefined,
      filters.courseId ? eq(batches.courseId, filters.courseId) : undefined,
      filters.batchId ? eq(batches.id, filters.batchId) : undefined,
      taught ? inArray(batches.id, taught) : undefined,
      filters.teacherId
        ? exists(
            tx
              .select({ one: sql`1` })
              .from(roleAssignments)
              .where(
                and(
                  eq(roleAssignments.batchId, batches.id),
                  eq(roleAssignments.userId, filters.teacherId),
                  inArray(roleAssignments.role, ["permanent_faculty", "visiting_faculty"]),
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
    const ids = (await tx.select({ id: batches.id }).from(batches).where(and(...conds))).map((b) => b.id);
    const sched = await scheduledBatches(tx, ids);
    let sessions = await annotateWithPlansTx(tx, universityId, sched, expandSessions(sched, from, to), actor.userId);
    // A class with no plan has no section: it counts as theirs, since they teach the batch.
    if (taught) sessions = sessions.filter((s) => s.taughtByMe || !s.section);
    const off: OffClass[] = [];
    for (const b of sched) {
      for (const o of b.overrides ?? []) {
        if (o.kind === "extra" || o.date < from || o.date > to) continue;
        for (const slot of usualClasses(b, o.date)) {
          off.push({
            batchId: b.batchId,
            batchName: b.batchName,
            courseId: b.courseId,
            courseTitle: b.courseTitle,
            date: o.date,
            startTime: slot.startTime,
            endTime: slot.endTime,
            kind: o.kind === "rescheduled" ? "moved" : "cancelled",
            movedTo: o.kind === "rescheduled" ? o.newDate : null,
            note: o.note,
          });
        }
      }
    }
    off.sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime) || a.courseTitle.localeCompare(b.courseTitle) || a.batchName.localeCompare(b.batchName));
    return { today, from, to, sessions, off };
  });
}

/**
 * A batch has a class moved or added into the range: a moved class's new day, or an extra
 * class's day, between `from` and `to`. For a range query on `batches` (correlated on its id).
 */
function overridesIn(tx: Tx, from: string, to: string): SQL {
  return exists(
    tx
      .select({ one: sql`1` })
      .from(sessionOverrides)
      .where(
        and(
          eq(sessionOverrides.batchId, batches.id),
          or(
            and(eq(sessionOverrides.kind, "extra"), gte(sessionOverrides.date, from), lte(sessionOverrides.date, to)),
            and(eq(sessionOverrides.kind, "rescheduled"), gte(sessionOverrides.newDate, from), lte(sessionOverrides.newDate, to)),
          ),
        ),
      ),
  );
}

/** Students linked to this parent (read-only view, PRD page 7). */
export async function myChildren(actor: Actor) {
  assertCan(actor, "parent.view_child", { universityId: actor.universityId! });
  return withTenant(actor, (tx) =>
    tx
      .select({ id: users.id, name: users.name })
      .from(parentLinks)
      .innerJoin(users, eq(users.id, parentLinks.studentUserId))
      .where(eq(parentLinks.parentUserId, actor.userId)),
  );
}
