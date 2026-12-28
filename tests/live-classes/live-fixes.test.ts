/**
 * Live classes, part 6's fixes from the build check: classes moved or added after a batch's last
 * day, where faculty land, the week grid's lanes and chips, a batch's days and times, Needs
 * attention's actions, one primary button on Today, Add an extra class staying in Live classes,
 * the old timetable address, a cancel's way back, and the timetable's CSV download.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { prerenderToNodeStream } from "react-dom/static.node";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { notifications, roleAssignments, universities } from "@/db/schema";
import type { Actor } from "@/server/authz/engine";
import { createMenuFor } from "@/server/authz/create-menu";
import { areaCtx } from "@/server/authz/menu";
import { adminLanding, instituteBatches, instituteTimetable, loadActor, PLATFORM_SITE, systemActorFor } from "@/server/core";
import { addSessionOverride, createBatch } from "@/server/services/batches";
import { spaceHomeTarget } from "@/server/site/context";
import { landingAfterPhoneSignIn, landingAfterSignIn } from "@/modules/identity/auth";
import { landingFor } from "@/modules/zinny-team-panel/services/accounts";
import { NeedsAttention, attentionPowers, endingAccess } from "@/modules/live-classes/components/live-today";
import { ClassActions, TodayPanel, leadClass } from "@/modules/live-classes/components/today-panel";
import { WeekGrid } from "@/modules/live-classes/components/timetable-views";
import { sendWeeklyAlerts } from "@/modules/live-classes/jobs";
import { joinClass, learnerLive } from "@/modules/live-classes/join";
import { batchAttendance, batchRates, classFacts, courseLive, instituteAttendance, liveAttention, todaysClasses, type AttentionItem } from "@/modules/live-classes/overview";
import { attendanceReport } from "@/modules/live-classes/reports";
import { startClass } from "@/modules/live-classes/staff";
import { classRows, classesCsv, dayLayout, linesThatFit, slotsLine, type ClassRow } from "@/modules/live-classes/timetable";
import { buttonClass } from "@/components/ui";
import { person, slots } from "../fixtures";
import { enrol, FRI, ist, liveSetup, MON, THU, TUE, WED } from "./helpers";

const ctx = vi.hoisted(() => ({ actor: null as unknown, university: null as unknown, headers: {} as Record<string, string> }));
vi.mock("next/navigation", async (actual) => ({ ...(await actual<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {}, back() {}, prefetch() {} }) }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(ctx.headers),
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set() {}, delete() {} }),
}));
vi.mock("next/cache", async (actual) => ({ ...(await actual<typeof import("next/cache")>()), revalidatePath: () => undefined }));
// The pages and routes read their person from spaceContext: here, whoever the test says.
vi.mock("@/server/context", async (actual) => ({
  ...(await actual<typeof import("@/server/context")>()),
  spaceContext: async () => {
    if (!ctx.actor) throw new Error("No one is signed in.");
    const actor = ctx.actor as Actor;
    return { actor, university: ctx.university, isAdminUser: true, isLearner: false };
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

async function html(node: ReactNode) {
  const { prelude } = await prerenderToNodeStream(createElement("div", null, node));
  let out = "";
  for await (const chunk of prelude) out += chunk.toString();
  return out.replaceAll("<!-- -->", "");
}

/** What a server action or page did: "rendered", or where it redirected and how ("/x 307"). */
async function outcome(run: () => Promise<unknown>) {
  try {
    await run();
    return "rendered";
  } catch (e) {
    const digest = String((e as { digest?: string }).digest ?? e);
    return digest.startsWith("NEXT_REDIRECT") ? digest.split(";").slice(2, 4).join(" ") : digest;
  }
}

const NEXT_MON = "2030-11-11";
const NEXT_TUE = "2030-11-12";
const NEXT_WED = "2030-11-13";
const NEXT_SUN = "2030-11-17";
const NEXT_WEEK = { from: NEXT_MON, to: NEXT_SUN };

describe("classes moved or added after a batch's last day", () => {
  /** A batch that ends on Friday; Thursday's class moved to next Tuesday, and an extra class next Wednesday. */
  async function shortBatch(name: string) {
    const s = await liveSetup(name, { students: 1 });
    const short = await createBatch(s.hod, {
      courseId: s.course.id,
      name: "One week",
      startDate: MON,
      endDate: FRI,
      seatLimit: 10,
      slots: slots([1, 2, 3, 4, 5], "09:00", "11:00"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
      meetingUrl: "https://meet.google.com/one-week",
    });
    await addSessionOverride(s.hod, short.id, { date: THU, kind: "rescheduled", newDate: NEXT_TUE, startTime: "10:00", endTime: "12:00" });
    await addSessionOverride(s.hod, short.id, { date: NEXT_WED, kind: "extra", startTime: "14:00", endTime: "15:00" });
    return { ...s, short };
  }

  it("still show in the week they fall in, for the admin and for faculty's Only my classes", async () => {
    const s = await shortBatch("Fix After End U");
    const mine = (t: Awaited<ReturnType<typeof instituteTimetable>>) => t.sessions.filter((x) => x.batchId === s.short.id).map((x) => [x.date, x.startTime.slice(0, 5), x.kind]);
    const expected = [
      [NEXT_TUE, "10:00", "rescheduled"],
      [NEXT_WED, "14:00", "extra"],
    ];
    expect(mine(await instituteTimetable(s.admin, NEXT_WEEK))).toEqual(expected);
    // Farah's actor as she signs in now, teaching the new batch too.
    const farah = await loadActor(s.facultyUserId, s.uni.id, { session: null });
    expect(mine(await instituteTimetable(farah, NEXT_WEEK, { mine: true }))).toEqual(expected);
    expect(mine(await instituteTimetable(s.hod, NEXT_WEEK, { batchId: s.short.id }))).toEqual(expected);
    // The week after holds nothing of it.
    expect(mine(await instituteTimetable(s.admin, { from: "2030-11-18", to: "2030-11-24" }))).toEqual([]);
  });

  it("carry their facts into the List and the CSV, and show on Today on their day", async () => {
    const s = await shortBatch("Fix After End Facts U");
    const now = ist(NEXT_WED, "16:00");
    const facts = await classFacts(s.admin, NEXT_MON, NEXT_SUN, now);
    const t = await instituteTimetable(s.admin, NEXT_WEEK, { batchId: s.short.id });
    const rows = classRows(t, facts);
    expect(rows.map((r) => [r.date, r.kind, r.facts?.state, r.facts?.link])).toEqual([
      [NEXT_TUE, "rescheduled", "ended", "batch"],
      [NEXT_WED, "extra", "ended", "batch"],
    ]);
    const csv = classesCsv(rows).split("\r\n");
    expect(csv[1]).toMatch(new RegExp(`^${NEXT_TUE},10:00,12:00,Data Analytics,One week,`));
    expect(csv[2]).toMatch(new RegExp(`^${NEXT_WED},14:00,15:00,Data Analytics,One week,.*Extra`));
    // Today, on the extra class's day, lists it.
    const day = await todaysClasses(s.admin, ist(NEXT_WED, "13:00"));
    expect(day.classes.filter((c) => c.batchId === s.short.id).map((c) => [c.startTime, c.kind])).toEqual([["14:00", "extra"]]);
  });

  /**
   * The one-week batch with two students. Both come on Monday, Tuesday and Wednesday; only Asha
   * comes to the class moved to next Tuesday and the extra class next Wednesday, both after the
   * batch's last day. So Asha attended 5 of 5 (100%) and Bala 3 of 5 (60%, below 75%).
   */
  async function heldAfterEnd(name: string) {
    const s = await shortBatch(name);
    const farah = await loadActor(s.facultyUserId, s.uni.id, { session: null });
    const asha = await s.student("Asha After");
    const bala = await s.student("Bala After");
    const enrolments = { asha: await enrol(asha, s.short.id), bala: await enrol(bala, s.short.id) };
    const hold = async (date: string, start: string, who: Actor[]) => {
      await startClass(farah, { batchId: s.short.id, date, startTime: start }, ist(date, start));
      for (const student of who) await joinClass(student, s.short.id, date, start, ist(date, start, 30));
    };
    for (const d of [MON, TUE, WED]) await hold(d, "09:00", [asha, bala]);
    await hold(NEXT_TUE, "10:00", [asha]);
    await hold(NEXT_WED, "14:00", [asha]);
    return { ...s, farah, asha, bala, enrolments };
  }

  it("count in every attendance total: the student's own, the batch's, the course tab's and the batches list's", async () => {
    const s = await heldAfterEnd("Fix After End Totals U");
    const now = ist(NEXT_WED, "16:00");
    // The student's own tab.
    expect(await learnerLive(s.asha, s.enrolments.asha, now)).toMatchObject({ held: 5, attended: 5, percent: 100 });
    const own = await learnerLive(s.bala, s.enrolments.bala, now);
    expect(own).toMatchObject({ held: 5, attended: 3, percent: 60 });
    // Friday's class was held outside Zinny (nobody started or marked it), so it has no status and doesn't count.
    expect(own.past.map((p) => [p.date, p.status])).toEqual([[NEXT_WED, "absent"], [NEXT_TUE, "absent"], [FRI, null], [WED, "present"], [TUE, "present"], [MON, "present"]]);
    // The batch's attendance for staff: the same five classes and the same percentages.
    const view = await batchAttendance(s.hod, s.short.id, now);
    expect(view.past.filter((c) => c.counts).map((c) => [c.date, c.kind, c.present, c.absent])).toEqual([
      [NEXT_WED, "extra", 1, 1],
      [NEXT_TUE, "rescheduled", 1, 1],
      [WED, "regular", 2, 0],
      [TUE, "regular", 2, 0],
      [MON, "regular", 2, 0],
    ]);
    expect(view.students.map((x) => [x.person.name, x.held, x.percent, x.below])).toEqual([
      ["Bala After", 5, 60, true],
      ["Asha After", 5, 100, false],
    ]);
    expect(view).toMatchObject({ recordedClasses: 5, overall: 80 });
    // The course's Live classes tab and Live classes › Batches.
    const tab = (await courseLive(s.hod, s.course.id, now)).batches.find((b) => b.batch.id === s.short.id);
    expect(tab).toMatchObject({ recordedClasses: 5, overall: 80, below: 1, students: 2 });
    expect((await batchRates(s.hod, now)).rates.get(s.short.id)).toEqual({ overall: 80, below: 1 });
  });

  it("show ahead on the batch's attendance and the course tab until they are held", async () => {
    const s = await heldAfterEnd("Fix After End Ahead U");
    // Saturday after the batch's last day: its two last classes are still to come.
    const now = ist("2030-11-09", "10:00");
    const view = await batchAttendance(s.hod, s.short.id, now);
    expect(view.upcoming.map((c) => [c.date, c.startTime, c.kind])).toEqual([
      [NEXT_TUE, "10:00", "rescheduled"],
      [NEXT_WED, "14:00", "extra"],
    ]);
    const tab = (await courseLive(s.hod, s.course.id, now)).batches.find((b) => b.batch.id === s.short.id);
    expect(tab?.upcoming.map((c) => c.date)).toEqual([NEXT_TUE, NEXT_WED]);
  });

  it("count for Live classes › Attendance, Needs attention and the weekly alert, the week they are held and the week after", async () => {
    const s = await heldAfterEnd("Fix After End Alerts U");
    const bala = { userId: s.bala.userId, batchId: s.short.id, percent: 60, held: 5, attended: 3 };
    // On the extra class's day, and the Monday after (ten days after the batch's own last day).
    for (const now of [ist(NEXT_WED, "16:00"), ist("2030-11-18", "08:00")]) {
      const page = await instituteAttendance(s.hod, now);
      expect(page.below.filter((l) => l.batchId === s.short.id), now.toISOString()).toMatchObject([bala]);
      expect(page.batches.find((b) => b.batchId === s.short.id), now.toISOString()).toMatchObject({ overall: 80, recorded: 5, below: 1, students: 2 });
    }
    // Today's Needs attention on the day of the batch's last class: it is still running.
    const needs = await liveAttention(s.hod, ist(NEXT_WED, "16:00"));
    expect(needs.items.find((i) => i.kind === "below")?.batches.map((b) => b.batchId)).toContain(s.short.id);

    // The weekly alert, first run the Monday after the classes that brought Bala below 75%.
    await sendWeeklyAlerts(systemActorFor(s.uni.id), { now: ist("2030-11-18", "08:00") });
    const low = (await systemDb().select().from(notifications).where(eq(notifications.userId, s.bala.userId))).filter((n) => n.kind === "attendance.low");
    expect(low.map((n) => [n.title, n.body.split(".")[0]])).toEqual([["Your attendance in Data Analytics is 60%", "You've attended 3 of 5 live classes in One week"]]);
    const none = (await systemDb().select().from(notifications).where(eq(notifications.userId, s.asha.userId))).filter((n) => n.kind === "attendance.low");
    expect(none).toEqual([]);
  });

  it("are in the attendance report, for the batch's whole run and for the week they fall in", async () => {
    const s = await heldAfterEnd("Fix After End Report U");
    const now = ist(NEXT_WED, "16:00");
    const cells = (r: Record<string, unknown>) => [r.student, r.classes, r.present, r.late, r.absent, r.attendance, r.belowThreshold, r.firstClass, r.lastClass];
    const whole = await attendanceReport(s.hod, { from: MON, to: NEXT_SUN, batchId: s.short.id }, now);
    expect(whole.rows.map(cells)).toEqual([
      ["Asha After", 5, 5, 0, 0, 100, "No", MON, NEXT_WED],
      ["Bala After", 5, 3, 0, 2, 60, "Yes", MON, NEXT_WED],
    ]);
    // Only the week after the batch's last day: the moved class and the extra class.
    const week = await attendanceReport(s.hod, { from: NEXT_MON, to: NEXT_SUN, batchId: s.short.id }, now);
    expect(week.rows.map(cells)).toEqual([
      ["Asha After", 2, 2, 0, 0, 100, "No", NEXT_TUE, NEXT_WED],
      ["Bala After", 2, 0, 0, 2, 0, "Yes", NEXT_TUE, NEXT_WED],
    ]);
    // The batch's own dates alone: the three classes held in them.
    const first = await attendanceReport(s.hod, { from: MON, to: FRI, batchId: s.short.id }, now);
    expect(first.rows.map((r) => [r.student, r.classes, r.attendance])).toEqual([["Asha After", 3, 100], ["Bala After", 3, 100]]);
  });

  it("an extra class before a batch's first day counts too, everywhere", async () => {
    const s = await liveSetup("Fix Before Start U", { students: 0 });
    const later = await createBatch(s.hod, {
      courseId: s.course.id,
      name: "Starts next week",
      startDate: NEXT_MON,
      endDate: "2030-11-22",
      seatLimit: 10,
      slots: slots([1, 2, 3, 4, 5], "09:00", "11:00"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
      meetingUrl: "https://meet.google.com/next-week",
    });
    // An orientation class the Wednesday before the batch's first day.
    await addSessionOverride(s.hod, later.id, { date: WED, kind: "extra", startTime: "14:00", endTime: "15:00" });
    const farah = await loadActor(s.facultyUserId, s.uni.id, { session: null });
    const asha = await s.student("Asha Before");
    const bala = await s.student("Bala Before");
    const balaEnrolment = (await enrol(asha, later.id), await enrol(bala, later.id));
    await startClass(farah, { batchId: later.id, date: WED, startTime: "14:00" }, ist(WED, "14:00"));
    await joinClass(asha, later.id, WED, "14:00", ist(WED, "14:00", 30));

    const now = ist(THU, "10:00");
    expect(await learnerLive(bala, balaEnrolment, now)).toMatchObject({ held: 1, attended: 0, percent: 0 });
    const view = await batchAttendance(s.hod, later.id, now);
    expect(view).toMatchObject({ recordedClasses: 1, overall: 50 });
    expect(view.students.map((x) => [x.person.name, x.held, x.percent])).toEqual([["Bala Before", 1, 0], ["Asha Before", 1, 100]]);
    expect((await courseLive(s.hod, s.course.id, now)).batches.find((b) => b.batch.id === later.id)).toMatchObject({ recordedClasses: 1, overall: 50 });
    expect((await batchRates(s.hod, now)).rates.get(later.id)).toEqual({ overall: 50, below: 1 });
    expect((await instituteAttendance(s.hod, now)).batches.find((b) => b.batchId === later.id)).toMatchObject({ overall: 50, recorded: 1 });
    const report = await attendanceReport(s.hod, { from: MON, to: FRI, batchId: later.id }, now);
    expect(report.rows.map((r) => [r.student, r.classes, r.attendance, r.firstClass])).toEqual([["Asha Before", 1, 100, WED], ["Bala Before", 1, 0, WED]]);
  });

  it("are in the CSV download itself", async () => {
    const s = await shortBatch("Fix After End Csv U");
    await signedIn(s.admin);
    const { GET } = await import("@/app/[uni]/admin/live/timetable/timetable.csv/route");
    const res = await GET(new Request(`http://localhost/${s.uni.slug}/admin/live/timetable/timetable.csv?week=${NEXT_MON}&batch=${s.short.id}`), { params: Promise.resolve({ uni: s.uni.slug }) });
    expect(res.status).toBe(200);
    const lines = (await res.text()).trim().split("\r\n");
    expect(lines.slice(1).map((l) => l.split(",").slice(0, 3).join(","))).toEqual([`${NEXT_TUE},10:00,12:00`, `${NEXT_WED},14:00,15:00`]);
  });
});

describe("the timetable's CSV download", () => {
  it("gives the admin the classes as CSV, and refuses a student and accounts staff", async () => {
    const s = await liveSetup("Fix Csv Route U", { students: 1 });
    const fees = await (await person("Fees Farhan", "accounts_fees", { universityId: s.uni.id })).actor();
    const { GET } = await import("@/app/[uni]/admin/live/timetable/timetable.csv/route");
    const get = () => GET(new Request(`http://localhost/${s.uni.slug}/admin/live/timetable/timetable.csv?week=${MON}`), { params: Promise.resolve({ uni: s.uni.slug }) });

    await signedIn(s.admin);
    const ok = await get();
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toMatch(/^text\/csv/);
    expect(ok.headers.get("content-disposition")).toContain(`timetable-${MON}-to-2030-11-10.csv`);
    const lines = (await ok.text()).trim().split("\r\n");
    expect(lines[0]).toBe("Date,Start,End,Course,Batch,Teachers,Day,Topic,State,Register,Present %,Link,Recording,Note");
    expect(lines.slice(1).map((l) => l.split(",").slice(0, 5).join(","))).toEqual([MON, TUE, "2030-11-06", THU, FRI].map((d) => `${d},09:00,11:00,Data Analytics,Weekday morning`));

    for (const who of [s.students[0], fees]) {
      await signedIn(who);
      const no = await get();
      expect(no.status, who.name).toBe(403);
      expect(await no.text()).not.toContain("Data Analytics");
    }
  });
});

describe("where faculty land", () => {
  it("adminLanding: Today for people whose Home is their own batches, Home for everyone else", async () => {
    const s = await liveSetup("Fix Landing U", { students: 1 });
    expect(adminLanding(s.faculty)).toBe("/admin/live");
    expect(adminLanding(s.faculty, (p) => `/${s.uni.slug}${p}`)).toBe(`/${s.uni.slug}/admin/live`);
    for (const who of [s.admin, s.hod]) expect(adminLanding(who), who.name).toBe("/admin");
  });

  it("signing in, the institute's address and the Zinny team's Sign in as all land faculty on Today, and an admin on Home", async () => {
    const s = await liveSetup("Fix Landing Sign In U", { students: 1 });
    expect(await landingAfterSignIn(s.facultyUserId, null)).toBe(`/${s.uni.slug}/admin/live`);
    expect(await landingAfterSignIn(s.admin.userId, null)).toBe(`/${s.uni.slug}/admin`);
    // On the institute's own address, the short path.
    const site = { kind: "institute", universityId: s.uni.id, host: "learn.example.test", purpose: "both" } as unknown as Parameters<typeof landingAfterSignIn>[2];
    expect(await landingAfterSignIn(s.facultyUserId, null, site)).toBe("/admin/live");
    expect((await landingAfterPhoneSignIn(s.facultyUserId, s.uni.id, null)).landing).toBe(`/${s.uni.slug}/admin/live`);
    expect((await landingAfterPhoneSignIn(s.admin.userId, s.uni.id, null)).landing).toBe(`/${s.uni.slug}/admin`);
    // A `next` asked for still wins.
    expect(await landingAfterSignIn(s.facultyUserId, `/${s.uni.slug}/admin`)).toBe(`/${s.uni.slug}/admin`);
    expect(spaceHomeTarget(PLATFORM_SITE, s.uni.slug, { isAdminUser: true, isLearner: false, actor: s.faculty })).toBe(`/${s.uni.slug}/admin/live`);
    expect(spaceHomeTarget(PLATFORM_SITE, s.uni.slug, { isAdminUser: true, isLearner: false, actor: s.admin })).toBe(`/${s.uni.slug}/admin`);
    expect(await landingFor(s.facultyUserId, s.uni.id)).toBe(`/${s.uni.slug}/admin/live`);
    expect(await landingFor(s.admin.userId, s.uni.id)).toBe(`/${s.uni.slug}/admin`);
  });

  it("/admin always shows Home, faculty's too, wherever they came from", async () => {
    const s = await liveSetup("Fix Landing Home U", { students: 1 });
    const { default: Dashboard } = await import("@/app/[uni]/admin/page");
    const open = () => Dashboard({ params: Promise.resolve({ uni: s.uni.slug }), searchParams: Promise.resolve({}) });
    await signedIn(await loadActor(s.facultyUserId, s.uni.id, { session: null }));
    expect(await outcome(open)).toBe("rendered");
    // Even arriving from outside the panel (the old Referer rule sent them on to Today).
    ctx.headers = { referer: "https://elsewhere.example/" };
    expect(await outcome(open)).toBe("rendered");
    await signedIn(s.admin);
    expect(await outcome(open)).toBe("rendered");
  });
});

describe("the week grid", () => {
  const at = (startTime: string, endTime: string, name = `${startTime}-${endTime}`) => ({ startTime, endTime, name });
  const lanes = (rows: ReturnType<typeof at>[]) => {
    const { placed, gathered } = dayLayout(rows);
    return {
      placed: placed.map((p) => [p.item.name, p.depth, p.lane, p.lanes, p.shownUntil]),
      gathered: gathered.map((g) => [g.items.map((i) => i.name), g.depth, g.lane, g.lanes, g.startTime, g.endTime]),
    };
  };

  it("gives a class that overlaps nothing the whole column, and lays a later class over an earlier one at full width", () => {
    // A normal Monday: the 10 am class lies over the 9 am one from 10, full width; the evening ones touch but don't overlap.
    expect(lanes([at("09:00", "11:00"), at("10:00", "12:00"), at("17:00", "19:00"), at("19:00", "21:00")])).toEqual({
      placed: [
        ["09:00-11:00", 0, 0, 1, "10:00"],
        ["10:00-12:00", 1, 0, 1, null],
        ["17:00-19:00", 0, 0, 1, null],
        ["19:00-21:00", 0, 0, 1, null],
      ],
      gathered: [],
    });
    expect(lanes([at("09:00", "11:00")]).placed).toEqual([["09:00-11:00", 0, 0, 1, null]]);
    // A chain: each lies over the one before.
    expect(lanes([at("09:00", "10:00"), at("09:45", "11:00"), at("10:30", "12:00")]).placed).toEqual([
      ["09:00-10:00", 0, 0, 1, "09:45"],
      ["09:45-11:00", 1, 0, 1, "10:30"],
      ["10:30-12:00", 2, 0, 1, null],
    ]);
  });

  it("puts classes starting together side by side, at most two, and gathers the rest in one +N", () => {
    // Two evening batches at 7.
    expect(lanes([at("19:00", "21:00", "A"), at("19:00", "21:00", "B")]).placed).toEqual([
      ["A", 0, 0, 2, null],
      ["B", 0, 1, 2, null],
    ]);
    // Saturday of the busy week: a doubt clinic at 9, then two weekend batches at 10, over it.
    expect(lanes([at("09:00", "11:00", "clinic"), at("10:00", "13:00", "weekend A"), at("10:00", "13:00", "weekend B")])).toEqual({
      placed: [
        ["clinic", 0, 0, 1, "10:00"],
        ["weekend A", 1, 0, 2, null],
        ["weekend B", 1, 1, 2, null],
      ],
      gathered: [],
    });
    // Three at 10: one, then "+2".
    expect(lanes([at("10:00", "13:00", "A"), at("10:00", "12:00", "B"), at("10:15", "11:00", "C")])).toEqual({
      placed: [["A", 0, 0, 2, null]],
      gathered: [[["B", "C"], 0, 1, 2, "10:00", "12:00"]],
    });
  });

  it("fits whole lines to a chip's height, never half a line", () => {
    expect(linesThatFit(24)).toBe(1);
    expect(linesThatFit(54)).toBe(2); // an hour
    expect(linesThatFit(110)).toBe(6); // two hours
  });

  const row = (over: Partial<ClassRow>): ClassRow => ({
    key: `b|${over.date ?? MON}|${over.startTime ?? "09:00"}`,
    date: MON,
    startTime: "09:00",
    endTime: "10:00",
    batchId: "b",
    batchName: "Weekday morning",
    courseId: "c",
    courseTitle: "Data Analytics",
    teachers: ["Farah"],
    dayNumber: 4,
    topic: "Joins",
    section: null,
    kind: "regular",
    note: null,
    movedTo: null,
    facts: null,
    ...over,
  });

  it("shows only the lines that fit, says Extra on its own line, and keeps the now line behind the chips", async () => {
    const markup = await html(
      createElement(WeekGrid, {
        from: MON,
        rows: [row({ kind: "extra" }), row({ key: "b2", date: TUE, startTime: "14:00", endTime: "16:00", kind: "extra" })],
        today: MON,
        nowMin: 9 * 60 + 30,
        hrefFor: () => "/x",
      }),
    );
    const grid = markup.slice(markup.indexOf("rounded-t-card"));
    /** A chip's words (after its label and tooltip, which read it all). */
    const chip = (label: string) => {
      const i = grid.indexOf(`aria-label="${label}`);
      const body = grid.indexOf('href="/x">', i) + 'href="/x">'.length;
      return grid.slice(body, grid.indexOf("</a>", body));
    };
    // An hour: the time and the course only; the label still reads it all.
    const hour = chip("9–10 am");
    expect(hour).toContain("Data Analytics");
    expect(hour).not.toContain(">Extra<");
    expect(hour).not.toContain("Weekday morning ·");
    // Two hours: Extra has its own line, after the course, not on the time line.
    const two = chip("2–4 pm");
    const timeLine = two.slice(0, two.indexOf("Data Analytics"));
    expect(timeLine).toContain(">2–4 pm<");
    expect(timeLine).not.toContain("Extra");
    expect(two.slice(two.indexOf("Data Analytics"))).toMatch(/<span class="block truncate font-medium">Extra<\/span>/);
    // The gold now line comes before the classes, so it runs behind them.
    expect(grid.indexOf('data-tone="gold"')).toBeLessThan(grid.indexOf("<ol"));
    // The day header sticks under the top bar.
    expect(markup).toContain("sticky top-(--shell-topbar)");
  });
});

describe("the timetable's rows", () => {
  it("keep their own keys when one batch has two extra classes at the same time", () => {
    const extra = { date: MON, startTime: "09:00:00", endTime: "11:00:00", batchId: "b", batchName: "Clinic", courseId: "c", courseTitle: "Data Analytics", faculty: [], joinUrl: null, kind: "extra" as const, note: null };
    const keys = classRows({ sessions: [extra, extra], off: [] }).map((r) => r.key);
    expect(new Set(keys).size).toBe(2);
  });
});

describe("a batch's days and times", () => {
  it("reads as days and a time range", () => {
    expect(slotsLine(slots([1, 2, 3, 4, 5], "19:00", "21:00"))).toBe("Mon–Fri · 7–9 pm");
    expect(slotsLine(slots([6, 7], "10:00", "13:00"))).toBe("Sat, Sun · 10 am–1 pm");
    expect(slotsLine([...slots([1, 3], "09:00", "11:00"), ...slots([6], "10:00", "13:00")])).toBe("Mon, Wed · 9–11 am; Sat · 10 am–1 pm");
    expect(slotsLine([...slots([1, 2, 3], "09:00:00", "11:00:00"), ...slots([5], "09:00", "11:00")])).toBe("Mon–Wed, Fri · 9–11 am");
    expect(slotsLine([])).toBe("");
  });
});

describe("Needs attention offers only what the person can do", () => {
  const noLink = (batchId: string): AttentionItem => ({ kind: "no_link", count: 2, batches: [{ batchId, label: "Data Analytics, Weekday morning" }], first: { batchId, date: TUE, startTime: "09:00" } });
  const actionOf = (markup: string, title: RegExp) => {
    const i = markup.search(title);
    const rest = markup.slice(i);
    const a = rest.match(/<a [^>]*href="([^"]+)"[^>]*>(?:<[^>]+>)*([^<]+)</);
    return a ? [a[1], a[2]] : null;
  };

  it("Set a link: the batch's for people who change it, the class's own on its register for faculty, else Open the batch", async () => {
    const s = await liveSetup("Fix Attention Link U", { students: 1 });
    const board = await (await person("Board Bharat", "board_owner", { universityId: s.uni.id })).actor();
    const { batches } = await instituteBatches(s.admin);
    const base = `/${s.uni.slug}/admin`;
    const render = async (who: Actor) =>
      actionOf(await html(createElement(NeedsAttention, { uni: s.uni.slug, base, items: [noLink(s.batch.id)], ending: [], threshold: 75, powers: attentionPowers(who, batches) })), /with no link/);
    // Moved with the pages (part 8): the batch's link on its workspace's Settings, the class's own on its class page.
    for (const who of [s.admin, s.hod]) expect(await render(who), who.name).toEqual([`${base}/live/batches/${s.batch.id}?tab=settings#batch-link`, "Set a link"]);
    expect(await render(s.faculty)).toEqual([`${base}/live/classes/${s.batch.id}/${TUE}?start=09:00#class-links`, "Set a link"]);
    expect(await render(board)).toEqual([`${base}/live/batches/${s.batch.id}`, "Open the batch"]);
  });

  it("flags a running or upcoming batch with no teacher, with Assign faculty only for people who change it", async () => {
    const s = await liveSetup("Fix Attention Teacher U", { students: 1 });
    const bare = await createBatch(s.hod, { courseId: s.course.id, name: "Nobody yet", startDate: MON, endDate: "2031-01-31", seatLimit: 10, slots: slots([6], "10:00", "12:00"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });
    // Its teacher was taken off it: nobody teaches it now.
    await systemDb().update(roleAssignments).set({ revokedAt: new Date() }).where(eq(roleAssignments.batchId, bare.id));
    const { batches } = await instituteBatches(s.admin);
    const today = "2026-12-07";
    expect(endingAccess(batches, today).map((e) => [e.batch.batchId, e.endsOn])).toEqual([[bare.id, null]]);
    // Running, and ended: an ended batch needs nobody.
    const running = batches.map((b) => ({ ...b, phase: "running" as const }));
    expect(endingAccess(running, today).map((e) => e.batch.name)).toEqual(["Nobody yet"]);
    expect(endingAccess(batches.map((b) => ({ ...b, phase: "ended" as const })), today)).toEqual([]);

    const base = `/${s.uni.slug}/admin`;
    const ending = endingAccess(batches, today);
    const render = async (who: Actor) => {
      const markup = await html(createElement(NeedsAttention, { uni: s.uni.slug, base, items: [], ending, threshold: 75, powers: attentionPowers(who, batches) }));
      expect(markup).toContain("Nobody yet has no teacher");
      return actionOf(markup, /has no teacher/);
    };
    expect(await render(s.hod)).toEqual([`${base}/live/batches/${bare.id}?tab=settings#teachers`, "Assign faculty"]);
    expect(await render(s.faculty)).toEqual([`${base}/live/batches/${bare.id}`, "Open the batch"]);
  });
});

describe("Today's classes", () => {
  it("has at most one primary button, times written one way, and no empty action bar", async () => {
    const s = await liveSetup("Fix Today Primary U", { students: 1 });
    // Three batches whose classes all ended by noon, none taken.
    for (const name of ["Early", "Mid"])
      await createBatch(s.hod, { courseId: s.course.id, name, startDate: MON, endDate: "2031-01-31", seatLimit: 10, slots: slots([1], name === "Early" ? "07:00" : "08:00", name === "Early" ? "08:00" : "08:45"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });
    const now = ist(MON, "12:00");
    const farah = await loadActor(s.facultyUserId, s.uni.id, { session: null });
    const day = await todaysClasses(farah, now);
    expect(day.classes.map((c) => [c.batchName, c.state])).toEqual([
      ["Early", "ended"],
      ["Mid", "ended"],
      ["Weekday morning", "ended"],
    ]);
    const noop = async () => null;
    const props = { uni: s.uni.slug, actor: farah, classes: day.classes, today: MON, tz: "Asia/Kolkata", cancelAction: noop, moveAction: noop, bare: true };
    const primary = (markup: string) => markup.split(`class="${buttonClass("primary", "sm")}"`).length - 1;
    // On its own, each row leads; with the page's lead, only the first ended class.
    expect(primary(await html(createElement(TodayPanel, props)))).toBe(3);
    const lead = leadClass(day.classes);
    expect(lead).toBe(day.classes[0].key);
    const markup = await html(createElement(TodayPanel, { ...props, lead }));
    expect(primary(markup)).toBe(1);
    expect(markup.split(`class="${buttonClass("secondary", "sm")}"`).length - 1).toBe(2);
    // Times as everywhere else: "7–8 am", never "7 am to 8 am".
    expect(markup).toContain("7–8 am");
    expect(markup).not.toMatch(/ am to /);

    // The Board can do nothing to a class: no empty bordered bar.
    const board = await (await person("Board Bharat", "board_owner", { universityId: s.uni.id })).actor();
    const seen = await todaysClasses(board, now);
    const bar = await html(createElement(ClassActions, { uni: s.uni.slug, actor: board, s: seen.classes[0], day: seen.classes, today: MON, tz: "Asia/Kolkata", cancelAction: noop, moveAction: noop }));
    expect(bar).toBe("<div></div>");
  });
});

describe("Add an extra class stays in Live classes", () => {
  it("is in Create as Live classes' own sheet", async () => {
    const s = await liveSetup("Fix Extra Create U", { students: 1 });
    expect(createMenuFor(areaCtx(s.admin, s.uni.id)).find((i) => i.key === "extra")).toMatchObject({ label: "Add an extra class", href: "/live?sheet=extra-class", area: "Live classes" });
  });

  it("Today and the Timetable open it on their own page", async () => {
    const s = await liveSetup("Fix Extra Pages U", { students: 1 });
    await signedIn(s.hod);
    const { default: Today } = await import("@/app/[uni]/admin/live/page");
    const today = await html(await Today({ params: Promise.resolve({ uni: s.uni.slug }), searchParams: Promise.resolve({}) }));
    expect(today).toContain(`href="/${s.uni.slug}/admin/live?sheet=extra-class"`);
    expect(today).not.toContain("quick=extra");
    const { default: Timetable } = await import("@/app/[uni]/admin/live/timetable/page");
    const week = await html(await Timetable({ params: Promise.resolve({ uni: s.uni.slug }), searchParams: Promise.resolve({ week: MON }) }));
    expect(week).toContain(`href="/${s.uni.slug}/admin/live/timetable?week=${MON}&amp;sheet=extra-class"`);
    expect(week).not.toContain("quick=extra");
  });
});

describe("the timetable's Month and Week", () => {
  it("Month goes back to the week it was opened from", async () => {
    const s = await liveSetup("Fix Month Week U", { students: 1 });
    await signedIn(s.admin);
    const { default: Timetable } = await import("@/app/[uni]/admin/live/timetable/page");
    const page = (sp: Record<string, string>) => Timetable({ params: Promise.resolve({ uni: s.uni.slug }), searchParams: Promise.resolve(sp) }).then(html);
    const base = `/${s.uni.slug}/admin/live/timetable`;
    const week = await page({ week: THU });
    expect(week).toContain(`href="${base}?week=${MON}&amp;view=month&amp;month=2030-11"`);
    const month = await page({ week: MON, view: "month", month: "2030-11" });
    expect(month).toContain(`href="${base}?week=${MON}"`);
    // A month of its own (paged to) goes to its first week.
    const later = await page({ view: "month", month: "2031-01" });
    expect(later).toContain(`href="${base}?week=2030-12-30"`);
  });
});

describe("the old timetable address", () => {
  it("turns Only my classes on for someone who teaches, and not for an admin who doesn't", async () => {
    const s = await liveSetup("Fix Old Timetable U", { students: 1 });
    const { default: Old } = await import("@/app/[uni]/admin/products/timetable/page");
    const go = () => Old({ params: Promise.resolve({ uni: s.uni.slug }), searchParams: Promise.resolve({ week: MON }) });
    await signedIn(s.faculty);
    expect(await outcome(go)).toBe(`/${s.uni.slug}/admin/live/timetable?mine=1&week=${MON} 308`);
    await signedIn(s.admin);
    expect(await outcome(go)).toBe(`/${s.uni.slug}/admin/live/timetable?week=${MON} 308`);
  });
});

describe("a cancel's way back", () => {
  it("returns to Live classes › Today for from=live, and to Home for anything else", async () => {
    const s = await liveSetup("Fix Class Done U", { students: 1 });
    await signedIn(s.hod);
    const { cancelClassAction } = await import("@/app/[uni]/admin/daily-actions");
    const cancel = (date: string, from: string | null) => {
      const data = new FormData();
      for (const [k, v] of Object.entries({ uni: s.uni.slug, batchId: s.batch.id, date, start: "09:00", label: "Data Analytics, Weekday morning" })) data.set(k, v);
      if (from) data.set("from", from);
      return outcome(() => cancelClassAction(null, data));
    };
    expect(await cancel(TUE, "live")).toMatch(new RegExp(`^/${s.uni.slug}/admin/live\\?classDone=`));
    expect(await cancel(THU, "https://evil.example/")).toMatch(new RegExp(`^/${s.uni.slug}/admin\\?classDone=`));
    expect(await cancel(FRI, null)).toMatch(new RegExp(`^/${s.uni.slug}/admin\\?classDone=`));
  });
});
