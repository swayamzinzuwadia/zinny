/**
 * Who on the Zinny team may open which part of /platform (contracts.md section 9).
 * Hiding a section is only for convenience: every service function checks again.
 */
import { assertPlatform, canPlatform, type Action, type Actor } from "@/server/core";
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

/* ─────────────────────────── Navigation ─────────────────────────── */

export type PlatformNavItem = { label: string; href: string };
export type PlatformNavSection = { key: string; label: string; access?: string; items: PlatformNavItem[] };

type Entry = { label: string; href: string; allowed: (actor: Actor) => boolean };
type Section = { key: string; label: string; entries: Entry[]; access?: (actor: Actor) => string | undefined };

const can = (action: PlatformAction) => (actor: Actor) => canPlatform(actor, action);

const SECTIONS: Section[] = [
  { key: "overview", label: "Overview", entries: [{ label: "Home", href: "", allowed: isZinnyTeam }] },
  { key: "universities", label: "Institutes", entries: [{ label: "Institutes", href: "/institutes", allowed: can("platform.manage_universities") }] },
  // Who may sell on the marketplace (the marketplace module's pages, admin redesign part 1):
  // whoever holds the action, never a role check, so the Marketplace Manager decides here too.
  { key: "marketplace", label: "Marketplace", entries: [{ label: "Sellers", href: "/marketplace/sellers", allowed: can("platform.marketplace") }] },
  // What Zinny sells, to whom, and how it gets paid: one place for plans, licences and invoices.
  {
    key: "billing",
    label: "Plans and billing",
    entries: [
      { label: "Plans and prices", href: "/plans", allowed: can("platform.licences") },
      { label: "Licences", href: "/licences", allowed: can("platform.licences") },
      { label: "Invoices", href: "/billing", allowed: can("platform.finance") },
      { label: "Billing settings", href: "/billing/settings", allowed: (a) => isSuperAdmin(a) || canPlatform(a, "platform.finance") || canPlatform(a, "platform.seat_pricing") },
      // The rules institutes' student fees follow (v2 fees): reminders, late fees, limits, templates, concessions.
      { label: "Fees", href: "/fees", allowed: can("platform.finance") },
    ],
  },
  { key: "people", label: "Users", entries: [{ label: "Users", href: "/people", allowed: isSuperAdmin }] },
  {
    key: "support",
    label: "Support",
    entries: [
      { label: "Support mode", href: "/support", allowed: can("platform.support_mode") },
      { label: "Activity log", href: "/support/log", allowed: can("platform.support_mode") },
    ],
  },
  // A section with one page is labelled like that page, so the menu, the page title and
  // the way back all use the same name.
  {
    key: "content",
    label: "Content review",
    entries: [{ label: "Content review", href: "/content", allowed: canSeeContentFlags }],
    access: (actor) => (canPlatform(actor, "platform.content_review") ? undefined : "View"),
  },
  // DPDP: Zinny's own privacy requests, every institute's queue, and the breach register (privacy module).
  {
    key: "privacy",
    label: "Privacy",
    entries: [
      { label: "Privacy requests", href: "/privacy", allowed: can("platform.manage_universities") },
      { label: "Breach register", href: "/privacy/breaches", allowed: can("platform.manage_universities") },
    ],
  },
  { key: "analytics", label: "Analytics", entries: [{ label: "Analytics", href: "/analytics", allowed: can("platform.view_analytics") }] },
  // Every table in the database, for Super Admins only (see data-console.ts).
  { key: "data", label: "Data", entries: [{ label: "Data", href: "/data", allowed: isSuperAdmin }] },
  {
    key: "team",
    label: "Team",
    entries: [
      { label: "Team and roles", href: "/team", allowed: isSuperAdmin },
      { label: "Roles & permissions", href: "/roles", allowed: isSuperAdmin },
    ],
  },
];

/** The sidebar for this person: only the sections their platform roles allow. */
export function navFor(actor: Actor): PlatformNavSection[] {
  return SECTIONS.map((s) => ({
    key: s.key,
    label: s.label,
    access: s.access?.(actor),
    items: s.entries.filter((e) => e.allowed(actor)).map(({ label, href }) => ({ label, href })),
  })).filter((s) => s.items.length > 0);
}
