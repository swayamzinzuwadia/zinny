/**
 * Live classes › Timetable (admin redesign 4.4, part 6): the address it reads, the rows its
 * List, week grid and CSV share, and the CSV itself. Pure: no database, so the page and the
 * download route read the address the same way and tests can check it directly.
 */
import { reach, type Actor, type InstituteTimetable, type OffClass, type Session, type TimetableFilters } from "@/server/core";
import type { ClassFacts, LinkSource, RegisterState } from "./overview";
import { addDays, hhmm, isIsoDate, weekStart } from "./time";

export type TimetableView = "week" | "month" | "list";
/** The List's own filters (4.4): the classes still missing something. */
export type MissingFilter = "link" | "recording" | "unlocked";

export type TimetableAddress = {
  view: TimetableView;
  /** Monday of the week shown (week and list views). */
  week: string;
  /** "YYYY-MM", in the month view, or the list of a month. */
  month: string | null;
  from: string;
  to: string;
  filters: TimetableFilters;
  missing: MissingFilter | null;
};

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: string) => (UUID.test(v) ? v : undefined);

/**
 * Who sees the timetable, and whose classes it starts on: anyone who sees a batch; "Only my
 * classes" is offered to people who teach batches of their own, and on by default for those
 * whose reach is only their own batches (faculty), from their actions, not role names.
 */
export function timetableReach(actor: Actor, universityId: string) {
  const sees = reach(actor, "batch.view", universityId);
  const teaches = reach(actor, "batch.teach", universityId).batchIds.size > 0;
  return {
    sees: sees.all || sees.departmentIds.size > 0 || sees.batchIds.size > 0,
    teaches,
    mineByDefault: teaches && !sees.all && sees.departmentIds.size === 0,
  };
}

/** The last day of a "YYYY-MM" month. */
function monthEnd(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** A month's grid: Monday of its first week to Sunday of its last. */
export function monthGrid(month: string) {
  const first = `${month}-01`;
  const last = monthEnd(month);
  const from = weekStart(first);
  const to = addDays(weekStart(last), 6);
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return { first, last, from, to, days };
}

export function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * Reads the timetable's address: `view` (week, the default; month; list), `week` (any day of
 * it), `month` ("YYYY-MM"), the filters `dept`, `course`, `batch`, `teacher` and `mine`, and the
 * List's `missing`. `mine` is on by default for people whose classes are their own batches
 * (faculty), off otherwise; "1" turns it on and "all" off. Anything malformed is ignored.
 */
export function readTimetableAddress(sp: Search, today: string, mineByDefault: boolean): TimetableAddress {
  const v = one(sp.view);
  const view: TimetableView = v === "month" || v === "list" ? v : "week";
  const m = one(sp.month);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : view === "month" ? today.slice(0, 7) : null;
  const w = one(sp.week);
  const week = weekStart(isIsoDate(w) ? w : today);
  const grid = month && view !== "week" ? monthGrid(month) : null;
  const from = grid ? (view === "month" ? grid.from : grid.first) : week;
  const to = grid ? (view === "month" ? grid.to : grid.last) : addDays(week, 6);
  const mineParam = one(sp.mine);
  const missing = one(sp.missing);
  return {
    view,
    week,
    month: view === "week" ? null : month,
    from,
    to,
    filters: {
      departmentId: id(one(sp.dept)),
      courseId: id(one(sp.course)),
      batchId: id(one(sp.batch)),
      teacherId: id(one(sp.teacher)),
      mine: mineParam === "1" ? true : mineParam === "all" ? false : mineByDefault,
    },
    missing: missing === "link" || missing === "recording" || missing === "unlocked" ? missing : null,
  };
}

/** One class in the List and the CSV: held, extra, moved here, or cancelled or moved away. */
export type ClassRow = {
  key: string;
  date: string;
  startTime: string;
  endTime: string;
  batchId: string;
  batchName: string;
  courseId: string;
  courseTitle: string;
  teachers: string[];
  dayNumber: number | null;
  topic: string | null;
  section: string | null;
  kind: Session["kind"] | OffClass["kind"];
  note: string | null;
  movedTo: string | null;
  /** What live-classes knows of it, when it is in the person's attendance reach. */
  facts: ClassFacts | null;
};

const keyOf = (batchId: string, date: string, start: string) => `${batchId}|${date}|${hhmm(start)}`;

/** The classes of a timetable, and the ones cancelled or moved away, in time order. */
export function classRows(t: Pick<InstituteTimetable, "sessions" | "off">, facts: Map<string, ClassFacts> = new Map()): ClassRow[] {
  const held = t.sessions.map((s): ClassRow => {
    const key = keyOf(s.batchId, s.date, s.startTime);
    return {
      key,
      date: s.date,
      startTime: hhmm(s.startTime),
      endTime: hhmm(s.endTime),
      batchId: s.batchId,
      batchName: s.batchName,
      courseId: s.courseId,
      courseTitle: s.courseTitle,
      teachers: s.sectionFaculty?.length ? s.sectionFaculty : s.faculty,
      dayNumber: s.dayNumber ?? null,
      topic: s.topic ?? null,
      section: s.section ?? null,
      kind: s.kind,
      note: s.note,
      movedTo: null,
      facts: facts.get(key) ?? null,
    };
  });
  const off = t.off.map(
    (o): ClassRow => ({
      key: `off|${keyOf(o.batchId, o.date, o.startTime)}`,
      date: o.date,
      startTime: hhmm(o.startTime),
      endTime: hhmm(o.endTime),
      batchId: o.batchId,
      batchName: o.batchName,
      courseId: o.courseId,
      courseTitle: o.courseTitle,
      teachers: [],
      dayNumber: null,
      topic: null,
      section: null,
      kind: o.kind,
      note: o.note,
      movedTo: o.movedTo,
      facts: null,
    }),
  );
  return [...held, ...off].sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime) || a.courseTitle.localeCompare(b.courseTitle) || a.batchName.localeCompare(b.batchName));
}

/** The List's "missing" filters; cancelled and moved-away classes never miss anything. */
export function missingOnly(rows: ClassRow[], missing: MissingFilter | null): ClassRow[] {
  if (!missing) return rows;
  return rows.filter((r) => {
    const f = r.facts;
    if (!f || r.kind === "cancelled" || r.kind === "moved") return false;
    if (missing === "link") return f.state !== "ended" && f.link === "none";
    if (missing === "recording") return f.state === "ended" && f.register !== "not_taken" && !f.recording;
    return f.state === "ended" && f.register !== "locked";
  });
}

export const LINK_WORD: Record<LinkSource, string> = { own: "Own", batch: "Batch", none: "None" };
export const REGISTER_WORD: Record<RegisterState, string> = { not_taken: "Not taken", taken: "Taken", locked: "Locked" };

/** A CSV cell: quoted when it must be, and never read as a formula by a spreadsheet. */
function cell(v: string | number | null | undefined) {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const STATE_WORD = { upcoming: "Upcoming", open: "Opening", live: "Live now", ended: "Ended" } as const;

/** The classes shown, as a CSV: one row each, dates as YYYY-MM-DD and times as HH:MM in the institute's time zone. */
export function classesCsv(rows: ClassRow[]): string {
  const head = ["Date", "Start", "End", "Course", "Batch", "Teachers", "Day", "Topic", "State", "Register", "Present %", "Link", "Recording", "Note"];
  const lines = rows.map((r) => {
    const state = r.kind === "cancelled" ? "Cancelled" : r.kind === "moved" ? `Moved to ${r.movedTo ?? "another day"}` : r.facts ? STATE_WORD[r.facts.state] : "";
    return [
      r.date,
      r.startTime,
      r.endTime,
      r.courseTitle,
      r.batchName,
      r.teachers.join("; "),
      r.dayNumber ?? "",
      r.topic ?? r.section ?? "",
      [state, r.kind === "extra" ? "Extra" : r.kind === "rescheduled" ? "Moved here" : ""].filter(Boolean).join(", "),
      r.facts?.register ? REGISTER_WORD[r.facts.register] : "",
      r.facts?.percent ?? "",
      r.facts ? LINK_WORD[r.facts.link] : "",
      r.facts?.recording ?? "",
      r.note ?? "",
    ]
      .map(cell)
      .join(",");
  });
  return [head.join(","), ...lines].join("\r\n") + "\r\n";
}
