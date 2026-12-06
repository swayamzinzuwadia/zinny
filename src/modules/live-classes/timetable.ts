/**
 * Live classes › Timetable (admin redesign 4.4, part 6): the address it reads, the rows its
 * List, week grid and CSV share, and the CSV itself. Pure: no database, so the page and the
 * download route read the address the same way and tests can check it directly.
 */
import { formatRange } from "@/components/format";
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
  const rows = [...held, ...off].sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime) || a.courseTitle.localeCompare(b.courseTitle) || a.batchName.localeCompare(b.batchName));
  // Two extra classes of one batch can be added at the same time: each row's key stays its own.
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const n = (seen.get(r.key) ?? 0) + 1;
    seen.set(r.key, n);
    return n === 1 ? r : { ...r, key: `${r.key}#${n}` };
  });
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

/* ─────────────── The week grid's layout ─────────────── */

/** At most this many classes that start together sit side by side; the rest gather in one "+N". */
export const MAX_LANES = 2;
/** Classes starting less than this apart (minutes) sit side by side; a class starting later lies over the earlier one's lower part. */
export const HEAD_MINUTES = 45;

/**
 * A class's place in its day. `depth` is how many classes it lies over (each indents it a
 * little from the left; it runs to the column's right edge), `lane` of `lanes` its share of
 * what is left, beside classes starting at about the same time. `shownUntil` is when a class
 * starting later covers it, so only its lines above that show.
 */
export type Placed<T> = { item: T; depth: number; lane: number; lanes: number; shownUntil: string | null };
/** Classes starting together that didn't fit beside the others: one "+N" in the last lane. */
export type Gathered<T> = { items: T[]; depth: number; lane: number; lanes: number; startTime: string; endTime: string };

const minutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
};

/**
 * The week grid's layout of one day, as calendars do it. A class that overlaps nothing has the
 * whole column. Classes starting at about the same time (under 45 minutes apart) sit side by
 * side, at most `max` of them, the rest gathered in one "+N". A class starting later than an
 * earlier one it overlaps lies over that one's lower part, indented one step, and keeps the
 * column's full width, so its words stay readable; the earlier class shows its top lines (time
 * and course) above it.
 */
export function dayLayout<T extends { startTime: string; endTime: string }>(rows: T[], max = MAX_LANES): { placed: Placed<T>[]; gathered: Gathered<T>[] } {
  const sorted = [...rows].sort((a, b) => minutes(a.startTime) - minutes(b.startTime) || minutes(b.endTime) - minutes(a.endTime));
  type Group = { start: number; end: number; depth: number; items: T[] };
  const groups: Group[] = [];
  for (const r of sorted) {
    const start = minutes(r.startTime);
    const end = Math.max(minutes(r.endTime), start + 1);
    const active = groups.filter((g) => g.end > start);
    const together = active.find((g) => start - g.start < HEAD_MINUTES);
    if (together) {
      together.items.push(r);
      together.end = Math.max(together.end, end);
    } else groups.push({ start, end, depth: active.length ? Math.max(...active.map((g) => g.depth)) + 1 : 0, items: [r] });
  }
  const placed: Placed<T>[] = [];
  const gathered: Gathered<T>[] = [];
  for (const g of groups) {
    // A later group lying over a class covers it from that group's start.
    const shownUntil = (r: T) => {
      const over = groups.find((h) => h.depth > g.depth && h.start > minutes(r.startTime) && h.start < minutes(r.endTime));
      return over ? over.items[0].startTime : null;
    };
    const lanes = Math.min(g.items.length, max);
    const kept = g.items.length <= max ? g.items : g.items.slice(0, max - 1);
    kept.forEach((item, lane) => placed.push({ item, depth: g.depth, lane, lanes, shownUntil: shownUntil(item) }));
    if (g.items.length > max) {
      const rest = g.items.slice(max - 1);
      gathered.push({
        items: rest,
        depth: g.depth,
        lane: max - 1,
        lanes,
        startTime: rest.reduce((t, r) => (minutes(r.startTime) < minutes(t) ? r.startTime : t), rest[0].startTime),
        endTime: rest.reduce((t, r) => (minutes(r.endTime) > minutes(t) ? r.endTime : t), rest[0].endTime),
      });
    }
  }
  return { placed, gathered };
}

/** How many lines of text fit a chip this tall (16 px lines; 4 px inside and a 1 px border, top and bottom); never a line cut in half. */
export function linesThatFit(heightPx: number, line = 16, padding = 10): number {
  return Math.max(1, Math.floor((heightPx - padding) / line));
}

/* ─────────────── A batch's days and times ─────────────── */

const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "Mon–Fri", "Mon, Wed", "Mon–Wed, Fri" from ISO weekdays (1 = Monday). */
function dayRuns(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  const runs: number[][] = [];
  for (const d of sorted) {
    const last = runs[runs.length - 1];
    if (last && d === last[last.length - 1] + 1) last.push(d);
    else runs.push([d]);
  }
  return runs.map((r) => (r.length >= 3 ? `${DAY_SHORT[r[0] - 1]}–${DAY_SHORT[r[r.length - 1] - 1]}` : r.map((d) => DAY_SHORT[d - 1]).join(", "))).join(", ");
}

/**
 * A batch's weekly classes in one line: "Mon–Fri · 7–9 pm", or with different times on some
 * days "Mon, Wed · 9–11 am; Sat · 10 am–1 pm" (days with the same times together, in week order).
 */
export function slotsLine(slots: { weekday: number; startTime: string; endTime: string }[]): string {
  const groups = new Map<string, { days: number[]; start: string; end: string }>();
  for (const s of [...slots].sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime))) {
    const start = hhmm(s.startTime);
    const end = hhmm(s.endTime);
    const g = groups.get(`${start}-${end}`) ?? { days: [], start, end };
    g.days.push(s.weekday);
    groups.set(`${start}-${end}`, g);
  }
  return [...groups.values()].map((g) => `${dayRuns(g.days)} · ${formatRange(g.start, g.end)}`).join("; ");
}
