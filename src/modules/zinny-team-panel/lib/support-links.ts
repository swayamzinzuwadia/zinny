/**
 * Support mode's quick reasons and its "Open in institute" links (docs/v2/admin-redesign.md
 * 3.2 Support sessions, 3.3 "Two kinds of link"). Pure, so pages, forms and tests share it.
 */

/** The reasons a team member can pick with one tap. Their own words need 5 or more characters. */
export const SUPPORT_REASONS = ["Helping them set up", "Fixing a problem they reported", "Checking data they asked about"] as const;

/** The form value for "In my own words". */
export const OWN_REASON = "own";

/**
 * The reason a start form sent: the person's own words when they chose "In my own words" (the
 * box picks that choice as soon as it is focused or typed in) or sent no choice at all, as the
 * older form did; otherwise the quick reason as it is.
 */
export function reasonFrom(choice: string, ownWords: string): string {
  const c = choice.trim();
  const own = ownWords.trim();
  if (c === OWN_REASON || !c) return own;
  return c;
}

/**
 * A page inside an institute's admin panel, below `/admin`, as a safe path: it starts with
 * one "/", has only path and query characters, and never climbs out ("..") or leaves for
 * another site ("//", "\", a scheme). Anything else is null, and the landing is the panel's
 * home. So a link can only ever land somewhere inside that institute's own admin panel.
 */
export function safeAdminPath(to: string | null | undefined): string | null {
  if (!to) return null;
  const t = to.trim();
  if (!t || t === "/") return null;
  if (t.length > 300) return null;
  if (!/^\/[A-Za-z0-9\-_/.]*(\?[A-Za-z0-9\-_=&%.+@]*)?$/.test(t)) return null;
  if (t.includes("//") || t.split("?")[0].split("/").some((seg) => seg === ".." || seg === ".")) return null;
  return t;
}

/** Where support mode lands at an institute: its admin panel, at `to` when that is a safe admin path. */
export function adminLanding(slug: string, to?: string | null): string {
  return `/${slug}/admin${safeAdminPath(to) ?? ""}`;
}

/**
 * "Open in institute": the "Start a support session" sheet with the institute picked and the
 * exact admin page to land on. The person still gives a reason; nothing starts from a link.
 */
export function openInInstituteHref(universityId: string, to?: string | null): string {
  const q = new URLSearchParams({ university: universityId });
  const path = safeAdminPath(to);
  if (path) q.set("to", path);
  return `/platform/support?${q}`;
}
