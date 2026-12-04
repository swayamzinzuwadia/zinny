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
import { SITE_HEADERS } from "./hosts";
import { platformPath, type SitePurpose } from "./paths";

export type SiteContext = { kind: "platform" } | { kind: "institute"; universityId: string; host: string; purpose: SitePurpose };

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

/** Where this request is: Zinny's own address or an institute's (once per request). */
export const siteContext = cache(async (): Promise<SiteContext> => siteContextFrom(await headers()));

export type Hrefs = {
  /** The app's root for this institute on this address: "" on its own address, "/<slug>" on Zinny's. */
  base: string;
  /** A path in the learner app or admin panel ("/learn/x"), as this address serves it. */
  app(path: string): string;
  /** A path on the website ("/courses/x"), as this address serves it. */
  site(path: string): string;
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
  return {
    base: shortApp ? "" : `/${slug}`,
    app: (path) => (shortApp ? at(path) : platformPath(slug, "app", at(path))),
    site: (path) => (shortSite ? at(path) : platformPath(slug, "site", at(path))),
  };
}

/** hrefsFor this request's address. */
export async function hrefs(slug: string): Promise<Hrefs> {
  return hrefsFor(await siteContext(), slug);
}
