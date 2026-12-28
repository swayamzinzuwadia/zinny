/**
 * Read-only views for staff: a batch's attendance (every class with % present, each
 * student's %, students below the threshold), the course's Live classes tab, today's
 * classes for faculty, and the dashboard card. Lists are narrowed with `reach`.
 */
import { assertCan, batchLite, can, courseTarget, getCourseLite, peopleLite, reach, scheduledBatches, withTenant, type Actor, type BatchLite, type PersonLite } from "@/server/core";
import { NotFoundError } from "@/server/errors";
import { classSpan, clockFor, evaluateBatches, firstClassDay, liveRowFor, meetsBetween, meetingLinkFor, sessionKey, tallyStudents, thresholdFor, rowsFor, type EvaluatedSession, type StudentTally } from "./engine";
import { batchesInReach, reachesAboveBatch, reachesAny, uniOf, type ScopedBatch } from "./scope";
import { addDays, isUuid, MIN_CLASSES_FOR_ALERT, minDate, startable, weekStart } from "./time";
import { eq } from "drizzle-orm";
import { departments } from "@/db/schema";
import { liveAlerts } from "./schema";

/* ─────────────── One batch ─────────────── */

export type StudentRow = StudentTally & { person: PersonLite; below: boolean; current: boolean };

export type BatchAttendance = {
  batch: BatchLite;
  courseTitle: string;
  tz: string;
  today: string;
  threshold: number;
  /** Classes held so far (newest first), and the next few. */
  past: EvaluatedSession[];
  upcoming: EvaluatedSession[];
  students: StudentRow[];
  /** Present and late over everything recorded, across the batch. */
  overall: number | null;
  recordedClasses: number;
  /** Classes that have ended without anyone starting, joining or marking them in Zinny. */
  unrecordedClasses: number;
  canMark: boolean;
  canUnlock: boolean;
  canManage: boolean;
};

/** Everything the batch's attendance page and section show. */
export async function batchAttendance(actor: Actor, batchId: string, now = new Date()): Promise<BatchAttendance> {
  if (!isUuid(batchId)) throw new NotFoundError("Batch");
  return withTenant(actor, async (tx) => {
    const batch = await batchLite(tx, batchId);
    assertCan(actor, "attendance.view", batch.target);
    const [sched] = await scheduledBatches(tx, [batchId]);
    const clock = await clockFor(tx, now);
    const threshold = await thresholdFor(tx);
    // From the batch's first class to its last, one moved or added outside its own dates included.
    const span = classSpan(sched);
    const { sessions, rosters } = await evaluateBatches(tx, [sched], span.from, minDate(addDays(clock.today, 14), span.to), clock);
    const past = sessions.filter((s) => s.state === "ended" || s.state === "live").reverse();
    const upcoming = sessions.filter((s) => s.state === "upcoming" || s.state === "open").slice(0, 5);
    const roster = rosters.get(batchId) ?? [];
    const tallies = tallyStudents(sessions, roster.map((m) => m.userId));
    const people = new Map((await peopleLite(tx, [...tallies.keys()])).map((p) => [p.id, p]));
    const current = new Set(roster.map((m) => m.userId));
    const students = [...tallies.values()]
      .flatMap((t) => {
        const person = people.get(t.userId);
        if (!person) return [];
        // Someone who switched out with no classes here isn't part of this batch's picture.
        if (!current.has(t.userId) && t.held === 0) return [];
        return [{ ...t, person, current: current.has(t.userId), below: t.percent !== null && t.percent < threshold }];
      })
      .sort((a, b) => Number(b.current) - Number(a.current) || (a.percent ?? 101) - (b.percent ?? 101) || a.person.name.localeCompare(b.person.name));
    const counted = sessions.filter((s) => s.counts);
    const attended = counted.reduce((n, s) => n + s.present + s.late, 0);
    const marked = counted.reduce((n, s) => n + s.present + s.late + s.absent, 0);
    return {
      batch,
      courseTitle: sched.courseTitle,
      tz: clock.tz,
      today: clock.today,
      threshold,
      past,
      upcoming,
      students,
      overall: marked ? Math.round((attended / marked) * 100) : null,
      recordedClasses: counted.length,
      unrecordedClasses: past.filter((s) => s.state === "ended" && !s.recorded).length,
      canMark: can(actor, "attendance.mark", batch.target),
      canUnlock: reachesAboveBatch(actor, "attendance.mark", batch.departmentId),
      canManage: can(actor, "live.manage", batch.target),
    };
  });
}

/* ─────────────── Course tab ─────────────── */

export type CourseBatchLive = {
  batch: ScopedBatch;
  meetingUrl: string | null;
  upcoming: (EvaluatedSession & { link: string | null })[];
  overall: number | null;
  recordedClasses: number;
  below: number;
  students: number;
};

/** The course's Live classes tab: every batch in reach with upcoming classes, links and attendance %. */
export async function courseLive(actor: Actor, courseId: string, now = new Date()) {
  if (!isUuid(courseId)) throw new NotFoundError("Course");
  return withTenant(actor, async (tx) => {
    const target = await courseTarget(tx, uniOf(actor), courseId);
    assertCan(actor, "attendance.view", target);
    const course = await getCourseLite(tx, courseId);
    const clock = await clockFor(tx, now);
    const threshold = await thresholdFor(tx);
    const list = await batchesInReach(tx, actor, "attendance.view", { courseId });
    const scheds = await scheduledBatches(tx, list.map((b) => b.id));
    const out: CourseBatchLive[] = [];
    for (const b of list) {
      const sched = scheds.find((s) => s.batchId === b.id)!;
      const span = classSpan(sched);
      const { sessions, rosters } = await evaluateBatches(tx, [sched], span.from, minDate(addDays(clock.today, 14), span.to), clock);
      const { live } = await rowsFor(tx, [b.id], clock.today, addDays(clock.today, 14));
      const tallies = tallyStudents(sessions, (rosters.get(b.id) ?? []).map((m) => m.userId));
      const current = new Set((rosters.get(b.id) ?? []).map((m) => m.userId));
      const counted = sessions.filter((s) => s.counts);
      const attended = counted.reduce((n, s) => n + s.present + s.late, 0);
      const marked = counted.reduce((n, s) => n + s.present + s.late + s.absent, 0);
      out.push({
        batch: b,
        meetingUrl: meetingLinkFor(undefined, sched.joinUrl ?? null),
        upcoming: sessions
          .filter((s) => s.state !== "ended")
          .slice(0, 3)
          .map((s) => ({ ...s, link: meetingLinkFor(live.get(sessionKey(s.batchId, s.date, s.startTime)), sched.joinUrl ?? null) })),
        overall: marked ? Math.round((attended / marked) * 100) : null,
        recordedClasses: counted.length,
        below: [...tallies.values()].filter((t) => current.has(t.userId) && t.percent !== null && t.percent < threshold).length,
        students: current.size,
      });
    }
    return { course, tz: clock.tz, today: clock.today, threshold, batches: out };
  });
}

/* ─────────────── Today, for staff ─────────────── */

export type TodayClass = EvaluatedSession & {
  courseTitle: string;
  link: string | null;
  canStart: boolean;
  canMark: boolean;
  departmentId: string;
};

/**
 * Today's classes in the actor's reach for `attendance.view` (faculty: their batches; HOD:
 * their department; admin and Board: everything), with present / total so far.
 */
export async function todaysClasses(actor: Actor, now = new Date()): Promise<{ tz: string; today: string; classes: TodayClass[] }> {
  return withTenant(actor, async (tx) => {
    const clock = await clockFor(tx, now);
    // A class moved or added to today counts, even after its batch's last day.
    const list = await batchesInReach(tx, actor, "attendance.view", { meetsIn: { from: clock.today, to: clock.today } });
    if (list.length === 0) return { tz: clock.tz, today: clock.today, classes: [] };
    const scheds = await scheduledBatches(tx, list.map((b) => b.id));
    const { sessions } = await evaluateBatches(tx, scheds, clock.today, clock.today, clock);
    const classes: TodayClass[] = [];
    for (const s of sessions) {
      const b = list.find((x) => x.id === s.batchId)!;
      const target = { universityId: uniOf(actor), departmentIds: [b.departmentId], batchIds: [b.id] };
      const live = s.live ?? (await liveRowFor(tx, s));
      classes.push({
        ...s,
        courseTitle: b.courseTitle,
        departmentId: b.departmentId,
        link: meetingLinkFor(live, scheds.find((x) => x.batchId === b.id)?.joinUrl ?? null),
        canStart: can(actor, "live.manage", target) && startable(s, now),
        canMark: can(actor, "attendance.mark", target),
      });
    }
    return { tz: clock.tz, today: clock.today, classes };
  });
}

/* ─────────────── Live classes area (admin redesign, part 6) ─────────────── */

/** A class's register once it has ended: Not taken (nothing recorded), Taken, or Locked. */
export type RegisterState = "not_taken" | "taken" | "locked";

export function registerStateOf(s: Pick<EvaluatedSession, "state" | "recorded" | "live">): RegisterState | null {
  if (s.state !== "ended") return null;
  if (s.live?.lockedAt) return "locked";
  return s.recorded ? "taken" : "not_taken";
}

/** Where a class's join link comes from: its own, the batch's, or none at all. */
export type LinkSource = "own" | "batch" | "none";

export type ClassFacts = {
  key: string;
  state: EvaluatedSession["state"];
  register: RegisterState | null;
  /** Present and late out of everyone with a status, once recorded. */
  percent: number | null;
  attended: number;
  total: number;
  link: LinkSource;
  recording: string | null;
};

/**
 * What live-classes knows about each class between two dates, keyed by `sessionKey`, for the
 * timetable's List: its state, register, attendance, link and recording. Classes of batches
 * outside the person's attendance reach are simply missing.
 */
export async function classFacts(actor: Actor, from: string, to: string, now = new Date()): Promise<Map<string, ClassFacts>> {
  const out = new Map<string, ClassFacts>();
  if (!reachesAny(actor, "attendance.view")) return out;
  return withTenant(actor, async (tx) => {
    const clock = await clockFor(tx, now);
    // Batches meeting in the range, a class moved or added after a batch's last day included.
    const list = await batchesInReach(tx, actor, "attendance.view", { meetsIn: { from, to } });
    if (list.length === 0) return out;
    const scheds = await scheduledBatches(tx, list.map((b) => b.id));
    const { sessions } = await evaluateBatches(tx, scheds, from, to, clock);
    const joinUrl = new Map(scheds.map((s) => [s.batchId, s.joinUrl ?? null]));
    for (const s of sessions) {
      const own = s.live?.meetingUrl?.trim();
      const link: LinkSource = own ? "own" : joinUrl.get(s.batchId)?.trim() ? "batch" : "none";
      out.set(s.key, {
        key: s.key,
        state: s.state,
        register: registerStateOf(s),
        percent: s.recorded && s.state !== "upcoming" ? s.percent : null,
        attended: s.present + s.late,
        total: s.total,
        link,
        recording: s.live?.recordingUrl?.trim() || null,
      });
    }
    return out;
  });
}

/** One row of Today's "Needs attention": how many, and the class or batch to open first. */
export type AttentionItem = {
  kind: "unlocked" | "no_link" | "no_recording" | "below";
  count: number;
  /** The batches involved, for the detail line ("Data Analytics, Weekday morning and 2 more"). */
  batches: { batchId: string; label: string }[];
  /** The first thing to open: a class (with date and start) or a batch. */
  first: { batchId: string; date?: string; startTime?: string };
  /** For registers: how many have nothing recorded at all. */
  notTaken?: number;
};

export type LiveAttention = { threshold: number; items: AttentionItem[] };

/** How far back registers and recordings are chased, and how far ahead links. */
export const ATTENTION_DAYS = 7;

/**
 * Live classes › Today's "Needs attention", in the person's attendance reach: registers of the
 * last 7 days not locked yet (and how many have nothing recorded), classes in the next 7 days
 * with no link, ended classes held in Zinny with no recording, and students below the
 * attendance threshold in running batches (after the same 3 counted classes the weekly alert
 * waits for). One read of each batch's classes, whatever the number of batches.
 */
export async function liveAttention(actor: Actor, now = new Date()): Promise<LiveAttention> {
  return withTenant(actor, async (tx) => {
    const threshold = await thresholdFor(tx);
    if (!reachesAny(actor, "attendance.view")) return { threshold, items: [] };
    const clock = await clockFor(tx, now);
    const from = addDays(clock.today, -ATTENTION_DAYS);
    const ahead = addDays(clock.today, ATTENTION_DAYS);
    const list = await batchesInReach(tx, actor, "attendance.view", { meetsIn: { from, to: ahead } });
    if (list.length === 0) return { threshold, items: [] };
    const label = new Map(list.map((b) => [b.id, `${b.courseTitle}, ${b.name}`]));
    const scheds = await scheduledBatches(tx, list.map((b) => b.id));
    // Running batches from their first class, so percentages are the batch's whole picture.
    const { sessions, rosters } = await evaluateBatches(tx, scheds, firstClassDay(scheds, from), ahead, clock);
    const spanOf = new Map(scheds.map((s) => [s.batchId, classSpan(s)]));
    const joinUrl = new Map(scheds.map((s) => [s.batchId, s.joinUrl ?? null]));
    const items: AttentionItem[] = [];
    const push = (kind: AttentionItem["kind"], picked: EvaluatedSession[], extra: Partial<AttentionItem> = {}) => {
      if (picked.length === 0) return;
      const ids = [...new Set(picked.map((s) => s.batchId))];
      items.push({ kind, count: picked.length, batches: ids.map((id) => ({ batchId: id, label: label.get(id) ?? "" })), first: { batchId: picked[0].batchId, date: picked[0].date, startTime: picked[0].startTime }, ...extra });
    };

    const recent = sessions.filter((s) => s.date >= from && s.state === "ended");
    const unlocked = recent.filter((s) => !s.live?.lockedAt);
    push("unlocked", unlocked, { notTaken: unlocked.filter((s) => !s.recorded).length });
    push(
      "no_link",
      sessions.filter((s) => s.date >= clock.today && s.date <= ahead && s.state !== "ended" && !s.live?.meetingUrl?.trim() && !joinUrl.get(s.batchId)?.trim()),
    );
    push("no_recording", recent.filter((s) => s.recorded && !s.live?.recordingUrl?.trim()));

    // Students below the threshold, batch by batch, in batches running today: from a batch's
    // first class to its last, wherever a moved or extra class put them.
    const below: { batchId: string; count: number }[] = [];
    for (const b of list) {
      const span = spanOf.get(b.id);
      if (!span || span.from > clock.today || span.to < clock.today) continue;
      const current = new Set((rosters.get(b.id) ?? []).map((m) => m.userId));
      const tallies = tallyStudents(sessions.filter((s) => s.batchId === b.id && s.date <= clock.today));
      const n = [...tallies.values()].filter((t) => current.has(t.userId) && t.percent !== null && t.held >= MIN_CLASSES_FOR_ALERT && t.percent < threshold).length;
      if (n > 0) below.push({ batchId: b.id, count: n });
    }
    if (below.length > 0) {
      below.sort((a, b) => b.count - a.count);
      items.push({ kind: "below", count: below.reduce((n, b) => n + b.count, 0), batches: below.map((b) => ({ batchId: b.batchId, label: label.get(b.batchId) ?? "" })), first: { batchId: below[0].batchId } });
    }
    return { threshold, items };
  });
}

/** Attendance of each batch so far: present and late over everything recorded, and students below the threshold. */
export type BatchRate = { overall: number | null; below: number };

/** Live classes › Batches' attendance column, for every batch in the person's attendance reach, in one read. */
export async function batchRates(actor: Actor, now = new Date()): Promise<{ threshold: number; rates: Map<string, BatchRate> }> {
  return withTenant(actor, async (tx) => {
    const threshold = await thresholdFor(tx);
    const rates = new Map<string, BatchRate>();
    if (!reachesAny(actor, "attendance.view")) return { threshold, rates };
    const clock = await clockFor(tx, now);
    // Batches that have had a class by now: one added before a batch's first day counts.
    const all = await batchesInReach(tx, actor, "attendance.view");
    const scheds = (await scheduledBatches(tx, all.map((b) => b.id))).filter((s) => classSpan(s).from <= clock.today);
    const started = new Set(scheds.map((s) => s.batchId));
    const list = all.filter((b) => started.has(b.id));
    if (list.length === 0) return { threshold, rates };
    const { sessions, rosters } = await evaluateBatches(tx, scheds, firstClassDay(scheds, clock.today), clock.today, clock);
    for (const b of list) {
      const own = sessions.filter((s) => s.batchId === b.id);
      const counted = own.filter((s) => s.counts);
      const attended = counted.reduce((n, s) => n + s.present + s.late, 0);
      const marked = counted.reduce((n, s) => n + s.present + s.late + s.absent, 0);
      const current = new Set((rosters.get(b.id) ?? []).map((m) => m.userId));
      const below = [...tallyStudents(own).values()].filter((t) => current.has(t.userId) && t.percent !== null && t.percent < threshold).length;
      rates.set(b.id, { overall: marked ? Math.round((attended / marked) * 100) : null, below });
    }
    return { threshold, rates };
  });
}

/* ─────────────── Live classes › Attendance (admin redesign, part 8) ─────────────── */

export type LowStudent = { userId: string; name: string; batchId: string; label: string; percent: number; held: number; attended: number };
export type RankedBatch = { batchId: string; label: string; departmentId: string; overall: number | null; recorded: number; below: number; students: number };
export type AlertSent = { kind: "student" | "hod"; userId: string; name: string; scope: string; scopeLabel: string; sentAt: Date };

export type InstituteAttendance = {
  today: string;
  threshold: number;
  /** Present and late over everything recorded, across the batches running now. */
  overall: number | null;
  recorded: number;
  /** Ended classes nobody started, joined or marked in Zinny. */
  notRecorded: number;
  /** Ended classes of the last 30 days whose register isn't locked. */
  unlocked: number;
  /** Current students below the threshold after the 3 counted classes the weekly alert waits for. */
  below: LowStudent[];
  batches: RankedBatch[];
  /** The latest registers (ended classes of the last 14 days), newest first: a past register is one click from here. */
  recent: { key: string; batchId: string; label: string; date: string; startTime: string; endTime: string; register: RegisterState; percent: number | null }[];
  /** This week's low-attendance alerts (the weekly job, or Send alerts now). */
  week: string;
  alerts: AlertSent[];
};

/**
 * Live classes › Attendance: across every batch running now in the person's attendance reach
 * (faculty their own batches, a HOD their department, admin and Board everything). Students
 * below the threshold are the list the weekly alert builds (jobs.ts), batch by batch.
 */
export async function instituteAttendance(actor: Actor, now = new Date()): Promise<InstituteAttendance> {
  return withTenant(actor, async (tx) => {
    const threshold = await thresholdFor(tx);
    const clock = await clockFor(tx, now);
    const week = weekStart(clock.today);
    const empty: InstituteAttendance = { today: clock.today, threshold, overall: null, recorded: 0, notRecorded: 0, unlocked: 0, below: [], batches: [], recent: [], week, alerts: [] };
    if (!reachesAny(actor, "attendance.view")) return empty;
    // Running batches, and those that ended in the last week (as the weekly alert takes them):
    // a class moved or added after a batch's last day, or before its first, keeps it here.
    const lastWeek = { from: addDays(clock.today, -7), to: clock.today };
    const reached = await batchesInReach(tx, actor, "attendance.view", { meetsIn: lastWeek });
    const scheds = (await scheduledBatches(tx, reached.map((b) => b.id))).filter((s) => meetsBetween(s, lastWeek.from, lastWeek.to));
    const list = reached.filter((b) => scheds.some((s) => s.batchId === b.id));
    const label = new Map(list.map((b) => [b.id, `${b.courseTitle}, ${b.name}`]));
    const out = { ...empty };
    if (list.length > 0) {
      const { sessions, rosters } = await evaluateBatches(tx, scheds, firstClassDay(scheds, clock.today), clock.today, clock);
      const counted = sessions.filter((s) => s.counts);
      const attended = counted.reduce((n, s) => n + s.present + s.late, 0);
      const marked = counted.reduce((n, s) => n + s.present + s.late + s.absent, 0);
      out.overall = marked ? Math.round((attended / marked) * 100) : null;
      out.recorded = counted.length;
      out.notRecorded = sessions.filter((s) => s.state === "ended" && !s.recorded).length;
      out.unlocked = sessions.filter((s) => s.state === "ended" && s.recorded && !s.live?.lockedAt && s.date >= addDays(clock.today, -30)).length;
      out.recent = sessions
        .filter((s) => s.state === "ended" && s.date >= addDays(clock.today, -14))
        .sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime))
        .slice(0, 12)
        .map((s) => ({ key: s.key, batchId: s.batchId, label: label.get(s.batchId) ?? "", date: s.date, startTime: s.startTime, endTime: s.endTime, register: registerStateOf(s)!, percent: s.recorded ? s.percent : null }));
      const ids = new Set<string>();
      for (const b of list) {
        const own = sessions.filter((s) => s.batchId === b.id);
        const current = new Set((rosters.get(b.id) ?? []).map((m) => m.userId));
        const c = own.filter((s) => s.counts);
        const att = c.reduce((n, s) => n + s.present + s.late, 0);
        const mk = c.reduce((n, s) => n + s.present + s.late + s.absent, 0);
        let below = 0;
        for (const t of tallyStudents(own).values()) {
          if (!current.has(t.userId) || t.percent === null || t.held < MIN_CLASSES_FOR_ALERT || t.percent >= threshold) continue;
          below++;
          ids.add(t.userId);
          out.below.push({ userId: t.userId, name: "", batchId: b.id, label: label.get(b.id) ?? "", percent: t.percent, held: t.held, attended: t.present + t.late });
        }
        out.batches.push({ batchId: b.id, label: label.get(b.id) ?? "", departmentId: b.departmentId, overall: mk ? Math.round((att / mk) * 100) : null, recorded: c.length, below, students: current.size });
      }
      const people = new Map((await peopleLite(tx, [...ids])).map((p) => [p.id, p.name]));
      out.below = out.below.map((l) => ({ ...l, name: people.get(l.userId) ?? "A student" })).sort((a, b) => a.percent - b.percent || a.name.localeCompare(b.name));
      // Lowest attendance first; batches with nothing recorded yet last.
      out.batches.sort((a, b) => (a.overall ?? 101) - (b.overall ?? 101) || a.label.localeCompare(b.label));
    }
    // This week's alerts, for the batches and departments in reach.
    const r = reach(actor, "attendance.view", uniOf(actor));
    const sent = await tx.select().from(liveAlerts).where(eq(liveAlerts.week, week));
    const deptNames = new Map(list.map((b) => [b.departmentId, b.departmentName]));
    const visible = sent.filter((a) => (a.kind === "student" ? r.all || label.has(a.scope) : r.all || r.departmentIds.has(a.scope)));
    if (visible.length > 0) {
      const names = new Map((await peopleLite(tx, visible.map((a) => a.userId))).map((p) => [p.id, p.name]));
      const depts = r.all ? new Map((await tx.select({ id: departments.id, name: departments.name }).from(departments)).map((d) => [d.id, d.name])) : deptNames;
      out.alerts = visible
        .map((a) => ({
          kind: a.kind as AlertSent["kind"],
          userId: a.userId,
          name: names.get(a.userId) ?? "Someone",
          scope: a.scope,
          scopeLabel: a.kind === "student" ? (label.get(a.scope) ?? "A batch") : (depts.get(a.scope) ?? "A department"),
          sentAt: a.sentAt,
        }))
        .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime() || a.name.localeCompare(b.name));
    }
    return out;
  });
}

/* ─────────────── Live classes › Class recordings (admin redesign, part 8) ─────────────── */

export type RecordingRow = {
  key: string;
  batchId: string;
  label: string;
  date: string;
  startTime: string;
  endTime: string;
  teachers: string[];
  /** A new read of live_sessions.recording_url. */
  recordingUrl: string | null;
  /** Held in Zinny: someone started, joined or marked it. */
  recorded: boolean;
  canEdit: boolean;
};

export type RecordingFilters = { batchId?: string; teacher?: string; missingOnly?: boolean; days?: number };

/**
 * Live classes › Class recordings: ended classes of the last `days` (default 30), newest first,
 * in the person's attendance reach, each with its class recording link (or none). Filters: a
 * batch, a teacher (by name, as the class shows it), "Missing only". `canEdit` is `live.manage`
 * on the class's batch, which updateSessionLinks checks again.
 */
export async function classRecordings(actor: Actor, filters: RecordingFilters = {}, now = new Date()): Promise<{ today: string; from: string; rows: RecordingRow[]; teachers: string[]; batches: { id: string; label: string }[] }> {
  return withTenant(actor, async (tx) => {
    const clock = await clockFor(tx, now);
    const from = addDays(clock.today, -(filters.days ?? 30));
    if (!reachesAny(actor, "attendance.view")) return { today: clock.today, from, rows: [], teachers: [], batches: [] };
    const all = await batchesInReach(tx, actor, "attendance.view", { meetsIn: { from, to: clock.today }, includeArchived: true });
    const label = new Map(all.map((b) => [b.id, `${b.courseTitle}, ${b.name}`]));
    const list = filters.batchId ? all.filter((b) => b.id === filters.batchId) : all;
    const scheds = await scheduledBatches(tx, list.map((b) => b.id));
    const { sessions } = await evaluateBatches(tx, scheds, from, clock.today, clock);
    const dept = new Map(all.map((b) => [b.id, b.departmentId]));
    const ended = sessions.filter((s) => s.state === "ended");
    const teachersOf = (s: EvaluatedSession) => (s.sectionFaculty?.length ? s.sectionFaculty : s.faculty);
    const teachers = [...new Set(ended.flatMap(teachersOf))].sort((a, b) => a.localeCompare(b));
    const rows = ended
      .filter((s) => !filters.teacher || teachersOf(s).includes(filters.teacher))
      .filter((s) => !filters.missingOnly || !s.live?.recordingUrl?.trim())
      .map((s) => ({
        key: s.key,
        batchId: s.batchId,
        label: label.get(s.batchId) ?? `${s.courseTitle}, ${s.batchName}`,
        date: s.date,
        startTime: s.startTime,
        endTime: s.endTime,
        teachers: teachersOf(s),
        recordingUrl: s.live?.recordingUrl?.trim() || null,
        recorded: s.recorded,
        canEdit: can(actor, "live.manage", { universityId: uniOf(actor), departmentIds: [dept.get(s.batchId)!], batchIds: [s.batchId] }),
      }))
      .sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime) || a.label.localeCompare(b.label));
    return { today: clock.today, from, rows, teachers, batches: all.map((b) => ({ id: b.id, label: label.get(b.id)! })).sort((a, b) => a.label.localeCompare(b.label)) };
  });
}
