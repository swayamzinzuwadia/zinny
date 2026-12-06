/**
 * Live classes, step 2 (admin redesign, part 8): holidays across batches, the clash rule for
 * per-day timings and one-off classes, the teacher fixes (a visiting teacher keeps their end
 * date; a batch keeps at least one teacher, whichever page takes one off), the roster's Move and
 * Remove, teachers booked in two classes at once, the new pages' reads and permissions, and the
 * old addresses (with the old POST Start class). The `holidays` table gets its isolation test.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { batches, holidays, notifications, roleAssignments, sessionOverrides, universities } from "@/db/schema";
import type { Actor } from "@/server/authz/engine";
import { createMenuFor } from "@/server/authz/create-menu";
import { AREAS, areaCtx, areasFor } from "@/server/authz/menu";
import { addHoliday, loadActor, previewHoliday, removeHoliday, teacherClashes } from "@/server/core";
import { ConflictError, ForbiddenError, ValidationError } from "@/server/errors";
import { todayIn } from "@/server/lib/dates";
import { addSessionOverride, batchStudents, createBatch, deleteBatch, listSessionChanges, removeFaculty, removeSessionChange, updateBatch } from "@/server/services/batches";
import { instituteChanges } from "@/server/services/holidays";
import { requestSwitch } from "@/server/services/enrolment";
import { revokeRole } from "@/server/services/users";
import { mktListings } from "@/modules/marketplace/schema";
import { payFeePlans } from "@/modules/payments/schema";
import { SITE_HEADERS } from "@/server/site/hosts";
import { sendAlertsNow } from "@/modules/live-classes/jobs";
import { classRecordings, instituteAttendance } from "@/modules/live-classes/overview";
import { expectTenantIsolated } from "../helpers/isolation";
import { grant, makeDepartment, makeUser, person, slots, uniqueCode } from "../fixtures";
import { enrol, ist, liveSetup, MEET, TUE, WED } from "./helpers";
import { register } from "@/modules/live-classes/staff";

const ctx = vi.hoisted(() => ({ actor: null as unknown, university: null as unknown, headers: {} as Record<string, string> }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(ctx.headers),
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set() {}, delete() {} }),
}));
vi.mock("next/cache", async (actual) => ({ ...(await actual<typeof import("next/cache")>()), revalidatePath: () => undefined }));
vi.mock("@/server/context", async (actual) => ({
  ...(await actual<typeof import("@/server/context")>()),
  spaceContext: async () => {
    if (!ctx.actor) throw new Error("No one is signed in.");
    return { actor: ctx.actor as Actor, university: ctx.university, isAdminUser: true, isLearner: false };
  },
}));

afterAll(closeDb);
beforeEach(() => {
  ctx.actor = null;
  ctx.university = null;
  ctx.headers = {};
});

async function signedIn(actor: Actor) {
  const [u] = await systemDb().select().from(universities).where(eq(universities.id, actor.universityId!));
  ctx.actor = actor;
  ctx.university = u;
}

/** What a page did: "rendered", or where it redirected and how ("/x 308"). */
async function outcome(run: () => Promise<unknown>) {
  try {
    await run();
    return "rendered";
  } catch (e) {
    const digest = String((e as { digest?: string }).digest ?? e);
    return digest.startsWith("NEXT_REDIRECT") ? digest.split(";").slice(2, 4).join(" ") : digest;
  }
}

function form(fields: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
}

/** Notifications of one kind about one batch, by student. */
async function told(batchId: string, kind = "timetable.changed") {
  const rows = await systemDb()
    .select({ userId: notifications.userId, title: notifications.title })
    .from(notifications)
    .where(and(eq(notifications.kind, kind), sql`${notifications.data}->>'batchId' = ${batchId}`));
  return rows;
}

// The setup's batch: Mon–Fri 9–11 from Monday 4 Nov 2030 to 31 Jan 2031.
const HOL_FROM = "2030-12-23"; // a Monday
const HOL_TO = "2030-12-25"; // Wednesday

/* ─────────────────────────── Holidays ─────────────────────────── */

describe("holidays", () => {
  /** The setup's batch, a second batch in Computer Science (Tue and Thu evenings), and a Marketing batch. */
  async function threeBatches(name: string) {
    const s = await liveSetup(name, { students: 2 });
    const evening = await createBatch(s.hod, {
      courseId: s.course.id,
      name: "Evening",
      startDate: "2030-11-04",
      endDate: "2031-01-31",
      seatLimit: 10,
      slots: [
        { weekday: 2, startTime: "18:00", endTime: "19:00" },
        { weekday: 4, startTime: "18:00", endTime: "19:00" },
      ],
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    });
    const eveningStudent = await s.student("Evening Eva");
    await enrol(eveningStudent, evening.id);
    const mkt = await makeDepartment(s.uni.id, uniqueCode("MK"), "Marketing");
    const mktHod = await (await person("Hod Mira", "hod", { universityId: s.uni.id, departmentId: mkt.id })).actor();
    const mktTeacher = await person("Teacher Tara", "permanent_faculty", { universityId: s.uni.id, departmentId: mkt.id });
    const { createCourse } = await import("@/server/services/courses");
    const mktCourse = await createCourse(mktHod, { departmentId: mkt.id, title: "Branding", pricePaise: 0 });
    const brand = await createBatch(mktHod, {
      courseId: mktCourse.id,
      name: "Weekend",
      startDate: "2030-11-04",
      endDate: "2031-01-31",
      seatLimit: 10,
      slots: slots([6], "10:00", "12:00").concat(slots([1], "15:00", "16:00")),
      faculty: [{ userId: mktTeacher.user.id, role: "permanent_faculty" }],
    });
    return { ...s, evening, eveningStudent, mkt, mktHod, brand };
  }

  it("previews exactly the cancels it makes, one per class day, and tells each batch's students once", async () => {
    const s = await threeBatches("Holiday Count U");
    const input = { startsOn: HOL_FROM, endsOn: HOL_TO, note: "Christmas break", scope: { kind: "all" as const } };
    const preview = await previewHoliday(s.admin, input);
    // Weekday morning: Mon, Tue, Wed = 3; Evening: Tue = 1; Branding: Mon 3 pm = 1.
    expect(preview.classes).toBe(5);
    expect(preview.batches.filter((b) => b.classes.length).length).toBe(3);
    expect(preview.sentence).toBe("5 classes in 3 batches will be cancelled. Students are told once per batch.");

    const r = await addHoliday(s.admin, input);
    expect(r).toMatchObject({ classes: 5, batches: 3 });
    const made = await systemDb().select().from(sessionOverrides).where(eq(sessionOverrides.holidayId, r.holidayId));
    // One cancel per batch and date (a cancel takes all of a day's classes): 3 + 1 + 1.
    expect(made.length).toBe(5);
    expect(made.every((o) => o.kind === "cancelled" && o.note === "Christmas break")).toBe(true);

    // One notification per student per batch, however many days it covers.
    const morning = await told(s.batch.id);
    expect(morning.map((n) => n.userId).sort()).toEqual(s.students.map((x) => x.userId).sort());
    expect(morning[0].title).toBe("Data Analytics: no classes from Mon, 23 Dec to Wed, 25 Dec");
    expect((await told(s.evening.id)).map((n) => n.userId)).toEqual([s.eveningStudent.userId]);

    // The same preview now finds nothing left to cancel.
    expect((await previewHoliday(s.admin, input)).classes).toBe(0);
    await expect(addHoliday(s.admin, input)).rejects.toThrow(/nothing was changed/);
  });

  it("takes back one change of a holiday, then the whole holiday, telling each batch once", async () => {
    const s = await threeBatches("Holiday Undo U");
    const r = await addHoliday(s.admin, { startsOn: HOL_FROM, endsOn: HOL_TO, note: "Christmas", scope: { kind: "all" } });
    const one = (await listSessionChanges(s.hod, s.batch.id)).find((c) => c.date === "2030-12-24")!;
    await removeSessionChange(s.hod, s.batch.id, one.id);
    const left = await systemDb().select().from(sessionOverrides).where(eq(sessionOverrides.holidayId, r.holidayId));
    expect(left.length).toBe(4);
    expect(left.some((o) => o.batchId === s.batch.id && o.date === "2030-12-24")).toBe(false);

    const before = (await told(s.batch.id)).length;
    const back = await removeHoliday(s.admin, r.holidayId);
    expect(back).toEqual({ restored: 4, kept: 0, batches: 3 });
    expect(await systemDb().select().from(sessionOverrides).where(eq(sessionOverrides.holidayId, r.holidayId))).toEqual([]);
    expect(await systemDb().select().from(holidays).where(eq(holidays.id, r.holidayId))).toEqual([]);
    // Each student of the batch told once more, not once a day.
    expect((await told(s.batch.id)).length - before).toBe(s.students.length);
  });

  it("checks batch.update on every batch: a HOD covers their own department, never another's", async () => {
    const s = await threeBatches("Holiday Reach U");
    // Allow: the HOD's "every batch" is their department's batches only.
    const mine = await previewHoliday(s.hod, { startsOn: HOL_FROM, endsOn: HOL_TO, note: "Exams", scope: { kind: "all" } });
    expect(mine.batches.map((b) => b.batchId).sort()).toEqual([s.batch.id, s.evening.id].sort());
    // Deny: naming another department's batch refuses the whole holiday, and nothing is written.
    await expect(addHoliday(s.hod, { startsOn: HOL_FROM, endsOn: HOL_TO, note: "Exams", scope: { kind: "batches", batchIds: [s.batch.id, s.brand.id] } })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await systemDb().select().from(sessionOverrides).where(eq(sessionOverrides.batchId, s.batch.id))).length).toBe(0);
    // Deny: faculty and students can't add one at all.
    await expect(previewHoliday(s.faculty, { startsOn: HOL_FROM, endsOn: HOL_TO, note: "Exams", scope: { kind: "all" } })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addHoliday(s.students[0], { startsOn: HOL_FROM, endsOn: HOL_TO, note: "Exams", scope: { kind: "all" } })).rejects.toBeInstanceOf(ForbiddenError);
    // Allow: the admin, for chosen departments.
    const r = await addHoliday(s.admin, { startsOn: HOL_FROM, endsOn: HOL_FROM, note: "Founders' day", scope: { kind: "departments", departmentIds: [s.mkt.id] } });
    expect(r).toMatchObject({ classes: 1, batches: 1 });
    // Deny: a HOD of another department can't take it back.
    await expect(removeHoliday(s.hod, r.holidayId)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("leaves days already changed as they were, and refuses days gone by and bad input", async () => {
    const s = await threeBatches("Holiday Skip U");
    await addSessionOverride(s.hod, s.batch.id, { date: HOL_FROM, kind: "rescheduled", newDate: "2030-12-28", startTime: "10:00", endTime: "12:00" });
    const p = await previewHoliday(s.hod, { startsOn: HOL_FROM, endsOn: HOL_FROM, note: "Christmas", scope: { kind: "batches", batchIds: [s.batch.id] } });
    expect(p.classes).toBe(0);
    expect(p.batches[0].untouched).toEqual([{ date: HOL_FROM, why: "Already moved to Sat, 28 Dec" }]);
    await expect(previewHoliday(s.hod, { startsOn: "2020-01-01", endsOn: "2020-01-02", note: "Old", scope: { kind: "all" } })).rejects.toThrow(/today or later/);
    await expect(previewHoliday(s.hod, { startsOn: HOL_TO, endsOn: HOL_FROM, note: "Back", scope: { kind: "all" } })).rejects.toThrow(/comes before/);
    await expect(previewHoliday(s.hod, { startsOn: HOL_FROM, endsOn: "2031-03-01", note: "Long", scope: { kind: "all" } })).rejects.toThrow(/at most 31 days/);
    await expect(previewHoliday(s.hod, { startsOn: HOL_FROM, endsOn: HOL_FROM, note: "", scope: { kind: "all" } })).rejects.toThrow(/Give a reason/);
  });

  it("checks what was typed before it reaches the database: a bad date or a batch id that isn't one is a ValidationError", async () => {
    const s = await liveSetup("Holiday Input U", { students: 0 });
    await expect(addHoliday(s.admin, { startsOn: "2030-02-30", endsOn: "2030-02-30", note: "Bad", scope: { kind: "all" } })).rejects.toBeInstanceOf(ValidationError);
    await expect(addHoliday(s.admin, { startsOn: "soon", endsOn: "", note: "Bad", scope: { kind: "all" } })).rejects.toBeInstanceOf(ValidationError);
    await expect(addHoliday(s.admin, { startsOn: HOL_FROM, endsOn: HOL_FROM, note: "Bad", scope: { kind: "batches", batchIds: ["not-a-batch"] } })).rejects.toBeInstanceOf(ValidationError);
    await expect(addHoliday(s.admin, { startsOn: HOL_FROM, endsOn: HOL_FROM, note: "Bad", scope: { kind: "departments", departmentIds: ["x'; drop"] } })).rejects.toBeInstanceOf(ValidationError);
    await expect(previewHoliday(s.admin, { startsOn: HOL_FROM, endsOn: HOL_FROM, note: "Bad", scope: { kind: "batches", batchIds: ["not-a-batch"] } })).rejects.toBeInstanceOf(ValidationError);
    expect(await systemDb().select().from(holidays).where(eq(holidays.universityId, s.uni.id))).toEqual([]);
  });

  it("a holiday covers up to 31 days: 31 is allowed, 32 refused", async () => {
    const s = await liveSetup("Holiday Length U", { students: 0 });
    const day31 = "2031-01-22"; // 23 Dec 2030 + 30 days
    expect((await previewHoliday(s.admin, { startsOn: HOL_FROM, endsOn: day31, note: "Winter", scope: { kind: "all" } })).classes).toBeGreaterThan(0);
    await expect(previewHoliday(s.admin, { startsOn: HOL_FROM, endsOn: "2031-01-23", note: "Winter", scope: { kind: "all" } })).rejects.toThrow(/at most 31 days/);
    await expect(addHoliday(s.admin, { startsOn: HOL_FROM, endsOn: "2031-01-23", note: "Winter", scope: { kind: "all" } })).rejects.toBeInstanceOf(ValidationError);
    expect(await addHoliday(s.admin, { startsOn: HOL_FROM, endsOn: day31, note: "Winter", scope: { kind: "all" } })).toMatchObject({ batches: 1 });
  });

  it("an extra class or a class moved onto a holiday day keeps running, and the preview says so", async () => {
    const s = await liveSetup("Holiday One Off U", { students: 1 });
    await addSessionOverride(s.hod, s.batch.id, { date: HOL_FROM, kind: "extra", startTime: "14:00", endTime: "15:00" });
    await addSessionOverride(s.hod, s.batch.id, { date: "2030-12-27", kind: "rescheduled", newDate: "2030-12-24", startTime: "14:00", endTime: "16:00" });
    const input = { startsOn: HOL_FROM, endsOn: HOL_TO, note: "Christmas", scope: { kind: "all" as const } };
    const p = await previewHoliday(s.hod, input);
    // The usual Mon, Tue and Wed mornings go; the two one-off classes stay, each with its reason.
    expect(p.classes).toBe(3);
    expect(p.batches[0].untouched).toEqual([
      { date: HOL_FROM, why: expect.stringMatching(/^An extra class that day \(2.*3.*\) stays; change it on its own$/), oneOff: true },
      { date: "2030-12-24", why: expect.stringMatching(/^Moved here from Fri, 27 Dec \(2.*4.*\): it stays; change it on its own$/), oneOff: true },
    ]);
    await addHoliday(s.hod, input);
    const standing = await listSessionChanges(s.hod, s.batch.id);
    expect(standing.filter((c) => c.kind === "extra" || c.kind === "rescheduled").map((c) => [c.kind, c.date])).toEqual(
      expect.arrayContaining([
        ["extra", HOL_FROM],
        ["rescheduled", "2030-12-27"],
      ]),
    );
  });

  it("taking a holiday back keeps a class moved by hand on one of its days", async () => {
    const s = await liveSetup("Holiday Keep Move U", { students: 1 });
    const r = await addHoliday(s.hod, { startsOn: HOL_FROM, endsOn: HOL_TO, note: "Christmas", scope: { kind: "all" } });
    // After the holiday, Tue 24's class is moved by hand to Sat 28 (the move is the day's latest change).
    await addSessionOverride(s.hod, s.batch.id, { date: "2030-12-24", kind: "rescheduled", newDate: "2030-12-28", startTime: "10:00", endTime: "12:00" });
    expect(await removeHoliday(s.hod, r.holidayId)).toMatchObject({ restored: 2, kept: 0 });
    const standing = await listSessionChanges(s.hod, s.batch.id);
    expect(standing.map((c) => [c.kind, c.date, c.newDate ?? null])).toEqual([["rescheduled", "2030-12-24", "2030-12-28"]]);
  });

  it("lists every standing change across batches, upcoming first, for people who change batches only", async () => {
    const s = await threeBatches("Holiday List U");
    await addHoliday(s.admin, { startsOn: HOL_FROM, endsOn: HOL_FROM, note: "Christmas", scope: { kind: "all" } });
    await addSessionOverride(s.hod, s.batch.id, { date: "2030-12-04", kind: "extra", startTime: "14:00", endTime: "15:00" });
    const all = await instituteChanges(s.admin);
    expect(all.changes.map((c) => [c.date, c.kind, !!c.holidayId])).toEqual([
      ["2030-12-04", "extra", false],
      [HOL_FROM, "cancelled", true],
      [HOL_FROM, "cancelled", true],
    ]);
    expect(all.holidays).toMatchObject([{ startsOn: HOL_FROM, note: "Christmas", cancels: 2, batches: 2, canTakeBack: 2 }]);
    // A HOD sees their own department's changes only.
    expect((await instituteChanges(s.mktHod)).changes.map((c) => c.batchId)).toEqual([s.brand.id]);
    // Faculty and students: refused.
    await expect(instituteChanges(s.faculty)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(instituteChanges(s.students[0])).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("holidays is isolated", () =>
    expectTenantIsolated(holidays, async (uni) => ({ universityId: uni.id, startsOn: "2030-12-25", endsOn: "2030-12-25", note: "Christmas" })));

  it("the holiday actions add and take back from the sheet's fields", async () => {
    const s = await threeBatches("Holiday Action U");
    await signedIn(s.admin);
    const { addHolidayAction, removeHolidayAction } = await import("@/app/[uni]/admin/live/actions");
    // On success it goes back to the page without the sheet, saying what was done.
    expect(await outcome(() => addHolidayAction(null, form({ uni: s.uni.slug, from: HOL_FROM, to: "", reason: "Christmas", which: "batches", batch: [s.batch.id, s.evening.id] })))).toBe(
      `/${s.uni.slug}/admin/live/changes?done=${encodeURIComponent("Holiday added: 1 class in 1 batch cancelled. Students were told once per batch.")} 307`,
    );
    // A refusal stays in the sheet.
    expect((await addHolidayAction(null, form({ uni: s.uni.slug, from: HOL_FROM, to: "", reason: "Christmas", which: "batches", batch: [s.batch.id] })))?.error).toMatch(/nothing was changed/);
    const [h] = await systemDb().select().from(holidays).where(eq(holidays.universityId, s.uni.id));
    const back = await removeHolidayAction(null, form({ uni: s.uni.slug, holidayId: h.id }));
    expect(back?.ok).toMatch(/^Holiday taken back: 1 day of classes back on in 1 batch/);
  });
});

/* ─────────────────────────── Rule 13: timings and one-off classes ─────────────────────────── */

describe("clashes", () => {
  /** A student in the morning batch (Mon–Fri 9–11) and in a Physics batch on Mondays 2–4 pm. */
  async function twoCourses(name: string) {
    const s = await liveSetup(name, { students: 1 });
    const { createCourse, updateCourse } = await import("@/server/services/courses");
    const physics = await createCourse(s.hod, { departmentId: s.dept.id, title: "Physics", pricePaise: 0 });
    const afternoon = await createBatch(s.hod, {
      courseId: physics.id,
      name: "Afternoon",
      startDate: "2030-11-04",
      endDate: "2031-01-31",
      seatLimit: 10,
      slots: slots([1], "14:00", "16:00"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    });
    await updateCourse(s.hod, physics.id, { status: "published" });
    await enrol(s.students[0], afternoon.id);
    return { ...s, physics, afternoon };
  }

  it("a one-off class may overlap another class of a student: saved, and noted with who", async () => {
    const s = await twoCourses("Clash One Off U");
    const o = await addSessionOverride(s.hod, s.batch.id, { date: "2030-11-18", kind: "extra", startTime: "14:30", endTime: "15:30" });
    expect(o.overlaps).toEqual([{ userId: s.students[0].userId, name: "Student A", with: "Physics, Afternoon" }]);
    // The action says so, and doesn't refuse.
    await signedIn(s.hod);
    const { changeClassAction } = await import("@/app/[uni]/admin/live/actions");
    const r = await changeClassAction(null, form({ uni: s.uni.slug, batchId: s.batch.id, kind: "rescheduled", date: "2030-11-19", newDate: "2030-11-25", startTime: "14:00", endTime: "15:00" }));
    expect(r?.ok).toBe("Moved to Mon, 25 Nov. Student A has another class then (Physics, Afternoon); their timetable marks it. Students in this batch were told.");
  });

  it("a per-day timing change that puts a student in two classes at once is refused with code clash", async () => {
    const s = await twoCourses("Clash Timing U");
    // The service: Monday moved to the afternoon clashes with Physics.
    const err = await updateBatch(s.hod, s.batch.id, { slots: [{ weekday: 1, startTime: "15:00", endTime: "17:00" }, ...slots([2, 3, 4, 5], "09:00", "11:00")] }).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.code).toBe("clash");
    // The Edit timings sheet: per-day fields through slotsFrom, refused the same way, and nothing changes.
    await signedIn(s.hod);
    const { updateBatchAction } = await import("@/app/[uni]/admin/actions");
    const days = { day: ["1", "2", "3", "4", "5"], start1: "15:00", end1: "17:00", start2: "09:00", end2: "11:00", start3: "09:00", end3: "11:00", start4: "09:00", end4: "11:00", start5: "09:00", end5: "11:00" };
    const refused = await updateBatchAction(null, form({ uni: s.uni.slug, batchId: s.batch.id, startDate: "2030-11-04", endDate: "2031-01-31", ...days }));
    expect(refused?.error).toMatch(/would put 1 student in two classes at once: Student A/);
    // A per-day change that clashes with nobody is saved, each day with its own times.
    const ok = await updateBatchAction(null, form({ uni: s.uni.slug, batchId: s.batch.id, startDate: "2030-11-04", endDate: "2031-01-31", ...days, start1: "07:00", end1: "08:30" }));
    expect(ok?.ok).toBe("Timings saved. Students were told.");
    const { getBatchDetail } = await import("@/server/services/batches");
    expect((await getBatchDetail(s.hod, s.batch.id)).schedule.slots.map((x) => [x.weekday, x.startTime.slice(0, 5), x.endTime.slice(0, 5)])).toEqual([
      [1, "07:00", "08:30"],
      [2, "09:00", "11:00"],
      [3, "09:00", "11:00"],
      [4, "09:00", "11:00"],
      [5, "09:00", "11:00"],
    ]);
  });

  it("the roster's Move to another batch runs the clash check in its own transaction; Remove frees the seat", async () => {
    const s = await twoCourses("Clash Move U");
    const clashing = await createBatch(s.hod, { courseId: s.course.id, name: "Monday afternoon", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 5, slots: slots([1], "15:00", "16:00"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });
    const free = await createBatch(s.hod, { courseId: s.course.id, name: "Saturday", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 5, slots: slots([6], "09:00", "11:00"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });
    const [seat] = await batchStudents(s.hod, s.batch.id);
    expect(seat).toMatchObject({ name: "Student A", status: "active" });
    await signedIn(s.hod);
    const { moveStudentAction, removeStudentAction } = await import("@/app/[uni]/admin/live/actions");
    const refused = await moveStudentAction(null, form({ uni: s.uni.slug, enrolmentId: seat.enrolmentId, toBatchId: clashing.id }));
    expect(refused?.error).toMatch(/two classes at once/);
    const moved = await moveStudentAction(null, form({ uni: s.uni.slug, enrolmentId: seat.enrolmentId, toBatchId: free.id }));
    expect(moved?.ok).toBe("Student A moved from Weekday morning to Saturday. They were told.");
    expect((await batchStudents(s.hod, free.id)).map((r) => r.name)).toEqual(["Student A"]);
    // Faculty can't move or remove (user.admit): deny.
    await signedIn(s.faculty);
    expect((await removeStudentAction(null, form({ uni: s.uni.slug, enrolmentId: seat.enrolmentId, reason: "Moved away" })))?.error).toBeTruthy();
    await signedIn(s.hod);
    const removed = await removeStudentAction(null, form({ uni: s.uni.slug, enrolmentId: seat.enrolmentId, reason: "Moved away" }));
    expect(removed?.ok).toBe("Student A is no longer in Saturday. They were told.");
    expect(await batchStudents(s.hod, free.id)).toEqual([]);
  });
});

/* ─────────────────────────── Teachers ─────────────────────────── */

describe("teachers on a batch", () => {
  it("a visiting teacher added from the workspace keeps their end date, even if the form said permanent", async () => {
    const s = await liveSetup("Teacher Visiting U", { students: 0 });
    const ends = new Date("2030-12-31T18:29:59Z");
    const vik = await makeUser("Visiting Vik");
    await grant(vik.id, "visiting_faculty", { universityId: s.uni.id, departmentId: s.dept.id }, ends);
    await signedIn(s.hod);
    const { addFacultyAction } = await import("@/app/[uni]/admin/actions");
    const r = await addFacultyAction(null, form({ uni: s.uni.slug, batchId: s.batch.id, userId: vik.id, role: "visiting_faculty", endsOn: "2030-12-15" }));
    expect(r?.ok).toBe("Teacher added, until 15 Dec 2030.");
    const [a] = await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, vik.id), eq(roleAssignments.batchId, s.batch.id)));
    expect(a.role).toBe("visiting_faculty");
    expect(a.endsAt?.toISOString().slice(0, 10)).toBe("2030-12-15");

    // The old Faculty card always posted permanent_faculty: a visiting teacher stays visiting, until their access ends.
    const wen = await makeUser("Visiting Wen");
    await grant(wen.id, "visiting_faculty", { universityId: s.uni.id, departmentId: s.dept.id }, ends);
    await addFacultyAction(null, form({ uni: s.uni.slug, batchId: s.batch.id, userId: wen.id, role: "permanent_faculty" }));
    const [b] = await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, wen.id), eq(roleAssignments.batchId, s.batch.id)));
    expect(b.role).toBe("visiting_faculty");
    expect(b.endsAt?.getTime()).toBe(ends.getTime());
  });

  it("removing a teacher keeps at least one, from the batch's Settings and from People's Remove role", async () => {
    const s = await liveSetup("Teacher Last U", { students: 0 });
    // Deny: the batch's only teacher, either way.
    await expect(removeFaculty(s.hod, s.batch.id, s.facultyUserId)).rejects.toMatchObject({ code: "last_teacher" });
    const [only] = await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, s.facultyUserId), eq(roleAssignments.batchId, s.batch.id)));
    await expect(revokeRole(s.admin, only.id)).rejects.toBeInstanceOf(ConflictError);
    expect((await systemDb().select().from(roleAssignments).where(eq(roleAssignments.id, only.id)))[0].revokedAt).toBeNull();
    // Allow: with a second teacher on the batch, People's Remove role takes the first off.
    const second = await person("Second Sam", "permanent_faculty", { universityId: s.uni.id, departmentId: s.dept.id });
    const { assignFaculty } = await import("@/server/services/batches");
    await assignFaculty(s.hod, s.batch.id, { userId: second.user.id, role: "permanent_faculty" });
    await revokeRole(s.admin, only.id);
    expect((await systemDb().select().from(roleAssignments).where(eq(roleAssignments.id, only.id)))[0].revokedAt).not.toBeNull();
    // And now the second is the last one.
    await expect(removeFaculty(s.hod, s.batch.id, second.user.id)).rejects.toMatchObject({ code: "last_teacher" });
  });

  it("two teachers taken off at once (the batch's Settings and People's Remove role): exactly one is refused as the last", async () => {
    const s = await liveSetup("Teacher Race U", { students: 0 });
    const second = await person("Second Sam", "permanent_faculty", { universityId: s.uni.id, departmentId: s.dept.id });
    const { assignFaculty } = await import("@/server/services/batches");
    await assignFaculty(s.hod, s.batch.id, { userId: second.user.id, role: "permanent_faculty" });
    const [b] = await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, second.user.id), eq(roleAssignments.batchId, s.batch.id)));
    const results = await Promise.allSettled([removeFaculty(s.hod, s.batch.id, s.facultyUserId), revokeRole(s.admin, b.id)]);
    const refused = results.filter((r) => r.status === "rejected");
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect((refused[0] as PromiseRejectedResult).reason).toMatchObject({ code: "last_teacher" });
    const left = (await systemDb().select().from(roleAssignments).where(eq(roleAssignments.batchId, s.batch.id))).filter((a) => !a.revokedAt);
    expect(left).toHaveLength(1);
  });

  it("finds a teacher booked in two classes at once, as a warning, in reach", async () => {
    const s = await liveSetup("Teacher Twice U", { students: 0 });
    const { createCourse } = await import("@/server/services/courses");
    const other = await createCourse(s.hod, { departmentId: s.dept.id, title: "Statistics", pricePaise: 0 });
    // Farah teaches both, on Wednesdays at 10.
    const overlap = await createBatch(s.hod, { courseId: other.id, name: "Wednesday", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 5, slots: slots([3], "10:00", "12:00"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });
    const clashes = await teacherClashes(s.hod);
    expect(clashes.map((c) => [c.name, c.batches.map((b) => b.label).sort(), c.clashes.map((x) => x.when)])).toEqual([["Faculty Farah", ["Data Analytics, Weekday morning", "Statistics, Wednesday"].sort(), ["Wed 10 am–12 pm"]]]);
    // Narrowed to one batch: the same pair; a batch with no clash: none.
    expect((await teacherClashes(s.hod, { batchId: overlap.id })).length).toBe(1);
    // Narrowed, the times are always the other batch's (the workspace says "Also teaches X, which meets …").
    expect((await teacherClashes(s.hod, { batchId: s.batch.id }))[0].clashes.map((x) => x.when)).toEqual(["Wed 10 am–12 pm"]);
    expect((await teacherClashes(s.hod, { batchId: overlap.id }))[0].clashes.map((x) => x.when)).toEqual(["Wed 9 am–11 am"]);
    // A student sees nothing.
    const student = await s.student("Student Sid");
    expect(await teacherClashes(student)).toEqual([]);
    // Creating the clash wasn't refused: rule 13 covers students only.
    expect(overlap.id).toBeTruthy();
  });
});

/* ─────────────────────────── The new pages' reads ─────────────────────────── */

describe("attendance, recordings, settings and deleting a batch", () => {
  it("Send alerts now is the Institute Admin's; the Board and a HOD are refused", async () => {
    const s = await liveSetup("Alerts Now U", { students: 1 });
    const r = await sendAlertsNow(s.admin);
    expect(r.skipped).toBeUndefined();
    await expect(sendAlertsNow(s.hod)).rejects.toBeInstanceOf(ForbiddenError);
    const board = await (await person("Board Bharat", "board_owner", { universityId: s.uni.id })).actor();
    await expect(sendAlertsNow(board)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("a class's page reads its day of the plan: Day N and the topic, and the section's teacher", async () => {
    const s = await liveSetup("Class Plan Day U", { students: 1 });
    const { createSection } = await import("@/server/services/batch-plan");
    await createSection(s.hod, s.batch.id, { title: "SQL", facultyUserId: s.facultyUserId, days: [{ dayNumber: 1 }, { dayNumber: 2, topic: "Joins and unions" }, { dayNumber: 3 }] });
    const r = await register(s.faculty, { batchId: s.batch.id, date: TUE }, ist(TUE, "08:00"));
    expect(r.session).toMatchObject({ dayNumber: 2, topic: "Joins and unions", section: "SQL", sectionFaculty: ["Faculty Farah"] });
    // A day with no topic still gets its day number; the other class that day too.
    expect((await register(s.faculty, { batchId: s.batch.id, date: WED }, ist(TUE, "08:00"))).session).toMatchObject({ dayNumber: 3, section: "SQL" });
  });

  it("Create's Set a link for one class saves that class's own link (live.manage first), and says why a day can't take one", async () => {
    const s = await liveSetup("Class Link U", { students: 1 });
    const { setClassLinkAction } = await import("@/modules/live-classes/actions");
    const { liveSessions } = await import("@/modules/live-classes/schema");
    const send = (fields: Record<string, string>) => setClassLinkAction(null, form({ uni: s.uni.slug, batchId: s.batch.id, ...fields }));
    // Allow: the HOD sets the link for one Thursday's class; nothing else changes.
    await signedIn(s.hod);
    expect((await send({ date: "2030-11-28", meetingUrl: "https://meet.google.com/one-class" }))?.ok).toMatch(/^Link saved for the class on Thu, 28 Nov/);
    const rows = await systemDb().select().from(liveSessions).where(eq(liveSessions.batchId, s.batch.id));
    expect(rows.map((r) => [r.date, r.startTime.slice(0, 5), r.meetingUrl])).toEqual([["2030-11-28", "09:00", "https://meet.google.com/one-class"]]);
    // A day the batch doesn't meet, a bad day, no link: said plainly.
    expect((await send({ date: "2030-11-30", meetingUrl: "https://meet.google.com/x" }))?.error).toBe("The batch has no class on Sat, 30 Nov. Pick a day it meets.");
    expect((await send({ date: "someday", meetingUrl: "https://meet.google.com/x" }))?.error).toBe("Pick the day of the class.");
    expect((await send({ date: "2030-11-28", meetingUrl: "" }))?.error).toMatch(/^Paste the link/);
    expect((await send({ date: "2030-11-28", meetingUrl: "javascript:alert(1)" }))?.error).toMatch(/https:/);
    // Deny: a student can't.
    await signedIn(s.students[0]);
    expect((await send({ date: "2030-11-29", meetingUrl: "https://meet.google.com/x" }))?.error).toBeTruthy();
    expect((await systemDb().select().from(liveSessions).where(eq(liveSessions.batchId, s.batch.id))).length).toBe(1);
    // Create offers it to people who change batches, as a sheet on Today.
    const item = (a: Actor) => createMenuFor(areaCtx(a, s.uni.id)).find((i) => i.key === "class-link");
    expect(item(s.admin)).toMatchObject({ label: "Set a link for one class", href: "/live?sheet=class-link" });
    expect(item(s.hod)).toBeTruthy();
    expect(item(s.students[0])).toBeUndefined();
  });

  it("Attendance and Class recordings read in each person's reach; only people who run a class edit its recording", async () => {
    const s = await liveSetup("Recordings Reach U", { students: 1 });
    expect((await instituteAttendance(s.admin)).threshold).toBe(75);
    // The batch starts in 2030: nothing ended yet, for anyone.
    expect((await classRecordings(s.faculty)).rows).toEqual([]);
    const student = s.students[0];
    expect(await instituteAttendance(student)).toMatchObject({ batches: [], below: [], recent: [] });
    expect((await classRecordings(student)).batches).toEqual([]);
  });

  it("a batch with no students can be deleted; one that had a student can't", async () => {
    const s = await liveSetup("Delete Batch U", { students: 1 });
    const empty = await createBatch(s.hod, { courseId: s.course.id, name: "Spare", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 5, slots: slots([6], "09:00", "10:00"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });
    // Deny: faculty may not delete; a batch with a student can't go.
    await expect(deleteBatch(s.faculty, empty.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteBatch(s.hod, s.batch.id)).rejects.toMatchObject({ code: "has_students" });
    // Allow: the HOD deletes the empty one.
    expect(await deleteBatch(s.hod, empty.id)).toMatchObject({ name: "Spare" });
  });

  it("a batch a student asked to switch into can't be deleted (no raw key error): archive it instead", async () => {
    const s = await liveSetup("Delete Switch U", { students: 1 });
    const other = await createBatch(s.hod, { courseId: s.course.id, name: "Saturday", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 5, slots: slots([6], "09:00", "10:00"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });
    expect(await requestSwitch(s.students[0], { enrolmentId: s.enrolments[0], toBatchId: other.id })).toMatchObject({ status: "requested" });
    const refusal = await deleteBatch(s.hod, other.id).catch((e) => e);
    expect(refusal).toBeInstanceOf(ConflictError);
    expect(refusal).toMatchObject({ code: "has_requests" });
    expect(refusal.message).toContain("Archive it instead");
    expect(await systemDb().select({ id: batches.id }).from(batches).where(eq(batches.id, other.id))).toHaveLength(1);
  });

  it("a batch with a marketplace listing or a fee plan can't be deleted, and nothing of it goes; a truly empty one still does", async () => {
    const s = await liveSetup("Delete Blockers U", { students: 0 });
    const make = (name: string) =>
      createBatch(s.hod, { courseId: s.course.id, name, startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 5, slots: slots([6], "09:00", "10:00"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });
    const listed = await make("Listed");
    const planned = await make("Planned");
    const empty = await make("Empty");
    await systemDb().insert(mktListings).values({ universityId: s.uni.id, courseId: s.course.id, batchId: listed.id, kind: "batch", title: "Seats in Listed", pricePaise: 100_000 });
    await systemDb().insert(payFeePlans).values({ universityId: s.uni.id, courseId: s.course.id, batchId: planned.id, feePaise: 500_000, schedule: "after_seat", instalments: [] });
    const both = await make("Both");
    await systemDb().insert(mktListings).values({ universityId: s.uni.id, courseId: s.course.id, batchId: both.id, kind: "batch", title: "Seats in Both", pricePaise: 100_000 });
    await systemDb().insert(payFeePlans).values({ universityId: s.uni.id, courseId: s.course.id, batchId: both.id, feePaise: 500_000, schedule: "after_seat", instalments: [] });

    await expect(deleteBatch(s.hod, listed.id)).rejects.toMatchObject({ code: "in_use", message: "This batch can't be deleted: it is listed on the marketplace. Archive it instead." });
    await expect(deleteBatch(s.hod, planned.id)).rejects.toMatchObject({ code: "in_use", message: "This batch can't be deleted: it has its own fee plan. Archive it instead." });
    await expect(deleteBatch(s.hod, both.id)).rejects.toMatchObject({ message: "This batch can't be deleted: it is listed on the marketplace and it has its own fee plan. Archive it instead." });
    // Nothing went: the batches, the listings and the plans are all still there.
    const ids = [listed.id, planned.id, both.id];
    expect(await systemDb().select({ id: batches.id }).from(batches).where(inArray(batches.id, ids))).toHaveLength(3);
    expect(await systemDb().select({ id: mktListings.id }).from(mktListings).where(inArray(mktListings.batchId, ids))).toHaveLength(2);
    expect(await systemDb().select({ id: payFeePlans.id }).from(payFeePlans).where(inArray(payFeePlans.batchId, ids))).toHaveLength(2);
    // Allow: a batch nothing points to.
    expect(await deleteBatch(s.hod, empty.id)).toMatchObject({ name: "Empty" });
    expect(await systemDb().select({ id: batches.id }).from(batches).where(eq(batches.id, empty.id))).toHaveLength(0);
  });
});

/* ─────────────────────────── The area, Create, and the course page ─────────────────────────── */

describe("Live classes in the shell", () => {
  it("has its seven pages in order, by action: no Changes and holidays or Settings for faculty, no Settings for a HOD", async () => {
    const live = AREAS.find((a) => a.key === "live")!;
    expect(live.pages.map((p) => p.label)).toEqual(["Today", "Timetable", "Batches", "Attendance", "Class recordings", "Changes and holidays", "Settings"]);
    const s = await liveSetup("Area Pages U", { students: 0 });
    const board = await (await person("Board Bharat", "board_owner", { universityId: s.uni.id })).actor();
    const pages = (a: Actor) => areasFor(a, s.uni.id).find((x) => x.key === "live")?.pages.filter((p) => !p.hidden).map((p) => p.key) ?? [];
    expect(pages(s.admin)).toEqual(["today", "timetable", "batches", "attendance", "recordings", "changes", "settings"]);
    expect(pages(s.hod)).toEqual(["today", "timetable", "batches", "attendance", "recordings", "changes"]);
    expect(pages(s.faculty)).toEqual(["today", "timetable", "batches", "attendance", "recordings"]);
    expect(pages(board)).toEqual(["today", "timetable", "batches", "attendance", "recordings", "settings"]);
    // A page someone can't open still owns its address (hidden): a HOD on /live/settings reads "Live classes / Settings", not Today highlighted.
    const { locate } = await import("@/server/authz/area-map");
    expect(locate(areasFor(s.hod, s.uni.id), "/live/settings")).toMatchObject({ area: { key: "live" }, page: { key: "settings", hidden: true }, exact: true });
    expect(locate(areasFor(s.faculty, s.uni.id), "/live/changes")?.page).toMatchObject({ key: "changes", hidden: true });
    expect(locate(areasFor(s.admin, s.uni.id), "/live/settings")?.page).toMatchObject({ key: "settings" });
    expect(locate(areasFor(s.admin, s.uni.id), "/live/settings")?.page.hidden).toBeUndefined();
    // Create's Add a holiday: for whoever changes batches across a department or more.
    const holiday = (a: Actor) => createMenuFor(areaCtx(a, s.uni.id)).some((i) => i.key === "holiday");
    expect([holiday(s.admin), holiday(s.hod), holiday(s.faculty), holiday(board)]).toEqual([true, true, false, false]);
  });

  it("the course page has no Live classes tab any more", async () => {
    const { visibleSlots } = await import("@/server/registry");
    const s = await liveSetup("Course Tab U", { students: 0 });
    const target = { universityId: s.uni.id, departmentIds: [s.dept.id], batchIds: [] };
    expect(visibleSlots("adminCourseTabs", s.hod, target).map((t) => t.key)).not.toContain("live");
  });
});

/* ─────────────────────────── Old addresses ─────────────────────────── */

describe("old addresses", () => {
  const UNI = "00000000-0000-4000-8000-000000000001";
  const B = "00000000-0000-4000-8000-0000000000b1";
  const PAGES = {
    page: () => import("@/app/[uni]/admin/products/batches/[id]/page"),
    "attendance/page": () => import("@/app/[uni]/admin/products/batches/[id]/attendance/page"),
    "attendance/[date]/page": () => import("@/app/[uni]/admin/products/batches/[id]/attendance/[date]/page"),
  };
  const page = async (path: keyof typeof PAGES, params: Record<string, string>, search: Record<string, string> = {}) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ((await PAGES[path]()).default as (p: any) => Promise<unknown>)({ params: Promise.resolve({ uni: "demo", id: B, ...params }), searchParams: Promise.resolve(search) });

  it("redirect for good to Live classes, keeping the tab, the week and ?start=", async () => {
    expect(await outcome(() => page("page", {}))).toBe(`/demo/admin/live/batches/${B} 308`);
    expect(await outcome(() => page("page", {}, { tab: "timetable", week: "2030-11-04" }))).toBe(`/demo/admin/live/batches/${B}?tab=schedule&week=2030-11-04 308`);
    expect(await outcome(() => page("page", {}, { tab: "plan" }))).toBe(`/demo/admin/live/batches/${B}?tab=plan 308`);
    // A week or a month without a tab: the calendar, on Schedule.
    expect(await outcome(() => page("page", {}, { week: "2030-11-04" }))).toBe(`/demo/admin/live/batches/${B}?tab=schedule&week=2030-11-04 308`);
    expect(await outcome(() => page("page", {}, { month: "2030-12" }))).toBe(`/demo/admin/live/batches/${B}?tab=schedule&month=2030-12 308`);
    expect(await outcome(() => page("attendance/page", {}))).toBe(`/demo/admin/live/batches/${B}?tab=attendance 308`);
    expect(await outcome(() => page("attendance/[date]/page", { date: "2030-11-04" }, { start: "09:00" }))).toBe(`/demo/admin/live/classes/${B}/2030-11-04?start=09:00 308`);
  });

  it("redirect to the short paths on an institute's own address", async () => {
    ctx.headers = { [SITE_HEADERS.university]: UNI, [SITE_HEADERS.host]: "learn.sunrise.example", [SITE_HEADERS.purpose]: "both" };
    expect(await outcome(() => page("page", {}))).toBe(`/admin/live/batches/${B} 308`);
    expect(await outcome(() => page("attendance/[date]/page", { date: "2030-11-04" }, { start: "09:00" }))).toBe(`/admin/live/classes/${B}/2030-11-04?start=09:00 308`);
    const { GET } = await import("@/app/[uni]/admin/products/batches/[id]/timetable.csv/route");
    const { NextRequest } = await import("next/server");
    const res = await GET(new NextRequest(`https://learn.sunrise.example/admin/products/batches/${B}/timetable.csv?section=x`), { params: Promise.resolve({ uni: "demo", id: B }) });
    expect([res.status, res.headers.get("location")]).toEqual([308, `https://learn.sunrise.example/admin/live/batches/${B}/timetable.csv?section=x`]);
  });

  it("Start class works from the old form (a 308 that keeps the POST) and the new one", async () => {
    const s = await liveSetup("Start Both U", { students: 1 });
    // A class running all of today, so it can start now.
    const today = todayIn("Asia/Kolkata");
    const wd = ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
    const now = await createBatch(s.hod, { courseId: s.course.id, name: "All day", startDate: today, endDate: "2031-01-31", seatLimit: 5, slots: slots([wd], "00:00", "23:59"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }], meetingUrl: MEET });
    await signedIn(await loadActor(s.facultyUserId, s.uni.id));
    const { NextRequest } = await import("next/server");
    const post = (path: string, start = "00:00") => new NextRequest(`http://localhost${path}`, { method: "POST", body: new URLSearchParams({ start }) });
    const old = await (await import("@/app/[uni]/admin/products/batches/[id]/attendance/[date]/start/route")).POST(post(`/${s.uni.slug}/admin/products/batches/${now.id}/attendance/${today}/start`), {
      params: Promise.resolve({ uni: s.uni.slug, id: now.id, date: today }),
    });
    expect([old.status, old.headers.get("location")]).toEqual([308, `http://localhost/${s.uni.slug}/admin/live/classes/${now.id}/${today}/start`]);
    const fresh = await (await import("@/app/[uni]/admin/live/classes/[batchId]/[date]/start/route")).POST(post(old.headers.get("location")!.replace("http://localhost", "")), {
      params: Promise.resolve({ uni: s.uni.slug, batchId: now.id, date: today }),
    });
    expect([fresh.status, fresh.headers.get("location")]).toEqual([303, MEET]);
    // A class that can't start yet goes back to its page with the reason.
    const early = await (await import("@/app/[uni]/admin/live/classes/[batchId]/[date]/start/route")).POST(post(`/${s.uni.slug}/admin/live/classes/${s.batch.id}/2030-11-04/start`, "09:00"), {
      params: Promise.resolve({ uni: s.uni.slug, batchId: s.batch.id, date: "2030-11-04" }),
    });
    expect([early.status, early.headers.get("location")]).toEqual([303, `http://localhost/${s.uni.slug}/admin/live/classes/${s.batch.id}/2030-11-04?start=09%3A00&notice=too_early`]);
  });
});
