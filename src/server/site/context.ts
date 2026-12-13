/**
 * The web address a request came to, as the proxy found it (src/proxy.ts): Zinny's own, or an
 * institute's address. The proxy deletes any x-site-* header a client sends, on every host,
 * and sets its own only on an institute's address, so these headers are the proxy's word.
 *
 *   x-site-university  the institute's id
 *   x-site-host        the address as stored (lowercase, no port)
 *   x-site-purpose     app, site or both
 */
import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { adminLanding } from "../authz/landing";
import type { Actor } from "../authz/engine";
import { SITE_HEADERS } from "./hosts";
import { legacyToShort, platformPath, type SitePurpose } from "./paths";

export type SiteContext = { kind: "platform" } | { kind: "institute"; universityId: string; host: string; purpose: SitePurpose };

/** Zinny's own address. */
export const PLATFORM_SITE: SiteContext = { kind: "platform" };

type HeaderBag = { get(name: string): string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The site context from request headers. Throws on a half-set or malformed set: only the proxy sets them. */
export function siteContextFrom(h: HeaderBag): SiteContext {
  const universityId = h.get(SITE_HEADERS.university);
  const host = h.get(SITE_HEADERS.host);
  const purpose = h.get(SITE_HEADERS.purpose);
  if (!universityId && !host && !purpose) return { kind: "platform" };
  if (!universityId || !UUID.test(universityId) || !host || !(purpose === "app" || purpose === "site" || purpose === "both")) {
    throw new Error("The request's site headers are incomplete. Only src/proxy.ts may set x-site-*.");
  }
  return { kind: "institute", universityId, host, purpose };
}

/**
 * Where this request is: Zinny's own address or an institute's (once per request). Outside any
 * request (a job, a script) there is no address, so it is Zinny's own; inside one, any error
 * reading the headers is Next's to handle (a static render, a cached scope).
 */
export const siteContext = cache(async (): Promise<SiteContext> => {
  let h: HeaderBag;
  try {
    h = await headers();
  } catch (e) {
    if (insideRequest()) throw e;
    return PLATFORM_SITE;
  }
  return siteContextFrom(h);
});

function insideRequest(): boolean {
  try {
    return workAsyncStorage.getStore() !== undefined;
  } catch {
    return false;
  }
}

export type Hrefs = {
  /** The app's root for this institute on this address: "" on its own address, "/<slug>" on Zinny's. */
  base: string;
  /** A path in the learner app or admin panel ("/learn/x"), as this address serves it. */
  app(path: string): string;
  /** A path on the website ("/courses/x"), as this address serves it. */
  site(path: string): string;
  /**
   * An old slug path of this institute ("/<slug>/learn/x", "/site/<slug>/courses/1") as this
   * address serves it; any other path unchanged.
   */
  fromLegacy(path: string): string;
};

/**
 * Root-relative links for pages on this request's address: short paths on an institute's own
 * address, slug paths on Zinny's. A path the address doesn't serve (the website on an app-only
 * address) keeps its slug form; links to another address come from links() (./links.ts).
 */
export function hrefsFor(ctx: SiteContext, slug: string): Hrefs {
  const shortApp = ctx.kind === "institute" && ctx.purpose !== "site";
  const shortSite = ctx.kind === "institute" && ctx.purpose !== "app";
  const at = (p: string) => (p.startsWith("/") ? p : `/${p}`);
  const app = (path: string) => (shortApp ? at(path) : platformPath(slug, "app", at(path)));
  const site = (path: string) => (shortSite ? at(path) : platformPath(slug, "site", at(path)));
  return {
    base: shortApp ? "" : `/${slug}`,
    app,
    site,
    fromLegacy: (path) => {
      const q = path.search(/[?#]/);
      const [p, rest] = q < 0 ? [path, ""] : [path.slice(0, q), path.slice(q)];
      const legacy = legacyToShort(slug, p);
      return legacy ? `${legacy.area === "app" ? app(legacy.short) : site(legacy.short)}${rest}` : path;
    },
  };
}

/** hrefsFor this request's address. */
export async function hrefs(slug: string): Promise<Hrefs> {
  return hrefsFor(await siteContext(), slug);
}

/**
 * Where an institute's bare app address (SpaceHome, src/app/[uni]/page.tsx) sends someone:
 * into the admin panel (Live classes › Today for faculty, Home for everyone else: adminLanding,
 * from `actor`) or the learner app. With no role there, Zinny's address shows the space picker
 * ("/"); on the institute's own address "/" may be this very page, so null: the page says this
 * account has no access here.
 */
export function spaceHomeTarget(ctx: SiteContext, slug: string, who: { isAdminUser: boolean; isLearner: boolean; actor?: Actor }): string | null {
  const here = hrefsFor(ctx, slug);
  if (who.isAdminUser) return who.actor ? adminLanding(who.actor, (p) => here.app(p)) : here.app("/admin");
  if (who.isLearner) return here.app("/learn");
  return ctx.kind === "platform" ? "/" : null;
}
