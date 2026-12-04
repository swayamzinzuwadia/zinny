/**
 * Changes to a batch's classes (session overrides): the latest cancel or move of a class is the
 * one that stands, extra classes stand side by side, a change can be taken back, and nothing
 * depends on the order the database returns rows in.
 */
import { afterAll, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, notifications, sessionOverrides } from "@/db/schema";
import { systemActorFor } from "@/server/actor";
import { withTenant } from "@/server/core";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { addSessionOverride, cancelMovedClass, createBatch, listSessionChanges, removeSessionChange, scheduledBatches, updateBatch } from "@/server/services/batches";
import { addStudentToBatch } from "@/server/services/enrolment";
import { createCourse } from "@/server/services/courses";
import { addDays, formatDate, minutesNowIn, todayIn } from "@/server/lib/dates";
import { liveClashes } from "@/modules/marketplace/service";
import { batchTimetable, changeOptions, classAhead, classNotOver, expandSessions, latestOverrides, usualClasses } from "@/server/services/schedule";
import { person, setupCourse, slots } from "../fixtures";

afterAll(() => closeDb());

// The fixture batch: Mon to Fri, 9 to 11 am, from Mon 4 Nov 2030.
const MON = "2030-11-04";
const WED = "2030-11-06";
const THU = "2030-11-07";
const SAT = "2030-11-09";
const SUN = "2030-11-10";
const WEEK = { from: "2030-11-04", to: "2030-11-10" };

type Shop = Awaited<ReturnType<typeof setupCourse>>;
let n = 0;

async function shop() {
  const s = await setupCourse({ name: `Changes ${++n}` });
  const student = await person(`Changes Student ${n}`, "student", { universityId: s.uni.id });
  await addStudentToBatch(s.hod, { batchId: s.batch.id, email: student.user.email });
  return { ...s, studentUserId: student.user.id };
}

/** The batch as every screen reads it, and its classes in the first week. */
async function read(s: Shop) {
  const sys = systemActorFor(s.uni.id);
  const [b] = await withTenant(sys, (tx) => scheduledBatches(tx, [s.batch.id]));
  const week = expandSessions([b], WEEK.from, WEEK.to).map((x) => `${x.date} ${x.startTime.slice(0, 5)} ${x.kind}`);
  const offDays = batchTimetable(b, [], []).offDays.map((d) => `${d.date} ${d.kind}${d.movedTo ? ` ${d.movedTo}` : ""}`);
  return { week, offDays };
}

const day = (d: string) => formatDate(d, { weekday: true });
const lastAudit = async (action: string) => (await systemDb().select().from(auditLog).where(eq(auditLog.action, action)).orderBy(desc(auditLog.at)).limit(1))[0];
const move = (to: string, start = "14:00", end = "16:00") => ({ date: MON, kind: "rescheduled" as const, newDate: to, startTime: start, endTime: end });

describe("the latest change to a class", () => {
  it("moved twice, shows only where it was moved last", async () => {
    const s = await shop();
    await addSessionOverride(s.hod, s.batch.id, move(WED));
    await addSessionOverride(s.hod, s.batch.id, move(THU));
    const { week, offDays } = await read(s);
    expect(week.filter((x) => x.includes("rescheduled"))).toEqual([`${THU} 14:00 rescheduled`]);
    expect(week.some((x) => x.startsWith(MON))).toBe(false);
    expect(offDays).toEqual([`${MON} moved ${THU}`]);
    // Stored: one change for Monday's class.
    expect(await systemDb().select().from(sessionOverrides).where(eq(sessionOverrides.batchId, s.batch.id))).toHaveLength(1);
    expect((await lastAudit("batch.override")).data).toMatchObject({ newDate: THU, replaced: [expect.objectContaining({ newDate: WED })] });
    // Students hear the class's new state, and that it replaces the earlier change.
    const [last] = await systemDb().select().from(notifications).where(and(eq(notifications.userId, s.studentUserId), eq(notifications.kind, "timetable.changed"))).orderBy(desc(notifications.createdAt)).limit(1);
    expect(last.title).toContain("moved to Thu");
    expect(last.body).toBe("It is no longer on Wed, 6 Nov. Still on for Wed, 6 Nov: the usual class, 9 am–11 am.");
  });

  it("cancelled then moved is moved; moved then cancelled is cancelled", async () => {
    const a = await shop();
    await addSessionOverride(a.hod, a.batch.id, { date: MON, kind: "cancelled" });
    await addSessionOverride(a.hod, a.batch.id, move(WED));
    expect((await read(a)).offDays).toEqual([`${MON} moved ${WED}`]);
    expect((await read(a)).week).toContain(`${WED} 14:00 rescheduled`);

    const b = await shop();
    await addSessionOverride(b.hod, b.batch.id, move(WED));
    await addSessionOverride(b.hod, b.batch.id, { date: MON, kind: "cancelled" });
    const { week, offDays } = await read(b);
    expect(offDays).toEqual([`${MON} cancelled`]);
    expect(week.some((x) => x.includes("rescheduled"))).toBe(false);
  });

  it("leaves extra classes alone, on the same date too", async () => {
    const s = await shop();
    await addSessionOverride(s.hod, s.batch.id, { date: MON, kind: "extra", startTime: "15:00", endTime: "16:00" });
    await addSessionOverride(s.hod, s.batch.id, { date: MON, kind: "extra", startTime: "17:00", endTime: "18:00" });
    await addSessionOverride(s.hod, s.batch.id, { date: MON, kind: "cancelled" });
    const { week } = await read(s);
    expect(week.filter((x) => x.startsWith(MON))).toEqual([`${MON} 15:00 extra`, `${MON} 17:00 extra`]);
  });

  it("is the one that counts for changes stored before this rule, whatever order they come back in", () => {
    const at = (m: number) => new Date(Date.UTC(2030, 10, 1, 0, m));
    const rows = [
      { id: "b", batchId: "x", date: MON, kind: "rescheduled", createdAt: at(5) },
      { id: "e", batchId: "x", date: MON, kind: "extra", createdAt: at(1) },
      { id: "a", batchId: "x", date: MON, kind: "rescheduled", createdAt: at(1) },
      { id: "c", batchId: "y", date: MON, kind: "cancelled", createdAt: at(0) },
    ];
    const pick = (r: typeof rows) => latestOverrides(r).map((o) => o.id);
    expect(pick(rows)).toEqual(["e", "b", "c"]);
    expect(pick([...rows].reverse())).toEqual(["e", "b", "c"]);
  });

  it("two saves at once leave one change standing", async () => {
    const s = await shop();
    await Promise.all([addSessionOverride(s.hod, s.batch.id, move(WED)), addSessionOverride(s.hod, s.batch.id, move(THU))]);
    const stored = await systemDb().select().from(sessionOverrides).where(eq(sessionOverrides.batchId, s.batch.id));
    expect(stored).toHaveLength(1);
    expect((await read(s)).week.filter((x) => x.includes("rescheduled"))).toHaveLength(1);
  });
});

describe("taking a change back", () => {
  it("puts the class back as usual, or takes the extra class off, and tells students", async () => {
    const s = await shop();
    await addSessionOverride(s.hod, s.batch.id, move(WED));
    await addSessionOverride(s.hod, s.batch.id, { date: THU, kind: "extra", startTime: "15:00", endTime: "16:00" });
    const changes = await listSessionChanges(s.hod, s.batch.id);
    expect(changes.map((c) => [c.date, c.kind])).toEqual([
      [MON, "rescheduled"],
      [THU, "extra"],
    ]);
    await removeSessionChange(s.hod, s.batch.id, changes[0].id);
    const back = await read(s);
    expect(back.week).toContain(`${MON} 09:00 regular`);
    expect(back.offDays).toEqual([]);
    expect((await lastAudit("batch.override_remove")).data).toMatchObject({ removed: [expect.objectContaining({ kind: "rescheduled", newDate: WED })] });
    await removeSessionChange(s.admin, s.batch.id, changes[1].id);
    expect((await read(s)).week.some((x) => x.includes("extra"))).toBe(false);
    const told = await systemDb().select().from(notifications).where(and(eq(notifications.userId, s.studentUserId), eq(notifications.kind, "timetable.changed")));
    expect(told.map((x) => x.title)).toEqual(expect.arrayContaining([expect.stringContaining("is back on as usual"), expect.stringContaining("the extra class on")]));
    // Already gone, or not a change of this batch: not found.
    await expect(removeSessionChange(s.hod, s.batch.id, changes[0].id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(removeSessionChange(s.hod, s.batch.id, "not-an-id")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("is for people who may change the batch, at its institute", async () => {
    const s = await shop();
    const o = await addSessionOverride(s.hod, s.batch.id, move(WED));
    const student = await s.student("Changes Nosy");
    const faculty = await (await person("Changes Visiting", "visiting_faculty", { batchId: s.batch.id, universityId: s.uni.id })).actor();
    for (const who of [student, faculty]) {
      await expect(removeSessionChange(who, s.batch.id, o.id)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(listSessionChanges(who, s.batch.id)).rejects.toBeInstanceOf(ForbiddenError);
    }
    const other = await setupCourse({ name: "Changes Elsewhere" });
    await expect(removeSessionChange(other.admin, s.batch.id, o.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(listSessionChanges(other.admin, s.batch.id)).rejects.toBeInstanceOf(NotFoundError);
    // Another batch's change can't be taken back through this batch.
    await expect(removeSessionChange(other.hod, other.batch.id, o.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await systemDb().select().from(sessionOverrides).where(eq(sessionOverrides.id, o.id))).toHaveLength(1);
  });
});

const titles = async (userId: string) =>
  (await systemDb().select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.kind, "timetable.changed"))).orderBy(desc(notifications.createdAt))).map(
    (x) => `${x.title} | ${x.body}`,
  );

describe("a class moved to a day with no usual class", () => {
  it("is cancelled or moved again by the date it was moved to", async () => {
    const s = await shop();
    await addSessionOverride(s.hod, s.batch.id, move(SAT, "10:00", "12:00"));
    await addSessionOverride(s.hod, s.batch.id, { date: SAT, kind: "cancelled" });
    const stored = await systemDb().select().from(sessionOverrides).where(eq(sessionOverrides.batchId, s.batch.id));
    expect(stored.map((o) => [o.date, o.kind])).toEqual([[MON, "cancelled"]]);
    const { week, offDays } = await read(s);
    expect(week.some((x) => x.startsWith(SAT) || x.startsWith(MON))).toBe(false);
    expect(offDays).toEqual([`${MON} cancelled`]);
    expect((await titles(s.studentUserId))[0]).toBe("Data Analytics: the class moved to Sat, 9 Nov is cancelled | ");
    expect((await lastAudit("batch.override")).data).toMatchObject({ date: MON, askedFor: SAT, kind: "cancelled" });

    const t = await shop();
    await addSessionOverride(t.hod, t.batch.id, move(SAT, "10:00", "12:00"));
    await addSessionOverride(t.hod, t.batch.id, { date: SAT, kind: "rescheduled", newDate: SUN, startTime: "11:00", endTime: "13:00" });
    expect((await read(t)).week.filter((x) => x.includes("rescheduled"))).toEqual([`${SUN} 11:00 rescheduled`]);
    expect((await read(t)).offDays).toEqual([`${MON} moved ${SUN}`]);
  });

  it("is refused when it can't tell which class is meant, or there is no class to change", async () => {
    const s = await shop();
    await addSessionOverride(s.hod, s.batch.id, move(SAT, "10:00", "11:00"));
    await addSessionOverride(s.hod, s.batch.id, { date: "2030-11-05", kind: "rescheduled", newDate: SAT, startTime: "12:00", endTime: "13:00" });
    await expect(addSessionOverride(s.hod, s.batch.id, { date: SAT, kind: "cancelled" })).rejects.toThrow(
      "Classes from Mon, 4 Nov and Tue, 5 Nov were moved to Sat, 9 Nov. To cancel one, pick its original date.",
    );
    await expect(addSessionOverride(s.hod, s.batch.id, { date: SUN, kind: "cancelled" })).rejects.toThrow("This batch has no class on Sun, 10 Nov to cancel.");
    await addSessionOverride(s.hod, s.batch.id, { date: SUN, kind: "extra", startTime: "10:00", endTime: "11:00" });
    await expect(addSessionOverride(s.hod, s.batch.id, { date: SUN, kind: "rescheduled", newDate: "2030-11-11", startTime: "10:00", endTime: "11:00" })).rejects.toThrow(
      "Sun, 10 Nov has only an extra class. To move it, take it back under Changes made and add an extra class at the new time.",
    );
    await addSessionOverride(s.hod, s.batch.id, { date: SUN, kind: "extra", startTime: "15:00", endTime: "16:00" });
    await expect(addSessionOverride(s.hod, s.batch.id, { date: SUN, kind: "cancelled" })).rejects.toThrow(
      "Sun, 10 Nov has only extra classes. To call one off, take it back under Changes made.",
    );
    // Outside the batch's dates there is no usual class either.
    await expect(addSessionOverride(s.hod, s.batch.id, { date: "2030-11-01", kind: "cancelled" })).rejects.toBeInstanceOf(ValidationError);
    expect(await systemDb().select().from(sessionOverrides).where(eq(sessionOverrides.batchId, s.batch.id))).toHaveLength(4);
  });

  it("when cancelled, tells students what still runs on the day it was moved to", async () => {
    const s = await shop();
    await addSessionOverride(s.hod, s.batch.id, move(SAT, "10:00", "11:00"));
    await addSessionOverride(s.hod, s.batch.id, { date: SAT, kind: "extra", startTime: "15:00", endTime: "16:00" });
    await addSessionOverride(s.hod, s.batch.id, { date: MON, kind: "extra", startTime: "17:00", endTime: "18:00" });
    await addSessionOverride(s.hod, s.batch.id, { date: SAT, kind: "cancelled" });
    expect((await titles(s.studentUserId))[0]).toBe("Data Analytics: the class moved to Sat, 9 Nov is cancelled | Still on for Sat, 9 Nov: the extra class, 3 pm–4 pm.");
  });

  it("stays when the usual class of that day is cancelled, and students are told it does", async () => {
    const s = await shop();
    await addSessionOverride(s.hod, s.batch.id, move(WED));
    await addSessionOverride(s.hod, s.batch.id, { date: WED, kind: "extra", startTime: "17:00", endTime: "18:00" });
    await addSessionOverride(s.hod, s.batch.id, { date: WED, kind: "cancelled" });
    const { week } = await read(s);
    expect(week.filter((x) => x.startsWith(WED))).toEqual([`${WED} 14:00 rescheduled`, `${WED} 17:00 extra`]);
    expect((await titles(s.studentUserId))[0]).toContain(
      "class on Wed, 6 Nov is cancelled | Still on for Wed, 6 Nov: the class moved from Mon, 4 Nov, 2 pm–4 pm and the extra class, 5 pm–6 pm.",
    );
  });
});

describe("a day with two usual classes", () => {
  it("is cancelled or moved as a whole, and students are told it's both", async () => {
    const s = await setupCourse({ name: "Changes Twice" });
    const student = await person("Changes Twice Student", "student", { universityId: s.uni.id });
    const b = await createBatch(s.hod, {
      courseId: s.course.id,
      name: "Morning and evening",
      startDate: "2030-11-04",
      endDate: "2030-12-31",
      seatLimit: 10,
      slots: [...slots([1], "09:00", "10:00"), ...slots([1], "16:00", "17:00")],
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    });
    const { addStudentToBatch: add } = await import("@/server/services/enrolment");
    await add(s.hod, { batchId: b.id, email: student.user.email });
    expect(usualClasses({ startDate: "2030-11-04", endDate: "2030-12-31", slots: [...slots([1], "16:00", "17:00"), ...slots([1], "09:00", "10:00")] }, MON).map((x) => x.startTime)).toEqual(["09:00", "16:00"]);
    await addSessionOverride(s.hod, b.id, { date: MON, kind: "cancelled" });
    expect((await titles(student.user.id))[0]).toContain("classes on Mon, 4 Nov are cancelled");
    const [c] = await listSessionChanges(s.hod, b.id);
    expect(c.usual.map((x) => x.startTime)).toEqual(["09:00:00", "16:00:00"]);
  });
});

describe("what can still be taken back", () => {
  const usual = [{ weekday: 1, startTime: "09:00:00", endTime: "11:00:00" }];
  const TODAY = "2030-11-04";
  const at = (h: number, m = 0) => h * 60 + m;

  it("is a change whose classes haven't ended", () => {
    const cancel = { date: TODAY, kind: "cancelled" as const, newDate: null, startTime: null, endTime: null };
    expect(changeOptions(cancel, usual, TODAY, at(8, 59))).toEqual({ takeBack: true, cancelMoved: false });
    // Under way (a teacher who didn't turn up, cancelled by mistake): still brought back.
    expect(changeOptions(cancel, usual, TODAY, at(10))).toEqual({ takeBack: true, cancelMoved: false });
    expect(changeOptions(cancel, usual, TODAY, at(11))).toEqual({ takeBack: false, cancelMoved: false });
    expect(changeOptions(cancel, usual, "2030-11-03", at(23, 59)).takeBack).toBe(true);
    // A day the batch no longer meets has nothing to bring back.
    expect(changeOptions(cancel, [], "2030-11-03", at(0)).takeBack).toBe(false);

    // Moved from today to tomorrow, 2 to 4 pm.
    const moved = { date: TODAY, kind: "rescheduled" as const, newDate: "2030-11-05", startTime: "14:00:00", endTime: "16:00:00" };
    expect(changeOptions(moved, usual, TODAY, at(10))).toEqual({ takeBack: true, cancelMoved: true });
    expect(changeOptions(moved, usual, TODAY, at(11))).toEqual({ takeBack: false, cancelMoved: true });
    expect(changeOptions(moved, usual, "2030-11-05", at(15))).toEqual({ takeBack: false, cancelMoved: true });
    expect(changeOptions(moved, usual, "2030-11-05", at(16))).toEqual({ takeBack: false, cancelMoved: false });
    expect(changeOptions(moved, [], "2030-11-03", at(0))).toEqual({ takeBack: false, cancelMoved: true });

    const extra = { date: TODAY, kind: "extra" as const, newDate: null, startTime: "18:00:00", endTime: "19:00:00" };
    expect(changeOptions(extra, [], TODAY, at(18, 30)).takeBack).toBe(true);
    expect(changeOptions(extra, [], TODAY, at(19)).takeBack).toBe(false);

    // Two classes that day: once the first has ended, the day stays.
    const two = [...usual, { weekday: 1, startTime: "16:00:00", endTime: "17:00:00" }];
    expect(changeOptions(cancel, two, TODAY, at(12)).takeBack).toBe(false);
    expect(classAhead(TODAY, "09:00", TODAY, at(8, 59))).toBe(true);
    expect(classAhead(TODAY, "09:00", TODAY, at(9))).toBe(false);
  });

  it("refuses classes that have gone by; a moved class still to end can be cancelled", async () => {
    const s = await setupCourse({ name: "Changes Past" });
    const student = await person("Changes Past Student", "student", { universityId: s.uni.id });
    const today = todayIn(s.uni.timezone);
    const b = await createBatch(s.hod, {
      courseId: s.course.id,
      name: "Every day",
      startDate: addDays(today, -20),
      endDate: addDays(today, 40),
      seatLimit: 10,
      slots: slots([1, 2, 3, 4, 5, 6, 7], "09:00", "10:00"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    });
    const { addStudentToBatch: add } = await import("@/server/services/enrolment");
    await add(s.hod, { batchId: b.id, email: student.user.email });
    const ahead = addDays(today, 3);

    // A class that has gone by can't be cancelled or moved, and nothing new can be put in the past.
    await expect(addSessionOverride(s.hod, b.id, { date: addDays(today, -1), kind: "cancelled" })).rejects.toThrow(
      `The class on ${day(addDays(today, -1))} has gone by, so it can't be cancelled now.`,
    );
    await expect(addSessionOverride(s.hod, b.id, { date: addDays(today, -1), kind: "rescheduled", newDate: ahead, startTime: "15:00", endTime: "16:00" })).rejects.toThrow(
      /has gone by, so it can't be moved now/,
    );
    await expect(addSessionOverride(s.hod, b.id, { date: addDays(today, -1), kind: "extra", startTime: "15:00", endTime: "16:00" })).rejects.toThrow(
      "Pick a date and time for the extra class that are still ahead.",
    );
    await expect(addSessionOverride(s.hod, b.id, { date: ahead, kind: "rescheduled", newDate: addDays(today, -1), startTime: "15:00", endTime: "16:00" })).rejects.toThrow(
      "Pick a new date and time that are still ahead.",
    );

    // Changes made earlier, whose dates have since gone by.
    const stored = async (v: Partial<typeof sessionOverrides.$inferInsert> & { date: string; kind: "cancelled" | "rescheduled" | "extra" }) =>
      (await systemDb().insert(sessionOverrides).values({ universityId: s.uni.id, batchId: b.id, ...v }).returning())[0];
    const cancelled = await stored({ date: addDays(today, -3), kind: "cancelled" });
    const moved = await stored({ date: addDays(today, -2), kind: "rescheduled", newDate: ahead, startTime: "15:00", endTime: "16:00" });
    const back = await stored({ date: addDays(today, 2), kind: "rescheduled", newDate: addDays(today, -4), startTime: "15:00", endTime: "16:00" });
    const extraPast = await stored({ date: addDays(today, -5), kind: "extra", startTime: "18:00", endTime: "19:00" });
    const extraAhead = await addSessionOverride(s.hod, b.id, { date: ahead, kind: "extra", startTime: "18:00", endTime: "19:00" });

    const byId = new Map((await listSessionChanges(s.hod, b.id)).map((c) => [c.id, c]));
    expect(byId.get(extraAhead.id)!.whyItStays).toBeNull();
    expect(byId.get(back.id)!.whyItStays).toMatch(/has gone by, so this change can't be taken back/);
    expect([cancelled, moved, back, extraPast, extraAhead].map((o) => [byId.get(o.id)!.takeBack, byId.get(o.id)!.cancelMoved])).toEqual([
      [false, false],
      [false, true],
      [false, false],
      [false, false],
      [true, false],
    ]);
    await expect(removeSessionChange(s.hod, b.id, cancelled.id)).rejects.toThrow(
      `The usual class time on ${day(addDays(today, -3))} has passed, so its cancel can't be taken back.`,
    );
    await expect(removeSessionChange(s.hod, b.id, moved.id)).rejects.toThrow(/You can still cancel the class moved to/);
    await expect(removeSessionChange(s.hod, b.id, back.id)).rejects.toThrow(/has gone by, so this change can't be taken back/);
    await expect(removeSessionChange(s.hod, b.id, extraPast.id)).rejects.toThrow(/has gone by, so it can't be taken off/);
    await expect(cancelMovedClass(s.hod, b.id, back.id)).rejects.toThrow(/has gone by, so it can't be cancelled now/);
    await expect(cancelMovedClass(s.hod, b.id, extraAhead.id)).rejects.toThrow("Only a moved class can be cancelled here.");
    // The class moved to a day gone by can't be cancelled or moved again through its original date either.
    await expect(addSessionOverride(s.hod, b.id, { date: addDays(today, 2), kind: "cancelled" })).rejects.toThrow(/has gone by, so it can't be cancelled now/);
    // A day gone by that was cancelled can't be cancelled again, but its class can be made up later.
    await expect(addSessionOverride(s.hod, b.id, { date: addDays(today, -3), kind: "cancelled", note: "Holiday" })).rejects.toThrow(
      `The class on ${day(addDays(today, -3))} is already cancelled, and it has gone by. To make it up, choose Move class for this date and a new time.`,
    );
    await addSessionOverride(s.hod, b.id, { date: addDays(today, -3), kind: "rescheduled", newDate: addDays(today, 4), startTime: "15:00", endTime: "16:00" });

    // Calling off the moved class stores a cancel of its original date in place of the move.
    await cancelMovedClass(s.hod, b.id, moved.id);
    const rows = await systemDb().select().from(sessionOverrides).where(and(eq(sessionOverrides.batchId, b.id), eq(sessionOverrides.date, addDays(today, -2))));
    expect(rows.map((o) => o.kind)).toEqual(["cancelled"]);
    expect((await titles(student.user.id))[0]).toContain("the class moved to");
    // The move is gone now, so it can't be called off or taken back again.
    await expect(cancelMovedClass(s.hod, b.id, moved.id)).rejects.toThrow("This change was taken back or replaced in the meantime.");
    await expect(removeSessionChange(s.hod, b.id, moved.id)).rejects.toBeInstanceOf(NotFoundError);
    // Permissions as for taking back.
    const nosy = await s.student("Changes Past Nosy");
    await expect(cancelMovedClass(nosy, b.id, extraAhead.id)).rejects.toBeInstanceOf(ForbiddenError);
    const other = await setupCourse({ name: "Changes Past Elsewhere" });
    await expect(cancelMovedClass(other.admin, b.id, extraAhead.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("lets a class under way be cancelled, brought back or moved, but not one added in the past", async () => {
    const s = await setupCourse({ name: "Changes Now" });
    const today = todayIn(s.uni.timezone);
    // Needs a class that has started and not ended: all day, except in the day's last two minutes.
    if (minutesNowIn(s.uni.timezone) >= 1438) return;
    const b = await createBatch(s.hod, {
      courseId: s.course.id,
      name: "All day",
      startDate: addDays(today, -7),
      endDate: addDays(today, 7),
      seatLimit: 10,
      slots: slots([1, 2, 3, 4, 5, 6, 7], "00:00", "23:59"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    });
    // The teacher didn't turn up: the class under way is cancelled, and the mistake undone.
    const c = await addSessionOverride(s.hod, b.id, { date: today, kind: "cancelled", note: "Teacher unwell" });
    expect((await listSessionChanges(s.hod, b.id)).find((x) => x.id === c.id)).toMatchObject({ takeBack: true });
    await removeSessionChange(s.hod, b.id, c.id);
    await addSessionOverride(s.hod, b.id, { date: today, kind: "rescheduled", newDate: addDays(today, 1), startTime: "10:00", endTime: "11:00" });
    await expect(addSessionOverride(s.hod, b.id, { date: today, kind: "extra", startTime: "00:00", endTime: "00:30" })).rejects.toThrow(
      "Pick a date and time for the extra class that are still ahead.",
    );
  });

  it("calls off exactly the moved class asked for, even once its original day has no usual class", async () => {
    const s = await shop();
    const fromMon = await addSessionOverride(s.hod, s.batch.id, move(SAT, "10:00", "11:00"));
    // Tuesday's class moved onto Monday afternoon, then the batch stops meeting on Mondays.
    await addSessionOverride(s.hod, s.batch.id, { date: "2030-11-05", kind: "rescheduled", newDate: MON, startTime: "14:00", endTime: "15:00" });
    await updateBatch(s.hod, s.batch.id, { slots: slots([2, 3, 4, 5], "09:00", "11:00") });
    await cancelMovedClass(s.hod, s.batch.id, fromMon.id);
    const { week } = await read(s);
    expect(week.filter((x) => !x.includes("regular"))).toEqual([`${MON} 14:00 rescheduled`]);
    const stored = await systemDb().select().from(sessionOverrides).where(eq(sessionOverrides.batchId, s.batch.id));
    expect(stored.map((o) => `${o.date} ${o.kind}`).sort()).toEqual([`${MON} cancelled`, "2030-11-05 rescheduled"]);
  });

  it("through the form, changes the class of the date asked for, or says which to use when two could be meant", async () => {
    const s = await shop();
    await addSessionOverride(s.hod, s.batch.id, move(SAT, "10:00", "11:00"));
    await updateBatch(s.hod, s.batch.id, { slots: slots([2, 3, 4, 5], "09:00", "11:00") });
    // Mondays stopped: the move can't go back, but the moved class can be called off.
    const [m] = await listSessionChanges(s.hod, s.batch.id);
    expect(m).toMatchObject({ takeBack: false, cancelMoved: true, usual: [], whyItStays: expect.stringContaining("no longer has a usual class on Mon, 4 Nov") });
    await expect(removeSessionChange(s.hod, s.batch.id, m.id)).rejects.toThrow(
      "The batch no longer has a usual class on Mon, 4 Nov, so the class can't go back to that day. You can still cancel the class moved to Sat, 9 Nov.",
    );
    // Cancel Monday in the form: Monday's own (moved) class, not refused for having no usual class.
    await addSessionOverride(s.hod, s.batch.id, { date: MON, kind: "cancelled" });
    expect((await read(s)).week.filter((x) => !x.includes("regular"))).toEqual([]);
    expect((await titles(s.studentUserId))[0]).toContain("the class moved to Sat, 9 Nov is cancelled");

    const t = await shop();
    await addSessionOverride(t.hod, t.batch.id, move(SAT, "10:00", "11:00"));
    await addSessionOverride(t.hod, t.batch.id, { date: "2030-11-05", kind: "rescheduled", newDate: MON, startTime: "14:00", endTime: "15:00" });
    await updateBatch(t.hod, t.batch.id, { slots: slots([2, 3, 4, 5], "09:00", "11:00") });
    await expect(addSessionOverride(t.hod, t.batch.id, { date: MON, kind: "cancelled" })).rejects.toThrow(
      "Mon, 4 Nov has two changed classes: its own, moved to Sat, 9 Nov, and the one moved there from Tue, 5 Nov. Use Cancel this class on the one you mean under Changes made.",
    );
  });
});

describe("changes stored before the latest-wins rule", () => {
  it("read as the latest change only, in the timetable and in the marketplace's clash check", async () => {
    const s = await shop();
    const at = (m: number) => new Date(Date.UTC(2030, 9, 1, 0, m));
    // Stored the old way: three changes to Monday's class, newest last by time but not by insert order.
    await systemDb()
      .insert(sessionOverrides)
      .values([
        { universityId: s.uni.id, batchId: s.batch.id, date: MON, kind: "rescheduled", newDate: SUN, startTime: "10:00", endTime: "11:00", createdAt: at(30) },
        { universityId: s.uni.id, batchId: s.batch.id, date: MON, kind: "rescheduled", newDate: SAT, startTime: "10:00", endTime: "11:00", createdAt: at(10) },
        { universityId: s.uni.id, batchId: s.batch.id, date: MON, kind: "cancelled", createdAt: at(20) },
      ]);
    const { week, offDays } = await read(s);
    expect(week.filter((x) => !x.includes("regular"))).toEqual([`${SUN} 10:00 rescheduled`]);
    expect(offDays).toEqual([`${MON} moved ${SUN}`]);
    expect((await listSessionChanges(s.hod, s.batch.id)).map((c) => [c.kind, c.newDate])).toEqual([["rescheduled", SUN]]);

    // Another course's batch with an extra class on Saturday at 10: only the stale move would meet it.
    const other = await createCourse(s.hod, { departmentId: s.dept.id, title: "Changes Other Course", pricePaise: 0 });
    const weekend = await createBatch(s.hod, {
      courseId: other.id,
      name: "Saturday evening",
      startDate: "2030-11-04",
      endDate: "2030-12-31",
      seatLimit: 10,
      slots: slots([6], "18:00", "19:00"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    });
    await addSessionOverride(s.hod, weekend.id, { date: SAT, kind: "extra", startTime: "10:00", endTime: "11:00" });
    const clashes = await liveClashes(s.studentUserId, [s.batch.id, weekend.id], { together: true });
    expect(clashes.get(s.batch.id) ?? []).toEqual([]);
    expect(clashes.get(weekend.id) ?? []).toEqual([]);
    // The same check sees a one-off clash once the latest move does land on Saturday at 10.
    await addSessionOverride(s.hod, s.batch.id, move(SAT, "10:00", "11:00"));
    expect((await liveClashes(s.studentUserId, [s.batch.id, weekend.id], { together: true })).get(s.batch.id)?.map((c) => c.date)).toEqual([SAT]);
  });
});

describe("times and days that changed", () => {
  it("refuses a moved or extra class that ends before it starts, and reads old ones as running past midnight", async () => {
    const s = await shop();
    await expect(addSessionOverride(s.hod, s.batch.id, { date: SAT, kind: "extra", startTime: "21:00", endTime: "00:00" })).rejects.toThrow(
      "The class must end after it starts. Check the times, for example 2 pm to 4 pm.",
    );
    await expect(addSessionOverride(s.hod, s.batch.id, move(WED, "14:00", "03:00"))).rejects.toThrow("The class must end after it starts.");
    // 9 pm to midnight on the 4th is still on at 10 am, and 11:30 pm, on the 4th; over at midnight.
    expect(classNotOver(MON, "21:00", "00:00", MON, 10 * 60)).toBe(true);
    expect(classNotOver(MON, "21:00", "00:00", MON, 23 * 60 + 30)).toBe(true);
    expect(classNotOver(MON, "21:00", "00:00", "2030-11-05", 0)).toBe(false);
    expect(classNotOver(MON, "09:00", "11:00", MON, 11 * 60)).toBe(false);
  });

  it("treats a class moved within its own day as that day's change once the batch stops meeting then", async () => {
    const s = await shop();
    await addSessionOverride(s.hod, s.batch.id, move(MON, "16:00", "17:00"));
    await updateBatch(s.hod, s.batch.id, { slots: slots([2, 3, 4, 5], "09:00", "11:00") });
    await addSessionOverride(s.hod, s.batch.id, { date: MON, kind: "cancelled" });
    expect((await read(s)).week.some((x) => x.startsWith(MON))).toBe(false);
    expect((await titles(s.studentUserId))[0]).toContain("the class moved to Mon, 4 Nov is cancelled");
  });

  it("on a day the batch no longer meets, an old cancel doesn't hide that day's extra classes", async () => {
    const s = await shop();
    await addSessionOverride(s.hod, s.batch.id, { date: "2030-11-08", kind: "cancelled", note: "Holiday" });
    await updateBatch(s.hod, s.batch.id, { slots: slots([1, 2, 3, 4], "09:00", "11:00") });
    await expect(addSessionOverride(s.hod, s.batch.id, { date: "2030-11-08", kind: "cancelled" })).rejects.toThrow(
      "The batch no longer meets on Fri, 8 Nov, and that day is already cancelled.",
    );
    await addSessionOverride(s.hod, s.batch.id, { date: "2030-11-08", kind: "extra", startTime: "10:00", endTime: "11:00" });
    await expect(addSessionOverride(s.hod, s.batch.id, { date: "2030-11-08", kind: "rescheduled", newDate: SAT, startTime: "10:00", endTime: "11:00" })).rejects.toThrow(
      "Fri, 8 Nov has only an extra class. To move it, take it back under Changes made and add an extra class at the new time.",
    );
  });
});
