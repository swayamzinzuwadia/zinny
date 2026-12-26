/**
 * Access parity (admin redesign 6.13, part 5): the shell's areas come from actions, and for
 * each demo role and some custom ones:
 *  - every page the menu before the shell opened is still in the menus, apart from a written
 *    list of excused pages, each with its reason (OLD_MENU and EXCUSED are fixed lists, so the
 *    shell can't quietly drop a page);
 *  - every page the shell shows passes that page's own guard: what the page or its service
 *    really checks (GUARDS), written out separately from AREAS, so a page shown to someone
 *    its page refuses fails here;
 *  - the areas and their reach are the table in 4.1.
 */
import { describe, expect, it } from "vitest";
import type { RoleName } from "@/db/schema";
import { canPlatform, reach, type Actor, type Assignment } from "@/server/authz/engine";
import { AREAS, areasFor, menuFor } from "@/server/authz/menu";
import type { Action } from "@/server/authz/roles";
import { platformAreasFor } from "@/modules/zinny-team-panel/lib/access";

const U = "uni-1";

function actor(universityId: string | null, ...assignments: Partial<Assignment>[]): Actor {
  return {
    userId: "me",
    name: "Me",
    email: "me@x",
    universityId,
    supportSessionId: null,
    assignments: assignments.map((a) => ({
      role: "student" as RoleName,
      scopeType: "university" as const,
      universityId,
      departmentId: null,
      batchId: null,
      startsAt: new Date(0),
      endsAt: null,
      ...a,
    })),
  };
}

const ROLES = {
  "Institute Admin": actor(U, { role: "institute_admin" }),
  "Board or owner": actor(U, { role: "board_owner" }),
  "Accounts and fees": actor(U, { role: "accounts_fees" }),
  HOD: actor(U, { role: "hod", scopeType: "department", departmentId: "cs" }),
  Faculty: actor(U, { role: "permanent_faculty", scopeType: "batch", batchId: "b1" }),
  "Visiting faculty": actor(U, { role: "visiting_faculty", scopeType: "batch", batchId: "b1" }),
  "HOD who also teaches a batch": actor(U, { role: "hod", scopeType: "department", departmentId: "cs" }, { role: "permanent_faculty", scopeType: "batch", batchId: "mkt-b1" }),
  // An institute's own role: course and test viewing, and Finance, across the institute.
  "Custom role (institute)": actor(U, { role: "custom_institute", label: "Coordinator", grants: ["university.view", "department.view", "course.view", "batch.view", "enrolment.view", "assess.view_results", "finance.view", "self.profile"] }),
  // A department's own role: people and courses in one department.
  "Custom role (department)": actor(U, { role: "custom_department", scopeType: "department", departmentId: "cs", label: "Dept coordinator", grants: ["university.view", "department.view", "user.view", "course.view", "batch.view", "enrolment.view", "self.profile"] }),
  // Only the privacy desk: the old menu opened all of Settings from it.
  "Custom role (privacy only)": actor(U, { role: "custom_institute", label: "Privacy desk", grants: ["university.view", "privacy.manage", "self.profile"] }),
  // Only the institute's details (university.update): the old menu opened all of Settings from it too.
  "Custom role (institute details only)": actor(U, { role: "custom_institute", label: "Details editor", grants: ["university.view", "university.update", "self.profile"] }),
} satisfies Record<string, Actor>;
type Who = keyof typeof ROLES;

/*
 * The menu before the shell (menuFor as it stood when part 5 began), role by role. Written out,
 * not worked out, so a change to the shell's areas can't move both sides of the comparison.
 */
const OLD_MENU: Record<Who, string[]> = {
  "Institute Admin": ["", "/arrivals", "/products/courses", "/products/tests", "/products/assignments", "/products/content", "/products/certificates", "/marketplace/seller", "/marketplace", "/marketplace/combos", "/marketplace/codes", "/users/administration", "/users/teaching", "/users/students", "/users/requests", "/users/departments", "/users/invites", "/users/import", "/users/roles", "/leaderboards/xp-rules", "/leaderboards/badges", "/leaderboards/challenges", "/leaderboards", "/finance/sales", "/finance/invoices", "/finance/fees", "/finance/reports", "/website/profile", "/website/sections", "/insights", "/settings", "/settings/notifications", "/settings/website", "/settings/seats", "/settings/privacy", "/choose-plan/documents"],
  "Board or owner": ["", "/products/courses", "/products/tests", "/products/assignments", "/products/content", "/products/certificates", "/marketplace/seller", "/marketplace", "/marketplace/combos", "/marketplace/codes", "/users/administration", "/users/teaching", "/users/students", "/users/departments", "/finance/sales", "/finance/invoices", "/finance/fees", "/finance/reports", "/insights"],
  "Accounts and fees": ["", "/marketplace/seller", "/marketplace", "/marketplace/combos", "/marketplace/codes", "/finance/sales", "/finance/invoices", "/finance/fees", "/finance/reports"],
  HOD: ["", "/arrivals", "/products/courses", "/products/tests", "/products/assignments", "/products/content", "/products/certificates", "/marketplace/seller", "/marketplace", "/marketplace/combos", "/marketplace/codes", "/users/teaching", "/users/students", "/users/requests", "/users/departments", "/users/invites", "/leaderboards/xp-rules", "/leaderboards/badges", "/leaderboards/challenges", "/leaderboards", "/insights", "/finance/reports"],
  Faculty: ["", "/products/courses", "/products/timetable", "/products/tests", "/products/assignments", "/products/content", "/leaderboards/xp-rules", "/leaderboards/badges", "/leaderboards/challenges", "/leaderboards"],
  "Visiting faculty": ["", "/products/courses", "/products/timetable", "/products/tests", "/products/assignments", "/products/content"],
  "HOD who also teaches a batch": ["", "/arrivals", "/products/courses", "/products/timetable", "/products/tests", "/products/assignments", "/products/content", "/products/certificates", "/marketplace/seller", "/marketplace", "/marketplace/combos", "/marketplace/codes", "/users/teaching", "/users/students", "/users/requests", "/users/departments", "/users/invites", "/leaderboards/xp-rules", "/leaderboards/badges", "/leaderboards/challenges", "/leaderboards", "/insights", "/finance/reports"],
  "Custom role (institute)": ["", "/products/courses", "/products/tests", "/products/assignments", "/products/content", "/products/certificates", "/finance/sales", "/finance/invoices", "/finance/fees", "/finance/reports"],
  "Custom role (department)": ["", "/products/courses", "/products/tests", "/products/assignments", "/products/content", "/products/certificates", "/users/teaching", "/users/students", "/users/requests", "/users/departments", "/users/invites"],
  "Custom role (privacy only)": ["", "/settings", "/settings/notifications", "/settings/seats", "/settings/privacy", "/choose-plan/documents"],
  "Custom role (institute details only)": ["", "/settings", "/settings/notifications", "/settings/seats", "/settings/privacy", "/choose-plan/documents"],
};

/*
 * Old pages a role no longer finds in the menus, and why. `refused`: the page's own guard
 * turns this person away (GUARDS below), so the old menu offered a dead end. Nothing else
 * may go missing, and an excuse that no longer applies fails too.
 */
const COMBOS = { "/marketplace/combos": { refused: false, why: "Combos are a kind of listing now: the old address redirects to Listings (kind Combo), which they have" } };
const OWN_NOTIFICATIONS = { refused: false, why: "the institute's notification settings need settings.manage; their own choices are under My notifications in the account menu" };
const SEATS = { refused: true, why: "seatAccess needs settings.manage or finance.view across the institute (it 404s)" };
const DOCUMENTS = { refused: true, why: "the documents page needs settings.manage (it sends them Home)" };
const EXCUSED: Record<Who, Record<string, { refused: boolean; why: string }>> = {
  "Institute Admin": COMBOS,
  "Board or owner": COMBOS,
  "Accounts and fees": COMBOS,
  HOD: COMBOS,
  Faculty: {},
  "Visiting faculty": {},
  "HOD who also teaches a batch": COMBOS,
  // The old menu opened a whole section from one ability: "View courses" brought Assignments,
  // Progress and Certificates along, whose pages check actions this role doesn't have.
  "Custom role (institute)": {
    "/products/assignments": { refused: true, why: "listStaffAssignments needs assignment.view" },
    "/products/content": { refused: true, why: "progressOverview needs content.view_progress" },
    "/products/certificates": { refused: true, why: "canSeeTemplates needs cert.view or cert.manage" },
  },
  "Custom role (department)": {
    "/products/tests": { refused: true, why: "listTests needs assess.view_results" },
    "/products/assignments": { refused: true, why: "listStaffAssignments needs assignment.view" },
    "/products/content": { refused: true, why: "progressOverview needs content.view_progress" },
    "/products/certificates": { refused: true, why: "canSeeTemplates needs cert.view or cert.manage" },
    // Join requests are People › Admissions › Asked to join now (part 12a).
    "/users/admissions": { refused: true, why: "the Admissions page and every queue but core's need user.admit across the institute or a department" },
    "/users/invites": { refused: true, why: "canSeeInvites needs user.manage_roles across the institute or a department" },
  },
  // Settings opened whole from any one of its abilities.
  "Custom role (privacy only)": { "/settings/notifications": OWN_NOTIFICATIONS, "/settings/seats": SEATS, "/choose-plan/documents": DOCUMENTS },
  "Custom role (institute details only)": {
    "/settings/notifications": OWN_NOTIFICATIONS,
    "/settings/seats": SEATS,
    "/settings/privacy": { refused: true, why: "the privacy desk needs privacy.manage (it 404s)" },
    "/choose-plan/documents": DOCUMENTS,
  },
};

/* What each page, or the service it calls, really checks. Kept apart from AREAS on purpose. */
const R = (who: Actor, a: Action) => reach(who, a, U);
const any = (a: Action) => (who: Actor) => {
  const r = R(who, a);
  return r.all || r.departmentIds.size > 0 || r.batchIds.size > 0;
};
const dept = (a: Action) => (who: Actor) => {
  const r = R(who, a);
  return r.all || r.departmentIds.size > 0;
};
const all = (a: Action) => (who: Actor) => R(who, a).all;
const either =
  (...checks: ((who: Actor) => boolean)[]) =>
  (who: Actor) =>
    checks.some((c) => c(who));
const sellerGate = either(dept("marketplace.view"), dept("marketplace.manage"));

const GUARDS: Record<string, (who: Actor) => boolean> = {
  // Home: anyone in the panel.
  "": () => true,
  // Today reads the dashboard (open to the panel) and today's classes in attendance.view's reach.
  "/live": () => true,
  // Admin redesign, part 6: the Timetable and Batches list what batch.view reaches.
  "/live/timetable": any("batch.view"),
  "/live/batches": any("batch.view"),
  // Part 8: Attendance and Class recordings read in attendance.view's reach (instituteAttendance,
  // classRecordings); Changes and holidays needs batch.update across a department (instituteChanges
  // refuses a batch-only reach in its page's empty state); Settings is the whole institute's.
  "/live/attendance": any("attendance.view"),
  "/live/recordings": any("attendance.view"),
  "/live/changes": dept("batch.update"),
  "/live/settings": all("attendance.view"),
  // facultyTimetable lists the batches they teach as a batch's own faculty.
  "/products/timetable": (who) => R(who, "batch.teach").batchIds.size > 0,
  "/users/students": any("user.view"), // notFound without user.view
  // Admin redesign, part 12a: one inbox for every way a student arrives (the old Arrivals and
  // Join requests pages redirect there): its queues need user.admit (and website.manage for
  // Enquiries), at least a department's.
  "/users/admissions": dept("user.admit"),
  "/users/import": all("user.import"), // assertCan on the institute
  // Staff, one list instead of Administration and Teaching: listStaff reads listPeople.
  "/users/staff": any("user.view"),
  "/users/parents": all("user.view"), // listParentsWithChildren
  "/announcements": any("batch.teach"), // listAnnouncements
  "/users/departments": dept("department.view"), // listDepartments
  "/users/invites": dept("user.manage_roles"), // canSeeInvites
  "/users/roles": all("role.manage"),
  "/products/courses": any("course.view"), // listCourses
  "/products/content": any("content.view_progress"), // progressOverview
  "/products/tests": any("assess.view_results"), // listTests throws without it
  "/products/tests/pool": any("assess.manage"), // poolsFor
  "/products/tests/grading": any("assess.grade"), // gradingQueue
  "/products/assignments": any("assignment.view"), // listStaffAssignments
  "/products/polls": any("poll.manage"), // listStaffPolls
  "/products/certificates": either(any("cert.view"), any("cert.manage")), // canSeeTemplates
  "/leaderboards": any("leaderboard.view"), // the gamification services' holdsAnywhere
  "/leaderboards/xp-rules": any("leaderboard.view"),
  "/leaderboards/badges": any("leaderboard.view"),
  "/leaderboards/challenges": any("leaderboard.view"),
  // Part 12b: Finance › Overview (financeOverview) and Refunds (refundQueue) check finance.view.
  "/finance": all("finance.view"),
  "/finance/refunds": all("finance.view"),
  "/finance/sales": all("finance.view"),
  "/finance/invoices": all("finance.view"),
  "/finance/fees": all("finance.view"),
  // The marketplace module's sellerGate (seesMarketplace) on every page.
  "/marketplace": sellerGate,
  "/marketplace/listings": sellerGate,
  "/marketplace/codes": sellerGate,
  "/marketplace/orders": sellerGate,
  "/marketplace/buyers": sellerGate,
  "/marketplace/analytics": sellerGate,
  "/marketplace/storefront": sellerGate,
  "/marketplace/seller": sellerGate,
  "/website/profile": all("website.manage"), // canManageSite
  "/website/profile/builder": all("website.manage"),
  "/website/sections": all("website.manage"),
  "/website/profile/faculty": all("website.manage"),
  "/settings/website": all("connection.manage"),
  "/insights": any("insights.view"), // canOpenInsights
  "/insights/reports": either(any("finance.view"), any("insights.view")), // canOpenReports
  "/insights/activity": all("audit.view"), // instituteActivity
  // The hub 404s unless the menu before the shell had a Settings section for them.
  "/settings": (who) => menuFor(who, U).some((s) => s.key === "settings"),
  // The institute's settings, or your own choices (self.profile).
  "/settings/notifications": (who) => all("settings.manage")(who) || any("self.profile")(who),
  "/settings/seats": either(all("settings.manage"), all("finance.view")), // seatAccess
  // Part 12c: Settings' own pages.
  "/settings/institute": all("university.update"), // updateOwnInstitute
  "/settings/joining": all("settings.manage"), // setJoinMode, setPhoneSignIn
  "/settings/students": all("settings.manage"), // getStudentNoPrefix
  "/settings/invoices": all("finance.view"), // getInvoiceSettings
  "/settings/privacy": all("privacy.manage"),
  "/choose-plan/documents": all("settings.manage"),
};

const menuHrefs = (a: Actor) => new Set(areasFor(a, U).flatMap((x) => x.pages.filter((p) => !p.hidden).map((p) => p.href)));

/** Old menu pages that moved, and the page each now redirects to (4.15): it must be in the menus instead. */
const MOVED: Record<string, string> = {
  "/products/timetable": "/live/timetable",
  // Part 12 a-c (4.15).
  "/arrivals": "/users/admissions",
  "/users/requests": "/users/admissions",
  "/users/administration": "/users/staff",
  "/users/teaching": "/users/staff",
  "/finance/reports": "/insights/reports",
};

describe("the guards table", () => {
  it("names every page the menus can show", () => {
    const pages = AREAS.flatMap((a) => a.pages.filter((p) => !p.hidden).map((p) => p.href));
    expect(pages.filter((h) => !(h in GUARDS))).toEqual([]);
  });
});

describe.each(Object.keys(ROLES) as Who[])("%s", (name) => {
  const who = ROLES[name];

  it("still reaches every page the old menu opened, but for the excused ones", () => {
    const now = menuHrefs(who);
    expect(OLD_MENU[name].map((h) => MOVED[h] ?? h).filter((h) => !now.has(h)).sort()).toEqual(Object.keys(EXCUSED[name]).sort());
    for (const [href, e] of Object.entries(EXCUSED[name])) if (e.refused) expect(GUARDS[href](who), `${href}: ${e.why}`).toBe(false);
  });

  it("is shown only pages whose own guard lets them in", () => {
    for (const href of menuHrefs(who)) expect(GUARDS[href]?.(who), `${href} for ${name}`).toBe(true);
  });
});

/** The pages the menu before the shell didn't have, and the reach their own pages check. */
const NEW_PAGES: { href: string; action: Action; level: "all" | "dept" | "any" }[] = [
  { href: "/live", action: "batch.view", level: "any" },
  // Admin redesign, part 6: the whole institute's timetable and batches.
  { href: "/live/timetable", action: "batch.view", level: "any" },
  { href: "/live/batches", action: "batch.view", level: "any" },
  // Part 8: the rest of Live classes.
  { href: "/live/attendance", action: "attendance.view", level: "any" },
  { href: "/live/recordings", action: "attendance.view", level: "any" },
  { href: "/live/changes", action: "batch.update", level: "dept" },
  { href: "/live/settings", action: "attendance.view", level: "all" },
  { href: "/products/tests/pool", action: "assess.manage", level: "any" },
  { href: "/products/tests/grading", action: "assess.grade", level: "any" },
  { href: "/website/profile/builder", action: "website.manage", level: "all" },
  { href: "/website/profile/faculty", action: "website.manage", level: "all" },
  // Part 12 a-c.
  { href: "/users/parents", action: "user.view", level: "all" },
  { href: "/announcements", action: "batch.teach", level: "any" },
  { href: "/finance", action: "finance.view", level: "all" },
  { href: "/finance/refunds", action: "finance.view", level: "all" },
  { href: "/insights/activity", action: "audit.view", level: "all" },
  { href: "/settings/institute", action: "university.update", level: "all" },
  { href: "/settings/joining", action: "settings.manage", level: "all" },
  { href: "/settings/students", action: "settings.manage", level: "all" },
  { href: "/settings/invoices", action: "finance.view", level: "all" },
  // Part 12d.
  { href: "/products/polls", action: "poll.manage", level: "any" },
];

describe("pages the shell adds", () => {
  it.each(Object.entries(ROLES))("show to %s only with the action their page checks", (_name, who) => {
    const now = menuHrefs(who);
    for (const p of NEW_PAGES) {
      const r = reach(who, p.action, U);
      const allowed = p.level === "all" ? r.all : p.level === "dept" ? r.all || r.departmentIds.size > 0 : r.all || r.departmentIds.size > 0 || r.batchIds.size > 0;
      expect(now.has(p.href), `${p.href} for ${_name}`).toBe(allowed);
    }
  });
});

describe("the areas and their reach (4.1)", () => {
  const table = (a: Actor) => Object.fromEntries(areasFor(a, U).map((x) => [x.key, x.reach ?? "full"]));
  it("follow the table, role by role", () => {
    expect(table(ROLES["Institute Admin"])).toEqual({ home: "full", live: "full", people: "full", courses: "full", finance: "full", marketplace: "full", website: "full", insights: "full", settings: "full" });
    // Board and Accounts and fees read Settings › Plan and usage (the plan and Zinny's bills), as its page allows (seatAccess).
    expect(table(ROLES["Board or owner"])).toEqual({ home: "View only", live: "View only", people: "View only", courses: "View only", finance: "View only", marketplace: "View only", insights: "View only", settings: "View only" });
    // Accounts and fees: Finance in full, the marketplace's figures, and Insights for money reports only.
    expect(table(ROLES["Accounts and fees"])).toEqual({ home: "full", finance: "full", marketplace: "View only", insights: "full", settings: "View only" });
    expect(areasFor(ROLES["Accounts and fees"], U).find((a) => a.key === "insights")!.pages.map((p) => p.label)).toEqual(["Reports"]);
    // Part 12c: Accounts and fees also read Settings › Invoices and GST (4.1's table).
    expect(areasFor(ROLES["Accounts and fees"], U).find((a) => a.key === "settings")!.pages.map((p) => p.label)).toEqual(["Plan and usage", "Invoices and GST"]);
    expect(areasFor(ROLES["Accounts and fees"], U).find((a) => a.key === "finance")!.pages.map((p) => p.label)).toEqual(["Overview", "Orders", "Invoices", "Fees", "Refunds"]);
    expect(table(ROLES.HOD)).toEqual({ home: "Own department", live: "Own department", people: "Own department", courses: "Own department", marketplace: "Own department", insights: "Own department" });
    // Faculty: their own batches, and no People, Finance, Marketplace, Website, Insights or Settings.
    expect(table(ROLES.Faculty)).toEqual({ home: "Own batches", live: "Own batches", courses: "Own batches" });
  });

  it("give everyone who sees batches Today, the Timetable and Batches, in Live classes (part 6), and part 8's pages by action", () => {
    const pages = (a: Actor) => areasFor(a, U).find((x) => x.key === "live")?.pages.filter((p) => !p.hidden).map((p) => p.label);
    for (const who of ["Institute Admin", "Board or owner", "HOD", "Faculty", "Visiting faculty", "HOD who also teaches a batch", "Custom role (institute)", "Custom role (department)"] as Who[])
      expect(pages(ROLES[who])?.slice(0, 3), who).toEqual(["Today", "Timetable", "Batches"]);
    // 4.1: HOD without Settings; faculty without Changes and holidays or Settings.
    expect(pages(ROLES["Institute Admin"])).toEqual(["Today", "Timetable", "Batches", "Attendance", "Class recordings", "Changes and holidays", "Settings"]);
    expect(pages(ROLES.HOD)).toEqual(["Today", "Timetable", "Batches", "Attendance", "Class recordings", "Changes and holidays"]);
    expect(pages(ROLES.Faculty)).toEqual(["Today", "Timetable", "Batches", "Attendance", "Class recordings"]);
    expect(pages(ROLES["Accounts and fees"])).toBeUndefined();
  });

  it("show nothing to a student", () => {
    expect(areasFor(actor(U, { role: "student" }), U)).toEqual([]);
  });

  it("come from actions, so a custom role gets exactly what it grants", () => {
    expect(table(ROLES["Custom role (institute)"])).toEqual({ home: "View only", live: "View only", courses: "View only", finance: "View only", insights: "View only", settings: "View only" });
    expect(table(ROLES["Custom role (department)"])).toEqual({ home: "Own department", live: "Own department", people: "Own department", courses: "Own department" });
    expect(areasFor(ROLES["Custom role (department)"], U).find((a) => a.key === "people")!.pages.map((p) => p.label)).toEqual(["Students", "Staff", "Departments"]);
  });

  it("give Settings page by page: a privacy-only role gets the Overview and Privacy, a details-only role the Overview and Institute details", () => {
    const settings = (a: Actor) => areasFor(a, U).find((x) => x.key === "settings")?.pages.map((p) => p.label);
    expect(settings(ROLES["Institute Admin"])).toEqual(["Overview", "Institute details", "Plan and usage", "Sign-in and joining", "Student records", "Invoices and GST", "Notifications", "Privacy", "Documents"]);
    expect(settings(ROLES["Custom role (privacy only)"])).toEqual(["Overview", "Privacy"]);
    expect(settings(ROLES["Custom role (institute details only)"])).toEqual(["Overview", "Institute details"]);
    expect(settings(ROLES["Board or owner"])).toEqual(["Plan and usage", "Invoices and GST"]);
  });
});

/* ─────────────── The Zinny team panel ─────────────── */

const team = (role: RoleName, grants?: Action[]) => actor(null, { role, scopeType: "platform", universityId: null, ...(grants ? { grants } : {}) });

/** Part 7's Marketplace pages on Zinny's side, by the action each page checks (3.2). */
const MARKETPLACE_FOR = {
  manager: ["/marketplace", "/marketplace/sellers", "/marketplace/orders", "/marketplace/buyers"],
  analytics: ["/marketplace"],
  finance: ["/marketplace/orders"],
};

/** The team panel's menu before the shell (navFor with Sign-ups), role by role, plus part 7's Marketplace pages. */
const BEFORE: [string, Actor, string[]][] = [
  [
    "Super Admin",
    team("super_admin"),
    ["", "/institutes", "/signups", ...MARKETPLACE_FOR.manager, "/plans", "/licences", "/billing", "/billing/settings", "/fees", "/people", "/support", "/support/log", "/content", "/privacy", "/privacy/breaches", "/analytics", "/data", "/team", "/roles"],
  ],
  // Support Agents and Account Managers read the marketplace's figures (platform.view_analytics).
  ["Support Agent", team("support_agent"), ["", "/support", "/support/log", "/analytics", ...MARKETPLACE_FOR.analytics]],
  ["Account Manager", team("account_manager"), ["", "/institutes", "/signups", "/plans", "/licences", "/content", "/privacy", "/privacy/breaches", "/analytics", ...MARKETPLACE_FOR.analytics]],
  ["Content QA", team("content_qa"), ["", "/content"]],
  // Finance reads every marketplace order.
  ["Finance Admin", team("finance_admin"), ["", "/plans", "/licences", "/billing", "/billing/settings", "/fees", ...MARKETPLACE_FOR.finance]],
  ["Marketplace Manager", team("custom_platform", ["platform.marketplace", "platform.inspect", "platform.view_analytics"]), ["", ...MARKETPLACE_FOR.manager, "/analytics"]],
];

describe.each(BEFORE)("the team panel for a %s", (_name, who, before) => {
  it("opens exactly the pages it opened before the shell, over today's addresses, and part 7's by their actions", () => {
    const now = platformAreasFor(who).flatMap((a) => a.pages.map((p) => p.href));
    expect([...now].sort()).toEqual([...before].sort());
    // And every area it shows rests on a platform action the person holds (or the Super Admin role).
    for (const a of platformAreasFor(who)) expect(a.pages.length).toBeGreaterThan(0);
    expect(canPlatform(who, "platform.manage_universities")).toBe(now.includes("/institutes"));
  });
});

describe("the institute areas completed (part 12 a-c)", () => {
  const pages = (a: Actor, area: string) => areasFor(a, U).find((x) => x.key === area)?.pages.map((p) => p.label);
  it("give People its Admissions, Parents and one Staff list", () => {
    expect(pages(ROLES["Institute Admin"], "people")).toEqual(["Students", "Admissions", "Parents", "Import", "Staff", "Departments", "Invitations", "Roles and permissions"]);
    expect(pages(ROLES.HOD, "people")).toEqual(["Students", "Admissions", "Staff", "Departments", "Invitations"]);
    expect(pages(ROLES["Board or owner"], "people")).toEqual(["Students", "Parents", "Staff", "Departments"]);
  });
  it("open Insights › Activity log only with audit.view across the institute", () => {
    expect(pages(ROLES["Institute Admin"], "insights")).toEqual(["Overview", "Reports", "Activity log"]);
    for (const who of ["Board or owner", "Accounts and fees", "HOD", "Custom role (institute)"] as Who[]) expect(pages(ROLES[who], "insights") ?? [], who).not.toContain("Activity log");
    const auditor = actor(U, { role: "custom_institute", label: "Auditor", grants: ["university.view", "audit.view", "self.profile"] });
    expect(pages(auditor, "insights")).toEqual(["Activity log"]);
  });
  it("give Home › Announcements to whoever sends them (batch.teach), never by role name", () => {
    expect(areasFor(ROLES.Faculty, U).find((x) => x.key === "home")!.pages.map((p) => p.href)).toContain("/announcements");
    expect(areasFor(ROLES["Accounts and fees"], U).find((x) => x.key === "home")!.pages.map((p) => p.href)).not.toContain("/announcements");
  });
});
