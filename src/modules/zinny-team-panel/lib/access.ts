/**
 * Who on the Zinny team may open which part of /platform (contracts.md section 9).
 * Hiding a section is only for convenience: every service function checks again.
 */
import { assertPlatform, canPlatform, type Action, type Actor } from "@/server/core";
import type { ShellArea, ShellPage } from "@/server/authz/area-map";
import { ForbiddenError } from "@/server/errors";

/**
 * What opens a part of the panel. `platform.partners` isn't here: Partners was taken out of
 * the panel, so that permission on its own no longer opens anything.
 */
export const PLATFORM_ACTIONS = [
  "platform.manage_universities",
  "platform.support_mode",
  "platform.licences",
  "platform.content_review",
  "platform.finance",
  "platform.view_analytics",
  // Who sells on the marketplace (admin redesign, part 1): the Super Admin, and any team role
  // given it (the seeded Marketplace Manager, part 2).
  "platform.marketplace",
  // Admin redesign, part 2: their pages come in later parts, but whoever holds one already
  // opens the panel (Home) with it.
  "platform.inspect",
  "platform.activity",
  "platform.monitor",
] as const satisfies readonly Action[];

export type PlatformAction = (typeof PLATFORM_ACTIONS)[number];

function activeNow(a: { startsAt: Date; endsAt: Date | null }, now: Date) {
  return a.startsAt <= now && (a.endsAt === null || a.endsAt > now);
}

/** Holds at least one Zinny team role. */
export function isZinnyTeam(actor: Actor): boolean {
  return PLATFORM_ACTIONS.some((a) => canPlatform(actor, a));
}

/** Super Admin is the only role that manages the Zinny team itself. */
export function isSuperAdmin(actor: Actor, now = new Date()): boolean {
  return actor.assignments.some((a) => a.scopeType === "platform" && a.role === "super_admin" && activeNow(a, now));
}

export function assertSuperAdmin(actor: Actor) {
  if (!isSuperAdmin(actor)) throw new ForbiddenError("Only a Super Admin can manage the Zinny team.");
}

/** Content QA works the review queue; Account Managers can read the flags to follow up with universities. */
export function canSeeContentFlags(actor: Actor): boolean {
  return canPlatform(actor, "platform.content_review") || canPlatform(actor, "platform.manage_universities");
}

export function assertSeeContentFlags(actor: Actor) {
  if (!canSeeContentFlags(actor)) throw new ForbiddenError();
}

export { assertPlatform, canPlatform };

/* ─────────────────────────── The panel's areas (admin redesign 3.2, part 5) ─────────────────────────── */

type PageDef = Omit<ShellPage, "count"> & { allowed: (actor: Actor) => boolean };
type AreaDef = { key: string; label: string; icon: string; foot?: boolean; pages: PageDef[]; reach?: (actor: Actor) => string | undefined };

const can = (action: PlatformAction) => (actor: Actor) => canPlatform(actor, action);
const canAny =
  (...actions: PlatformAction[]) =>
  (actor: Actor) =>
    actions.some((a) => canPlatform(actor, a));

/**
 * The Zinny team panel's areas in rail order, over today's addresses. Each page opens for
 * whoever holds the action its own page checks; Super Admin-only pages (no platform action
 * names them) check the Super Admin role, as their services do. Adding a page is one line.
 */
export const PLATFORM_AREAS: readonly AreaDef[] = [
  { key: "home", label: "Home", icon: "home", pages: [{ key: "overview", label: "Overview", href: "", icon: "home", keywords: ["Home", "Dashboard", "Today", "Alerts"], allowed: isZinnyTeam }] },
  {
    key: "institutes",
    label: "Institutes",
    icon: "institutes",
    pages: [
      { key: "all", label: "All institutes", href: "/institutes", icon: "building", keywords: ["Institutes", "Universities", "Control room", "New institute"], allowed: can("platform.manage_universities") },
      { key: "signups", label: "Sign-ups", href: "/signups", icon: "inbox", keywords: ["Self sign-ups", "KYC", "Trial"], allowed: can("platform.manage_universities") },
      { key: "support", label: "Support sessions", href: "/support", icon: "support", keywords: ["Support mode", "Help an institute"], allowed: can("platform.support_mode") },
    ],
  },
  // The marketplace module's pages (part 7, 3.2): whoever holds the action each page checks, never a role check.
  {
    key: "marketplace",
    label: "Marketplace",
    icon: "store",
    pages: [
      // The figures read with platform.view_analytics too.
      { key: "overview", label: "Overview", href: "/marketplace", icon: "store", keywords: ["Marketplace", "Marketplace sales", "Top sellers"], allowed: canAny("platform.marketplace", "platform.view_analytics") },
      { key: "sellers", label: "Sellers", href: "/marketplace/sellers", icon: "shield", keywords: ["Selling requests", "Review sellers", "Applications"], allowed: can("platform.marketplace") },
      // Finance reads every marketplace order.
      { key: "orders", label: "Orders", href: "/marketplace/orders", icon: "cart", keywords: ["Marketplace orders", "Marketplace sales"], allowed: canAny("platform.marketplace", "platform.finance") },
      { key: "buyers", label: "Buyers", href: "/marketplace/buyers", icon: "people", keywords: ["Marketplace learners", "Buyers"], allowed: can("platform.marketplace") },
    ],
  },
  {
    key: "monitor",
    label: "Monitor",
    icon: "monitor",
    // Monitor › Activity moves to /platform/monitor/activity in part 11; today's log checks support mode.
    pages: [{ key: "activity", label: "Activity", href: "/support/log", icon: "clock", keywords: ["Activity log", "Audit", "History", "Who did what"], allowed: can("platform.support_mode") }],
  },
  {
    key: "people",
    label: "People",
    icon: "people",
    pages: [
      { key: "accounts", label: "Accounts", href: "/people", icon: "people", keywords: ["Users", "People", "Sign in as", "Password"], allowed: isSuperAdmin },
      { key: "privacy", label: "Privacy requests", href: "/privacy", group: "Privacy", icon: "lock", keywords: ["DPDP", "Consent", "Erasure"], allowed: can("platform.manage_universities") },
      { key: "breaches", label: "Breach register", href: "/privacy/breaches", group: "Privacy", icon: "warn", keywords: ["Breach", "Incident"], allowed: can("platform.manage_universities") },
    ],
  },
  // What Zinny sells, to whom, and how it gets paid.
  {
    key: "billing",
    label: "Billing",
    icon: "billing",
    pages: [
      { key: "plans", label: "Plans and prices", href: "/plans", icon: "stack", keywords: ["Plans", "Pricing"], allowed: can("platform.licences") },
      { key: "licences", label: "Licences", href: "/licences", icon: "meter", keywords: ["Renewals", "Caps", "Seats"], allowed: can("platform.licences") },
      { key: "invoices", label: "Invoices", href: "/billing", icon: "invoice", keywords: ["Zinny invoices", "GST", "Overdue"], allowed: can("platform.finance") },
      { key: "fees", label: "Fee rules", href: "/fees", icon: "money", keywords: ["Fees", "Late fee", "Reminders", "Concessions"], allowed: can("platform.finance") },
      { key: "settings", label: "Billing settings", href: "/billing/settings", icon: "settings", keywords: ["Seat packs", "GSTIN"], allowed: (a) => isSuperAdmin(a) || canPlatform(a, "platform.finance") || canPlatform(a, "platform.seat_pricing") },
    ],
  },
  // Account Managers read the flags to follow up with institutes.
  {
    key: "content",
    label: "Content",
    icon: "content",
    pages: [{ key: "review", label: "Course review", href: "/content", icon: "check", keywords: ["Content review", "Flags", "Flagged"], allowed: canSeeContentFlags }],
    reach: (actor) => (canPlatform(actor, "platform.content_review") ? undefined : "View only"),
  },
  { key: "analytics", label: "Analytics", icon: "analytics", pages: [{ key: "overview", label: "Overview", href: "/analytics", icon: "chart", keywords: ["Analytics", "Growth", "Revenue", "Usage"], allowed: can("platform.view_analytics") }] },
  // Every table in the database, for Super Admins only (see data-console.ts).
  { key: "system", label: "System", icon: "system", foot: true, pages: [{ key: "data", label: "Data console", href: "/data", icon: "data", keywords: ["Data", "Database", "Tables"], allowed: isSuperAdmin }] },
  {
    key: "team",
    label: "Team",
    icon: "team",
    foot: true,
    pages: [
      { key: "members", label: "Members", href: "/team", icon: "people", keywords: ["Team and roles", "Invite a team member"], allowed: isSuperAdmin },
      { key: "roles", label: "Roles and permissions", href: "/roles", icon: "shield", keywords: ["Roles & permissions", "Custom role"], allowed: isSuperAdmin },
    ],
  },
];

/**
 * The words people use for each page, beyond its label and old names (keywords above), so the
 * command palette finds Billing settings for "gst" and Sign-ups for "kyc". By address under
 * /platform.
 */
const SEARCH_WORDS: Record<string, string[]> = {
  "": ["summary", "today", "alerts"],
  "/institutes": ["university", "universities", "college", "school", "tenant", "customer", "client", "suspend", "trial", "status"],
  "/signups": ["signup", "sign up", "kyc", "pan", "tax number", "documents", "verify", "verification", "extend trial", "approve", "reject", "onboarding"],
  "/plans": ["plan", "tier", "pilot", "standard", "enterprise", "gst rate", "seat price"],
  "/licences": ["licence", "license", "renewal", "expiry", "expire", "modules", "students cap", "staff cap"],
  "/billing": ["invoice", "gst", "tax", "payment", "paid", "unpaid", "overdue", "receipt", "collect"],
  "/billing/settings": ["gst", "gstin", "tax", "seat", "pack", "seat pack", "seller", "invoice prefix", "numbering", "terms", "extra seats"],
  "/fees": ["fee", "instalment", "installment", "template", "concession", "scholarship", "sibling", "late fee", "fine", "penalty", "reminder", "dues", "grace"],
  "/people": ["person", "student", "teacher", "admin", "account", "email", "phone", "role", "invite"],
  "/support": ["help", "impersonate", "view as", "debug", "session", "ticket"],
  "/support/log": ["audit", "log", "trail", "who did", "changes"],
  "/content": ["review", "flag", "moderation", "qa", "copyright", "abuse", "report"],
  "/privacy": ["consent", "request", "erase", "erasure", "delete my data", "access request", "data principal"],
  "/privacy/breaches": ["incident", "leak", "dpdp", "notify", "security", "data board"],
  "/analytics": ["stats", "metrics", "charts", "report", "reports"],
  "/data": ["data console", "sql", "records", "edit data"],
  "/team": ["staff", "members", "super admin", "access", "employees"],
  "/roles": ["permission", "permissions", "access", "rbac"],
};

/** The areas this team member sees, with the pages their actions open; an area with none is left out. */
export function platformAreasFor(actor: Actor): ShellArea[] {
  const out: ShellArea[] = [];
  for (const a of PLATFORM_AREAS) {
    const pages = a.pages.filter((p) => p.allowed(actor)).map<ShellPage>((p) => ({ key: p.key, label: p.label, href: p.href, group: p.group, icon: p.icon, keywords: [...(p.keywords ?? []), ...(SEARCH_WORDS[p.href] ?? [])], match: p.match, hidden: p.hidden }));
    const first = pages.find((p) => !p.hidden);
    if (!first) continue;
    out.push({ key: a.key, label: a.label, icon: a.icon, foot: a.foot, href: first.href, reach: a.reach?.(actor), pages });
  }
  return out;
}
