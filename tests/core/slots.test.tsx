import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ReactNode } from "react";
import { prerenderToNodeStream } from "react-dom/static.node";
import { closeDb } from "@/db/client";
import type { Entitlements, StudentTabProps, ZinnyModule } from "@/contracts/module";
import type { StudentRecord } from "@/contracts/core";
import { SlotList, SlotOutlet } from "@/components/slots";
import { loadActor } from "@/server/actor";
import type { Actor } from "@/server/authz/engine";
import { universityLite, withTenant } from "@/server/core";
import { generatedModules } from "@/generated/registry";
import { MODULE_IDS, SLOT_NAMES } from "@/contracts/module";
import {
  adminBanners,
  adminCourseSummary,
  adminSearches,
  adminStudentTabs,
  admissionsQueues,
  bannerShowsIn,
  entitlementsProvider,
  eventHandlers,
  jobs,
  mailTransport,
  modules,
  paymentGateway,
  platformAttention,
  platformPanels,
  platformSlots,
  reports,
  seeds,
  setTestModules,
  slot,
  slotsInReach,
  smsTransport,
  visibleSlots,
} from "@/server/registry";
import { gateway } from "@/server/payments/gateway";
import { runJobs } from "@/server/jobs-runner";
import { setupCourse, slotHref } from "../fixtures";
import { team } from "../zinny-team-panel/helpers";

async function html(node: ReactNode) {
  const { prelude } = await prerenderToNodeStream(<>{node}</>);
  let out = "";
  for await (const chunk of prelude) out += chunk.toString();
  return out.replaceAll("<!-- -->", "");
}

/**
 * A module that exists only in this test: it fills every slot, registers a report, a job,
 * a seed and every transport, so we can prove core renders and uses all of them.
 */
const jobRuns: string[] = [];
const fake: ZinnyModule = {
  id: "assessments",
  adminCourseTabs: [
    { key: "zz-late", label: "Late tab", order: 900, action: "course.view", component: () => <p>late tab body</p> },
    { key: "zz-tests", label: "Fake tests", order: 400, action: "assess.manage", component: ({ course }) => <p>tests for {course.title}</p> },
    {
      key: "zz-broken",
      label: "Broken",
      order: 450,
      action: "course.view",
      component: () => {
        throw new Error("kaboom");
      },
    },
  ],
  adminBatchSections: [{ key: "zz-attendance", order: 200, action: "attendance.view", component: async ({ batch }) => <p>attendance for {batch.name}</p> }],
  learnerCourseTabs: [{ key: "zz-lessons", label: "Lessons", order: 100, action: "self.learn", component: ({ course }) => <p>lessons of {course.title}</p> }],
  learnerHubSections: [{ key: "zz-results", order: 400, action: "self.take_test", component: ({ enrolments }) => <p>{enrolments.length} results</p> }],
  learnerHomeCards: [
    { key: "zz-xp", order: 600, action: "self.view_xp", component: () => <p>xp card</p> },
    { key: "zz-continue", order: 100, action: "self.learn", component: ({ today }) => <p>continue {today}</p> },
    { key: "zz-empty", order: 300, action: "self.learn", component: () => null },
  ],
  dashboardCards: [{ key: "zz-grade", order: 400, action: "assess.grade", component: ({ university }) => <p>to grade at {university.name}</p> }],
  reports: [
    {
      id: "assessments.fake",
      label: "Fake scores",
      description: "Test report",
      action: "assess.view_results",
      filters: ["dateRange"],
      run: async () => ({ columns: [{ key: "n", label: "N", type: "number" }], rows: [{ n: 1 }] }),
    },
  ],
  jobs: [{ id: "assessments.fake-job", every: "hour", run: async (actor) => void jobRuns.push(actor.universityId!) }],
  seed: async () => {},
  eventHandlers: [{ id: "assessments.fake-handler", on: ["test.submitted"], handle: async () => {} }],
  mailTransport: { name: "fake-mail", send: async () => ({}) },
  smsTransport: { name: "fake-sms", send: async () => ({}) },
  paymentGateway: { name: "fake-gw", createOrder: async () => ({ gatewayOrderId: "x", checkout: {} }), verifyPayment: () => true, verifyWebhook: () => true, refund: async () => ({ gatewayRefundId: "r", status: "processed" }) },
};

let ctx: Awaited<ReturnType<typeof setupCourse>>;
let faculty: Actor;
let student: Actor;
let enrolmentId: string;

beforeAll(async () => {
  ctx = await setupCourse({ name: "Slots University" });
  faculty = await loadActor(ctx.facultyUserId, ctx.uni.id);
  student = await ctx.student("Slot Student");
  const { holdSeat } = await import("@/server/services/enrolment");
  enrolmentId = ((await holdSeat(student, { batchId: ctx.batch.id })) as { enrolmentId: string }).enrolmentId;
});
afterEach(() => setTestModules([]));
afterAll(closeDb);

const courseLite = () => ({
  id: ctx.course.id,
  title: ctx.course.title,
  departmentId: ctx.dept.id,
  programId: null,
  status: "published" as const,
  certificateEnabled: true,
  pricePaise: 0,
});
const courseTarget = () => ({ universityId: ctx.uni.id, departmentIds: [ctx.dept.id], batchIds: [ctx.batch.id] });

describe("contracts section 3: slots", () => {
  it("the generated registry holds the twelve modules, each under its own id", () => {
    expect(Object.keys(generatedModules).sort()).toEqual([...MODULE_IDS].sort());
    for (const [folder, m] of Object.entries(generatedModules)) expect(m.id).toBe(folder);
  });

  it("with no modules registered, every list is empty and core falls back to its own transports", () => {
    setTestModules([], { only: true });
    for (const name of SLOT_NAMES) expect(slot(name)).toEqual([]);
    expect(reports()).toEqual([]);
    expect(jobs()).toEqual([]);
    expect(eventHandlers()).toEqual([]);
    expect(seeds()).toEqual([]);
    expect(mailTransport()).toBeNull();
    expect(smsTransport()).toBeNull();
    expect(paymentGateway()).toBeNull();
    expect(gateway().name).toBe("mock");
  });

  it("every slot area renders nothing when nothing is registered", async () => {
    setTestModules([], { only: true });
    const university = await withTenant(ctx.admin, (tx) => universityLite(tx));
    const out = await html(
      <>
        <SlotList slot="dashboardCards" entries={slotsInReach("dashboardCards", ctx.admin, ctx.uni.id)} props={{ uni: "x", href: slotHref("x"), actor: ctx.admin, university, today: "2030-01-01" }} />
        <SlotList slot="learnerHomeCards" entries={visibleSlots("learnerHomeCards", student, { universityId: ctx.uni.id, ownerUserId: student.userId })} props={{ uni: "x", href: slotHref("x"), actor: student, university, today: "2030-01-01" }} />
      </>,
    );
    expect(out).toBe("");
  });

  it("a test-only module's entries are merged, sorted by order and filtered by permission", async () => {
    setTestModules([fake], { only: true });
    expect(modules().map((m) => m.id)).toEqual(["assessments"]);
    expect(slot("adminCourseTabs").map((t) => t.key)).toEqual(["zz-tests", "zz-broken", "zz-late"]);
    // Faculty of the batch hold assess.manage there; a student doesn't hold course.view at all.
    expect(visibleSlots("adminCourseTabs", faculty, courseTarget()).map((t) => t.key)).toEqual(["zz-tests", "zz-broken", "zz-late"]);
    // Faculty of another batch see neither the course tabs nor the batch section.
    expect(visibleSlots("adminCourseTabs", faculty, { universityId: ctx.uni.id, departmentIds: [ctx.dept.id], batchIds: ["other-batch"] })).toEqual([]);
    expect(visibleSlots("adminCourseTabs", ctx.admin, { universityId: ctx.uni.id, departmentIds: ["other"], batchIds: [] }).map((t) => t.key)).toEqual([
      "zz-tests",
      "zz-broken",
      "zz-late",
    ]);
    expect(visibleSlots("adminCourseTabs", student, courseTarget())).toEqual([]);
    // The Board has no assess.grade, so the dashboard card is hidden for them.
    expect(slotsInReach("dashboardCards", faculty, ctx.uni.id).map((c) => c.key)).toEqual(["zz-grade"]);
    expect(slotsInReach("dashboardCards", student, ctx.uni.id)).toEqual([]);
    expect(reports().map((r) => r.id)).toEqual(["assessments.fake"]);
    expect(eventHandlers().map((h) => h.id)).toEqual(["assessments.fake-handler"]);
    expect(seeds().map((s) => s.id)).toEqual(["assessments"]);
    expect(mailTransport()?.name).toBe("fake-mail");
    expect(smsTransport()?.name).toBe("fake-sms");
    expect(gateway().name).toBe("fake-gw");
  });

  it("renders admin course tabs, batch sections, learner tabs, hub sections, home cards and dashboard cards", async () => {
    setTestModules([fake], { only: true });
    const university = await withTenant(ctx.admin, (tx) => universityLite(tx));
    const base = { uni: ctx.uni.slug, href: slotHref(ctx.uni.slug), university };
    const own = { universityId: ctx.uni.id, ownerUserId: student.userId };
    const batch = {
      id: ctx.batch.id,
      courseId: ctx.course.id,
      departmentId: ctx.dept.id,
      name: "Weekday morning",
      startDate: "2030-11-04",
      endDate: "2031-01-31",
      seatLimit: 20,
      status: "open" as const,
      meetingUrl: null,
      target: courseTarget(),
    };
    const tab = visibleSlots("adminCourseTabs", faculty, courseTarget()).find((t) => t.key === "zz-tests")!;
    const studentTab = visibleSlots("learnerCourseTabs", student, { ...courseTarget(), ownerUserId: student.userId })[0];
    const out = await html(
      <>
        <SlotOutlet slot="adminCourseTabs" entry={tab} props={{ ...base, actor: faculty, course: courseLite(), target: courseTarget(), searchParams: {} }} />
        <SlotList slot="adminBatchSections" entries={visibleSlots("adminBatchSections", faculty, courseTarget())} props={{ ...base, actor: faculty, batch, course: courseLite(), target: courseTarget() }} />
        <SlotOutlet
          slot="learnerCourseTabs"
          entry={studentTab}
          props={{
            ...base,
            actor: student,
            enrolment: { enrolmentId, courseId: ctx.course.id, batchId: ctx.batch.id, status: "active" },
            course: courseLite(),
            batch,
            target: { ...courseTarget(), ownerUserId: student.userId },
            searchParams: {},
          }}
        />
        <SlotList
          slot="learnerHubSections"
          entries={visibleSlots("learnerHubSections", student, own)}
          props={{ ...base, actor: student, enrolments: [{ enrolmentId, courseId: ctx.course.id, batchId: ctx.batch.id, status: "active" }] }}
        />
        <SlotList slot="learnerHomeCards" entries={visibleSlots("learnerHomeCards", student, own)} props={{ ...base, actor: student, today: "2030-11-04" }} />
        <SlotList slot="dashboardCards" entries={slotsInReach("dashboardCards", faculty, ctx.uni.id)} props={{ ...base, actor: faculty, today: "2030-11-04" }} />
      </>,
    );
    expect(out).toContain("tests for Data Analytics");
    expect(out).toContain("attendance for Weekday morning");
    expect(out).toContain("lessons of Data Analytics");
    expect(out).toContain("1 results");
    expect(out).toContain("to grade at Slots University");
    // Home cards in order; the card that renders nothing leaves no wrapper behind.
    expect(out.indexOf("continue 2030-11-04")).toBeLessThan(out.indexOf("xp card"));
    expect(out).not.toContain('data-slot-key="zz-empty"');
  });

  it("a failing module shows a short notice instead of breaking the page", async () => {
    setTestModules([fake], { only: true });
    const university = await withTenant(ctx.admin, (tx) => universityLite(tx));
    const broken = slot("adminCourseTabs").find((t) => t.key === "zz-broken")!;
    const errors: unknown[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => void errors.push(a);
    try {
      const out = await html(
        <SlotOutlet
          slot="adminCourseTabs"
          entry={broken}
          props={{ uni: "x", href: slotHref("x"), actor: ctx.admin, university, course: courseLite(), target: courseTarget(), searchParams: {} }}
        />,
      );
      expect(out).toContain("couldn&#x27;t load");
      expect(out).toContain("kaboom");
    } finally {
      console.error = orig;
    }
    expect(errors.length).toBeGreaterThan(0);
  });
});

describe("contracts section 5: jobs", () => {
  it("runs each job once per university as its system actor", async () => {
    setTestModules([fake], { only: true });
    jobRuns.length = 0;
    const report = await runJobs("hour", { universityId: ctx.uni.id });
    expect(report.map((r) => [r.jobId, r.ok])).toEqual([["assessments.fake-job", true]]);
    expect(jobRuns).toEqual([ctx.uni.id]);
    const daily = await runJobs("day", { universityId: ctx.uni.id });
    expect(daily.map((r) => [r.jobId, r.ok])).toEqual([["core.daily-housekeeping", true]]);
  });

  it("one failing job doesn't stop the others", async () => {
    const order: string[] = [];
    setTestModules([
      {
        id: "gamification",
        jobs: [
          {
            id: "gamification.a",
            every: "minute",
            run: async () => {
              order.push("a");
              throw new Error("a broke");
            },
          },
          { id: "gamification.b", every: "minute", run: async () => void order.push("b") },
        ],
      },
    ], { only: true });
    const errors = console.error;
    console.error = () => {};
    try {
      const report = await runJobs("minute", { universityId: ctx.uni.id });
      expect(report.map((r) => [r.jobId, r.ok])).toEqual([
        ["gamification.a", false],
        ["gamification.b", true],
      ]);
    } finally {
      console.error = errors;
    }
    expect(order).toEqual(["a", "b"]);
  });
});

/* ───────────── Admin redesign, part 2: the six new slots and the two module fields ───────────── */

/**
 * A module that exists only in this test and fills every slot the admin redesign added, with
 * entries out of order and behind different actions, so the readers' order and filtering show.
 * Typed as ZinnyModule, it also proves the contract's shapes compile.
 */
const redesign: ZinnyModule = {
  id: "live-classes",
  adminBanners: [
    { key: "zz-settings", order: 300, action: "settings.manage", where: "settings", component: ({ area }) => <p>settings banner in {area}</p> },
    { key: "zz-everywhere", order: 100, action: "course.view", where: "everywhere", component: ({ path }) => <p>everywhere banner at {path}</p> },
    { key: "zz-home", order: 200, action: "course.view", where: "home", component: ({ today, university }) => <p>home banner for {university.name} on {today}</p> },
    { key: "zz-money", order: 150, action: "finance.view", where: ["finance", "marketplace"], component: () => <p>money banner</p> },
    { key: "zz-silent", order: 50, action: "course.view", where: "everywhere", component: () => null },
  ],
  admissionsQueues: [
    { key: "zz-join", label: "Asked to join", order: 200, action: "user.admit", count: async () => 2, component: ({ searchParams }) => <p>join queue {String(searchParams.queue)}</p> },
    { key: "zz-paid", label: "Paid, no seat yet", order: 100, action: "user.admit", count: async ({ university }) => university.name.length, component: () => <p>paid queue</p> },
    { key: "zz-refunds", label: "Refunds", order: 300, action: "finance.refund", count: async () => 0, component: () => <p>refund queue</p> },
  ],
  adminStudentTabs: [
    { key: "zz-results", label: "Results", order: 300, action: "assess.view_results", component: ({ student }) => <p>results of {student.displayName}</p> },
    { key: "zz-attendance", label: "Attendance", order: 200, action: "attendance.view", component: ({ student, searchParams }) => <p>attendance of {student.studentNo} on tab {String(searchParams.tab)}</p> },
    { key: "zz-fees", label: "Fees", order: 500, action: "finance.view", component: () => <p>fees tab</p> },
  ],
  adminCourseSummary: [
    { key: "zz-money", order: 400, action: "finance.view", lines: async () => [{ key: "fees", label: "Fees collected", value: "₹3,798" }] },
    {
      key: "zz-live",
      order: 100,
      action: "live.manage",
      lines: async ({ course, href }) => [{ key: "classes", label: `Live classes of ${course.title} this week`, value: "6", hint: "2 have no link", href: href("/admin/live"), link: "Open Live classes" }],
    },
  ],
  platformPanels: [
    { key: "zz-money", label: "Money", order: 500, place: "institute", action: "platform.finance", component: ({ university }) => <p>money of {university?.name}</p> },
    { key: "zz-classes", label: "Classes", order: 300, place: "institute", action: "platform.inspect", component: ({ university, inspect }) => <p>classes of {university?.name} as {inspect?.name}</p> },
    { key: "zz-messages", label: "Messages", order: 400, place: "monitor", action: "platform.monitor", component: () => <p>messages</p> },
    { key: "zz-live", label: "Live now", order: 100, place: "monitor", action: "platform.inspect", component: ({ staff }) => <p>live now for {staff.name}</p> },
    { key: "zz-usage", label: "Usage", order: 100, place: "analytics", action: "platform.view_analytics", component: () => <p>usage</p> },
  ],
  platformAttention: [
    {
      key: "zz-sellers",
      order: 100,
      action: "platform.marketplace",
      rows: async () => [{ key: "sellers", text: "3 seller applications", count: 3, tone: "attention", href: "/platform/marketplace/sellers?state=applied", link: "Review sellers" }],
    },
    {
      key: "zz-licences",
      order: 300,
      action: "platform.licences",
      rows: async ({ universityId }) => [
        { key: "ending", text: universityId ? "Its licence ends in 20 days" : "2 licences end within 30 days", count: universityId ? 1 : 2, tone: "warn", href: "/platform/licences", link: "Renew licence" },
      ],
    },
    { key: "zz-jobs", order: 50, action: "platform.monitor", rows: async () => [] },
  ],
  dashboardCards: [
    {
      key: "zz-area",
      order: 100,
      action: "course.view",
      area: "courses",
      component: () => <p>area card</p>,
      needsYou: async ({ href }) => [{ key: "drafts", text: "2 courses to publish", href: href("/admin/products/courses"), link: "Publish courses", area: "courses" }],
    },
  ],
  adminSearch: async (actor, q) => [{ group: "Listings", id: "l1", title: `Listing for ${q}`, detail: actor.name, path: "/admin/marketplace/listings/l1", tag: "Paused" }],
};

const ENTITLEMENTS: Entitlements = {
  modules: { assessments: { on: false, by: "zinny", reason: "Paused while the institute moves its tests" }, "live-classes": { on: true, by: "plan" } },
  caps: { students: 100, staff: 10 },
  enforcement: "warn",
  graceEndsOn: null,
};

describe("contracts section 3: the slots added in the admin redesign, part 2", () => {
  let superAdmin: Actor;
  let accountManager: Actor;
  let supportAgent: Actor;
  let contentQa: Actor;

  beforeAll(async () => {
    [superAdmin, accountManager, supportAgent, contentQa] = await Promise.all([
      team("Slots Super", "super_admin"),
      team("Slots Manager", "account_manager"),
      team("Slots Support", "support_agent"),
      team("Slots QA", "content_qa"),
    ]);
  });

  const studentTarget = () => ({ universityId: ctx.uni.id, departmentIds: [ctx.dept.id], batchIds: [ctx.batch.id] });
  const record = (): StudentRecord => ({
    id: "00000000-0000-0000-0000-000000000001",
    universityId: ctx.uni.id,
    userId: student.userId,
    studentNo: "SU/26/0001",
    displayName: "Slot Student",
    contactEmail: null,
    contactPhone: null,
    source: "staff",
    sourceRef: null,
    status: "active",
    guardianName: null,
    guardianPhone: null,
    school: null,
    city: null,
    extra: {},
    websiteSignIn: false,
    welcomedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  it("are listed with the other slots, and empty with no modules", () => {
    for (const name of ["adminBanners", "admissionsQueues", "adminStudentTabs", "adminCourseSummary", "platformPanels", "platformAttention"] as const) {
      expect(SLOT_NAMES).toContain(name);
    }
    setTestModules([], { only: true });
    expect(adminBanners(ctx.admin, ctx.uni.id, "home")).toEqual([]);
    expect(admissionsQueues(ctx.admin, ctx.uni.id)).toEqual([]);
    expect(adminStudentTabs(ctx.admin, studentTarget())).toEqual([]);
    expect(adminCourseSummary(ctx.admin, courseTarget())).toEqual([]);
    expect(platformPanels(superAdmin, "institute")).toEqual([]);
    expect(platformAttention(superAdmin)).toEqual([]);
    expect(adminSearches()).toEqual([]);
    expect(entitlementsProvider()).toBeNull();
  });

  it("place banners by area: everywhere, Home, Settings, or the areas listed", () => {
    expect(bannerShowsIn("everywhere", "live")).toBe(true);
    expect(bannerShowsIn("home", "home")).toBe(true);
    expect(bannerShowsIn("home", "settings")).toBe(false);
    expect(bannerShowsIn("settings", "settings")).toBe(true);
    expect(bannerShowsIn(["finance", "marketplace"], "marketplace")).toBe(true);
    expect(bannerShowsIn(["finance", "marketplace"], "home")).toBe(false);
    expect(bannerShowsIn([], "home")).toBe(false);
  });

  it("read the banners for a page in order, only those placed in its area and only for whoever holds their action anywhere", () => {
    setTestModules([redesign], { only: true });
    const keys = (actor: Actor, area: Parameters<typeof adminBanners>[2]) => adminBanners(actor, ctx.uni.id, area).map((b) => b.key);
    expect(keys(ctx.admin, "home")).toEqual(["zz-silent", "zz-everywhere", "zz-home"]);
    expect(keys(ctx.admin, "settings")).toEqual(["zz-silent", "zz-everywhere", "zz-settings"]);
    expect(keys(ctx.admin, "marketplace")).toEqual(["zz-silent", "zz-everywhere", "zz-money"]);
    expect(keys(ctx.admin, "live")).toEqual(["zz-silent", "zz-everywhere"]);
    // Faculty see courses only in their batches, which is enough for a banner; they can't change settings or see money.
    expect(keys(faculty, "settings")).toEqual(["zz-silent", "zz-everywhere"]);
    expect(keys(faculty, "finance")).toEqual(["zz-silent", "zz-everywhere"]);
    expect(keys(student, "home")).toEqual([]);
    // Another institute's admin sees none of this institute's banners.
    expect(adminBanners(ctx.admin, "11111111-1111-1111-1111-111111111111", "home")).toEqual([]);
  });

  it("read the admissions queues in order, at whatever reach the viewer admits students, and count them", async () => {
    setTestModules([redesign], { only: true });
    expect(admissionsQueues(ctx.admin, ctx.uni.id).map((q) => q.key)).toEqual(["zz-paid", "zz-join", "zz-refunds"]);
    // A HOD admits students to their own department, but gives no refunds.
    expect(admissionsQueues(ctx.hod, ctx.uni.id).map((q) => q.key)).toEqual(["zz-paid", "zz-join"]);
    expect(admissionsQueues(faculty, ctx.uni.id)).toEqual([]);
    expect(admissionsQueues(student, ctx.uni.id)).toEqual([]);
    const university = await withTenant(ctx.admin, (tx) => universityLite(tx));
    const counts = await Promise.all(admissionsQueues(ctx.admin, ctx.uni.id).map((q) => q.count({ uni: ctx.uni.slug, href: slotHref(ctx.uni.slug), actor: ctx.admin, university })));
    expect(counts).toEqual(["Slots University".length, 2, 0]);
  });

  it("read the student page's tabs and the course Overview's lines against the record's own target", async () => {
    setTestModules([redesign], { only: true });
    expect(adminStudentTabs(ctx.admin, studentTarget()).map((t) => t.key)).toEqual(["zz-attendance", "zz-results", "zz-fees"]);
    // Faculty of the student's batch see attendance and results there, never fees.
    expect(adminStudentTabs(faculty, studentTarget()).map((t) => t.key)).toEqual(["zz-attendance", "zz-results"]);
    expect(adminStudentTabs(faculty, { universityId: ctx.uni.id, departmentIds: [ctx.dept.id], batchIds: ["other-batch"] })).toEqual([]);
    expect(adminStudentTabs(student, studentTarget())).toEqual([]);

    expect(adminCourseSummary(ctx.admin, courseTarget()).map((s) => s.key)).toEqual(["zz-live", "zz-money"]);
    expect(adminCourseSummary(faculty, courseTarget()).map((s) => s.key)).toEqual(["zz-live"]);
    expect(adminCourseSummary(student, courseTarget())).toEqual([]);
    const university = await withTenant(ctx.admin, (tx) => universityLite(tx));
    const props = { uni: ctx.uni.slug, href: slotHref(ctx.uni.slug), actor: faculty, university, course: courseLite(), target: courseTarget() };
    const lines = (await Promise.all(adminCourseSummary(faculty, courseTarget()).map((s) => s.lines(props)))).flat();
    expect(lines).toEqual([
      { key: "classes", label: "Live classes of Data Analytics this week", value: "6", hint: "2 have no link", href: `/${ctx.uni.slug}/admin/live`, link: "Open Live classes" },
    ]);
  });

  it("read the Zinny team's panels by place and their attention sources, by platform action, in order", async () => {
    setTestModules([redesign], { only: true });
    const panels = (staff: Actor, place: Parameters<typeof platformPanels>[1]) => platformPanels(staff, place).map((p) => p.key);
    expect(panels(superAdmin, "institute")).toEqual(["zz-classes", "zz-money"]);
    expect(panels(superAdmin, "monitor")).toEqual(["zz-live", "zz-messages"]);
    expect(panels(superAdmin, "analytics")).toEqual(["zz-usage"]);
    // Looking inside, but not Zinny's money or the monitors (7.2).
    expect(panels(accountManager, "institute")).toEqual(["zz-classes"]);
    expect(panels(supportAgent, "monitor")).toEqual(["zz-live"]);
    expect(panels(contentQa, "institute")).toEqual([]);
    expect(panels(contentQa, "analytics")).toEqual([]);
    // Platform actions never pass for people inside an institute, its admin included.
    expect(panels(ctx.admin, "institute")).toEqual([]);
    expect(platformSlots("platformPanels", ctx.admin)).toEqual([]);

    expect(platformAttention(superAdmin).map((a) => a.key)).toEqual(["zz-jobs", "zz-sellers", "zz-licences"]);
    expect(platformAttention(accountManager).map((a) => a.key)).toEqual(["zz-licences"]);
    expect(platformAttention(supportAgent)).toEqual([]);
    expect(platformAttention(ctx.admin)).toEqual([]);
    const all = (await Promise.all(platformAttention(superAdmin).map((a) => a.rows({ actor: superAdmin })))).flat();
    expect(all.map((r) => [r.key, r.count, r.tone])).toEqual([
      ["sellers", 3, "attention"],
      ["ending", 2, "warn"],
    ]);
    const one = await platformAttention(accountManager)[0].rows({ actor: accountManager, universityId: ctx.uni.id });
    expect(one).toEqual([{ key: "ending", text: "Its licence ends in 20 days", count: 1, tone: "warn", href: "/platform/licences", link: "Renew licence" }]);
  });

  it("render banners, queues, a student tab and the team's panels, leaving nothing for an entry that shows nothing", async () => {
    setTestModules([redesign], { only: true });
    const university = await withTenant(ctx.admin, (tx) => universityLite(tx));
    const base = { uni: ctx.uni.slug, href: slotHref(ctx.uni.slug), university };
    const tab = adminStudentTabs(faculty, studentTarget())[0];
    const tabProps: StudentTabProps = { ...base, actor: faculty, student: record(), target: studentTarget(), searchParams: { tab: "zz-attendance" } };
    const out = await html(
      <>
        <SlotList slot="adminBanners" entries={adminBanners(ctx.admin, ctx.uni.id, "home")} props={{ ...base, actor: ctx.admin, area: "home", path: "/admin", today: "2030-11-04" }} />
        <SlotList slot="admissionsQueues" entries={admissionsQueues(ctx.hod, ctx.uni.id)} props={{ ...base, actor: ctx.hod, searchParams: { queue: "zz-join" } }} />
        <SlotOutlet slot="adminStudentTabs" entry={tab} props={tabProps} />
        <SlotList slot="platformPanels" entries={platformPanels(superAdmin, "institute")} props={{ staff: superAdmin, inspect: ctx.admin, university, searchParams: {} }} />
        <SlotList slot="platformPanels" entries={platformPanels(supportAgent, "monitor")} props={{ staff: supportAgent, searchParams: {} }} />
      </>,
    );
    expect(out).toContain("everywhere banner at /admin");
    expect(out).toContain("home banner for Slots University on 2030-11-04");
    expect(out.indexOf("everywhere banner")).toBeLessThan(out.indexOf("home banner"));
    expect(out).not.toContain('data-slot-key="zz-silent"');
    expect(out).toContain("paid queue");
    expect(out).toContain("join queue zz-join");
    expect(out).toContain("attendance of SU/26/0001 on tab zz-attendance");
    expect(out.indexOf("classes of Slots University as Admin Asha")).toBeLessThan(out.indexOf("money of Slots University"));
    expect(out).toContain("live now for Slots Support");
    expect(out).not.toContain("messages");
  });

  it("carry the area on dashboard cards and their Needs you rows", async () => {
    setTestModules([redesign], { only: true });
    const [card] = slotsInReach("dashboardCards", ctx.admin, ctx.uni.id);
    expect(card.area).toBe("courses");
    const university = await withTenant(ctx.admin, (tx) => universityLite(tx));
    const rows = await card.needsYou!({ uni: ctx.uni.slug, href: slotHref(ctx.uni.slug), actor: ctx.admin, university, today: "2030-11-04" });
    expect(rows).toEqual([{ key: "drafts", text: "2 courses to publish", href: `/${ctx.uni.slug}/admin/products/courses`, link: "Publish courses", area: "courses" }]);
  });

  it("read each module's admin search, and take entitlements from the zinny-team-panel only", async () => {
    setTestModules([redesign], { only: true });
    const searches = adminSearches();
    expect(searches.map((s) => s.id)).toEqual(["live-classes"]);
    expect(await searches[0].search(ctx.admin, "python")).toEqual([
      { group: "Listings", id: "l1", title: "Listing for python", detail: "Admin Asha", path: "/admin/marketplace/listings/l1", tag: "Paused" },
    ]);
    // Another module offering entitlements is ignored: only the team panel knows the licences.
    setTestModules([{ ...redesign, entitlements: async () => ENTITLEMENTS }], { only: true });
    expect(entitlementsProvider()).toBeNull();
    setTestModules([redesign, { id: "zinny-team-panel", entitlements: async () => ENTITLEMENTS }], { only: true });
    const provider = entitlementsProvider();
    expect(provider).not.toBeNull();
    expect(await provider!(ctx.uni.id)).toEqual(ENTITLEMENTS);
  });
});
