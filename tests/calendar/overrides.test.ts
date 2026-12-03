/**
 * Several changes to one class date: the latest change wins. A cancel or a move of a batch's
 * regular class on a date replaces any earlier cancel or move of that same date, so every
 * reader (the student's timetable, the batch calendar, the student's full timetable, joining
 * a class, the attendance list of classes) gives one answer. Extra classes stay independent:
 * several on one date are allowed, and an extra class never replaces a cancel or a move.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { and, asc, eq, sql } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, notifications, sessionOverrides } from "@/db/schema";
import { joinClass } from "@/modules/live-classes/join";
import { batchAttendance } from "@/modules/live-classes/overview";
import type { Actor } from "@/server/authz/engine";
import { getBatchPlan, myBatchTimetable } from "@/server/services/batch-plan";
import { addSessionOverride, scheduledBatches } from "@/server/services/batches";
import { batchTimetable, currentOverrides, expandSessions, type Override, type ScheduledBatch } from "@/server/services/schedule";
import { studentTimetable } from "@/server/services/timetable";
import { withTenant } from "@/server/tenant";
import { ist, liveSetup, MON, THU, TUE, WED, FRI } from "../live-classes/helpers";

afterAll(() => closeDb());

// liveSetup's batch: Mon–Fri 9–11 am from Mon 4 Nov 2030.
const SAT = "2030-11-09";
const SUN = "2030-11-10";
const WEEK = { from: MON, to: SUN };
/** After the whole first week, so every class in it has ended. */
const AFTER_WEEK = ist("2030-11-11", "08:00");

type Setup = Awaited<ReturnType<typeof liveSetup>>;

const rowsOn = (batchId: string, date: string) =>
  systemDb()
    .select()
    .from(sessionOverrides)
    .where(and(eq(sessionOverrides.batchId, batchId), eq(sessionOverrides.date, date)))
    .orderBy(asc(sessionOverrides.createdAt));

/** The batch's classes this week on the student's timetable, as "date start kind". */
async function studentWeek(student: Actor, batchId: string) {
  return (await studentTimetable(student, WEEK)).sessions.filter((s) => s.batchId === batchId).map((s) => `${s.date} ${s.startTime.slice(0, 5)} ${s.kind}`);
}

/** The batch calendar (admin batch page) for the first week: class days and dates without a class. */
async function batchCalendar(ctx: Setup) {
  const { timetable } = await getBatchPlan(ctx.hod, ctx.batch.id);
  return {
    days: timetable.days.filter((d) => d.date <= SUN).map((d) => `${d.date} ${d.entries.map((e) => `${e.startTime.slice(0, 5)} ${e.kind}`).join(", ")}`),
    offDays: timetable.offDays.filter((d) => d.date <= SUN),
  };
}

/** The student's own full timetable (learner app). */
async function learnerCalendar(ctx: Setup) {
  const t = await myBatchTimetable(ctx.students[0], ctx.enrolments[0]);
  return { days: t.days.filter((d) => d.date <= SUN).map((d) => d.date), offDays: t.offDays.filter((d) => d.date <= SUN) };
}

/** The attendance page's list of this week's classes, oldest first. */
async function attendanceList(ctx: Setup) {
  const view = await batchAttendance(ctx.faculty, ctx.batch.id, AFTER_WEEK);
  return view.past
    .filter((s) => s.date <= SUN)
    .map((s) => `${s.date} ${s.startTime.slice(0, 5)}`)
    .reverse();
}

describe("calendar: the latest change to a class date wins", () => {
  it("cancel, then move the same class: only the move shows, everywhere", async () => {
    const ctx = await liveSetup("Override Cancel Move U", { students: 1 });
    await addSessionOverride(ctx.hod, ctx.batch.id, { date: TUE, kind: "cancelled", note: "Holiday" });
    await addSessionOverride(ctx.hod, ctx.batch.id, { date: TUE, kind: "rescheduled", newDate: SAT, startTime: "14:00", endTime: "16:00", note: "Back on Saturday" });

    const rows = await rowsOn(ctx.batch.id, TUE);
    expect(rows.map((r) => [r.kind, r.newDate])).toEqual([["rescheduled", SAT]]);

    // The student's timetable.
    expect(await studentWeek(ctx.students[0], ctx.batch.id)).toEqual([
      `${MON} 09:00 regular`,
      `${WED} 09:00 regular`,
      `${THU} 09:00 regular`,
      `${FRI} 09:00 regular`,
      `${SAT} 14:00 rescheduled`,
    ]);
    // The batch calendar.
    const cal = await batchCalendar(ctx);
    expect(cal.days).toEqual([
      `${MON} 09:00 regular`,
      `${WED} 09:00 regular`,
      `${THU} 09:00 regular`,
      `${FRI} 09:00 regular`,
      `${SAT} 14:00 rescheduled`,
    ]);
    expect(cal.offDays).toEqual([{ date: TUE, weekday: 2, kind: "moved", movedTo: SAT, note: "Back on Saturday" }]);
    // The student's full timetable.
    expect(await learnerCalendar(ctx)).toEqual({ days: [MON, WED, THU, FRI, SAT], offDays: cal.offDays });
    // Joining: the old date points at the new one, which can be joined.
    expect(await joinClass(ctx.students[0], ctx.batch.id, TUE, null, ist(TUE, "09:00"))).toMatchObject({
      kind: "moved",
      to: { date: SAT, startTime: "14:00", endTime: "16:00" },
    });
    expect(await joinClass(ctx.students[0], ctx.batch.id, SAT, null, ist(SAT, "14:00"))).toMatchObject({ kind: "go" });
    // The attendance page's list of classes.
    expect(await attendanceList(ctx)).toEqual([`${MON} 09:00`, `${WED} 09:00`, `${THU} 09:00`, `${FRI} 09:00`, `${SAT} 14:00`]);

    // Students were told both times; the second says what it replaces.
    const told = await systemDb()
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, ctx.students[0].userId), eq(notifications.kind, "timetable.changed")))
      .orderBy(asc(notifications.createdAt));
    expect(told.map((n) => n.title)).toEqual([
      "Data Analytics: class on Tue, 5 Nov is cancelled",
      "Data Analytics: class on Tue, 5 Nov moved to Sat, 9 Nov",
    ]);
    expect(told[1].body).toBe("Back on Saturday. This replaces the earlier cancellation.");
    // The replaced change is in the audit log.
    const logged = await systemDb()
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, ctx.batch.id), eq(auditLog.action, "batch.override")))
      .orderBy(asc(auditLog.at));
    expect(logged).toHaveLength(2);
    expect(logged[0].data).not.toHaveProperty("replaced");
    expect(logged[1].data).toMatchObject({ kind: "rescheduled", replaced: [{ kind: "cancelled", date: TUE, newDate: null, note: "Holiday" }] });
  });

  it("move twice: only the latest move shows", async () => {
    const ctx = await liveSetup("Override Move Twice U", { students: 1 });
    await addSessionOverride(ctx.hod, ctx.batch.id, { date: WED, kind: "rescheduled", newDate: SAT, startTime: "14:00", endTime: "16:00" });
    await addSessionOverride(ctx.hod, ctx.batch.id, { date: WED, kind: "rescheduled", newDate: SUN, startTime: "10:00", endTime: "12:00" });

    expect((await rowsOn(ctx.batch.id, WED)).map((r) => r.newDate)).toEqual([SUN]);
    expect(await studentWeek(ctx.students[0], ctx.batch.id)).toEqual([
      `${MON} 09:00 regular`,
      `${TUE} 09:00 regular`,
      `${THU} 09:00 regular`,
      `${FRI} 09:00 regular`,
      `${SUN} 10:00 rescheduled`,
    ]);
    const cal = await batchCalendar(ctx);
    expect(cal.days).toEqual([`${MON} 09:00 regular`, `${TUE} 09:00 regular`, `${THU} 09:00 regular`, `${FRI} 09:00 regular`, `${SUN} 10:00 rescheduled`]);
    expect(cal.offDays).toEqual([{ date: WED, weekday: 3, kind: "moved", movedTo: SUN, note: null }]);
    expect(await learnerCalendar(ctx)).toEqual({ days: [MON, TUE, THU, FRI, SUN], offDays: cal.offDays });
    expect(await joinClass(ctx.students[0], ctx.batch.id, WED, null, ist(WED, "09:00"))).toMatchObject({ kind: "moved", to: { date: SUN, startTime: "10:00" } });
    // The first move no longer stands: Saturday has no class.
    expect((await joinClass(ctx.students[0], ctx.batch.id, SAT, null, ist(SAT, "14:05"))).kind).toBe("no_class");
    expect(await attendanceList(ctx)).toEqual([`${MON} 09:00`, `${TUE} 09:00`, `${THU} 09:00`, `${FRI} 09:00`, `${SUN} 10:00`]);

    const [, second] = await systemDb()
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, ctx.students[0].userId), eq(notifications.kind, "timetable.changed")))
      .orderBy(asc(notifications.createdAt));
    expect(second.body).toBe("This replaces the earlier move to Sat, 9 Nov.");
  });

  it("move, then cancel: the class is cancelled and the moved class is gone", async () => {
    const ctx = await liveSetup("Override Move Cancel U", { students: 1 });
    await addSessionOverride(ctx.hod, ctx.batch.id, { date: THU, kind: "rescheduled", newDate: SAT, startTime: "14:00", endTime: "16:00" });
    await addSessionOverride(ctx.hod, ctx.batch.id, { date: THU, kind: "cancelled", note: "Exams" });

    expect((await rowsOn(ctx.batch.id, THU)).map((r) => r.kind)).toEqual(["cancelled"]);
    expect(await studentWeek(ctx.students[0], ctx.batch.id)).toEqual([`${MON} 09:00 regular`, `${TUE} 09:00 regular`, `${WED} 09:00 regular`, `${FRI} 09:00 regular`]);
    const cal = await batchCalendar(ctx);
    expect(cal.offDays).toEqual([{ date: THU, weekday: 4, kind: "cancelled", movedTo: null, note: "Exams" }]);
    expect(await joinClass(ctx.students[0], ctx.batch.id, THU, null, ist(THU, "09:00"))).toMatchObject({ kind: "cancelled", note: "Exams" });
    expect(await attendanceList(ctx)).toEqual([`${MON} 09:00`, `${TUE} 09:00`, `${WED} 09:00`, `${FRI} 09:00`]);
  });

  it("two extra classes on the same day both show", async () => {
    const ctx = await liveSetup("Override Two Extras U", { students: 1 });
    await addSessionOverride(ctx.hod, ctx.batch.id, { date: SAT, kind: "extra", startTime: "10:00", endTime: "11:00", note: "Doubts" });
    await addSessionOverride(ctx.hod, ctx.batch.id, { date: SAT, kind: "extra", startTime: "14:00", endTime: "15:00", note: "Revision" });

    expect((await rowsOn(ctx.batch.id, SAT)).map((r) => r.startTime)).toEqual(["10:00:00", "14:00:00"]);
    const week = await studentWeek(ctx.students[0], ctx.batch.id);
    expect(week.filter((w) => w.startsWith(SAT))).toEqual([`${SAT} 10:00 extra`, `${SAT} 14:00 extra`]);
    expect((await batchCalendar(ctx)).days.filter((d) => d.startsWith(SAT))).toEqual([`${SAT} 10:00 extra, 14:00 extra`]);
    expect(await joinClass(ctx.students[0], ctx.batch.id, SAT, "14:00", ist(SAT, "14:00"))).toMatchObject({ kind: "go" });
    expect((await attendanceList(ctx)).filter((s) => s.startsWith(SAT))).toEqual([`${SAT} 10:00`, `${SAT} 14:00`]);
  });

  it("an extra class and a cancelled regular class on the same day both stand, in either order", async () => {
    const ctx = await liveSetup("Override Extra Cancel U", { students: 1 });
    // Extra first, then cancel the regular class: the cancel doesn't remove the extra class.
    await addSessionOverride(ctx.hod, ctx.batch.id, { date: THU, kind: "extra", startTime: "15:00", endTime: "16:00" });
    await addSessionOverride(ctx.hod, ctx.batch.id, { date: THU, kind: "cancelled" });
    // Cancel first, then an extra class: the extra class doesn't undo the cancel.
    await addSessionOverride(ctx.hod, ctx.batch.id, { date: FRI, kind: "cancelled" });
    await addSessionOverride(ctx.hod, ctx.batch.id, { date: FRI, kind: "extra", startTime: "15:00", endTime: "16:00" });

    expect((await rowsOn(ctx.batch.id, THU)).map((r) => r.kind).sort()).toEqual(["cancelled", "extra"]);
    expect((await rowsOn(ctx.batch.id, FRI)).map((r) => r.kind).sort()).toEqual(["cancelled", "extra"]);
    expect(await studentWeek(ctx.students[0], ctx.batch.id)).toEqual([
      `${MON} 09:00 regular`,
      `${TUE} 09:00 regular`,
      `${WED} 09:00 regular`,
      `${THU} 15:00 extra`,
      `${FRI} 15:00 extra`,
    ]);
    const cal = await batchCalendar(ctx);
    expect(cal.days.filter((d) => d >= THU)).toEqual([`${THU} 15:00 extra`, `${FRI} 15:00 extra`]);
    // Both days still have a class (the extra one), so neither is listed as a day without a class.
    expect(cal.offDays).toEqual([]);
    // The regular class is cancelled; the extra class can be joined.
    expect(await joinClass(ctx.students[0], ctx.batch.id, THU, "09:00", ist(THU, "09:00"))).toMatchObject({ kind: "no_class" });
    expect(await joinClass(ctx.students[0], ctx.batch.id, FRI, null, ist(FRI, "15:00"))).toMatchObject({ kind: "go" });
    expect(await attendanceList(ctx)).toEqual([`${MON} 09:00`, `${TUE} 09:00`, `${WED} 09:00`, `${THU} 15:00`, `${FRI} 15:00`]);
  });

  it("only staff who can change the batch may change a class (allow and deny)", async () => {
    const ctx = await liveSetup("Override Deny U", { students: 1 });
    await expect(addSessionOverride(ctx.students[0], ctx.batch.id, { date: TUE, kind: "cancelled" })).rejects.toThrow(/access/);
    await addSessionOverride(ctx.hod, ctx.batch.id, { date: TUE, kind: "cancelled" });
    // A refused change doesn't replace anything.
    await expect(addSessionOverride(ctx.students[0], ctx.batch.id, { date: TUE, kind: "rescheduled", newDate: SAT, startTime: "14:00", endTime: "16:00" })).rejects.toThrow(
      /access/,
    );
    expect((await rowsOn(ctx.batch.id, TUE)).map((r) => r.kind)).toEqual(["cancelled"]);
  });

  it("two changes to the same class at the same moment leave exactly one", async () => {
    const ctx = await liveSetup("Override Race U", { students: 1 });
    await Promise.all([
      addSessionOverride(ctx.hod, ctx.batch.id, { date: TUE, kind: "cancelled" }),
      addSessionOverride(ctx.hod, ctx.batch.id, { date: TUE, kind: "rescheduled", newDate: SAT, startTime: "14:00", endTime: "16:00" }),
      addSessionOverride(ctx.hod, ctx.batch.id, { date: TUE, kind: "rescheduled", newDate: SUN, startTime: "10:00", endTime: "12:00" }),
    ]);
    expect(await rowsOn(ctx.batch.id, TUE)).toHaveLength(1);
  });
});

describe("calendar: older rows with several changes to one date", () => {
  it("every reader picks the newest change by when it was made, and the data repair keeps only that one", async () => {
    const ctx = await liveSetup("Override Legacy U", { students: 1 });
    const db = systemDb();
    const base = { universityId: ctx.uni.id, batchId: ctx.batch.id, date: THU };
    const day = 86_400_000;
    const now = Date.now();
    // Written by older code, in an order that isn't the order they were made in.
    await db.insert(sessionOverrides).values([
      { ...base, kind: "rescheduled", newDate: SUN, startTime: "10:00", endTime: "12:00", note: "Newest", createdAt: new Date(now - 1 * day) },
      { ...base, kind: "cancelled", note: "Middle", createdAt: new Date(now - 2 * day) },
      { ...base, kind: "rescheduled", newDate: SAT, startTime: "14:00", endTime: "16:00", note: "Oldest", createdAt: new Date(now - 3 * day) },
      { ...base, kind: "extra", startTime: "15:00", endTime: "16:00", note: "Extra one", createdAt: new Date(now - 4 * day) },
      { ...base, kind: "extra", startTime: "17:00", endTime: "18:00", note: "Extra two", createdAt: new Date(now - 5 * day) },
    ]);

    const [sched] = await withTenant(ctx.hod, (tx) => scheduledBatches(tx, [ctx.batch.id]));
    expect(sched.overrides!.filter((o) => o.date === THU).map((o) => o.note)).toEqual(["Extra two", "Extra one", "Newest"]);
    expect(await studentWeek(ctx.students[0], ctx.batch.id)).toEqual([
      `${MON} 09:00 regular`,
      `${TUE} 09:00 regular`,
      `${WED} 09:00 regular`,
      `${THU} 15:00 extra`,
      `${THU} 17:00 extra`,
      `${FRI} 09:00 regular`,
      `${SUN} 10:00 rescheduled`,
    ]);
    expect(await joinClass(ctx.students[0], ctx.batch.id, THU, "09:00", ist(THU, "09:00"))).toMatchObject({ kind: "no_class" });

    // The repair in src/db/backfill.sql: only the newest cancel or move of each date stays.
    const backfill = readFileSync(join(process.cwd(), "src/db/backfill.sql"), "utf8");
    const start = backfill.indexOf("delete from session_overrides");
    expect(start).toBeGreaterThan(-1);
    const repair = backfill.slice(start, backfill.indexOf(";", start) + 1);
    for (let i = 0; i < 2; i++) {
      await db.execute(sql.raw(repair));
      expect((await rowsOn(ctx.batch.id, THU)).map((r) => r.note)).toEqual(["Extra two", "Extra one", "Newest"]);
    }
    expect(await studentWeek(ctx.students[0], ctx.batch.id)).toContain(`${SUN} 10:00 rescheduled`);
  });

  it("the calendar logic itself keeps the last cancel or move of a date and every extra class", () => {
    const o = (kind: Override["kind"], extra: Partial<Override> = {}): Override => ({ date: TUE, kind, newDate: null, startTime: null, endTime: null, note: null, ...extra });
    const list: Override[] = [
      o("cancelled", { note: "First" }),
      o("extra", { startTime: "15:00", endTime: "16:00" }),
      o("rescheduled", { newDate: SAT, startTime: "14:00", endTime: "16:00", note: "Second" }),
      o("extra", { startTime: "17:00", endTime: "18:00" }),
      o("rescheduled", { newDate: SUN, startTime: "10:00", endTime: "12:00", note: "Third" }),
      o("cancelled", { date: WED, note: "Other date" }),
    ];
    expect(currentOverrides(list).map((x) => `${x.date} ${x.kind} ${x.note ?? x.startTime}`)).toEqual([
      `${TUE} extra 15:00`,
      `${TUE} extra 17:00`,
      `${TUE} rescheduled Third`,
      `${WED} cancelled Other date`,
    ]);

    const batch: ScheduledBatch = {
      batchId: "b",
      batchName: "Morning",
      courseId: "c",
      courseTitle: "Course",
      startDate: MON,
      endDate: FRI,
      slots: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startTime: "09:00", endTime: "11:00" })),
      overrides: list,
    };
    expect(expandSessions([batch], MON, SUN).map((s) => `${s.date} ${s.startTime} ${s.kind}`)).toEqual([
      `${MON} 09:00 regular`,
      `${TUE} 15:00 extra`,
      `${TUE} 17:00 extra`,
      `${THU} 09:00 regular`,
      `${FRI} 09:00 regular`,
      `${SUN} 10:00 rescheduled`,
    ]);
    const t = batchTimetable(batch, [], []);
    expect(t.days.map((d) => d.date)).toEqual([MON, TUE, THU, FRI, SUN]);
    expect(t.offDays).toEqual([{ date: WED, weekday: 3, kind: "cancelled", movedTo: null, note: "Other date" }]);
  });
});
