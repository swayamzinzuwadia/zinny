/**
 * What can be switched on or off for a role, in the words people use. An ability bundles the
 * actions behind one idea ("Create and edit courses"), and says the narrowest reach it works
 * at: services check finance against the whole institute, so a department-wide role with
 * Finance ticked would do nothing, and the editor doesn't offer it.
 *
 * Saved permissions always pass through effectiveGrants(), every time they are read. Whatever
 * a row in custom_roles says, it can't reach a locked action or one outside the role's reach.
 *
 * The Roles & permissions pages lay abilities out as a grid: one row per thing ("Courses"),
 * with View, Add / Edit and Delete columns. `row`, `alsoRows` and `cols` only say where an
 * ability's tick goes. They never change what it grants.
 */
import type { RoleName, ScopeType } from "@/db/schema";
import type { Access, SectionKey } from "./menu";
import { ROLE_GRANTS, type Action } from "./roles";

export type Reach = "institute" | "department" | "batch";

/** The permission grid's columns: View, Add / Edit and Delete. */
export type GridColumn = "view" | "edit" | "delete";
export const GRID_COLUMNS: readonly GridColumn[] = ["view", "edit", "delete"];

export type Ability = {
  key: string;
  /** The admin panel section it belongs to. sectionAccess() relies on it being a menu section. */
  section: string;
  label: string;
  actions: readonly Action[];
  /** The narrowest reach it works at. */
  reach: Reach;
  /** Looking only: doesn't count as being able to change anything. */
  readOnly?: boolean;
  /** Other abilities this one can't work without. */
  needs?: readonly string[];
  /** Part of the role, never switched on or off. */
  locked?: boolean;
  /**
   * For a part of the admin panel that isn't built yet. It isn't offered in the editor or shown in
   * the grid, but saved permissions keep it as they are (and a role saved now keeps its default),
   * so nothing changes for anyone when that part ships and the flag comes off.
   */
  hidden?: boolean;
  /** What it means for a Head of Department, when that differs. */
  hod?: string;
  /** The grid row its tick shows in, in plain words ("Courses"). Without one it gets a row named by its label. */
  row?: string;
  /** More rows showing the same tick, for one ability that covers several things. */
  alsoRows?: readonly string[];
  /**
   * The grid columns it ticks. Several when one switch covers them all, as with "Create tests",
   * which adds, edits and deletes. Without any: View when read only, otherwise Add / Edit.
   */
  cols?: readonly GridColumn[];
};

const V = ["view"] as const;
const E = ["edit"] as const;
const D = ["delete"] as const;
/** Add, edit and delete go together. */
const ED = ["edit", "delete"] as const;

export const INSTITUTE_ABILITIES: readonly Ability[] = [
  { key: "courses.view", section: "products", label: "View courses and batches", actions: ["course.view", "batch.view", "enrolment.view"], reach: "batch", readOnly: true, row: "Courses", alsoRows: ["Batches"], cols: V },
  { key: "courses.edit", section: "products", label: "Create and edit courses", actions: ["course.create", "course.update"], reach: "department", needs: ["courses.view"], row: "Courses", cols: E },
  { key: "courses.delete", section: "products", label: "Delete courses", actions: ["course.delete"], reach: "department", needs: ["courses.view"], row: "Courses", cols: D },
  { key: "batches.edit", section: "products", label: "Create and edit batches", actions: ["batch.create", "batch.update"], reach: "department", needs: ["courses.view"], row: "Batches", cols: E },
  { key: "batches.delete", section: "products", label: "Delete batches", actions: ["batch.delete"], reach: "department", needs: ["courses.view"], row: "Batches", cols: D },
  { key: "batches.faculty", section: "products", label: "Assign faculty to batches", actions: ["batch.assign_faculty"], reach: "department", needs: ["courses.view"], row: "Batch faculty", cols: E },
  { key: "batches.switch", section: "products", label: "Decide batch switch requests", actions: ["batch.switch.decide"], reach: "department", needs: ["courses.view"], row: "Batch switch requests", cols: E },
  { key: "enrolments.approve", section: "products", label: "Accept or decline students asking for a seat", actions: ["enrolment.approve"], reach: "batch", needs: ["courses.view"], row: "Enrolment requests", cols: E },
  { key: "courses.complete", section: "products", label: "Mark courses complete", actions: ["enrolment.complete"], reach: "department", needs: ["courses.view"], row: "Course completion", cols: E },
  { key: "programs.manage", section: "products", label: "Manage programs", actions: ["program.manage"], reach: "institute", needs: ["courses.view"], row: "Programs", cols: ED, hidden: true },
  { key: "teach", section: "products", label: "Teach batches", actions: ["batch.teach"], reach: "batch", needs: ["courses.view"], row: "Teaching", cols: E },
  { key: "content.progress", section: "products", label: "See learning progress", actions: ["content.view_progress"], reach: "batch", readOnly: true, row: "Lessons and progress", cols: V },
  { key: "content.manage", section: "products", label: "Build lessons and content", actions: ["content.manage"], reach: "batch", needs: ["content.progress"], row: "Lessons and progress", cols: ED },
  { key: "tests.results", section: "products", label: "See test results", actions: ["assess.view_results"], reach: "batch", readOnly: true, row: "Tests", cols: V },
  { key: "tests.manage", section: "products", label: "Create tests", actions: ["assess.manage"], reach: "batch", needs: ["tests.results"], row: "Tests", cols: ED },
  { key: "tests.grade", section: "products", label: "Grade tests", actions: ["assess.grade"], reach: "batch", needs: ["tests.results"], row: "Test grading", cols: E },
  { key: "assignments.view", section: "products", label: "See assignments", actions: ["assignment.view"], reach: "batch", readOnly: true, row: "Assignments", cols: V },
  { key: "assignments.manage", section: "products", label: "Set assignments", actions: ["assignment.manage"], reach: "batch", needs: ["assignments.view"], row: "Assignments", cols: ED },
  { key: "assignments.grade", section: "products", label: "Grade assignments", actions: ["assignment.grade"], reach: "batch", needs: ["assignments.view"], row: "Assignment grading", cols: E },
  { key: "polls.manage", section: "products", label: "Run polls", actions: ["poll.manage"], reach: "batch", row: "Polls", cols: ED },
  { key: "certificates.view", section: "products", label: "See certificates", actions: ["cert.view"], reach: "batch", readOnly: true, row: "Issued certificates", cols: V },
  { key: "certificates.issue", section: "products", label: "Issue certificates", actions: ["cert.issue"], reach: "department", needs: ["certificates.view"], row: "Issued certificates", cols: E },
  { key: "certificates.manage", section: "products", label: "Set up certificate templates", actions: ["cert.manage"], reach: "department", needs: ["certificates.view"], row: "Certificate templates", cols: ED },

  // The Live classes area (admin redesign, part 6). Keys and actions are unchanged, so saved roles keep working.
  { key: "live.manage", section: "live", label: "Run live classes", actions: ["live.manage"], reach: "batch", row: "Live classes", cols: E },
  { key: "attendance.view", section: "live", label: "See attendance", actions: ["attendance.view"], reach: "batch", readOnly: true, row: "Attendance", cols: V },
  { key: "attendance.mark", section: "live", label: "Mark attendance", actions: ["attendance.mark"], reach: "batch", needs: ["attendance.view"], row: "Attendance", cols: E },

  { key: "people.view", section: "users", label: "View people", actions: ["user.view"], reach: "batch", readOnly: true, row: "People", cols: V },
  { key: "people.roles", section: "users", label: "Add people and change their roles", actions: ["user.manage_roles"], reach: "department", locked: true, hod: "Add teachers in their department", row: "People", cols: E },
  { key: "people.import", section: "users", label: "Import people in bulk", actions: ["user.import"], reach: "institute", needs: ["people.view"], row: "Bulk import", cols: E },
  { key: "people.graduate", section: "users", label: "Graduate students", actions: ["user.graduate"], reach: "institute", needs: ["people.view"], row: "Graduation", cols: E },
  { key: "people.parents", section: "users", label: "Link parents to students", actions: ["user.link_parent"], reach: "institute", needs: ["people.view"], row: "Parent links", cols: E },
  { key: "people.admit", section: "users", label: "Accept join requests and set students' departments", actions: ["user.admit"], reach: "department", needs: ["people.view"], row: "Join requests", cols: E },
  { key: "departments.manage", section: "users", label: "Manage departments", actions: ["department.manage"], reach: "institute", row: "Departments", cols: ED },

  { key: "leaderboard.view", section: "leaderboards", label: "View leaderboards", actions: ["leaderboard.view"], reach: "batch", readOnly: true, row: "Leaderboards and XP rules", cols: V },
  { key: "leaderboard.manage", section: "leaderboards", label: "Change XP rules, badges and challenges", actions: ["leaderboard.manage"], reach: "department", needs: ["leaderboard.view"], row: "Leaderboards and XP rules", cols: ED },

  { key: "finance.view", section: "finance", label: "View sales and reports", actions: ["finance.view"], reach: "institute", readOnly: true, row: "Sales and invoices", cols: V },
  { key: "finance.manage", section: "finance", label: "Manage invoices and payments", actions: ["finance.manage"], reach: "institute", needs: ["finance.view"], row: "Sales and invoices", cols: ED },
  { key: "finance.refund", section: "finance", label: "Give refunds", actions: ["finance.refund"], reach: "institute", needs: ["finance.view"], row: "Refunds", cols: E },

  { key: "website.manage", section: "website", label: "Edit the public website", actions: ["website.manage"], reach: "institute", row: "Public website", cols: ED },

  // Selling on Zinny's marketplace (admin redesign, part 1). A HOD's reach is their department's
  // courses; applying to sell needs "Sell on the marketplace" across the whole institute.
  { key: "marketplace.view", section: "marketplace", label: "See marketplace sales", actions: ["marketplace.view"], reach: "department", readOnly: true, row: "Marketplace", cols: V },
  {
    key: "marketplace.manage",
    section: "marketplace",
    label: "Sell on the marketplace",
    actions: ["marketplace.manage"],
    reach: "department",
    needs: ["marketplace.view"],
    hod: "Sell their department's courses on the marketplace",
    row: "Marketplace",
    cols: ED,
  },

  { key: "marketing.manage", section: "marketing", label: "Run marketing", actions: ["marketing.manage"], reach: "department", row: "Marketing", cols: ED, hidden: true },

  { key: "community.view", section: "community", label: "View the community", actions: ["community.view"], reach: "batch", readOnly: true, row: "Community", cols: V, hidden: true },
  { key: "community.manage", section: "community", label: "Manage the community", actions: ["community.manage"], reach: "batch", needs: ["community.view"], row: "Community", cols: ED, hidden: true },

  { key: "insights.view", section: "insights", label: "View insights", actions: ["insights.view"], reach: "department", readOnly: true, row: "Insights", cols: V },
  { key: "activity.view", section: "insights", label: "View the activity log", actions: ["audit.view"], reach: "institute", readOnly: true, row: "Activity log", cols: V, hidden: true },

  { key: "settings.manage", section: "settings", label: "Change institute settings", actions: ["settings.manage"], reach: "institute", row: "Institute settings", cols: E },
  { key: "privacy.manage", section: "settings", label: "Handle privacy requests", actions: ["privacy.manage"], reach: "institute", row: "Privacy requests", cols: E },
  { key: "institute.edit", section: "settings", label: "Edit institute details", actions: ["university.update"], reach: "institute", row: "Institute details", cols: E },
];

export const PLATFORM_SECTIONS = [
  { key: "institutes", label: "Institutes" },
  { key: "support", label: "Support" },
  { key: "content", label: "Content" },
  { key: "partners", label: "Partners" },
  { key: "billing", label: "Billing" },
  { key: "analytics", label: "Analytics" },
  { key: "marketplace", label: "Marketplace" },
  // Admin redesign, part 2: what Zinny watches across institutes (Monitor and System).
  { key: "monitor", label: "Monitor" },
] as const;

export const PLATFORM_ABILITIES: readonly Ability[] = [
  { key: "platform.institutes", section: "institutes", label: "Manage institutes", actions: ["platform.manage_universities"], reach: "institute", row: "Institutes", cols: E },
  { key: "platform.licences", section: "institutes", label: "Manage licences", actions: ["platform.licences"], reach: "institute", row: "Licences", cols: E },
  { key: "platform.support", section: "support", label: "Enter institutes through support mode", actions: ["platform.support_mode"], reach: "institute", row: "Support mode", cols: E },
  { key: "platform.content", section: "content", label: "Review course content", actions: ["platform.content_review"], reach: "institute", row: "Course reviews", cols: E },
  // Partners left the team panel; kept (hidden) so roles that hold it still load.
  { key: "platform.partners", section: "partners", label: "Manage sponsors and partners", actions: ["platform.partners"], reach: "institute", row: "Sponsors and partners", cols: ED, hidden: true },
  { key: "platform.finance", section: "billing", label: "Manage Zinny invoices", actions: ["platform.finance"], reach: "institute", row: "Zinny invoices", cols: E },
  // Seat pack prices and sizes, and a licence's user caps set by hand. Adding or removing packs
  // on a licence only needs Manage licences, which this one brings with it.
  {
    key: "platform.seat_pricing",
    section: "billing",
    label: "Edit seat packs and user caps",
    actions: ["platform.seat_pricing"],
    reach: "institute",
    needs: ["platform.licences"],
    row: "Seat packs and user caps",
    cols: E,
  },
  { key: "platform.analytics", section: "analytics", label: "View analytics", actions: ["platform.view_analytics"], reach: "institute", readOnly: true, row: "Analytics", cols: V },
  // The Super Admin's by default; a team role can be given it (the seeded Marketplace Manager).
  { key: "platform.marketplace", section: "marketplace", label: "Decide who sells on the marketplace", actions: ["platform.marketplace"], reach: "institute", row: "Marketplace sellers", cols: E },
  // Admin redesign, part 2 (docs/v2/admin-redesign.md 7.2): the control room, Look inside and Live now, read only.
  { key: "platform.inspect", section: "institutes", label: "Look inside institutes", actions: ["platform.inspect"], reach: "institute", readOnly: true, row: "Look inside", cols: V },
  { key: "platform.activity", section: "monitor", label: "See all activity", actions: ["platform.activity"], reach: "institute", readOnly: true, row: "Activity", cols: V },
  // Watching, and the fixes that go with it: resend a message, retry a delivery or a refund.
  { key: "platform.monitor", section: "monitor", label: "Watch jobs, errors and messages", actions: ["platform.monitor"], reach: "institute", row: "Jobs, errors and messages", cols: E },
];

/**
 * Where an ability's tick shows in the permission grid: the rows (the first is its own) and
 * the columns it fills. An ability without grid details still shows, in a row of its own.
 */
export function gridPlace(a: Pick<Ability, "label" | "readOnly" | "row" | "alsoRows" | "cols">): { rows: string[]; cols: GridColumn[] } {
  const cols = GRID_COLUMNS.filter((c) => a.cols?.includes(c));
  const row = a.row?.trim() || a.label;
  return { rows: [...new Set([row, ...(a.alsoRows ?? [])])], cols: cols.length > 0 ? cols : [a.readOnly ? "view" : "edit"] };
}

/**
 * How far each role that can be edited reaches. Super Admin isn't here, so it can never change.
 * Institute Admin is, but only a Super Admin may change it (services/roles.ts), and what keeps
 * an institute running (role.manage, user.manage_roles) is never switchable.
 */
const ROLE_REACH: Partial<Record<RoleName, Reach>> = {
  institute_admin: "institute",
  board_owner: "institute",
  accounts_fees: "institute",
  custom_institute: "institute",
  hod: "department",
  custom_department: "department",
  permanent_faculty: "batch",
  visiting_faculty: "batch",
};

const PLATFORM_EDITABLE: ReadonlySet<RoleName> = new Set<RoleName>(["account_manager", "content_qa", "finance_admin", "partnerships", "support_agent", "custom_platform"]);

export const CUSTOM_ROLES: ReadonlySet<RoleName> = new Set<RoleName>(["custom_institute", "custom_department", "custom_platform"]);

export const isPlatformKind = (role: RoleName) => PLATFORM_EDITABLE.has(role);
export const isEditableRole = (role: RoleName) => role in ROLE_REACH || PLATFORM_EDITABLE.has(role);
export const reachOf = (role: RoleName): Reach => ROLE_REACH[role] ?? "institute";

const REACH_ORDER: Record<Reach, number> = { institute: 0, department: 1, batch: 2 };

/** Does an ability work for a role of this reach? */
export const worksAt = (ability: Ability, reach: Reach) => REACH_ORDER[ability.reach] >= REACH_ORDER[reach];

const catalogue = (role: RoleName) => (isPlatformKind(role) ? PLATFORM_ABILITIES : INSTITUTE_ABILITIES);

/** Everything that can be saved for this role, including abilities for parts that aren't built yet. */
const switchableFor = (role: RoleName) => catalogue(role).filter((a) => !a.locked && worksAt(a, reachOf(role)));

/** What can be switched on or off for this role. */
export function abilitiesFor(role: RoleName): readonly Ability[] {
  return switchableFor(role).filter((a) => !a.hidden);
}

/**
 * The chosen abilities as actions, with whatever they depend on added. Unknown keys are dropped.
 * Abilities that aren't offered yet (hidden) keep the role's default, since nobody could choose them.
 */
export function actionsForAbilities(role: RoleName, keys: readonly string[]): Action[] {
  const offered = new Map(abilitiesFor(role).map((a) => [a.key, a]));
  const chosen = new Set<string>();
  const add = (key: string) => {
    const a = offered.get(key);
    if (!a || chosen.has(key)) return;
    chosen.add(key);
    a.needs?.forEach(add);
  };
  keys.forEach(add);
  const defaults = new Set<Action>(ROLE_GRANTS[role]);
  const unbuilt = switchableFor(role).filter((a) => a.hidden && a.actions.every((x) => defaults.has(x)));
  return [...new Set([...[...chosen].flatMap((k) => offered.get(k)!.actions), ...unbuilt.flatMap((a) => a.actions)])];
}

/**
 * What a role really grants, given what was saved for it. Everything outside the editor
 * (the basics every role has, and locked actions) comes from the role itself; saved actions
 * count only if the editor could offer them. Undefined means nothing was changed: use
 * ROLE_GRANTS. A custom role with nothing saved gets only its basics, never more.
 */
export function effectiveGrants(role: RoleName, stored: readonly string[] | null | undefined): readonly Action[] | undefined {
  if (!isEditableRole(role)) return undefined;
  if (!stored) return CUSTOM_ROLES.has(role) ? ROLE_GRANTS[role] : undefined;
  const switchable = new Set(catalogue(role).filter((a) => !a.locked).flatMap((a) => a.actions));
  const allowed = new Set<string>(switchableFor(role).flatMap((a) => a.actions));
  const kept = ROLE_GRANTS[role].filter((a) => !switchable.has(a));
  return [...new Set([...kept, ...(stored.filter((a) => allowed.has(a)) as Action[])])];
}

/** The admin panel sections a changed or custom role opens, worked out from what it grants. */
export function sectionAccess(grants: readonly Action[], scope: ScopeType): Partial<Record<SectionKey, Access>> {
  const has = new Set(grants);
  const out: Partial<Record<SectionKey, Access>> = {};
  const scoped = (section: string): Access => (scope === "department" ? "dept" : section === "users" ? "students" : "batches");
  for (const a of INSTITUTE_ABILITIES) {
    if (a.hidden || !a.actions.every((x) => has.has(x))) continue;
    const section = a.section as SectionKey;
    if (scope !== "university") out[section] = scoped(a.section);
    else if (!a.readOnly) out[section] = "full";
    else out[section] ??= "view";
  }
  if (Object.keys(out).length > 0) out.dashboard = scope === "university" ? "view" : scoped("dashboard");
  return out;
}
