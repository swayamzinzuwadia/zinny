import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { systemDb } from "@/db/client";
import { universities } from "@/db/schema";
import type { UniversityLite } from "@/contracts/core";
import { loadActor } from "./actor";
import { currentSession, currentUserId } from "./auth/session";
import { readInspect } from "./auth/inspect";
import { isChangeRequest, readViewAs } from "./auth/view-as";
import { ADMIN_PANEL_ROLES } from "./authz/roles";
import { can, isActive, type Actor } from "./authz/engine";
import { ForbiddenError } from "./errors";
import { inspectActorFor } from "./services/inspect";
import { METHOD_HEADER, lookInsideRequestAllowed } from "./security/look-inside";
import { hrefsFor, siteContext, type SiteContext } from "./site/context";
import { addressFor, linksFrom } from "./site/links";
import { legacyToShort } from "./site/paths";
import { siteAddressesFor } from "./site/resolve";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";

const liteColumns = {
  id: universities.id,
  slug: universities.slug,
  name: universities.name,
  branding: universities.branding,
  timezone: universities.timezone,
  legalName: universities.legalName,
  gstin: universities.gstin,
  gstEnabled: universities.gstEnabled,
};

/** The university for a URL slug, shaped as UniversityLite (what slot components receive). */
export const universityBySlug = cache(async (slug: string): Promise<UniversityLite | null> => {
  const [u] = await systemDb().select(liteColumns).from(universities).where(eq(universities.slug, slug));
  return u ?? null;
});

/** The same by id (an institute's own address names it by id: src/server/site/context.ts). */
export const universityById = cache(async (id: string): Promise<UniversityLite | null> => {
  const [u] = await systemDb().select(liteColumns).from(universities).where(eq(universities.id, id));
  return u ?? null;
});

/**
 * An institute's status and mode, read in one query per request: spaceContext needs both.
 * Apart from universityBySlug, so UniversityLite (what other modules receive) stays as it is.
 */
const universityState = cache(async (universityId: string): Promise<{ status: string; mode: string } | null> => {
  const [u] = await systemDb().select({ status: universities.status, mode: universities.mode }).from(universities).where(eq(universities.id, universityId));
  return u ?? null;
});

/** "active", "suspended" (set by the Zinny team panel) or "frozen" (a self sign-up's trial ended without a plan). */
export const universityStatus = cache(async (universityId: string): Promise<string | null> => (await universityState(universityId))?.status ?? null);

/** An institute's mode: "white_label" institutes have web addresses of their own. */
export const universityMode = cache(async (universityId: string): Promise<string | null> => (await universityState(universityId))?.mode ?? null);

/**
 * Whether Zinny's marketplace shows inside an institute's portal (My library, Marketplace, the
 * links and redirects to them). Not inside a white-label institute's: its people never see
 * Zinny there. The institute may still sell on the marketplace, and people who bought from it
 * there are Zinny's customers and keep it (the learner app's buyer view).
 */
export async function marketplaceVisible(university: { id: string }): Promise<boolean> {
  return (await universityMode(university.id)) !== "white_label";
}

/** The pages a frozen university's admins can still open: choosing and paying for a plan, and their documents. */
export const CHOOSE_PLAN_ROUTE = "/[uni]/admin/choose-plan";

/**
 * The route being rendered (like "/[uni]/admin/choose-plan"), for layouts, which aren't told
 * which page is under them. Null when Next doesn't say.
 */
function currentRoute(): string | null {
  try {
    return workAsyncStorage.getStore()?.route ?? null;
  } catch {
    return null;
  }
}

/**
 * The path and query this request asked for (like "/demo/learn/x?tab=y"), or null when Next
 * doesn't say (outside a request). On an institute's own address it may be the short path or
 * the slug path the proxy rewrote it to; hrefs().fromLegacy makes either the short one.
 */
export function requestedPath(): string | null {
  try {
    const store = workUnitAsyncStorage.getStore();
    if (store?.type !== "request") return null;
    const query = new URLSearchParams(store.url.search);
    query.delete("_rsc");
    const q = query.toString();
    return `${store.url.pathname}${q ? `?${q}` : ""}`;
  } catch {
    return null;
  }
}

/**
 * Where a frozen university sends someone, or null to let them in. Nothing is deleted while
 * it is frozen: people who run the institute (settings.manage) go to choose a plan, and can
 * open only those pages; everyone else sees "temporarily unavailable". The Zinny team gets in
 * (support mode, viewing as someone, signed in as someone). When the route is unknown the
 * admin is let in rather than sent round in a loop. On the institute's own address
 * (`ownAddress`) the paths are its short ones, and /frozen finds the institute by the address.
 */
export function frozenRedirect(o: { slug: string; route: string | null; canChoosePlan: boolean; zinnyTeam: boolean; ownAddress?: boolean }): string | null {
  if (o.zinnyTeam) return null;
  if (!o.canChoosePlan) return o.ownAddress ? "/frozen" : `/frozen?uni=${encodeURIComponent(o.slug)}`;
  if (o.route === null || o.route === CHOOSE_PLAN_ROUTE || o.route.startsWith(`${CHOOSE_PLAN_ROUTE}/`)) return null;
  return o.ownAddress ? "/admin/choose-plan" : `/${o.slug}/admin/choose-plan`;
}

/**
 * Where sign-in sends someone back to: on Zinny's address the institute's slug, as always; on
 * the institute's own address the page they asked for, as a short path.
 */
export function signInRedirect(site: SiteContext, slug: string, path: string | null): string {
  if (site.kind === "platform") return `/login?next=/${slug}`;
  const next = path ? hrefsFor(site, slug).fromLegacy(path) : "/";
  return next === "/" || !next.startsWith("/") || next.startsWith("//") ? "/login" : `/login?${new URLSearchParams({ next })}`;
}

/**
 * On Zinny's address, where a white-label institute's people go instead: the same page on the
 * institute's own app address (signing in there first if they have no session on it yet;
 * cookies are per address). Null for a shared institute, or one with no live app address.
 * A page that isn't in the app (the website's draft preview) sends them to sign in there.
 * `mode` is the institute's, when the caller has already read it. `closed` is a shared page
 * ("/suspended", "/frozen") to send them to instead, when the institute is paused.
 */
export async function ownAddressRedirect(
  university: { id: string; slug: string },
  path: string | null,
  mode?: string | null,
  closed?: "/suspended" | "/frozen" | null,
): Promise<string | null> {
  if ((mode === undefined ? await universityMode(university.id) : mode) !== "white_label") return null;
  const addresses = await siteAddressesFor(university.id);
  if (!addressFor(addresses, "app")) return null;
  const to = linksFrom(university, addresses);
  if (closed) return to.shared(closed);
  const at = path ? path.search(/[?#]/) : -1;
  const pathname = path === null ? "" : at < 0 ? path : path.slice(0, at);
  const query = path !== null && at >= 0 && path[at] === "?" ? path.slice(at) : "";
  const legacy = pathname ? legacyToShort(university.slug, pathname) : null;
  return legacy?.area === "app" && legacy.short !== "/" ? to.app(`${legacy.short}${query}`) : to.shared("/login");
}

/** The person a Super Admin is viewing as at this university, as an actor. Checked on every request. */
async function viewedLearner(signedIn: Actor, universityId: string): Promise<Actor | null> {
  const target = await readViewAs();
  // The cookie is sealed, current, for this institute and opened by the person signed in now.
  if (!target || target.universityId !== universityId || target.viewerUserId !== signedIn.userId) return null;
  if (signedIn.impersonatedBy || signedIn.limitedSession) return null;
  const now = new Date();
  const superAdmin = signedIn.assignments.some((a) => a.scopeType === "platform" && a.role === "super_admin" && isActive(a, now));
  if (!superAdmin) return null;
  const person = await loadActor(target.userId, universityId).catch(() => null);
  return person && { ...person, supportSessionId: null, viewedBy: { userId: signedIn.userId, name: signedIn.name } };
}

/**
 * The read-only actor of a Zinny team member looking inside this institute (Look inside), or
 * null. The sealed cookie must be current, for this institute and opened by the person signed
 * in now, who must be themselves (not signed in as someone, not a limited session) and still
 * hold platform.inspect, which `inspectActorFor` checks on the actor read from the database.
 */
async function lookingInside(signedIn: Actor, universityId: string): Promise<{ actor: Actor; expiresAt: Date } | null> {
  const target = await readInspect();
  if (!target || target.universityId !== universityId || target.staffUserId !== signedIn.userId) return null;
  if (signedIn.impersonatedBy || signedIn.limitedSession) return null;
  try {
    return { actor: inspectActorFor(signedIn, universityId, target.expiresAt, { panel: true }), expiresAt: target.expiresAt };
  } catch {
    return null;
  }
}

/**
 * Server actions that only read, allowed while looking inside (admin redesign part 9). Matched
 * by the action's id (the request's `next-action` header against the `$$id` Next gives every
 * server action), never by a pattern. Every other action is refused before it runs. Each entry
 * is loaded only when a look-inside request names an action, so core imports no module here.
 */
const LOOK_INSIDE_READ_ACTIONS: readonly (() => Promise<unknown>)[] = [
  // The certificate template editor's live preview: draws the draft as SVG, writes nothing.
  async () => (await import("@/modules/certificates/actions")).previewTemplateAction,
  // The shell's banners for the page the browser moved to: each banner only reads. If part 5
  // replaces this round trip with none, the entry simply never matches; it can stay.
  async () => (await import("@/app/[uni]/admin/banner-actions")).bannersAction,
];

/** Is `id` one of LOOK_INSIDE_READ_ACTIONS? */
async function isLookInsideReadAction(id: string): Promise<boolean> {
  for (const load of LOOK_INSIDE_READ_ACTIONS) {
    const fn = (await load().catch(() => null)) as { $$id?: unknown } | null;
    if (fn && typeof fn.$$id === "string" && fn.$$id === id) return true;
  }
  return false;
}

/**
 * May this request be answered for the look-inside actor? GET and HEAD pages, and the read-only
 * actions above. Every other action, form post or method (the proxy passes it on) is refused.
 */
async function lookInsideRequestOk(): Promise<boolean> {
  let h: Headers;
  try {
    h = await headers();
  } catch {
    return false;
  }
  const action = h.get("next-action");
  return lookInsideRequestAllowed({
    method: h.get(METHOD_HEADER),
    action,
    multipart: (h.get("content-type") ?? "").startsWith("multipart/form-data"),
    readOnlyAction: action ? await isLookInsideReadAction(action) : false,
  });
}

/**
 * Signed-in person working inside one university. Redirects to sign-in if needed.
 *
 * The web address counts too (src/server/site/context.ts). On an institute's own address only
 * that institute is here: any other slug is not found, signed in or not, and the redirects
 * use the address's short paths. On Zinny's address a white-label institute's people are sent
 * to its own address, except the Zinny team (support mode, viewing as someone, signed in as
 * someone) and people who only bought its courses on the marketplace.
 */
export const spaceContext = cache(async (slug: string) => {
  // An address that isn't an institute is "not found" even when signed out, rather than a sign-in page.
  const university = await universityBySlug(slug);
  if (!university) notFound();
  const site = await siteContext();
  if (site.kind === "institute" && site.universityId !== university.id) notFound();
  // A phone-code session counts only in the institute it was made at: anywhere else this
  // person signs in again (with their password, or a code at this institute).
  const session = await currentSession();
  if (!session || (session.scopeUniversityId && session.scopeUniversityId !== university.id)) redirect(signInRedirect(site, slug, requestedPath()));
  const userId = session.userId;
  const signedIn = await loadActor(userId, university.id);
  const viewed = await viewedLearner(signedIn, university.id);
  // Looking inside wins over support mode in the same browser: the safer of the two, read only.
  const inspect = viewed ? null : await lookingInside(signedIn, university.id);
  // Nothing can be changed while viewing as someone or looking inside: this stops every action,
  // whatever it writes to, before it runs. Looking inside also stops every route handler's write
  // (the proxy refuses them first) and allows only a short list of read-only actions.
  if (viewed && (await isChangeRequest())) throw new ForbiddenError(`You're viewing as ${viewed.name}, so nothing can be changed.`);
  if (inspect && !(await lookInsideRequestOk())) throw new ForbiddenError(`You're looking inside ${university.name}, read only, so nothing can be changed. To make a change, enter support mode.`);
  const actor = viewed ?? inspect?.actor ?? signedIn;
  // A suspended university is closed to its own people; the Zinny team still gets in through
  // support mode, by viewing as a learner, looking inside, or signed in as one of its people.
  const zinnyTeam = !!signedIn.supportSessionId || !!viewed || !!inspect || !!signedIn.impersonatedBy;
  const now = new Date();
  // Status and mode come from one read of the institute's row.
  const state = await universityState(university.id);
  const status = state?.status ?? null;
  const canChoosePlan = can(signedIn, "settings.manage", { universityId: university.id });
  if (site.kind === "platform" && !zinnyTeam) {
    const roles = signedIn.assignments.filter((a) => isActive(a, now) && a.universityId === university.id).map((a) => a.role);
    const marketplaceBuyer = roles.length > 0 && roles.every((r) => r === "individual_learner");
    // A paused institute's own page needs no session, so its people go straight to it on the
    // institute's address rather than signing in there first only to be told it is paused.
    // A frozen institute's admins go to its app, where they will choose a plan.
    const closed = status === "suspended" ? "/suspended" : status === "frozen" && !canChoosePlan ? "/frozen" : null;
    const elsewhere = marketplaceBuyer ? null : await ownAddressRedirect(university, requestedPath(), state?.mode ?? null, closed);
    if (elsewhere) redirect(elsewhere);
  }
  if (!zinnyTeam && status === "suspended") redirect(site.kind === "institute" ? "/suspended" : `/suspended?uni=${encodeURIComponent(slug)}`);
  if (status === "frozen") {
    const to = frozenRedirect({ slug, route: currentRoute(), canChoosePlan, zinnyTeam, ownAddress: site.kind === "institute" });
    if (to) redirect(to);
  }
  const active = actor.assignments.filter((a) => isActive(a, now) && a.universityId === university.id);
  return {
    actor,
    university,
    isAdminUser: !viewed && active.some((a) => ADMIN_PANEL_ROLES.has(a.role)),
    isLearner: active.some((a) => ["student", "alumni", "parent", "individual_learner"].includes(a.role)),
    isParent: active.some((a) => a.role === "parent"),
    /** Set while a Zinny team member looks inside, read only: when it ends. */
    inspecting: inspect ? { expiresAt: inspect.expiresAt } : null,
  };
});

export const platformContext = cache(async () => {
  const userId = await currentUserId();
  if (!userId) redirect("/login?next=/platform");
  return loadActor(userId, null);
});
