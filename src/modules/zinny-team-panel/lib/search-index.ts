/**
 * The Zinny team panel's command palette (Ctrl K), with no database: the pages come from the
 * shell's own areas (`platformAreasFor`, with each page's old names and everyday words as
 * keywords: SEARCH_WORDS in access.ts) and the actions below. Records (institutes, people,
 * plans, invoices, courses) come from `globalSearch`.
 */
import type { Actor } from "@/server/core";
import { canPlatform } from "@/server/core";
import { isSuperAdmin } from "./access";

/**
 * The palette's actions for the Zinny team (3.7). Each opens the same page as its button:
 * nothing runs from the palette alone. Look inside and Run job join with parts 9 and 11.
 */
export function platformActionsFor(actor: Actor): { key: string; label: string; href: string; area: string; keywords: string[] }[] {
  const out: { key: string; label: string; href: string; area: string; keywords: string[]; allowed: boolean }[] = [
    { key: "support", label: "Enter support mode at…", href: "/platform/support", area: "Institutes", keywords: ["support session", "help an institute"], allowed: canPlatform(actor, "platform.support_mode") },
    { key: "sign-in-as", label: "Sign in as…", href: "/platform/people", area: "People", keywords: ["impersonate", "accounts", "users"], allowed: isSuperAdmin(actor) },
    { key: "sellers", label: "Review selling requests", href: "/platform/marketplace/sellers", area: "Marketplace", keywords: ["sellers", "applications", "marketplace"], allowed: canPlatform(actor, "platform.marketplace") },
    { key: "table", label: "Open table…", href: "/platform/data", area: "System", keywords: ["data console", "database"], allowed: isSuperAdmin(actor) },
    { key: "institute", label: "New institute", href: "/platform/institutes/new", area: "Institutes", keywords: ["add institute", "create institute", "onboard"], allowed: canPlatform(actor, "platform.manage_universities") },
    { key: "invoice", label: "New invoice", href: "/platform/billing/new", area: "Billing", keywords: ["create invoice", "raise invoice", "bill"], allowed: canPlatform(actor, "platform.finance") },
    // Editing plans stays with Super Admins (3.2).
    { key: "plan", label: "New plan", href: "/platform/plans/new", area: "Billing", keywords: ["add plan", "create plan", "pricing", "price"], allowed: isSuperAdmin(actor) },
  ];
  return out.filter((a) => a.allowed).map((a) => ({ key: a.key, label: a.label, href: a.href, area: a.area, keywords: a.keywords }));
}
