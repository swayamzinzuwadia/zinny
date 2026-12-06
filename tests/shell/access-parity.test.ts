/**
 * Access parity (admin redesign 6.13, part 5): the shell's areas come from actions, and for
 * each demo role and a custom one:
 *  - every page the menus before the shell opened (menuFor, navFor) is still in the menus;
 *  - every page the shell shows is one the person's actions allow, at the reach its page checks;
 *  - the areas and their reach are the table in 4.1.
 */
import { describe, expect, it } from "vitest";
import type { RoleName } from "@/db/schema";
import { canPlatform, reach, type Actor, type Assignment } from "@/server/authz/engine";
import { AREAS, actionsOf, areasFor, menuFor, type AreaPageDef } from "@/server/authz/menu";
import { locate } from "@/server/authz/area-map";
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

const ROLES: Record<string, Actor> = {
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
};

const menuHrefs = (a: Actor) => new Set(areasFor(a, U).flatMap((x) => x.pages.filter((p) => !p.hidden).map((p) => p.href)));
const defs: { area: string; page: AreaPageDef }[] = AREAS.flatMap((a) => a.pages.map((page) => ({ area: a.key, page })));
/** Whether the person holds one of the actions the page's own service checks, anywhere. */
const holds = (who: Actor, page: AreaPageDef) => {
  const list = actionsOf(page.action);
  return list.length === 0 || list.some((x) => {
    const r = reach(who, x, U);
    return r.all || r.departmentIds.size > 0 || r.batchIds.size > 0;
  });
};

/** Old menu pages that moved, and the page each now redirects to (4.15): it must be in the menus instead. */
const MOVED: Record<string, string> = { "/products/timetable": "/live/timetable" };

describe.each(Object.entries(ROLES))("%s", (_name, who) => {
  it("still reaches every page the old menu opened (unless that page's own service refuses them)", () => {
    const before = menuFor(who, U).flatMap((s) => s.items.map((i) => MOVED[i.href] ?? i.href));
    const now = menuHrefs(who);
    // The old menu opened a whole section from one ability: a custom role with "View courses"
    // got Assignments and Tests too, whose pages refused it. Those stay out; nothing else may.
    const refused = (href: string) => !holds(who, locate(AREAS, href)!.page);
    expect(before.filter((h) => !now.has(h) && !refused(h))).toEqual([]);
  });

  it("sees only pages its actions allow, at the reach each page checks", () => {
    for (const area of areasFor(who, U)) {
      for (const page of area.pages) {
        const def = defs.find((d) => d.area === area.key && d.page.key === page.key)!.page;
        expect(holds(who, def), `${area.key}/${page.key} needs ${actionsOf(def.action).join(" or ")}`).toBe(true);
      }
    }
  });
});

/** The pages the menu before the shell didn't have, and the reach their own pages check. */
const NEW_PAGES: { href: string; action: Action; level: "all" | "any" }[] = [
  { href: "/live", action: "batch.view", level: "any" },
  // Admin redesign, part 6: the whole institute's timetable and batches.
  { href: "/live/timetable", action: "batch.view", level: "any" },
  { href: "/live/batches", action: "batch.view", level: "any" },
  { href: "/products/tests/pool", action: "assess.manage", level: "any" },
  { href: "/products/tests/grading", action: "assess.grade", level: "any" },
  { href: "/website/profile/builder", action: "website.manage", level: "all" },
  { href: "/website/profile/faculty", action: "website.manage", level: "all" },
];

describe("pages the shell adds", () => {
  it.each(Object.entries(ROLES))("show to %s only with the action their page checks", (_name, who) => {
    const now = menuHrefs(who);
    for (const p of NEW_PAGES) {
      const r = reach(who, p.action, U);
      const allowed = p.level === "all" ? r.all : r.all || r.departmentIds.size > 0 || r.batchIds.size > 0;
      expect(now.has(p.href), `${p.href} for ${_name}`).toBe(allowed);
    }
  });
});

describe("the areas and their reach (4.1)", () => {
  const table = (a: Actor) => Object.fromEntries(areasFor(a, U).map((x) => [x.key, x.reach ?? "full"]));
  it("follow the table, role by role", () => {
    expect(table(ROLES["Institute Admin"])).toEqual({ home: "full", live: "full", people: "full", courses: "full", finance: "full", marketplace: "full", website: "full", insights: "full", settings: "full" });
    expect(table(ROLES["Board or owner"])).toEqual({ home: "View only", live: "View only", people: "View only", courses: "View only", finance: "View only", marketplace: "View only", insights: "View only" });
    // Accounts and fees: Finance in full, the marketplace's figures, and Insights for money reports only.
    expect(table(ROLES["Accounts and fees"])).toEqual({ home: "full", finance: "full", marketplace: "View only", insights: "full" });
    expect(areasFor(ROLES["Accounts and fees"], U).find((a) => a.key === "insights")!.pages.map((p) => p.label)).toEqual(["Reports"]);
    expect(table(ROLES.HOD)).toEqual({ home: "Own department", live: "Own department", people: "Own department", courses: "Own department", marketplace: "Own department", insights: "Own department" });
    // Faculty: their own batches, and no People, Finance, Marketplace, Website, Insights or Settings.
    expect(table(ROLES.Faculty)).toEqual({ home: "Own batches", live: "Own batches", courses: "Own batches" });
  });

  it("give everyone who sees batches Today, the Timetable and Batches, in Live classes (part 6)", () => {
    const pages = (a: Actor) => areasFor(a, U).find((x) => x.key === "live")?.pages.map((p) => p.label);
    for (const who of ["Institute Admin", "Board or owner", "HOD", "Faculty", "Visiting faculty", "HOD who also teaches a batch", "Custom role (institute)", "Custom role (department)"])
      expect(pages(ROLES[who]), who).toEqual(["Today", "Timetable", "Batches"]);
    expect(pages(ROLES["Accounts and fees"])).toBeUndefined();
  });

  it("show nothing to a student", () => {
    expect(areasFor(actor(U, { role: "student" }), U)).toEqual([]);
  });

  it("come from actions, so a custom role gets exactly what it grants", () => {
    expect(table(ROLES["Custom role (institute)"])).toEqual({ home: "View only", live: "View only", courses: "View only", finance: "View only", insights: "View only" });
    expect(table(ROLES["Custom role (department)"])).toEqual({ home: "Own department", live: "Own department", people: "Own department", courses: "Own department" });
    expect(areasFor(ROLES["Custom role (department)"], U).find((a) => a.key === "people")!.pages.map((p) => p.label)).toEqual(["Students", "Teaching", "Departments"]);
  });
});

/* ─────────────── The Zinny team panel ─────────────── */

const team = (role: RoleName, grants?: Action[]) => actor(null, { role, scopeType: "platform", universityId: null, ...(grants ? { grants } : {}) });

/** The team panel's menu before the shell (navFor with Sign-ups), role by role. */
const BEFORE: [string, Actor, string[]][] = [
  [
    "Super Admin",
    team("super_admin"),
    ["", "/institutes", "/signups", "/marketplace/sellers", "/plans", "/licences", "/billing", "/billing/settings", "/fees", "/people", "/support", "/support/log", "/content", "/privacy", "/privacy/breaches", "/analytics", "/data", "/team", "/roles"],
  ],
  ["Support Agent", team("support_agent"), ["", "/support", "/support/log", "/analytics"]],
  ["Account Manager", team("account_manager"), ["", "/institutes", "/signups", "/plans", "/licences", "/content", "/privacy", "/privacy/breaches", "/analytics"]],
  ["Content QA", team("content_qa"), ["", "/content"]],
  ["Finance Admin", team("finance_admin"), ["", "/plans", "/licences", "/billing", "/billing/settings", "/fees"]],
  ["Marketplace Manager", team("custom_platform", ["platform.marketplace", "platform.inspect", "platform.view_analytics"]), ["", "/marketplace/sellers", "/analytics"]],
];

describe.each(BEFORE)("the team panel for a %s", (_name, who, before) => {
  it("opens exactly the pages it opened before the shell, over today's addresses", () => {
    const now = platformAreasFor(who).flatMap((a) => a.pages.map((p) => p.href));
    expect([...now].sort()).toEqual([...before].sort());
    // And every area it shows rests on a platform action the person holds (or the Super Admin role).
    for (const a of platformAreasFor(who)) expect(a.pages.length).toBeGreaterThan(0);
    expect(canPlatform(who, "platform.manage_universities")).toBe(now.includes("/institutes"));
  });
});
