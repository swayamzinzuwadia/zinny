/**
 * Changes and holidays (admin redesign 4.4, part 8): every standing change to classes across the
 * batches someone may change, and holidays, which call off every usual class on one date or a
 * range of dates in many batches at once.
 *
 * A holiday is one row in `holidays` (the dates and the reason) and, for each class it calls off,
 * a cancel in `session_overrides` carrying its `holiday_id`. So one class of it can be taken back
 * like any other change (removeSessionChange), or the whole holiday at once (removeHoliday).
 *
 * Adding one is a single transaction: `assertCan(batch.update)` on each batch, each batch's
 * change lock, one `timetable.changed` notification per batch (each student is told once per
 * batch, however many days it covers), and an audit row per batch plus one for the holiday.
 */
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { batches, courses, departments, holidays, sessionOverrides, users } from "@/db/schema";
import { assertCan, reach, type Actor, type Target } from "../authz/engine";
import { ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { addDays, formatDate, formatTime } from "../lib/dates";
import { audit, withTenant } from "../tenant";
import { earlierOf, lockOverrides, nowAt, slotsOf, standingChanges, studentsIn, whyItStays, type Now, type OverrideRow } from "./batches";
import { notify } from "./notifications";
import { changeOptions, latestOverrides, noneOver, usualClasses, type PastTimings, type Slot } from "./schedule";

const uni = (actor: Actor) => actor.universityId!;
/** A real calendar date, YYYY-MM-DD. */
function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A holiday covers at most this many days: a longer break is a change to the batches' dates. */
export const HOLIDAY_MAX_DAYS = 31;
export const HOLIDAY_NOTE_MAX = 200;

/** Which batches a holiday is for: every batch the person may change, chosen departments, or chosen batches. */
export type HolidayScope = { kind: "all" } | { kind: "departments"; departmentIds: string[] } | { kind: "batches"; batchIds: string[] };

export type HolidayInput = { startsOn: string; endsOn: string; note: string; scope: HolidayScope };

export type HolidayClass = { date: string; startTime: string; endTime: string };

/** One batch in a holiday's preview: the classes it calls off, and days it leaves as they are (and why). */
export type HolidayBatch = {
  batchId: string;
  label: string;
  departmentId: string;
  classes: HolidayClass[];
  /**
   * Days with a class the holiday can't call off: already changed, or a class there has ended;
   * and one-off classes (`oneOff`: an extra class, or one moved onto a holiday day), which keep running.
   */
  untouched: { date: string; why: string; oneOff?: true }[];
};

export type HolidayPreview = {
  startsOn: string;
  endsOn: string;
  classes: number;
  batches: HolidayBatch[];
  /** "14 classes in 9 batches will be cancelled. Students are told once per batch." */
  sentence: string;
};

const day = (d: string) => formatDate(d, { weekday: true });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "12 Dec", or "12 to 14 Dec" style ranges, for titles. */
export function holidayDates(startsOn: string, endsOn: string): string {
  return startsOn === endsOn ? day(startsOn) : `${day(startsOn)} to ${day(endsOn)}`;
}

function checkInput(input: HolidayInput, today: string) {
  if (typeof input.startsOn !== "string" || typeof input.endsOn !== "string" || !isIsoDate(input.startsOn) || !isIsoDate(input.endsOn)) throw new ValidationError("Pick the holiday's date, or its first and last days.");
  if (input.endsOn < input.startsOn) throw new ValidationError("The last day comes before the first. Check the dates.");
  if (input.startsOn < today) throw new ValidationError("A holiday starts today or later. Classes that have gone by stay as they were.");
  if (addDays(input.startsOn, HOLIDAY_MAX_DAYS - 1) < input.endsOn)
    throw new ValidationError(`A holiday covers at most ${HOLIDAY_MAX_DAYS} days. For a longer break, change the batches' dates.`);
  const note = String(input.note ?? "").replace(/\s+/g, " ").trim();
  if (note.length < 2) throw new ValidationError("Give a reason, like Diwali. Students see it with the change.");
  if (note.length > HOLIDAY_NOTE_MAX) throw new ValidationError(`Keep the reason under ${HOLIDAY_NOTE_MAX} characters.`);
  if (!input.scope || !["all", "departments", "batches"].includes(input.scope.kind)) throw new ValidationError("Pick which batches the holiday is for.");
  const ids = input.scope.kind === "departments" ? input.scope.departmentIds : input.scope.kind === "batches" ? input.scope.batchIds : [];
  if (input.scope.kind !== "all" && ids.length === 0) throw new ValidationError(input.scope.kind === "departments" ? "Pick at least one department." : "Pick at least one batch.");
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || !UUID.test(id)))
    throw new ValidationError(input.scope.kind === "departments" ? "One of the departments picked doesn't exist. Pick them again from the list." : "One of the batches picked doesn't exist. Pick them again from the list.");
  return note;
}

/**
 * The batches a holiday reaches, with their weekly timings and the changes that stand. "All" and
 * departments mean the batches the person may change (`batch.update`); chosen batches are taken
 * as asked, and each is checked with `assertCan` (so a batch out of reach refuses the whole
 * holiday). Recorded and archived batches, and batches whose dates miss the holiday, are left out.
 */
async function holidayBatchesTx(tx: Tx, actor: Actor, input: HolidayInput) {
  const r = reach(actor, "batch.update", uni(actor));
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0) throw new ForbiddenError("Only people who manage batches can add a holiday.");
  const rows = await tx
    .select({ batch: batches, courseTitle: courses.title })
    .from(batches)
    .innerJoin(courses, eq(courses.id, batches.courseId))
    .where(
      and(
        eq(batches.universityId, uni(actor)),
        eq(batches.recorded, false),
        ne(batches.status, "archived"),
        sql`${batches.startDate} <= ${input.endsOn} and ${batches.endDate} >= ${input.startsOn}`,
        input.scope.kind === "batches" ? inArray(batches.id, input.scope.batchIds) : undefined,
        input.scope.kind === "departments" ? inArray(batches.departmentId, input.scope.departmentIds) : undefined,
      ),
    )
    .orderBy(asc(batches.id));
  const target = (b: typeof batches.$inferSelect): Target => ({ universityId: uni(actor), departmentIds: [b.departmentId], batchIds: [b.id] });
  // Chosen batches: every one must be in reach. All, or departments: those in reach.
  if (input.scope.kind === "batches") {
    if (rows.length === 0) throw new ValidationError("None of these batches has a class in those days.");
    for (const x of rows) assertCan(actor, "batch.update", target(x.batch));
  }
  const picked = input.scope.kind === "batches" ? rows : rows.filter((x) => r.all || r.departmentIds.has(x.batch.departmentId) || r.batchIds.has(x.batch.id));
  for (const x of picked) assertCan(actor, "batch.update", target(x.batch));
  return picked;
}

const timeRange = (start: string | null, end: string | null) => (start && end ? ` (${formatTime(start)}–${formatTime(end)})` : "");

/** What the holiday would call off in one batch, from its timings and the changes that stand. */
function planFor(b: { id: string; startDate: string; endDate: string }, timings: { slots: Slot[]; earlier: PastTimings[] }, standing: OverrideRow[], input: HolidayInput, now: Now) {
  const sched = { startDate: b.startDate, endDate: b.endDate, ...timings };
  const classes: HolidayClass[] = [];
  const untouched: HolidayBatch["untouched"] = [];
  for (let d = input.startsOn; d <= input.endsOn; d = addDays(d, 1)) {
    // One-off classes that day (an extra class, or one moved here) aren't usual classes: the
    // holiday's cancel leaves them running, so the preview says so.
    for (const o of standing) {
      const at = timeRange(o.startTime, o.endTime);
      if (o.kind === "extra" && o.date === d) untouched.push({ date: d, why: `An extra class that day${at} stays; change it on its own`, oneOff: true });
      if (o.kind === "rescheduled" && o.newDate === d) untouched.push({ date: d, why: `Moved here from ${day(o.date)}${at}: it stays; change it on its own`, oneOff: true });
    }
    const usual = usualClasses(sched, d);
    if (usual.length === 0) continue;
    const own = standing.find((o) => o.kind !== "extra" && o.date === d);
    if (own) {
      untouched.push({ date: d, why: own.kind === "cancelled" ? "Already cancelled" : `Already moved to ${own.newDate ? day(own.newDate) : "another day"}` });
      continue;
    }
    // A cancel takes the whole day: a day with a class that has ended stays as it is.
    if (!noneOver(d, usual, now.today, now.minutes)) {
      untouched.push({ date: d, why: "A class that day has ended" });
      continue;
    }
    for (const c of usual) classes.push({ date: d, startTime: c.startTime, endTime: c.endTime });
  }
  return { classes, untouched };
}

async function previewTx(tx: Tx, actor: Actor, input: HolidayInput): Promise<HolidayPreview & { rows: Awaited<ReturnType<typeof holidayBatchesTx>> }> {
  const now = await nowAt(tx, uni(actor));
  checkInput(input, now.today);
  const rows = await holidayBatchesTx(tx, actor, input);
  const out: HolidayBatch[] = [];
  for (const { batch, courseTitle } of rows) {
    const plan = planFor(batch, { slots: await slotsOf(tx, batch.id), earlier: await earlierOf(tx, batch.id) }, await standingChanges(tx, batch.id), input, now);
    if (plan.classes.length === 0 && plan.untouched.length === 0) continue;
    out.push({ batchId: batch.id, label: `${courseTitle}, ${batch.name}`, departmentId: batch.departmentId, ...plan });
  }
  out.sort((a, b) => a.label.localeCompare(b.label));
  const classes = out.reduce((n, b) => n + b.classes.length, 0);
  const hit = out.filter((b) => b.classes.length > 0).length;
  const sentence =
    classes === 0
      ? "No classes fall on these days in the batches picked, so nothing would change."
      : `${plural(classes, "class", "classes")} in ${plural(hit, "batch", "batches")} will be cancelled. Students are told once per batch.`;
  return { startsOn: input.startsOn, endsOn: input.endsOn, classes, batches: out, sentence, rows };
}

/**
 * What a holiday would do, without doing it: the classes it calls off in each batch, and days it
 * leaves as they are. The count equals the cancels addHoliday makes for the same input.
 */
export async function previewHoliday(actor: Actor, input: HolidayInput): Promise<HolidayPreview> {
  return withTenant(actor, async (tx) => {
    const p = await previewTx(tx, actor, input);
    return { startsOn: p.startsOn, endsOn: p.endsOn, classes: p.classes, batches: p.batches, sentence: p.sentence };
  });
}

/**
 * Adds a holiday: every usual class on its days, in the batches it reaches, is cancelled (days
 * already changed, and days with a class that has ended, stay as they are). One transaction;
 * each batch's students are told once.
 */
export async function addHoliday(actor: Actor, input: HolidayInput): Promise<{ holidayId: string; classes: number; batches: number }> {
  return withTenant(actor, async (tx) => {
    // Lock every batch's changes first (in one order), then work out the classes, so a change
    // saved meanwhile can't slip in between the preview and the cancels.
    // Check what was typed before any of it reaches a query (a bad date or id is the person's mistake, not a crash).
    checkInput(input, (await nowAt(tx, uni(actor))).today);
    const first = await holidayBatchesTx(tx, actor, input);
    for (const { batch } of first) await lockOverrides(tx, batch.id);
    const preview = await previewTx(tx, actor, input);
    if (preview.classes === 0) throw new ValidationError("No classes fall on these days in the batches picked, so nothing was changed.");
    const note = input.note.replace(/\s+/g, " ").trim();
    const [h] = await tx.insert(holidays).values({ universityId: uni(actor), startsOn: input.startsOn, endsOn: input.endsOn, note, createdBy: actor.userId || null }).returning();
    const course = new Map(preview.rows.map((x) => [x.batch.id, x.courseTitle]));
    const affected = preview.batches.filter((b) => b.classes.length > 0);
    for (const b of affected) {
      const dates = [...new Set(b.classes.map((c) => c.date))];
      const made = await tx
        .insert(sessionOverrides)
        .values(dates.map((date) => ({ universityId: uni(actor), batchId: b.batchId, date, kind: "cancelled" as const, note, holidayId: h.id, createdBy: actor.userId || null })))
        .returning({ id: sessionOverrides.id, date: sessionOverrides.date });
      const title =
        dates.length === 1
          ? `${course.get(b.batchId)}: ${b.classes.length > 1 ? "classes" : "class"} on ${day(dates[0])} ${b.classes.length > 1 ? "are" : "is"} cancelled`
          : `${course.get(b.batchId)}: no classes from ${day(dates[0])} to ${day(dates[dates.length - 1])}`;
      await notify(tx, uni(actor), await studentsIn(tx, b.batchId), { kind: "timetable.changed", title, body: note, data: { batchId: b.batchId, holidayId: h.id } });
      await audit(tx, actor, "batch.override", "batch", b.batchId, { holidayId: h.id, kind: "cancelled", note, ids: made.map((m) => m.id), dates });
    }
    await audit(tx, actor, "holiday.add", "holiday", h.id, { startsOn: input.startsOn, endsOn: input.endsOn, note, scope: input.scope, classes: preview.classes, batches: affected.length });
    return { holidayId: h.id, classes: preview.classes, batches: affected.length };
  });
}

/**
 * Takes a whole holiday back: each of its cancels whose day's classes haven't ended is undone, and
 * each batch's students are told once. Cancels that can't come back (their day has gone by) stay,
 * and so does the holiday while any of them stands. Needs `batch.update` on every batch it touched.
 */
export async function removeHoliday(actor: Actor, holidayId: string): Promise<{ restored: number; kept: number; batches: number }> {
  if (!UUID.test(holidayId)) throw new NotFoundError("Holiday");
  return withTenant(actor, async (tx) => {
    const [h] = await tx.select().from(holidays).where(eq(holidays.id, holidayId)).for("update");
    if (!h) throw new NotFoundError("Holiday");
    const mine = await tx.select().from(sessionOverrides).where(eq(sessionOverrides.holidayId, h.id));
    const batchIds = [...new Set(mine.map((o) => o.batchId))].sort();
    const rows = batchIds.length ? await tx.select({ batch: batches, courseTitle: courses.title }).from(batches).innerJoin(courses, eq(courses.id, batches.courseId)).where(inArray(batches.id, batchIds)) : [];
    for (const { batch } of rows) assertCan(actor, "batch.update", { universityId: uni(actor), departmentIds: [batch.departmentId], batchIds: [batch.id] });
    // Without any batch left (all taken back one by one), only someone who may add a holiday removes it.
    if (rows.length === 0) {
      const r = reach(actor, "batch.update", uni(actor));
      if (!r.all && r.departmentIds.size === 0) throw new ForbiddenError("Only people who manage batches can take back a holiday.");
    }
    const now = await nowAt(tx, uni(actor));
    let restored = 0;
    let kept = 0;
    let told = 0;
    for (const { batch, courseTitle } of rows.sort((a, b) => a.batch.id.localeCompare(b.batch.id))) {
      await lockOverrides(tx, batch.id);
      const slots = await slotsOf(tx, batch.id);
      const earlier = await earlierOf(tx, batch.id);
      const standing = new Set((await standingChanges(tx, batch.id)).map((o) => o.id));
      const back: string[] = [];
      const ids: string[] = [];
      for (const o of mine.filter((x) => x.batchId === batch.id && standing.has(x.id))) {
        const usual = usualClasses({ startDate: batch.startDate, endDate: batch.endDate, slots, earlier }, o.date);
        if (!changeOptions(o, usual, now.today, now.minutes).takeBack) {
          kept++;
          continue;
        }
        ids.push(o.id);
        back.push(o.date);
      }
      if (ids.length === 0) continue;
      await tx.delete(sessionOverrides).where(inArray(sessionOverrides.id, ids));
      restored += ids.length;
      told++;
      back.sort();
      const title =
        back.length === 1 ? `${courseTitle}: classes on ${day(back[0])} are back on as usual` : `${courseTitle}: classes from ${day(back[0])} to ${day(back[back.length - 1])} are back on as usual`;
      await notify(tx, uni(actor), await studentsIn(tx, batch.id), { kind: "timetable.changed", title, body: `The holiday (${h.note}) was taken back.`, data: { batchId: batch.id, holidayId: h.id } });
      await audit(tx, actor, "batch.override_remove", "batch", batch.id, { holidayId: h.id, removed: ids, dates: back });
    }
    if (kept === 0) await tx.delete(holidays).where(eq(holidays.id, h.id));
    await audit(tx, actor, "holiday.remove", "holiday", h.id, { startsOn: h.startsOn, endsOn: h.endsOn, note: h.note, restored, kept });
    return { restored, kept, batches: told };
  });
}

/* ─────────────── The Changes and holidays page ─────────────── */

export type StandingChange = {
  id: string;
  batchId: string;
  batchLabel: string;
  departmentId: string;
  date: string;
  kind: "cancelled" | "rescheduled" | "extra";
  newDate: string | null;
  startTime: string | null;
  endTime: string | null;
  note: string | null;
  holidayId: string | null;
  madeBy: string | null;
  madeAt: Date;
  /** The date's usual classes, which a cancel or move takes. */
  usual: { startTime: string; endTime: string }[];
  takeBack: boolean;
  cancelMoved: boolean;
  whyItStays: string | null;
  /** Its classes are today or ahead (the class moved to, for a move). */
  ahead: boolean;
};

export type HolidayRow = {
  id: string;
  startsOn: string;
  endsOn: string;
  note: string;
  madeBy: string | null;
  madeAt: Date;
  /** Days still cancelled by it, in how many batches, and how many can still come back. */
  cancels: number;
  batches: number;
  canTakeBack: number;
};

/**
 * Every change to classes that stands, across the batches the person may change
 * (`batch.update`), upcoming first (then the rest, newest first), and the holidays. Needs
 * `batch.update` somewhere (Live classes › Changes and holidays).
 */
export async function instituteChanges(actor: Actor): Promise<{ today: string; changes: StandingChange[]; holidays: HolidayRow[] }> {
  const r = reach(actor, "batch.update", uni(actor));
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0) throw new ForbiddenError("Only people who manage batches can see changes to classes.");
  return withTenant(actor, async (tx) => {
    const now = await nowAt(tx, uni(actor));
    const list = (
      await tx
        .select({ batch: batches, courseTitle: courses.title })
        .from(batches)
        .innerJoin(courses, eq(courses.id, batches.courseId))
        .where(and(eq(batches.universityId, uni(actor)), eq(batches.recorded, false)))
    ).filter((x) => r.all || r.departmentIds.has(x.batch.departmentId) || r.batchIds.has(x.batch.id));
    const changes: StandingChange[] = [];
    if (list.length > 0) {
      const ids = list.map((x) => x.batch.id);
      const rows = await tx
        .select({ o: sessionOverrides, by: users.name })
        .from(sessionOverrides)
        .leftJoin(users, eq(users.id, sessionOverrides.createdBy))
        .where(inArray(sessionOverrides.batchId, ids));
      const standing = new Set(latestOverrides(rows.map((x) => x.o)).map((o) => o.id));
      const slots = new Map<string, Slot[]>();
      const earlier = new Map<string, PastTimings[]>();
      for (const id of ids) {
        slots.set(id, await slotsOf(tx, id));
        earlier.set(id, await earlierOf(tx, id));
      }
      const info = new Map(list.map((x) => [x.batch.id, x]));
      for (const { o, by } of rows) {
        if (!standing.has(o.id)) continue;
        const b = info.get(o.batchId)!;
        const usual = usualClasses({ startDate: b.batch.startDate, endDate: b.batch.endDate, slots: slots.get(o.batchId) ?? [], earlier: earlier.get(o.batchId) ?? [] }, o.date);
        const options = changeOptions(o, usual, now.today, now.minutes);
        const on = o.kind === "rescheduled" && o.newDate ? (o.newDate > o.date ? o.newDate : o.date) : o.date;
        changes.push({
          id: o.id,
          batchId: o.batchId,
          batchLabel: `${b.courseTitle}, ${b.batch.name}`,
          departmentId: b.batch.departmentId,
          date: o.date,
          kind: o.kind,
          newDate: o.newDate,
          startTime: o.startTime,
          endTime: o.endTime,
          note: o.note,
          holidayId: o.holidayId,
          madeBy: by,
          madeAt: o.createdAt,
          usual: usual.map((s) => ({ startTime: s.startTime, endTime: s.endTime })),
          ...options,
          whyItStays: options.takeBack ? null : whyItStays(o, usual, now, options.cancelMoved),
          ahead: on >= now.today || options.takeBack || options.cancelMoved,
        });
      }
    }
    // Upcoming first, soonest first; then the rest, newest first.
    changes.sort((a, b) => Number(b.ahead) - Number(a.ahead) || (a.ahead ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)) || a.batchLabel.localeCompare(b.batchLabel));

    const hs = await tx
      .select({ h: holidays, by: users.name })
      .from(holidays)
      .leftJoin(users, eq(users.id, holidays.createdBy))
      .where(eq(holidays.universityId, uni(actor)))
      .orderBy(asc(holidays.startsOn));
    const hRows: HolidayRow[] = [];
    for (const { h, by } of hs) {
      const mine = changes.filter((c) => c.holidayId === h.id);
      // A HOD sees a holiday only through their own batches' cancels; one with none of theirs left isn't theirs to see.
      if (mine.length === 0 && !r.all) continue;
      hRows.push({
        id: h.id,
        startsOn: h.startsOn,
        endsOn: h.endsOn,
        note: h.note,
        madeBy: by,
        madeAt: h.createdAt,
        cancels: mine.length,
        batches: new Set(mine.map((c) => c.batchId)).size,
        canTakeBack: mine.filter((c) => c.takeBack).length,
      });
    }
    hRows.sort((a, b) => Number(b.endsOn >= now.today) - Number(a.endsOn >= now.today) || a.startsOn.localeCompare(b.startsOn));
    return { today: now.today, changes, holidays: hRows };
  });
}

/** Departments for the holiday sheet's "chosen departments": those the person may change batches in. */
export async function holidayChoices(actor: Actor): Promise<{ departments: { id: string; name: string }[]; batches: { id: string; label: string; departmentId: string }[] }> {
  const r = reach(actor, "batch.update", uni(actor));
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0) return { departments: [], batches: [] };
  return withTenant(actor, async (tx) => {
    const now = await nowAt(tx, uni(actor));
    const rows = (
      await tx
        .select({ id: batches.id, name: batches.name, departmentId: batches.departmentId, courseTitle: courses.title, departmentName: departments.name })
        .from(batches)
        .innerJoin(courses, eq(courses.id, batches.courseId))
        .innerJoin(departments, eq(departments.id, batches.departmentId))
        .where(and(eq(batches.universityId, uni(actor)), eq(batches.recorded, false), ne(batches.status, "archived"), sql`${batches.endDate} >= ${now.today}`))
        .orderBy(asc(courses.title), asc(batches.name))
    ).filter((b) => r.all || r.departmentIds.has(b.departmentId) || r.batchIds.has(b.id));
    const depts = [...new Map(rows.map((b) => [b.departmentId, { id: b.departmentId, name: b.departmentName }])).values()].sort((a, b) => a.name.localeCompare(b.name));
    return { departments: depts, batches: rows.map((b) => ({ id: b.id, label: `${b.courseTitle}, ${b.name}`, departmentId: b.departmentId })) };
  });
}

/** "Thu 4 Dec, 9–11 am": for a change's line. */
export function classLine(date: string, c: { startTime: string | null; endTime: string | null }) {
  return c.startTime && c.endTime ? `${day(date)}, ${formatTime(c.startTime)}–${formatTime(c.endTime)}` : day(date);
}

