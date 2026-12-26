/**
 * Admin panel menu (PRD page 4) and who sees which section (PRD page 3).
 * Hiding a section is only for convenience — every action is still checked
 * on the server by the engine.
 */
import type { AdminArea } from "@/contracts/module";
import type { RoleName } from "@/db/schema";
import { sectionAccess } from "./abilities";
import type { ShellArea, ShellAreaBadge, ShellPage } from "./area-map";
import type { Actor } from "./engine";
import { can, isActive, reach } from "./engine";
import { GRANTS_ONLY_AT, type Action } from "./roles";

export type SectionKey =
  | "dashboard"
  | "arrivals"
  | "live"
  | "products"
  | "marketplace"
  | "users"
  | "leaderboards"
  | "finance"
  | "website"
  | "marketing"
  | "community"
  | "insights"
  | "settings";

/** full = create/edit/delete, view = read only, dept / batches / students = limited to their scope. */
export type Access = "full" | "view" | "dept" | "batches" | "students";

export const ACCESS_LABEL: Record<Access, string> = {
  full: "Full",
  view: "View",
  dept: "Own dept",
  batches: "Own batches",
  students: "Own students",
};

export type MenuSection = {
  key: SectionKey;
  label: string;
  hint: string;
  items: { label: string; href: string }[];
};

export const MENU: MenuSection[] = [
  { key: "dashboard", label: "Dashboard", hint: "Unchanged", items: [{ label: "Overview", href: "" }] },
  // People who paid on the institute's website and have no seat yet (the connect module). Shown to whoever places students.
  { key: "arrivals", label: "Arrivals", hint: "Paid and waiting for a seat", items: [{ label: "Arrivals", href: "/arrivals" }] },
  // Admin redesign, part 6: running classes, attendance and every batch (section key `live`).
  {
    key: "live",
    label: "Live classes",
    hint: "Classes, timetable and attendance",
    items: [
      { label: "Today", href: "/live" },
      { label: "Timetable", href: "/live/timetable" },
      { label: "Batches", href: "/live/batches" },
    ],
  },
  {
    key: "products",
    label: "Products",
    hint: "Everything you sell and teach",
    items: [
      { label: "Courses", href: "/products/courses" },
      { label: "My timetable", href: "/products/timetable" },
      { label: "Tests", href: "/products/tests" },
      { label: "Assignments", href: "/products/assignments" },
      { label: "Learning progress", href: "/products/content" },
      { label: "Certificates", href: "/products/certificates" },
    ],
  },
  {
    key: "marketplace",
    label: "Marketplace",
    hint: "Sell to anyone on Zinny, once Zinny approves",
    items: [
      // The area's home: where the institute applies, and what Zinny decided.
      { label: "Seller status", href: "/marketplace/seller" },
      { label: "Listings", href: "/marketplace" },
      { label: "Combos", href: "/marketplace/combos" },
      { label: "Discount codes", href: "/marketplace/codes" },
    ],
  },
  {
    key: "users",
    label: "Users",
    hint: "Everyone in the institute",
    items: [
      { label: "Administration", href: "/users/administration" },
      { label: "Teaching", href: "/users/teaching" },
      { label: "Students", href: "/users/students" },
      { label: "Join requests", href: "/users/requests" },
      { label: "Departments", href: "/users/departments" },
      { label: "Invitations", href: "/users/invites" },
      { label: "Bulk import", href: "/users/import" },
      { label: "Roles & permissions", href: "/users/roles" },
    ],
  },
  {
    key: "leaderboards",
    label: "Leaderboard",
    hint: "The XP system",
    items: [
      { label: "XP rules", href: "/leaderboards/xp-rules" },
      { label: "Badges", href: "/leaderboards/badges" },
      { label: "Challenges", href: "/leaderboards/challenges" },
      { label: "Leaderboard", href: "/leaderboards" },
    ],
  },
  {
    key: "finance",
    label: "Finance",
    hint: "All money in one place",
    items: [
      { label: "Sales", href: "/finance/sales" },
      { label: "Invoices", href: "/finance/invoices" },
      // Fee plans, and the rules they follow (v2 fees).
      { label: "Fees", href: "/finance/fees" },
      { label: "Reports", href: "/finance/reports" },
    ],
  },
  {
    key: "website",
    label: "Website",
    hint: "Your public site",
    items: [
      { label: "Manage profile", href: "/website/profile" },
      { label: "Website sections", href: "/website/sections" },
    ],
  },
  // Marketing and Community aren't built yet: they keep their keys (roles still carry the access) but have no menu entry.
  { key: "insights", label: "Insights", hint: "Unchanged", items: [{ label: "Insights", href: "/insights" }] },
  {
    key: "settings",
    label: "Settings",
    hint: "Where each institute setting lives",
    items: [
      { label: "All settings", href: "/settings" },
      { label: "Notifications", href: "/settings/notifications" },
      { label: "Website connection", href: "/settings/website" },
      { label: "Seats", href: "/settings/seats" },
      { label: "Privacy", href: "/settings/privacy" },
      { label: "Documents", href: "/choose-plan/documents" },
    ],
  },
];

/** Reports live under Finance, but HODs have no Finance section (PRD page 3): they reach Reports from Insights. */
const REPORTS_ITEM = { label: "Reports", href: "/finance/reports" };

/** PRD page 3, row by row. Missing = no access. */
export const SECTION_ACCESS: Partial<Record<RoleName, Partial<Record<SectionKey, Access>>>> = {
  institute_admin: {
    dashboard: "full",
    live: "full",
    products: "full",
    marketplace: "full",
    users: "full",
    leaderboards: "full",
    finance: "full",
    website: "full",
    marketing: "full",
    community: "full",
    insights: "full",
    settings: "full",
  },
  board_owner: { dashboard: "view", live: "view", products: "view", marketplace: "view", users: "view", finance: "view", insights: "view" },
  accounts_fees: { dashboard: "view", marketplace: "view", finance: "full" },
  hod: {
    dashboard: "dept",
    live: "dept",
    products: "dept",
    marketplace: "dept",
    users: "dept",
    leaderboards: "dept",
    marketing: "dept",
    community: "dept",
    insights: "dept",
  },
  permanent_faculty: { dashboard: "batches", live: "batches", products: "batches", users: "students", leaderboards: "view", community: "full" },
  visiting_faculty: { dashboard: "batches", live: "batches", products: "batches", users: "students" },
};

/** Faculty on at least one batch here: their classes make a timetable of their own. */
function teachesBatches(actor: Actor, universityId: string, now: Date) {
  return actor.assignments.some(
    (a) => isActive(a, now) && a.universityId === universityId && a.scopeType === "batch" && (a.role === "permanent_faculty" || a.role === "visiting_faculty"),
  );
}

const RANK: Record<Access, number> = { full: 5, dept: 4, batches: 3, students: 3, view: 2 };

/** Sections this actor sees, with the strongest access any of their roles gives. */
export function menuFor(actor: Actor, universityId: string, now = new Date()) {
  const best = new Map<SectionKey, Access>();
  for (const a of actor.assignments) {
    if (!isActive(a, now) || a.universityId !== universityId) continue;
    // A changed or custom role opens what it grants. Faculty work in batches, whatever their row says.
    const sections = a.grants ? sectionAccess(a.grants, GRANTS_ONLY_AT[a.role] ? "batch" : a.scopeType) : (SECTION_ACCESS[a.role] ?? {});
    for (const [section, access] of Object.entries(sections) as [SectionKey, Access][]) {
      const cur = best.get(section);
      if (!cur || RANK[access] > RANK[cur]) best.set(section, access);
    }
  }
  // The marketplace opens for whoever may see its sales or sell (admin redesign, part 1), worked
  // out from those two actions rather than from course editing: full when selling across the
  // institute, view when only looking, a department's when either reaches one department.
  best.delete("marketplace");
  const sells = reach(actor, "marketplace.manage", universityId, now);
  const sees = reach(actor, "marketplace.view", universityId, now);
  if (sells.all) best.set("marketplace", "full");
  else if (sells.departmentIds.size > 0 || sees.departmentIds.size > 0) best.set("marketplace", "dept");
  else if (sees.all) best.set("marketplace", "view");
  const reaches = (action: Parameters<typeof reach>[1]) => {
    const r = reach(actor, action, universityId, now);
    return r.all || r.departmentIds.size > 0 || r.batchIds.size > 0;
  };
  // Arrivals is for whoever places students: admins everywhere, a HOD in their own department.
  const admits = reach(actor, "user.admit", universityId, now);
  if (admits.all) best.set("arrivals", "full");
  else if (admits.departmentIds.size > 0) best.set("arrivals", "dept");
  return (
    MENU.filter((s) => best.has(s.key))
      .map((s) => ({ ...s, access: best.get(s.key)! }))
      .map((s) => (s.key === "insights" && !best.has("finance") ? { ...s, items: [...s.items, REPORTS_ITEM] } : s))
      // Faculty see certificates on each course's Certificates tab; the Certificates page is for people who issue them or set up templates.
      .map((s) =>
        s.key === "products" && s.access === "batches" && !reaches("cert.issue") && !reaches("cert.manage")
          ? { ...s, items: s.items.filter((i) => i.href !== "/products/certificates") }
          : s,
      )
      // My timetable is for people who teach batches.
      .map((s) => (s.key === "products" && !teachesBatches(actor, universityId, now) ? { ...s, items: s.items.filter((i) => i.href !== "/products/timetable") } : s))
      // Scoped viewers only get the people lists they can actually use. Faculty find their students on their batch pages.
      .map((s) => {
        if (s.key !== "users") return s;
        if (s.access === "full") return can(actor, "role.manage", { universityId }, now) ? s : { ...s, items: s.items.filter((i) => i.href !== "/users/roles") };
        const keep =
          s.access === "students"
            ? []
            : s.access === "dept"
              ? ["/users/teaching", "/users/students", "/users/requests", "/users/departments", "/users/invites"]
              : ["/users/administration", "/users/teaching", "/users/students", "/users/departments"];
        return { ...s, items: s.items.filter((i) => keep.includes(i.href)) };
      })
      // The website connection (keys, courses to match) is for whoever may manage it: Institute Admin.
      .map((s) => (s.key === "settings" && !can(actor, "connection.manage", { universityId }, now) ? { ...s, items: s.items.filter((i) => i.href !== "/settings/website") } : s))
      .filter((s) => s.items.length > 0)
  );
}

/* ───────────────── The shell's areas (admin redesign, part 5: sections 4.1 and 6.6) ─────────────────
 *
 * `MENU` and `menuFor` above are the menu as it was before the shell; Settings still reads it.
 * The access-parity test (tests/shell/access-parity.test.ts) holds the areas to a written copy
 * of it, and to each page's own guard.
 * The shell itself reads `areasFor`: every area and page is worked out from the actor's
 * actions (reach and can), never from role names, so custom and edited roles get exactly
 * what they grant. Areas sit over today's addresses; Live classes gets its own pages in
 * part 6 (Marketplace has part 7's). Adding a page is one line in its area's `pages`.
 */

/** How far one of the actor's actions reaches in the institute: everywhere, a department, a batch, or not at all. */
export type ReachLevel = "all" | "dept" | "batch" | null;

/** What a page's rule gets: how far each action reaches for this person here. */
export type AreaCtx = {
  /** The strongest reach of `action`. */
  level(action: Action): ReachLevel;
  /** `action` reaches at least `min`: "all" (the whole institute), "dept" (a department or more), "batch" (anything). */
  has(action: Action, min?: "all" | "dept" | "batch"): boolean;
  /** Teaches a batch of their own (batch.teach on a batch), whatever else reaches further: a HOD who also teaches one. */
  teachesBatch: boolean;
};

export type AreaPageDef = Omit<ShellPage, "count"> & {
  /**
   * The action the page's own service checks (or any of several): the access-parity test holds
   * every page shown to someone to it. `needs` defaults to holding it anywhere. Null for a page
   * open to everyone in the panel (Home), which shows only beside another area.
   */
  action: Action | readonly Action[] | null;
  needs?: (c: AreaCtx) => boolean;
  /**
   * For a page below the area's first page ("/live/settings" under "/live"): someone who can't
   * open it still gets it as a hidden page, so its address (where the page says who may use it)
   * reads as itself in the crumbs, not as the area's first page highlighted.
   */
  claimWhenDenied?: true;
};

export type AreaDef = {
  key: AdminArea;
  label: string;
  icon: string;
  foot?: boolean;
  /** Actions that change things in this area: one of them across the institute is full access. */
  writes: readonly Action[];
  /** Actions that only look. */
  reads: readonly Action[];
  pages: readonly AreaPageDef[];
};

const MARKETPLACE: readonly Action[] = ["marketplace.view", "marketplace.manage"];

/** The marketplace's pages: for whoever sees its sales or sells, across the institute or in a department (the module's sellerGate). */
function seesMarketplace(c: AreaCtx) {
  return MARKETPLACE.some((a) => c.has(a, "dept"));
}

/** The institute admin panel's areas, in rail order (4.1). */
/** The actions behind People › Admissions' queues (see admissionsInReach). */
export const ADMISSIONS_ACTIONS = ["user.admit", "website.manage", "enrolment.approve", "batch.switch.decide"] as const satisfies readonly Action[];

export const AREAS: readonly AreaDef[] = [
  {
    key: "home",
    label: "Home",
    icon: "home",
    writes: [],
    reads: [],
    pages: [
      { key: "overview", label: "Overview", href: "", icon: "home", keywords: ["Dashboard", "Home"], action: null, needs: () => true },
      // Faculty reach "My public profile" from the account menu.
      { key: "my-profile", label: "My public profile", href: "/website/profile/me", icon: "user", keywords: ["My profile page"], action: null, hidden: true, needs: () => true },
      // Admin redesign, part 12a (4.3): what was sent to batches, for the people who send it.
      { key: "announcements", label: "Announcements", href: "/announcements", icon: "mail", keywords: ["Send an announcement", "Notice", "Message students"], action: "batch.teach" },
    ],
  },
  {
    key: "live",
    label: "Live classes",
    icon: "live",
    writes: ["live.manage", "attendance.mark", "batch.create", "batch.update"],
    reads: ["batch.view", "attendance.view"],
    pages: [
      { key: "today", label: "Today", href: "/live", icon: "calendar", keywords: ["Live classes", "Classes today", "Start class", "Take attendance"], action: "batch.view" },
      // Every class in reach (part 6); the old My timetable redirects here with "Only my classes" on.
      { key: "timetable", label: "Timetable", href: "/live/timetable", icon: "clock", keywords: ["My timetable", "Schedule", "Week", "Month"], match: ["/products/timetable"], action: "batch.view" },
      // Every batch across all courses, each batch's workspace and each class's page (part 8); the old batch addresses redirect here.
      { key: "batches", label: "Batches", href: "/live/batches", icon: "list", keywords: ["All batches", "New batch", "Seats"], match: ["/products/batches", "/live/classes"], action: "batch.view" },
      // Part 8: attendance across batches, class recordings, changes and holidays, and the area's settings.
      { key: "attendance", label: "Attendance", href: "/live/attendance", icon: "check", keywords: ["Attendance report", "Below threshold", "Send alerts"], action: "attendance.view" },
      { key: "recordings", label: "Class recordings", href: "/live/recordings", icon: "file", keywords: ["Recordings", "Recording links"], action: "attendance.view" },
      { key: "changes", label: "Changes and holidays", href: "/live/changes", icon: "calendar", keywords: ["Holiday", "Add a holiday", "Cancel classes", "Class changes"], action: "batch.update", needs: (c) => c.has("batch.update", "dept"), claimWhenDenied: true },
      { key: "settings", label: "Settings", href: "/live/settings", icon: "settings", keywords: ["Attendance threshold", "Minimum attendance"], action: "attendance.view", needs: (c) => c.has("attendance.view", "all"), claimWhenDenied: true },
    ],
  },
  {
    key: "people",
    label: "People",
    icon: "people",
    writes: ["user.manage_roles", "user.admit", "user.import"],
    reads: ["user.view"],
    // Admin redesign, part 12a (4.5): Admissions holds every queue (the old Arrivals, Join requests and
    // Enquiries pages redirect into it); Staff is one list instead of Administration and Teaching.
    pages: [
      { key: "students", label: "Students", href: "/users/students", group: "Students", icon: "student", keywords: ["Learners", "Users"], action: "user.view", needs: (c) => c.has("user.view", "dept") },
      { key: "admissions", label: "Admissions", href: "/users/admissions", group: "Students", icon: "inbox", keywords: ["Paid, no seat yet", "Arrivals", "Asked to join", "Join requests", "Asked for a seat", "Asked to switch batch", "Enquiries", "Waiting for a seat"], match: ["/arrivals", "/users/requests", "/website/sections/enquiries"], action: ADMISSIONS_ACTIONS, needs: admissionsInReach },
      { key: "parents", label: "Parents", href: "/users/parents", group: "Students", icon: "people", keywords: ["Guardians", "Link a parent"], action: "user.view", needs: (c) => c.has("user.view", "all") },
      { key: "import", label: "Import", href: "/users/import", group: "Students", icon: "upload", keywords: ["Bulk import", "Import students", "CSV"], action: "user.import", needs: (c) => c.has("user.import", "all") },
      { key: "staff", label: "Staff", href: "/users/staff", group: "Staff", icon: "teach", keywords: ["Administration", "Teaching", "Faculty", "Teachers", "Admins", "Office", "Change role"], match: ["/users/[group]"], action: "user.view", needs: (c) => c.has("user.view", "dept") },
      { key: "departments", label: "Departments", href: "/users/departments", group: "Staff", icon: "building", keywords: ["HOD", "Head of department"], action: "user.view", needs: (c) => c.has("user.view", "dept") },
      { key: "invites", label: "Invitations", href: "/users/invites", group: "Staff", icon: "mail", keywords: ["Invite staff", "Resend invitation"], action: "user.manage_roles", needs: (c) => c.has("user.manage_roles", "dept") },
      { key: "roles", label: "Roles and permissions", href: "/users/roles", group: "Staff", icon: "shield", keywords: ["Roles & permissions", "Custom role", "Access"], action: "role.manage", needs: (c) => c.has("role.manage", "all") },
    ],
  },
  {
    key: "courses",
    label: "Courses",
    icon: "courses",
    writes: ["course.create", "course.update", "batch.create", "batch.update", "assess.manage", "assignment.manage", "content.manage"],
    reads: ["course.view"],
    pages: [
      { key: "all", label: "All courses", href: "/products/courses", group: "Courses", icon: "courses", keywords: ["Products", "New course"], action: "course.view" },
      { key: "progress", label: "Progress", href: "/products/content", group: "Courses", icon: "progress", keywords: ["Learning progress", "Lessons", "Content"], action: "content.view_progress" },
      { key: "tests", label: "Tests", href: "/products/tests", group: "Assessments", icon: "test", keywords: ["Exams", "Quizzes", "Results"], action: "assess.view_results" },
      { key: "pool", label: "Question pool", href: "/products/tests/pool", group: "Assessments", icon: "list", keywords: ["Questions", "Question bank"], action: "assess.manage" },
      { key: "grading", label: "Grading", href: "/products/tests/grading", group: "Assessments", icon: "check", keywords: ["To grade", "Marking"], action: "assess.grade" },
      { key: "assignments", label: "Assignments", href: "/products/assignments", group: "Assessments", icon: "file", keywords: ["Homework", "Submissions"], action: "assignment.view" },
      // Admin redesign, part 12d (4.6): polls across courses, for the people who run them.
      { key: "polls", label: "Polls", href: "/products/polls", group: "Assessments", icon: "chart", keywords: ["Votes", "Questions for students"], action: "poll.manage" },
      // Faculty see certificates on each course's Certificates tab; this page is for people who issue them or set up templates.
      { key: "certificates", label: "Certificates", href: "/products/certificates", group: "Recognition", icon: "award", keywords: ["Templates", "Issued"], action: "cert.view", needs: (c) => c.has("cert.view", "dept") || c.has("cert.issue") || c.has("cert.manage") },
      { key: "leaderboard", label: "Leaderboard", href: "/leaderboards", group: "Recognition", icon: "trophy", keywords: ["Ranking", "XP"], action: "leaderboard.view" },
      { key: "xp-rules", label: "XP rules", href: "/leaderboards/xp-rules", group: "Recognition", icon: "spark", keywords: ["Points", "XP"], action: "leaderboard.view" },
      { key: "badges", label: "Badges", href: "/leaderboards/badges", group: "Recognition", icon: "badge", keywords: ["XP"], action: "leaderboard.view" },
      { key: "challenges", label: "Challenges", href: "/leaderboards/challenges", group: "Recognition", icon: "flag", keywords: ["XP"], action: "leaderboard.view" },
    ],
  },
  {
    key: "finance",
    label: "Finance",
    icon: "finance",
    writes: ["finance.manage", "finance.refund"],
    reads: ["finance.view"],
    // Admin redesign, part 12b (4.7): an Overview first, Sales renamed Orders, and a Refunds queue.
    // Reports moved to Insights, invoice settings to Settings › Invoices and GST.
    pages: [
      { key: "overview", label: "Overview", href: "/finance", icon: "chart", keywords: ["Finance", "Collected", "Revenue", "Outstanding fees", "Money"], action: "finance.view", needs: (c) => c.has("finance.view", "all") },
      { key: "orders", label: "Orders", href: "/finance/sales", icon: "cart", keywords: ["Sales", "Payments", "Channel", "Export"], action: "finance.view", needs: (c) => c.has("finance.view", "all") },
      { key: "invoices", label: "Invoices", href: "/finance/invoices", icon: "invoice", keywords: ["Bills", "Categories", "Create an invoice"], action: "finance.view", needs: (c) => c.has("finance.view", "all") },
      { key: "fees", label: "Fees", href: "/finance/fees", icon: "money", keywords: ["Fee plans", "Dues", "Instalments", "Record a payment"], action: "finance.view", needs: (c) => c.has("finance.view", "all") },
      { key: "refunds", label: "Refunds", href: "/finance/refunds", icon: "money", keywords: ["Refunds due", "Failed refunds", "Retry"], action: "finance.view", needs: (c) => c.has("finance.view", "all") },
    ],
  },
  {
    key: "marketplace",
    label: "Marketplace",
    icon: "store",
    writes: ["marketplace.manage"],
    reads: ["marketplace.view"],
    // The marketplace module's pages (part 7, 4.8). Each opens for whoever sees the marketplace
    // across the institute or in a department (sellerGate); the Overview sends an institute that
    // isn't selling yet to Seller status.
    pages: [
      // The old address of a listing (/marketplace/[id]) redirects before anything is drawn.
      { key: "overview", label: "Overview", href: "/marketplace", icon: "store", keywords: ["Marketplace", "Sell", "Needs you", "New listing"], action: MARKETPLACE, needs: seesMarketplace },
      // Combos are a kind of listing now; the old marketplace pages under Courses (products) redirect here.
      { key: "listings", label: "Listings", href: "/marketplace/listings", icon: "tag", keywords: ["Recorded course", "Combos", "Bundles", "On sale", "Products"], match: ["/marketplace/combos", "/products/marketplace"], action: MARKETPLACE, needs: seesMarketplace },
      { key: "codes", label: "Discount codes", href: "/marketplace/codes", icon: "ticket", keywords: ["Coupons", "Promo codes", "New discount code"], action: MARKETPLACE, needs: seesMarketplace },
      { key: "orders", label: "Orders", href: "/marketplace/orders", icon: "cart", keywords: ["Marketplace orders", "Marketplace sales"], action: MARKETPLACE, needs: seesMarketplace },
      { key: "buyers", label: "Buyers", href: "/marketplace/buyers", icon: "people", keywords: ["Marketplace learners", "Customers"], action: MARKETPLACE, needs: seesMarketplace },
      { key: "analytics", label: "Analytics", href: "/marketplace/analytics", icon: "chart", keywords: ["Marketplace analytics", "Net sales", "Conversion"], action: MARKETPLACE, needs: seesMarketplace },
      { key: "storefront", label: "Storefront", href: "/marketplace/storefront", icon: "layout", keywords: ["Storefront", "Logo", "About"], action: MARKETPLACE, needs: seesMarketplace },
      { key: "seller", label: "Seller status", href: "/marketplace/seller", icon: "shield", keywords: ["Apply to sell", "Selling", "Application"], action: MARKETPLACE, needs: seesMarketplace },
    ],
  },
  {
    key: "website",
    label: "Website",
    icon: "website",
    writes: ["website.manage", "connection.manage"],
    reads: [],
    pages: [
      { key: "profile", label: "Profile", href: "/website/profile", group: "Hosted by Zinny", icon: "user", keywords: ["Manage profile", "About"], action: "website.manage", needs: (c) => c.has("website.manage", "all") },
      { key: "builder", label: "Home page", href: "/website/profile/builder", group: "Hosted by Zinny", icon: "layout", keywords: ["Builder", "Website builder"], action: "website.manage", needs: (c) => c.has("website.manage", "all") },
      { key: "sections", label: "Sections", href: "/website/sections", group: "Hosted by Zinny", icon: "list", keywords: ["Website sections", "Blog", "Gallery", "Enquiries", "Reviews"], action: "website.manage", needs: (c) => c.has("website.manage", "all") },
      { key: "faculty", label: "Faculty profiles", href: "/website/profile/faculty", group: "Hosted by Zinny", icon: "teach", keywords: ["Teachers on the website"], action: "website.manage", needs: (c) => c.has("website.manage", "all") },
      { key: "connection", label: "Connection", href: "/settings/website", group: "Your own site", icon: "link", keywords: ["Website connection", "API key", "Own website"], action: "connection.manage", needs: (c) => c.has("connection.manage", "all") },
    ],
  },
  {
    key: "insights",
    label: "Insights",
    icon: "insights",
    writes: [],
    reads: ["insights.view", "finance.view", "audit.view"],
    pages: [
      { key: "overview", label: "Overview", href: "/insights", icon: "chart", keywords: ["Insights", "Analytics"], action: "insights.view" },
      // Moved from Finance (admin redesign 4.10); each report keeps its own permission.
      { key: "reports", label: "Reports", href: "/insights/reports", icon: "report", keywords: ["Download", "CSV", "Export", "Finance reports"], match: ["/finance/reports"], action: ["finance.view", "insights.view"], needs: (c) => c.has("finance.view", "all") || c.has("insights.view") },
      // The institute's own audit log (part 12c), with Zinny's visits.
      { key: "activity", label: "Activity log", href: "/insights/activity", icon: "list", keywords: ["Audit log", "History", "Who changed", "Zinny visits", "Support mode"], action: "audit.view", needs: (c) => c.has("audit.view", "all") },
    ],
  },
  {
    key: "settings",
    label: "Settings",
    icon: "settings",
    foot: true,
    writes: ["settings.manage", "privacy.manage", "university.update"],
    // Finance staff read Plan and usage (the plan and Zinny's bills) and Invoices and GST.
    reads: ["finance.view"],
    // Admin redesign, part 12c (4.11). The attendance threshold lives in Live classes › Settings (part 8).
    pages: [
      // The summary of every setting opens for whoever may change an institute-wide setting, as the menu before the shell had it.
      { key: "all", label: "Overview", href: "/settings", icon: "settings", keywords: ["All settings", "Settings"], action: ["settings.manage", "privacy.manage", "university.update"], needs: settingsSection },
      { key: "institute", label: "Institute details", href: "/settings/institute", icon: "building", keywords: ["Name", "Legal name", "Address", "GSTIN", "Logo", "Colour"], action: "university.update", needs: (c) => c.has("university.update", "all") },
      // seatAccess: the people who run the institute, and its finance staff, read the plan and the bills.
      { key: "plan", label: "Plan and usage", href: "/settings/seats", icon: "meter", keywords: ["Seats", "Licence", "Renew", "Choose a plan"], match: ["/choose-plan"], action: ["settings.manage", "finance.view"], needs: (c) => c.has("settings.manage", "all") || c.has("finance.view", "all") },
      { key: "joining", label: "Sign-in and joining", href: "/settings/joining", icon: "user", keywords: ["Joining code", "Sign-in options", "Phone sign-in", "Student sign-up"], action: "settings.manage", needs: (c) => c.has("settings.manage", "all") },
      { key: "students", label: "Student records", href: "/settings/students", icon: "student", keywords: ["Student ID", "Student ID format"], action: "settings.manage", needs: (c) => c.has("settings.manage", "all") },
      { key: "invoices", label: "Invoices and GST", href: "/settings/invoices", icon: "invoice", keywords: ["Invoice settings", "GST", "SAC code", "Invoice footer"], match: ["/finance/sales/settings"], action: "finance.view", needs: (c) => c.has("finance.view", "all") },
      // Everyone keeps their own choices under My notifications (the account menu).
      { key: "notifications", label: "Notifications", href: "/settings/notifications", icon: "bell", keywords: ["Email", "SMS", "WhatsApp"], action: "settings.manage", needs: (c) => c.has("settings.manage", "all") },
      { key: "privacy", label: "Privacy", href: "/settings/privacy", icon: "lock", keywords: ["DPDP", "Data requests"], action: "privacy.manage", needs: (c) => c.has("privacy.manage", "all") },
      { key: "documents", label: "Documents", href: "/choose-plan/documents", icon: "file", keywords: ["KYC", "PAN", "GST certificate"], action: "settings.manage", needs: (c) => c.has("settings.manage", "all") },
    ],
  },
];

/**
 * People › Admissions opens for anyone who works in one of its queues: join requests and
 * students' departments (user.admit), enquiries (website.manage), seat requests (enrolment.approve)
 * and batch switches (batch.switch.decide), each across a department or more. The admin layout
 * uses the same rule for the People badge, and the page's queues follow the same actions, so a
 * website-only role sees Enquiries and the badge always equals the queues.
 */
export function admissionsInReach(c: AreaCtx) {
  return c.has("user.admit", "dept") || c.has("website.manage", "dept") || c.has("enrolment.approve", "dept") || c.has("batch.switch.decide", "dept");
}

/** The Settings area, as the menu before the shell had it: whoever may change an institute-wide setting. */
function settingsSection(c: AreaCtx) {
  return c.has("settings.manage", "all") || c.has("privacy.manage", "all") || c.has("university.update", "all");
}

/** A page's actions as a list (none for a page open to everyone in the panel). */
export const actionsOf = (a: AreaPageDef["action"]): readonly Action[] => (a === null ? [] : typeof a === "string" ? [a] : a);

const LEVEL_RANK: Record<Exclude<ReachLevel, null>, number> = { all: 3, dept: 2, batch: 1 };

export const REACH_LABEL = { full: undefined, view: "View only", dept: "Own department", batches: "Own batches" } as const;

/** The context a page's rule reads, from the actor's actions here today. */
export function areaCtx(actor: Actor, universityId: string, now = new Date()): AreaCtx {
  const memo = new Map<Action, ReachLevel>();
  const level = (action: Action): ReachLevel => {
    if (!memo.has(action)) {
      const r = reach(actor, action, universityId, now);
      memo.set(action, r.all ? "all" : r.departmentIds.size > 0 ? "dept" : r.batchIds.size > 0 ? "batch" : null);
    }
    return memo.get(action)!;
  };
  // The timetable lists the batches someone teaches as a batch's own faculty (src/server/services/timetable.ts).
  const teachesBatch = reach(actor, "batch.teach", universityId, now).batchIds.size > 0;
  return {
    level,
    has: (action, min = "batch") => {
      const l = level(action);
      return l !== null && LEVEL_RANK[l] >= LEVEL_RANK[min];
    },
    teachesBatch,
  };
}

/** How far this person reaches in an area: full, view only, their department or their batches. */
export function areaReach(def: AreaDef, c: AreaCtx): keyof typeof REACH_LABEL {
  if (def.writes.some((a) => c.has(a, "all"))) return "full";
  // An area that only shows (Insights) is full for someone who changes things across the
  // institute elsewhere, and view only for someone who only looks (Board).
  if (def.writes.length === 0 && def.reads.some((a) => c.has(a, "all")) && AREAS.some((d) => d.writes.some((a) => c.has(a, "all")))) return "full";
  const all = [...def.writes, ...def.reads];
  if (def.reads.some((a) => c.has(a, "all"))) return "view";
  if (all.some((a) => c.has(a, "dept"))) return "dept";
  if (all.some((a) => c.has(a, "batch"))) return "batches";
  return "full";
}

export type AreasOptions = {
  /** Counts on pages, by "area/page" key: `{ "people/paid": 3 }`. */
  counts?: Record<string, number | undefined>;
  /** Rail badges, by area. */
  badges?: Partial<Record<AdminArea, ShellAreaBadge>>;
  now?: Date;
};

/**
 * The areas this person sees, each with the pages their actions open, in rail order. An area
 * with no page for them is left out. Home's reach is the strongest of the others.
 */
export function areasFor(actor: Actor, universityId: string, opts: AreasOptions = {}): ShellArea[] {
  const c = areaCtx(actor, universityId, opts.now);
  const shown: ShellArea[] = [];
  for (const def of AREAS) {
    const allowed = (p: AreaPageDef) => (p.needs ? p.needs(c) : actionsOf(p.action).some((a) => c.has(a)));
    const pages = def.pages
      .filter((p) => allowed(p) || p.claimWhenDenied)
      .map<ShellPage>((p) => ({
        key: p.key,
        label: p.label,
        href: p.href,
        group: p.group,
        icon: p.icon,
        keywords: allowed(p) ? p.keywords : undefined,
        match: p.match,
        hidden: p.hidden || !allowed(p) || undefined,
        count: allowed(p) ? opts.counts?.[`${def.key}/${p.key}`] || undefined : undefined,
      }));
    if (pages.filter((p) => !p.hidden).length === 0) continue;
    const first = pages.find((p) => !p.hidden)!;
    const r = def.key === "home" ? null : areaReach(def, c);
    shown.push({ key: def.key, label: def.label, icon: def.icon, foot: def.foot, href: first.href, reach: r ? REACH_LABEL[r] : undefined, badge: opts.badges?.[def.key], pages });
  }
  // Home opens beside another area only: someone with nothing else here has no admin panel.
  if (shown.every((a) => a.key === "home")) return [];
  // Home: the strongest reach anywhere else.
  const home = shown.find((a) => a.key === "home");
  if (home) {
    const reaches = AREAS.filter((d) => d.key !== "home" && shown.some((a) => a.key === d.key)).map((d) => areaReach(d, c));
    const order = ["full", "view", "dept", "batches"] as const;
    const best = order.find((o) => reaches.includes(o)) ?? "full";
    home.reach = REACH_LABEL[best];
  }
  return shown;
}
