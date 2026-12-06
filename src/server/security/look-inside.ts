/**
 * Look inside (admin redesign part 9, docs/v2/admin-redesign.md 3.5): the Zinny team member
 * sees the institute's own admin panel as its Institute Admin would, read only. The panel's
 * actor holds the Institute Admin's grants, so nothing may write while it is active. Three
 * layers keep it so:
 *
 *  1. The proxy (this file, `lookInsideWriteRefused`), before any route handler runs: a request
 *     that isn't GET, HEAD or OPTIONS and carries a sealed, current look-inside cookie is
 *     refused (uploads, Start class, video progress, documents, /api, everything), unless it is
 *     on the team panel (/platform: the actor there is the team member's own, never the
 *     look-inside actor, and Leave and "Make changes in support mode" live there) or a server
 *     action (Next sends `next-action`), which layer 2 checks by its id.
 *  2. spaceContext, the only place the look-inside actor is made: it refuses every server action
 *     (no exceptions: route handlers ignore `next-action`, so allowing any action id would let a
 *     POST to a route handler carry that id past this layer), every form post, and every
 *     request whose method (passed on by the proxy in `x-site-method`, which no client can set:
 *     the proxy deletes every x-site-* header a client sends) isn't GET or HEAD. A missing method
 *     header counts as a write.
 *  3. The actor carries `viewedBy`, so `withTenant` rolls back anything a page writes, and
 *     `limitedSession`, so every service that touches the whole account refuses it.
 *
 * No "server-only" and no next/headers: the proxy imports this.
 */
import { openCookie } from "../auth/seal";

/** The look-inside cookie's name (../auth/inspect.ts writes it). */
export const INSPECT_COOKIE = "zinny_inspect";

/** The request's method, passed on by the proxy while a look-inside cookie is present. */
export const METHOD_HEADER = "x-site-method";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** What a refused request is told. */
export const LOOK_INSIDE_WRITE_REFUSAL =
  "You're looking inside this institute, read only, so nothing can be changed. To make a change, use Make changes in support mode in the bar at the top, or Leave first.";

/** True when the look-inside cookie's seal holds and it hasn't ended. */
export function lookInsideCookieCurrent(value: string | undefined | null, now = new Date()): boolean {
  return !!openCookie("inspect", value, 2, now);
}

/**
 * Should the proxy refuse this request before any handler runs? `path` is the path that will be
 * served (after an institute address's rewrite).
 */
export function lookInsideWriteRefused(
  req: { method: string; path: string; headers: { get(name: string): string | null }; cookie: string | undefined | null },
  now = new Date(),
): boolean {
  if (SAFE.has(req.method.toUpperCase())) return false;
  if (req.path === "/platform" || req.path.startsWith("/platform/")) return false;
  // Server actions: spaceContext allows only its read-only list while looking inside.
  if (req.headers.get("next-action")) return false;
  return lookInsideCookieCurrent(req.cookie, now);
}

/** May spaceContext answer this request for the look-inside actor? (Layer 2.) */
export function lookInsideRequestAllowed(req: { method: string | null; action: string | null; multipart: boolean }): boolean {
  if (req.action) return false;
  if (req.multipart) return false;
  return req.method === "GET" || req.method === "HEAD";
}
