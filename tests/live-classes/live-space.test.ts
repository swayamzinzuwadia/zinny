/**
 * Live classes, step 1 (admin redesign, part 6): the whole institute's timetable and batches
 * (core `instituteTimetable` and `instituteBatches`), Today's reads, the New batch sheet's
 * service, the area in the menus, and the old timetable address. Each read is checked for who
 * may and may not see it; nothing here adds a table.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { prerenderToNodeStream } from "react-dom/static.node";
import { closeDb } from "@/db/client";
import { landsOnLive } from "@/server/authz/area-map";
import { createMenuFor } from "@/server/authz/create-menu";
import { areaCtx, areasFor } from "@/server/authz/menu";
import { can } from "@/server/authz/engine";
import { ForbiddenError } from "@/server/errors";
import { addDays, endOfDayIn, todayIn } from "@/server/lib/dates";
import { instituteBatches, instituteTimetable, newBatchOptions, systemActorFor, ensureRecordedBatch, withTenant } from "@/server/core";
import { addSessionOverride, createBatch } from "@/server/services/batches";
import { createBatchWithTeachers } from "@/server/services/quick-course";
import { SITE_HEADERS } from "@/server/site/hosts";
import { ClassGroup, RightNow, endingAccess } from "@/modules/live-classes/components/live-today";
import { TodayPanel } from "@/modules/live-classes/components/today-panel";
import { batchRates, classFacts, liveAttention, todaysClasses } from "@/modules/live-classes/overview";
import { lockRegister, markAttendance, updateSessionLinks } from "@/modules/live-classes/staff";
import { classRows, classesCsv, missingOnly, readTimetableAddress } from "@/modules/live-classes/timetable";
import { makeDepartment, person, slots } from "../fixtures";
import { FRI, ist, liveSetup, MON, THU, TUE, WED } from "./helpers";

const site = vi.hoisted(() => ({ headers: {} as Record<string, string> }));
/** The old timetable address asks who is signed in: a teacher of one batch at "demo". */
const TEACHER = vi.hoisted(() => ({
  userId: "00000000-0000-4000-8000-0000000000f1",
  name: "Faculty Farah",
  email: "farah@demo.edu",
  universityId: "00000000-0000-4000-8000-000000000001",
  supportSessionId: null,
  assignments: [
    { role: "permanent_faculty", scopeType: "batch", universityId: "00000000-0000-4000-8000-000000000001", departmentId: null, batchId: "00000000-0000-4000-8000-0000000000b1", startsAt: new Date(0), endsAt: null },
  ],
}));
vi.mock("@/server/context", async (actual) => ({
  ...(await actual<typeof import("@/server/context")>()),
  spaceContext: async () => ({ actor: TEACHER, university: { id: TEACHER.universityId, timezone: "Asia/Kolkata" } }),
}));
// Start class refreshes the page through the router; the rest of next/navigation (redirects) is real.
vi.mock("next/navigation", async (actual) => ({ ...(await actual<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {}, back() {}, prefetch() {} }) }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(site.headers),
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false }),
}));

afterAll(closeDb);
beforeEach(() => {
  site.headers = {};
});

const WEEK = { from: MON, to: "2030-11-10" };
const NEXT_MON = "2030-11-11";

/**
 * Two departments: Computer Science (the setup's batch, Mon–Fri 9–11, taught by Farah; and an
 * evening batch, Mon/Wed 18–19, taught by Kiran) and Commerce (Accounts, Tue/Thu 14–15, taught
 * by Mira under its own HOD). The admin, the Board, both HODs and both CS teachers as actors.
 */
async function institute(name: string) {
  const ctx = await liveSetup(name, { students: 2 });
  const kiran = await person("Kiran Kale", "permanent_faculty", { universityId: ctx.uni.id, departmentId: ctx.dept.id });
  const evening = await createBatch(ctx.hod, { courseId: ctx.course.id, name: "Evening", startDate: MON, endDate: "2031-01-31", seatLimit: 10, slots: slots([1, 3], "18:00", "19:00"), faculty: [{ userId: kiran.user.id, role: "permanent_faculty" }] });
  const com = await makeDepartment(ctx.uni.id, "COM", "Commerce");
  const comHod = await (await person("Hod Harish", "hod", { universityId: ctx.uni.id, departmentId: com.id })).actor();
  const mira = await person("Mira Menon", "permanent_faculty", { universityId: ctx.uni.id, departmentId: com.id });
  const { createCourse } = await import("@/server/services/courses");
  const accounts = await createCourse(comHod, { departmentId: com.id, title: "Accounts", pricePaise: 0 });
  const accountsBatch = await createBatch(comHod, { courseId: accounts.id, name: "Afternoon", startDate: MON, endDate: "2031-01-31", seatLimit: 15, slots: slots([2, 4], "14:00", "15:00"), faculty: [{ userId: mira.user.id, role: "permanent_faculty" }] });
  const board = await (await person("Board Bharat", "board_owner", { universityId: ctx.uni.id })).actor();
  const fees = await (await person("Fees Farhan", "accounts_fees", { universityId: ctx.uni.id })).actor();
  const { loadActor } = await import("@/server/actor");
  return { ...ctx, evening, kiran: await loadActor(kiran.user.id, ctx.uni.id), com, comHod, accounts, accountsBatch, board, fees };
}

const batchesOf = (sessions: { batchId: string }[]) => [...new Set(sessions.map((s) => s.batchId))].sort();

describe("instituteTimetable: every class in reach this week", () => {
  it("the admin and the Board see every class; a HOD only their department's; faculty only their own batches", async () => {
    const s = await institute("Live Space Reach U");
    const all = [s.batch.id, s.evening.id, s.accountsBatch.id].sort();
    for (const who of [s.admin, s.board]) {
      const t = await instituteTimetable(who, WEEK);
      expect(batchesOf(t.sessions)).toEqual(all);
      // Mon–Fri mornings, Mon and Wed evenings, Tue and Thu afternoons.
      expect(t.sessions).toHaveLength(5 + 2 + 2);
    }
    expect(batchesOf((await instituteTimetable(s.hod, WEEK)).sessions)).toEqual([s.batch.id, s.evening.id].sort());
    expect(batchesOf((await instituteTimetable(s.comHod, WEEK)).sessions)).toEqual([s.accountsBatch.id]);
    expect(batchesOf((await instituteTimetable(s.faculty, WEEK)).sessions)).toEqual([s.batch.id]);
    expect(batchesOf((await instituteTimetable(s.kiran, WEEK)).sessions)).toEqual([s.evening.id]);
  });

  it("shows nothing to people who see no batch: a student, accounts staff", async () => {
    const s = await institute("Live Space Deny U");
    for (const who of [s.students[0], s.fees]) expect((await instituteTimetable(who, WEEK)).sessions).toEqual([]);
  });

  it("the Board only looks: it can't change a class, add a batch or start one", async () => {
    const s = await institute("Live Space Board U");
    const target = { universityId: s.uni.id, departmentIds: [s.dept.id], batchIds: [s.batch.id] };
    expect(can(s.board, "batch.view", target)).toBe(true);
    for (const action of ["batch.update", "batch.create", "live.manage", "attendance.mark"] as const) expect(can(s.board, action, target), action).toBe(false);
    await expect(addSessionOverride(s.board, s.batch.id, { date: TUE, kind: "cancelled" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await newBatchOptions(s.board)).courses).toEqual([]);
    expect(createMenuFor(areaCtx(s.board, s.uni.id)).map((i) => i.key)).not.toContain("batch");
    expect(areasFor(s.board, s.uni.id).find((a) => a.key === "live")?.reach).toBe("View only");
  });

  it("filters by department, course, batch and teacher, and Only my classes", async () => {
    const s = await institute("Live Space Filter U");
    expect(batchesOf((await instituteTimetable(s.admin, WEEK, { departmentId: s.com.id })).sessions)).toEqual([s.accountsBatch.id]);
    expect(batchesOf((await instituteTimetable(s.admin, WEEK, { courseId: s.course.id })).sessions)).toEqual([s.batch.id, s.evening.id].sort());
    expect(batchesOf((await instituteTimetable(s.admin, WEEK, { batchId: s.evening.id })).sessions)).toEqual([s.evening.id]);
    expect(batchesOf((await instituteTimetable(s.admin, WEEK, { teacherId: s.kiran.userId })).sessions)).toEqual([s.evening.id]);
    // Only my classes: the batches they teach; someone who teaches none has none.
    expect(batchesOf((await instituteTimetable(s.faculty, WEEK, { mine: true })).sessions)).toEqual([s.batch.id]);
    expect((await instituteTimetable(s.admin, WEEK, { mine: true })).sessions).toEqual([]);
    // A HOD's filter can't reach past their department.
    expect((await instituteTimetable(s.hod, WEEK, { departmentId: s.com.id })).sessions).toEqual([]);
  });

  it("lists a cancelled or moved class apart (struck through), and the moved class on its new day", async () => {
    const s = await institute("Live Space Changes U");
    await addSessionOverride(s.hod, s.batch.id, { date: TUE, kind: "cancelled", note: "Exams" });
    await addSessionOverride(s.hod, s.batch.id, { date: WED, kind: "rescheduled", newDate: "2030-11-09", startTime: "10:00", endTime: "12:00" });
    const t = await instituteTimetable(s.admin, WEEK, { batchId: s.batch.id });
    expect(t.sessions.map((x) => [x.date, x.kind])).toEqual([
      [MON, "regular"],
      [THU, "regular"],
      [FRI, "regular"],
      ["2030-11-09", "rescheduled"],
    ]);
    expect(t.off.map((o) => [o.date, o.startTime.slice(0, 5), o.kind, o.movedTo, o.note])).toEqual([
      [TUE, "09:00", "cancelled", null, "Exams"],
      [WED, "09:00", "moved", "2030-11-09", null],
    ]);
    expect(classRows(t).map((r) => [r.date, r.kind])).toEqual([
      [MON, "regular"],
      [TUE, "cancelled"],
      [WED, "moved"],
      [THU, "regular"],
      [FRI, "regular"],
      ["2030-11-09", "rescheduled"],
    ]);
  });
});

describe("recorded batches (marketplace buyers) are left out", () => {
  it("of the timetable, the batches list and the attendance reads", async () => {
    const s = await institute("Live Space Recorded U");
    const sys = systemActorFor(s.uni.id);
    const recorded = await withTenant(sys, (tx) => ensureRecordedBatch(tx, sys, { id: s.course.id, departmentId: s.dept.id }));
    expect(recorded.recorded).toBe(true);
    expect(batchesOf((await instituteTimetable(s.admin, { from: "2000-01-01", to: "2000-01-31" })).sessions)).toEqual([]);
    expect((await instituteBatches(s.admin)).batches.map((b) => b.batchId)).not.toContain(recorded.id);
    expect((await batchRates(s.admin, ist(FRI, "12:00"))).rates.has(recorded.id)).toBe(false);
  });
});

describe("instituteBatches: every batch in reach, with timings, seats and teachers", () => {
  it("reaches like the timetable, and says how full each batch is", async () => {
    const s = await institute("Live Space Batches U");
    const ids = async (who: typeof s.admin, f = {}) => (await instituteBatches(who, f)).batches.map((b) => b.batchId).sort();
    expect(await ids(s.admin)).toEqual([s.batch.id, s.evening.id, s.accountsBatch.id].sort());
    expect(await ids(s.board)).toEqual([s.batch.id, s.evening.id, s.accountsBatch.id].sort());
    expect(await ids(s.hod)).toEqual([s.batch.id, s.evening.id].sort());
    expect(await ids(s.faculty)).toEqual([s.batch.id]);
    expect(await ids(s.students[0])).toEqual([]);
    expect(await ids(s.fees)).toEqual([]);

    const row = (await instituteBatches(s.admin)).batches.find((b) => b.batchId === s.batch.id)!;
    expect(row).toMatchObject({ name: "Weekday morning", courseTitle: "Data Analytics", departmentName: "Computer Science", seatLimit: 20, taken: 2, held: 0, hasLink: true, phase: "upcoming" });
    expect(row.timings).toBe("Mon to Fri, 9 am to 11 am");
    expect(row.teachers.map((t) => t.name)).toEqual(["Faculty Farah"]);
  });

  it("filters by search, status, department, course and teacher", async () => {
    const s = await institute("Live Space Batch Filters U");
    const names = async (f: Parameters<typeof instituteBatches>[1]) => (await instituteBatches(s.admin, f)).batches.map((b) => b.name).sort();
    expect(await names({ q: "even" })).toEqual(["Evening"]);
    expect(await names({ q: "ACCOUNTS" })).toEqual(["Afternoon"]);
    // A % typed means itself.
    expect(await names({ q: "%" })).toEqual([]);
    expect(await names({ departmentId: s.com.id })).toEqual(["Afternoon"]);
    expect(await names({ courseId: s.course.id })).toEqual(["Evening", "Weekday morning"]);
    expect(await names({ teacherId: s.kiran.userId })).toEqual(["Evening"]);
    // Every batch here starts in 2030: none is running yet.
    expect(await names({ phase: "upcoming" })).toEqual(["Afternoon", "Evening", "Weekday morning"]);
    expect(await names({ phase: "running" })).toEqual([]);
  });

  it("finds batches about to lose their last teacher, for Today's Needs attention", async () => {
    const s = await institute("Live Space Ending U");
    const { batches } = await instituteBatches(s.admin);
    const soon = new Date(Date.now() + 5 * 86_400_000);
    const withVisiting = batches.map((b) => (b.batchId === s.evening.id ? { ...b, phase: "running" as const, teachers: [{ ...b.teachers[0], role: "visiting_faculty" as const, endsAt: soon }] } : b));
    const today = new Date().toISOString().slice(0, 10);
    expect(endingAccess(withVisiting, today).map((e) => e.batch.batchId)).toEqual([s.evening.id]);
    expect(endingAccess(batches, today)).toEqual([]);
  });

  it("names the last day of a visiting teacher's access as a day where the institute is", async () => {
    const s = await institute("Live Space Ending Zone U");
    const { batches } = await instituteBatches(s.admin);
    // The end of a day in New York is already the next day in UTC and in India.
    for (const timezone of ["America/New_York", "Asia/Kolkata", "Pacific/Auckland"]) {
      const today = todayIn(timezone);
      const lastDay = addDays(today, 5);
      const withVisiting = batches.map((b) => (b.batchId === s.evening.id ? { ...b, phase: "running" as const, teachers: [{ ...b.teachers[0], role: "visiting_faculty" as const, endsAt: endOfDayIn(lastDay, timezone) }] } : b));
      expect(endingAccess(withVisiting, today, new Date(), 14, timezone).map((e) => e.endsOn), timezone).toEqual([lastDay]);
    }
  });
});

describe("Today", () => {
  async function today(name: string) {
    const s = await institute(name);
    // A class live at noon, and a batch with two classes on Monday: one over, one still to come.
    const noon = await createBatch(s.hod, { courseId: s.course.id, name: "Noon", startDate: MON, endDate: "2031-01-31", seatLimit: 10, slots: slots([1], "11:30", "12:30"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }], meetingUrl: "https://meet.google.com/noon" });
    const split = await createBatch(s.hod, {
      courseId: s.course.id,
      name: "Split day",
      startDate: MON,
      endDate: "2031-01-31",
      seatLimit: 10,
      slots: [...slots([1], "08:00", "08:45"), ...slots([1], "13:00", "14:00")],
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    });
    return { ...s, noon, split, now: ist(MON, "12:00") };
  }

  async function html(node: ReactNode) {
    const { prelude } = await prerenderToNodeStream(createElement("div", null, node));
    let out = "";
    for await (const chunk of prelude) out += chunk.toString();
    return out.replaceAll("<!-- -->", "");
  }

  /** How often each action shows, and each class's hidden form fields (its batch, date and start). */
  function actions(markup: string) {
    const count = (re: RegExp) => (markup.match(re) ?? []).length;
    return {
      start: count(/>Start class</g),
      take: count(/>Take attendance</g),
      edit: count(/>Edit attendance</g),
      view: count(/>View register</g),
      present: count(/>Mark everyone present</g),
      cancel: count(/>Cancel (class|both classes|all classes)</g),
      move: count(/>Move (class|both classes|all classes)</g),
      opens: count(/Attendance opens at/g),
      gold: count(/data-tone="gold"/g),
      forms: [...markup.matchAll(/name="batchId" value="([^"]+)"/g)].map((m) => m[1]).sort(),
    };
  }

  it("offers each class exactly the actions today's dashboard offered", async () => {
    const s = await today("Live Space Today Actions U");
    for (const who of [s.admin, s.hod, s.faculty, s.board]) {
      const day = await todaysClasses(who, s.now);
      const tz = "Asia/Kolkata";
      const noop = async () => null;
      const common = { uni: s.uni.slug, actor: who, today: MON, tz, cancelAction: noop, moveAction: noop };
      // Today's dashboard: one list of every class.
      const dashboard = await html(createElement(TodayPanel, { ...common, classes: day.classes, bare: true }));
      // Live classes › Today: Right now's cards, Later today and Ended today.
      const page = await html([
        createElement(RightNow, { ...common, key: "now", classes: day.classes.filter((c) => c.state === "live"), day: day.classes }),
        createElement(ClassGroup, { ...common, key: "later", classes: day.classes.filter((c) => c.state === "upcoming" || c.state === "open"), day: day.classes, empty: "" }),
        createElement(ClassGroup, { ...common, key: "ended", classes: day.classes.filter((c) => c.state === "ended"), day: day.classes, empty: "" }),
      ]);
      expect(actions(page), who.name).toEqual(actions(dashboard));
    }
    // And the cases are all there: a live class to start (in gold), the split day that can't be cancelled.
    const day = await todaysClasses(s.admin, s.now);
    expect(day.classes.map((c) => [c.batchName, c.startTime, c.state])).toEqual([
      ["Split day", "08:00", "ended"],
      ["Weekday morning", "09:00", "ended"],
      ["Noon", "11:30", "live"],
      ["Split day", "13:00", "upcoming"],
      ["Evening", "18:00", "upcoming"],
    ]);
    const a = actions(await html(createElement(TodayPanel, { uni: s.uni.slug, actor: s.admin, classes: day.classes, today: MON, tz: "Asia/Kolkata", cancelAction: async () => null, moveAction: async () => null, bare: true })));
    // The live class and the evening one can be cancelled or moved; the split day can't, half over.
    expect(a).toMatchObject({ start: 1, cancel: 2, move: 2 });
    expect(a.gold).toBeGreaterThan(0);
  });

  it("sends a cancel or move from Today back to Today", async () => {
    const s = await today("Live Space Today Back U");
    const day = await todaysClasses(s.admin, s.now);
    const noop = async () => null;
    const markup = await html(createElement(ClassGroup, { uni: s.uni.slug, actor: s.admin, today: MON, tz: "Asia/Kolkata", cancelAction: noop, moveAction: noop, classes: day.classes.filter((c) => c.state === "live"), day: day.classes, empty: "" }));
    expect(markup).toContain('name="from" value="live"');
    expect(await html(createElement(TodayPanel, { uni: s.uni.slug, actor: s.admin, today: MON, tz: "Asia/Kolkata", cancelAction: noop, moveAction: noop, classes: day.classes, bare: true }))).not.toContain('name="from"');
  });

  it("Needs attention: registers not locked, classes with no link, recordings missing, students below the threshold", async () => {
    const s = await institute("Live Space Attention U");
    const [a, b] = s.students;
    const at = (d: string) => ist(d, "10:00");
    for (const d of [TUE, WED, THU]) await markAttendance(s.faculty, { batchId: s.batch.id, date: d }, [{ userId: a.userId, status: "absent" }, { userId: b.userId, status: "present" }], at(d));
    await lockRegister(s.faculty, { batchId: s.batch.id, date: WED }, ist(WED, "11:30"));
    await updateSessionLinks(s.hod, { batchId: s.batch.id, date: THU }, { recordingUrl: "https://drive.example.com/thu" }, ist(THU, "12:00"));
    // A batch from next Monday with no link: Mon and Wed are in the next 7 days.
    await createBatch(s.hod, { courseId: s.course.id, name: "No link", startDate: NEXT_MON, endDate: "2031-01-31", seatLimit: 10, slots: slots([1, 3], "16:00", "17:00"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });

    const friday = ist(FRI, "12:00");
    // Farah's batches: the morning one and the new one (her actor, as she signs in now).
    const { loadActor } = await import("@/server/actor");
    const farah = await loadActor(s.facultyUserId, s.uni.id);
    const att = await liveAttention(farah, friday);
    const item = (k: string) => att.items.find((i) => i.kind === k);
    // Mon to Fri ended; Wednesday's is locked. Monday and Friday have nothing recorded.
    expect(item("unlocked")).toMatchObject({ count: 4, notTaken: 2, first: { batchId: s.batch.id, date: MON } });
    expect(item("no_link")).toMatchObject({ count: 2, batches: [{ label: "Data Analytics, No link" }] });
    // Tuesday and Wednesday were held in Zinny with no recording; Thursday has one.
    expect(item("no_recording")).toMatchObject({ count: 2 });
    // A attended 0 of 3: below 75%. B attended all.
    expect(item("below")).toMatchObject({ count: 1, first: { batchId: s.batch.id } });
    expect(att.threshold).toBe(75);

    // The department's HOD also sees Kiran's evening batch: Monday's and Wednesday's registers,
    // and next week's two classes, none with a link.
    const hod = await liveAttention(s.hod, friday);
    expect(hod.items.find((i) => i.kind === "unlocked")).toMatchObject({ count: 6, notTaken: 4 });
    expect(hod.items.find((i) => i.kind === "no_link")).toMatchObject({ count: 4 });
    // Kiran sees only the evening batch; the other department's HOD none of these; a student nothing.
    expect((await liveAttention(s.kiran, friday)).items.map((i) => [i.kind, i.count])).toEqual([
      ["unlocked", 2],
      ["no_link", 2],
    ]);
    expect([...new Set((await liveAttention(s.comHod, friday)).items.flatMap((i) => i.batches.map((b) => b.label)))]).toEqual(["Accounts, Afternoon"]);
    expect((await liveAttention(s.students[0], friday)).items).toEqual([]);
    expect((await liveAttention(s.fees, friday)).items).toEqual([]);

    // The timetable's List knows the same: registers, attendance, links and recordings.
    const facts = await classFacts(s.admin, MON, "2030-11-17", friday);
    const t = await instituteTimetable(s.admin, { from: MON, to: "2030-11-17" }, { courseId: s.course.id });
    const rows = classRows(t, facts);
    const of = (batch: string, date: string) => rows.find((r) => r.batchName === batch && r.date === date)!.facts!;
    expect(of("Weekday morning", MON)).toMatchObject({ register: "not_taken", link: "batch", percent: null });
    expect(of("Weekday morning", WED)).toMatchObject({ register: "locked", percent: 50 });
    expect(of("Weekday morning", THU)).toMatchObject({ register: "taken", recording: "https://drive.example.com/thu" });
    // The course's classes still to come with no link: the new batch's and the evening one's, next Monday and Wednesday.
    expect(missingOnly(rows, "link").map((r) => r.batchName)).toEqual(["No link", "Evening", "No link", "Evening"]);
    // Four mornings and two evenings ended without a lock.
    expect(missingOnly(rows, "unlocked")).toHaveLength(6);
    expect(missingOnly(rows, "recording")).toHaveLength(2);
    expect((await classFacts(s.fees, MON, "2030-11-17", friday)).size).toBe(0);

    // Batches' attendance column: 3 counted classes (Tue to Thu), half attended, A below.
    const rates = await batchRates(s.admin, friday);
    expect(rates.rates.get(s.batch.id)).toEqual({ overall: 50, below: 1 });
    expect((await batchRates(s.fees, friday)).rates.size).toBe(0);
  });
});

describe("New batch (the sheet's service)", () => {
  it("offers a HOD their department's courses and teachers, and the admin every course", async () => {
    const s = await institute("Live Space New Batch U");
    const hod = await newBatchOptions(s.hod);
    expect(hod.courses.map((c) => c.title)).toEqual(["Data Analytics"]);
    // The department's teaching staff, its HOD included.
    expect(hod.departments[0].staff.map((t) => t.name)).toEqual(["Faculty Farah", "Hod Hema", "Kiran Kale"]);
    expect(hod.departments[0].canAddTeachers).toBe(true);
    expect((await newBatchOptions(s.admin)).courses.map((c) => c.title)).toEqual(["Accounts", "Data Analytics"]);
    // Faculty, the Board and accounts staff add no batches.
    for (const who of [s.faculty, s.board, s.fees]) expect((await newBatchOptions(who)).courses).toEqual([]);
    // Next Monday, for 12 weeks.
    expect(new Date(`${hod.defaults.startDate}T00:00:00Z`).getUTCDay()).toBe(1);
  });

  it("creates a batch with its own times on each day, and refuses anyone outside the course's department", async () => {
    const s = await institute("Live Space Create U");
    const input = {
      courseId: s.course.id,
      name: "Mixed days",
      startDate: NEXT_MON,
      endDate: "2031-01-31",
      seatLimit: 12,
      slots: [
        { weekday: 1, startTime: "09:00", endTime: "10:00" },
        { weekday: 3, startTime: "16:00", endTime: "18:00" },
      ],
      teacherIds: [s.facultyUserId],
      approvalRequired: true,
    };
    const made = await createBatchWithTeachers(s.hod, input);
    const row = (await instituteBatches(s.hod, { q: "mixed" })).batches[0];
    expect(row).toMatchObject({ batchId: made.id, seatLimit: 12, approvalRequired: true });
    expect(row.slots.map((x) => [x.weekday, x.startTime.slice(0, 5), x.endTime.slice(0, 5)])).toEqual([
      [1, "09:00", "10:00"],
      [3, "16:00", "18:00"],
    ]);
    await expect(createBatchWithTeachers(s.comHod, { ...input, name: "Not mine" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createBatchWithTeachers(s.board, { ...input, name: "Board's" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createBatchWithTeachers(s.faculty, { ...input, name: "Farah's" })).rejects.toBeInstanceOf(ForbiddenError);
    // Two classes on one day may not overlap.
    await expect(createBatchWithTeachers(s.hod, { ...input, name: "Overlap", slots: [...input.slots, { weekday: 1, startTime: "09:30", endTime: "11:00" }] })).rejects.toThrow(/overlap on Mon/);
  });

  it("is in the Create menu for whoever may add a batch", async () => {
    const s = await institute("Live Space Create Menu U");
    const has = (who: typeof s.admin) => createMenuFor(areaCtx(who, s.uni.id)).find((i) => i.key === "batch");
    expect(has(s.admin)).toMatchObject({ label: "New batch", href: "/live/batches?sheet=new-batch", area: "Live classes" });
    expect(has(s.hod)).toBeTruthy();
    for (const who of [s.faculty, s.board, s.fees]) expect(has(who)).toBeUndefined();
  });
});

describe("the Live classes area", () => {
  it("lands faculty on Today, and nobody else", async () => {
    const s = await institute("Live Space Landing U");
    expect(landsOnLive(areasFor(s.faculty, s.uni.id))).toBe(true);
    expect(landsOnLive(areasFor(s.kiran, s.uni.id))).toBe(true);
    for (const who of [s.admin, s.hod, s.board, s.fees]) expect(landsOnLive(areasFor(who, s.uni.id)), who.name).toBe(false);
    // A HOD who also teaches a batch keeps Home.
    const { grant } = await import("../fixtures");
    await grant(s.comHod.userId, "permanent_faculty", { universityId: s.uni.id, batchId: s.batch.id });
    const { loadActor } = await import("@/server/actor");
    expect(landsOnLive(areasFor(await loadActor(s.comHod.userId, s.uni.id), s.uni.id))).toBe(false);
  });

  it("opens Today, the Timetable and Batches, with Batches owning the batch pages", async () => {
    const s = await institute("Live Space Area U");
    const live = areasFor(s.faculty, s.uni.id).find((a) => a.key === "live")!;
    expect(live.pages.filter((p) => !p.hidden).map((p) => [p.label, p.href])).toEqual([
      ["Today", "/live"],
      ["Timetable", "/live/timetable"],
      ["Batches", "/live/batches"],
      // Part 8, for faculty: their batches' attendance and class recordings (no Changes and holidays, no Settings).
      ["Attendance", "/live/attendance"],
      ["Class recordings", "/live/recordings"],
    ]);
    expect(live.href).toBe("/live");
    // Batches owns the old batch addresses (which redirect) and each class's page.
    expect(live.pages.find((p) => p.key === "batches")?.match).toEqual(["/products/batches", "/live/classes"]);
    // Accounts staff see no batch, so no Live classes.
    expect(areasFor(s.fees, s.uni.id).some((a) => a.key === "live")).toBe(false);
  });
});

describe("the timetable's address", () => {
  it("reads the view, the week or month, the filters, and Only my classes (on by default for faculty)", () => {
    const today = "2030-11-06";
    expect(readTimetableAddress({}, today, false)).toMatchObject({ view: "week", week: MON, from: MON, to: "2030-11-10", month: null, filters: { mine: false } });
    expect(readTimetableAddress({}, today, true).filters.mine).toBe(true);
    expect(readTimetableAddress({ mine: "all" }, today, true).filters.mine).toBe(false);
    expect(readTimetableAddress({ mine: "1" }, today, false).filters.mine).toBe(true);
    expect(readTimetableAddress({ view: "month", month: "2030-11" }, today, false)).toMatchObject({ view: "month", month: "2030-11", from: "2030-10-28", to: "2030-12-01" });
    expect(readTimetableAddress({ view: "list", month: "2030-11" }, today, false)).toMatchObject({ from: "2030-11-01", to: "2030-11-30" });
    expect(readTimetableAddress({ week: "2030-11-14", dept: "not-an-id", missing: "link" }, today, false)).toMatchObject({ week: NEXT_MON, filters: { departmentId: undefined }, missing: "link" });
  });

  it("downloads the classes shown as a CSV that a spreadsheet can't run", () => {
    const csv = classesCsv(
      classRows({
        sessions: [{ date: MON, startTime: "09:00:00", endTime: "11:00:00", batchId: "b", batchName: "=HYPERLINK(1)", courseId: "c", courseTitle: "Data, Analytics", faculty: ["Farah"], joinUrl: null, kind: "extra", note: null }],
        off: [],
      }),
    );
    const [head, line] = csv.trim().split("\r\n");
    expect(head).toBe("Date,Start,End,Course,Batch,Teachers,Day,Topic,State,Register,Present %,Link,Recording,Note");
    expect(line).toBe(`${MON},09:00,11:00,"Data, Analytics",'=HYPERLINK(1),Farah,,,Extra,,,,,`);
  });
});

describe("the old timetable address", () => {
  async function outcome(run: () => Promise<unknown>) {
    try {
      await run();
      return "rendered";
    } catch (e) {
      const digest = String((e as { digest?: string }).digest ?? e);
      return digest.startsWith("NEXT_REDIRECT") ? digest.split(";").slice(2, 4).join(" ") : digest;
    }
  }
  const OldTimetable = async (search: Record<string, string>) => (await import("@/app/[uni]/admin/products/timetable/page")).default({ params: Promise.resolve({ uni: "demo" }), searchParams: Promise.resolve(search) });

  it("redirects for good to Live classes › Timetable with Only my classes, keeping the week or month", async () => {
    expect(await outcome(() => OldTimetable({}))).toBe("/demo/admin/live/timetable?mine=1 308");
    expect(await outcome(() => OldTimetable({ week: "2030-11-04" }))).toBe("/demo/admin/live/timetable?mine=1&week=2030-11-04 308");
    expect(await outcome(() => OldTimetable({ month: "2030-11" }))).toBe("/demo/admin/live/timetable?mine=1&view=month&month=2030-11 308");
  });

  it("redirects to the short path on an institute's own address", async () => {
    site.headers = { [SITE_HEADERS.university]: "00000000-0000-4000-8000-000000000001", [SITE_HEADERS.host]: "learn.sunrise.example", [SITE_HEADERS.purpose]: "both" };
    expect(await outcome(() => OldTimetable({}))).toBe("/admin/live/timetable?mine=1 308");
  });
});


