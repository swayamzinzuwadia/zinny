/**
 * A running batch's weekly timings change from a chosen day. Classes before that day keep the
 * times they had, so the attendance taken in them stays attached to them. Before this, saving
 * new timings rewrote every past class, and their attendance was left pointing at class times
 * that no longer existed.
 */
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { batches, batchPastSlots, batchSlots, courses } from "@/db/schema";
import { batchAttendance } from "@/modules/live-classes/overview";
import { markAttendance, register } from "@/modules/live-classes/staff";
import { createBatch, getBatchDetail, scheduledBatches, updateBatch } from "@/server/services/batches";
import { createCourse } from "@/server/services/courses";
import { holdSeat } from "@/server/services/enrolment";
import { changeTimingsFrom, expandSessions, findClashes, slotsOn, timingSpans, weeklyClashes, type ScheduledBatch } from "@/server/services/schedule";
import { withTenant } from "@/server/tenant";
import { setupCourse, slots, uniqueCode, WEEKDAYS } from "../fixtures";
import { expectTenantIsolated } from "../helpers/isolation";
import { ist, liveSetup } from "../live-classes/helpers";

afterAll(closeDb);

// The fixture batch meets Mon to Fri, 9 am to 11 am, from Monday 4 Nov 2030 to 31 Jan 2031.
const MON1 = "2030-11-04";
const WED2 = "2030-11-13";
const THU2 = "2030-11-14";
const MON3 = "2030-11-18";
const AFTERNOON = slots(WEEKDAYS, "14:00", "16:00");

const timesOf = async (actor: Parameters<typeof withTenant>[0], batchId: string, from: string, to: string) => {
  const [b] = await withTenant(actor, (tx) => scheduledBatches(tx, [batchId]));
  return expandSessions([b], from, to).map((x) => `${x.date} ${x.startTime.slice(0, 5)}`);
};

describe("new weekly timings start on a chosen day", () => {
  it("classes before that day keep their times, and classes from it have the new ones", async () => {
    const shop = await setupCourse({ name: `From a day ${uniqueCode()}` });
    const r = await updateBatch(shop.hod, shop.batch.id, { slots: AFTERNOON, slotsFrom: MON3 }, { now: ist(WED2, "12:00") });
    expect(r).toEqual({ timingsFrom: MON3 });

    expect(await timesOf(shop.admin, shop.batch.id, MON1, MON1)).toEqual([`${MON1} 09:00`]);
    // The days between today and the chosen day still have the old times.
    expect(await timesOf(shop.admin, shop.batch.id, THU2, "2030-11-15")).toEqual([`${THU2} 09:00`, "2030-11-15 09:00"]);
    expect(await timesOf(shop.admin, shop.batch.id, MON3, MON3)).toEqual([`${MON3} 14:00`]);
    // The batch's timings, as shown on its page and to buyers, are the new ones.
    expect((await getBatchDetail(shop.admin, shop.batch.id)).schedule.slots.map((x) => x.startTime.slice(0, 5))).toEqual(["14:00", "14:00", "14:00", "14:00", "14:00"]);
  });

  it("attendance taken before the change still counts after it", async () => {
    const ctx = await liveSetup(`Kept attendance ${uniqueCode()}`, { students: 1 });
    const [student] = ctx.students;
    await markAttendance(ctx.faculty, { batchId: ctx.batch.id, date: MON1 }, [{ userId: student.userId, status: "present" }], ist(MON1, "10:00"));
    const now = ist(WED2, "12:00");
    const tally = async () => {
      const a = await batchAttendance(ctx.faculty, ctx.batch.id, now);
      return { recorded: a.recordedClasses, students: a.students.map((x) => [x.held, x.present, x.percent]) };
    };
    const before = await tally();
    expect(before).toEqual({ recorded: 1, students: [[1, 1, 100]] });

    await updateBatch(ctx.hod, ctx.batch.id, { slots: AFTERNOON }, { now });

    expect(await tally()).toEqual(before);
    const reg = await register(ctx.faculty, { batchId: ctx.batch.id, date: MON1 }, now);
    expect(reg.entries.map((e) => e.status)).toEqual(["present"]);
  });

  it("with no day chosen they start today, or tomorrow once today's class has started", async () => {
    const early = await setupCourse({ name: `Default day early ${uniqueCode()}` });
    expect(await updateBatch(early.hod, early.batch.id, { slots: AFTERNOON }, { now: ist(WED2, "08:00") })).toEqual({ timingsFrom: WED2 });
    expect(await timesOf(early.admin, early.batch.id, "2030-11-12", WED2)).toEqual(["2030-11-12 09:00", `${WED2} 14:00`]);

    const late = await setupCourse({ name: `Default day late ${uniqueCode()}` });
    expect(await updateBatch(late.hod, late.batch.id, { slots: AFTERNOON }, { now: ist(WED2, "09:30") })).toEqual({ timingsFrom: THU2 });
    expect(await timesOf(late.admin, late.batch.id, WED2, THU2)).toEqual([`${WED2} 09:00`, `${THU2} 14:00`]);
  });

  it("a day in the past is refused, and so is today once today's class has started", async () => {
    const shop = await setupCourse({ name: `Past day ${uniqueCode()}` });
    await expect(updateBatch(shop.hod, shop.batch.id, { slots: AFTERNOON, slotsFrom: "2030-11-11" }, { now: ist(WED2, "08:00") })).rejects.toThrow(
      "New timings can start today (13 Nov 2030) or later. Classes already held keep their times.",
    );
    await expect(updateBatch(shop.hod, shop.batch.id, { slots: AFTERNOON, slotsFrom: WED2 }, { now: ist(WED2, "09:30") })).rejects.toThrow(
      "Today's class has already started, so new timings can start tomorrow (14 Nov 2030) or later.",
    );
    await expect(updateBatch(shop.hod, shop.batch.id, { slots: AFTERNOON, slotsFrom: "2031-02-03" }, { now: ist(WED2, "08:00") })).rejects.toThrow(
      "The batch ends on 31 Jan 2031. Choose a day on or before that for the new timings to start.",
    );
    expect(await timesOf(shop.admin, shop.batch.id, MON3, MON3)).toEqual([`${MON3} 09:00`]);
  });

  it("a batch that hasn't begun has its timings replaced outright", async () => {
    const shop = await setupCourse({ name: `Not begun ${uniqueCode()}` });
    expect(await updateBatch(shop.hod, shop.batch.id, { slots: AFTERNOON })).toEqual({ timingsFrom: null });
    expect(await timesOf(shop.admin, shop.batch.id, MON1, MON1)).toEqual([`${MON1} 14:00`]);
    expect(await systemDb().select().from(batchPastSlots).where(eq(batchPastSlots.batchId, shop.batch.id))).toEqual([]);
  });

  it("a second change before the first has started replaces it", async () => {
    const shop = await setupCourse({ name: `Changed twice ${uniqueCode()}` });
    const now = ist(WED2, "12:00");
    await updateBatch(shop.hod, shop.batch.id, { slots: AFTERNOON, slotsFrom: MON3 }, { now });
    await updateBatch(shop.hod, shop.batch.id, { slots: slots(WEEKDAYS, "18:00", "20:00"), slotsFrom: THU2 }, { now });
    // Morning up to Wednesday, evening from Thursday: the afternoon timings never happen.
    expect(await timesOf(shop.admin, shop.batch.id, WED2, MON3)).toEqual([`${WED2} 09:00`, `${THU2} 18:00`, "2030-11-15 18:00", `${MON3} 18:00`]);

    // A later change keeps both earlier stretches.
    await updateBatch(shop.hod, shop.batch.id, { slots: AFTERNOON, slotsFrom: "2030-12-02" }, { now: ist("2030-11-20", "12:00") });
    expect(await timesOf(shop.admin, shop.batch.id, WED2, THU2)).toEqual([`${WED2} 09:00`, `${THU2} 18:00`]);
    expect(await timesOf(shop.admin, shop.batch.id, "2030-11-29", "2030-12-02")).toEqual(["2030-11-29 18:00", "2030-12-02 14:00"]);
  });

  it("saving the same timings again changes nothing", async () => {
    const shop = await setupCourse({ name: `Same timings ${uniqueCode()}` });
    expect(await updateBatch(shop.hod, shop.batch.id, { name: "Renamed", slots: slots(WEEKDAYS, "09:00", "11:00") }, { now: ist(WED2, "12:00") })).toEqual({ timingsFrom: null });
    expect(await systemDb().select().from(batchPastSlots).where(eq(batchPastSlots.batchId, shop.batch.id))).toEqual([]);
  });

  it("students are told the day the new timings start", async () => {
    const shop = await setupCourse({ name: `Told the day ${uniqueCode()}` });
    const student = await shop.student("Told Tara");
    await holdSeat(student, { batchId: shop.batch.id });
    await updateBatch(shop.hod, shop.batch.id, { slots: AFTERNOON, slotsFrom: MON3 }, { now: ist(WED2, "12:00") });
    const { notifications } = await import("@/db/schema");
    const rows = await systemDb().select().from(notifications).where(eq(notifications.userId, student.userId));
    expect(rows.filter((n) => n.kind === "timetable.changed").map((n) => n.body)).toEqual(["New timings from 18 Nov 2030: Mon to Fri, 2 pm to 4 pm."]);
  });
});

describe("a running batch's dates can't leave a held class outside them", () => {
  it("the start can't move past classes already held, and the end can't move before them", async () => {
    const shop = await setupCourse({ name: `Held dates ${uniqueCode()}` });
    const now = ist(WED2, "12:00");
    await expect(updateBatch(shop.hod, shop.batch.id, { startDate: "2030-11-11" }, { now })).rejects.toMatchObject({
      code: "classes_held",
      message: "This batch has held classes since 4 Nov 2030, so it can't start later than that.",
    });
    await expect(updateBatch(shop.hod, shop.batch.id, { endDate: "2030-11-08" }, { now })).rejects.toMatchObject({
      code: "classes_held",
      message: "This batch has held classes up to 13 Nov 2030, so it can't end before that.",
    });
    // Ending the batch today, or starting it earlier, takes nothing away.
    await updateBatch(shop.hod, shop.batch.id, { startDate: "2030-10-28", endDate: WED2 }, { now });
    expect((await getBatchDetail(shop.admin, shop.batch.id)).batch).toMatchObject({ startDate: "2030-10-28", endDate: WED2 });
  });

  it("a batch that hasn't begun can move its dates freely", async () => {
    const shop = await setupCourse({ name: `Free dates ${uniqueCode()}` });
    await updateBatch(shop.hod, shop.batch.id, { startDate: "2030-12-02", endDate: "2031-02-28" });
    expect((await getBatchDetail(shop.admin, shop.batch.id)).batch).toMatchObject({ startDate: "2030-12-02", endDate: "2031-02-28" });
  });
});

describe("clashes follow the timings in force on each date", () => {
  const batch = (over: Partial<ScheduledBatch>): ScheduledBatch => ({
    batchId: "a",
    batchName: "A",
    courseId: "c",
    courseTitle: "Course",
    startDate: MON1,
    endDate: "2031-01-31",
    slots: slots(WEEKDAYS, "09:00", "11:00"),
    ...over,
  });

  it("slotsOn and timingSpans read the stretches in order", () => {
    const b = batch({ slots: AFTERNOON, earlier: [{ until: WED2, slots: slots(WEEKDAYS, "09:00", "11:00") }] });
    expect(slotsOn(b, WED2)[0].startTime).toBe("09:00");
    expect(slotsOn(b, THU2)[0].startTime).toBe("14:00");
    expect(timingSpans(b).map((x) => [x.from, x.to, x.slots[0].startTime])).toEqual([
      [MON1, WED2, "09:00"],
      [THU2, "2031-01-31", "14:00"],
    ]);
    expect(changeTimingsFrom(batch({}), AFTERNOON, MON1)).toEqual({ slots: AFTERNOON, earlier: [] });
  });

  it("a batch that met at the old time, and ended before the change, is no clash with the new time; one that runs on is", () => {
    const changed = batch({ slots: AFTERNOON, earlier: [{ until: WED2, slots: slots(WEEKDAYS, "09:00", "11:00") }] });
    const endedBefore = batch({ batchId: "b", batchName: "B", slots: AFTERNOON, endDate: WED2 });
    const runsOn = batch({ batchId: "c", batchName: "C", slots: AFTERNOON });
    const morningThroughout = batch({ batchId: "d", batchName: "D" });
    expect(weeklyClashes(findClashes(changed, [endedBefore]))).toEqual([]);
    expect(weeklyClashes(findClashes(changed, [runsOn])).map((c) => c.when)).toEqual(["Mon 2 pm–4 pm", "Tue 2 pm–4 pm", "Wed 2 pm–4 pm", "Thu 2 pm–4 pm", "Fri 2 pm–4 pm"]);
    // The morning stretch still clashes with a morning batch until it ends, and not once it is over.
    expect(weeklyClashes(findClashes(changed, [morningThroughout])).length).toBe(5);
    expect(weeklyClashes(findClashes(changed, [morningThroughout], { from: THU2 }))).toEqual([]);
  });

  it("a change that would put a student in two classes at once is still refused", async () => {
    const shop = await setupCourse({ name: `Clash from a day ${uniqueCode()}` });
    const other = await createCourse(shop.hod, { departmentId: shop.dept.id, title: "Art", pricePaise: 0 });
    const art = await createBatch(shop.hod, {
      courseId: other.id,
      name: "Afternoon",
      startDate: MON1,
      endDate: "2031-01-31",
      seatLimit: 10,
      slots: AFTERNOON,
      faculty: [{ userId: shop.facultyUserId, role: "permanent_faculty" }],
    });
    const { updateCourse } = await import("@/server/services/courses");
    await updateCourse(shop.hod, other.id, { status: "published" });
    const both = await shop.student("Both Bela");
    await holdSeat(both, { batchId: shop.batch.id });
    await holdSeat(both, { batchId: art.id });
    await expect(updateBatch(shop.hod, shop.batch.id, { slots: AFTERNOON, slotsFrom: MON3 }, { now: ist(WED2, "12:00") })).rejects.toMatchObject({ code: "clash" });
    expect(await systemDb().select().from(batchPastSlots).where(eq(batchPastSlots.batchId, shop.batch.id))).toEqual([]);
    expect((await systemDb().select().from(batchSlots).where(eq(batchSlots.batchId, shop.batch.id))).map((x) => x.startTime.slice(0, 5))).toEqual(["09:00", "09:00", "09:00", "09:00", "09:00"]);
  });
});

describe("who may change timings from a day", () => {
  it("the HOD may, and faculty and students may not", async () => {
    const ctx = await liveSetup(`Timings who ${uniqueCode()}`, { students: 1 });
    const now = ist(WED2, "12:00");
    await expect(updateBatch(ctx.faculty, ctx.batch.id, { slots: AFTERNOON, slotsFrom: MON3 }, { now })).rejects.toThrow();
    await expect(updateBatch(ctx.students[0], ctx.batch.id, { slots: AFTERNOON, slotsFrom: MON3 }, { now })).rejects.toThrow();
    await expect(updateBatch(ctx.hod, ctx.batch.id, { slots: AFTERNOON, slotsFrom: MON3 }, { now })).resolves.toEqual({ timingsFrom: MON3 });
  });
});

describe("tenant isolation", () => {
  it("batch_past_slots is isolated per university", async () => {
    await expectTenantIsolated(batchPastSlots, async (uni) => {
      const { makeDepartment } = await import("../fixtures");
      const dept = await makeDepartment(uni.id, uniqueCode(), "Dept");
      const [course] = await systemDb().insert(courses).values({ universityId: uni.id, departmentId: dept.id, title: "C", pricePaise: 0 }).returning();
      const [batch] = await systemDb()
        .insert(batches)
        .values({ universityId: uni.id, courseId: course.id, departmentId: dept.id, name: "B", startDate: "2030-01-01", endDate: "2030-02-01", seatLimit: 5 })
        .returning();
      return { universityId: uni.id, batchId: batch.id, until: "2030-01-13", weekday: 1, startTime: "09:00", endTime: "11:00" };
    });
  });
});
