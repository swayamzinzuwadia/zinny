/**
 * Runs before every request (Next.js 16 "proxy", formerly middleware, on the Node.js runtime).
 * It decides which site a request is for, then does the security work on the path that will
 * really be served:
 *
 *  1. Production refuses to serve until its secrets are set (src/server/security/env.ts).
 *  2. Any x-site-* header the client sent is deleted, on every host, before anything reads it.
 *  3. The host decides the site (src/server/site/resolve.ts): Zinny's own addresses are known
 *     from settings and never touch the database. An institute's address is looked up (and
 *     cached); a redirect row gets a 308 to the stored address it points at. An address being
 *     verified, and (in production) a name under the neutral domain no institute holds, are not
 *     found; any other host is Zinny's own site, as before. If the lookup fails the answer is
 *     503: an institute's address never falls through to Zinny's site.
 *  4. On an institute's address the path is mapped (src/server/site/paths.ts): short paths are
 *     rewritten onto the existing /[uni]/… and /site/[uni]/… pages, old slug links get a 308,
 *     and Zinny's pages and other institutes show the institute's not-found page. On Zinny's
 *     own address, the institute's own paused page (/suspended/institute) is not found.
 *  5. On the path that will be served (after the rewrite):
 *     - writes from another site are refused (src/server/security/origin.ts);
 *     - public searches are rate limited per network (Zinny's address only);
 *     - every page gets a Content-Security-Policy. Pages rendered per request get a fresh
 *       nonce, which Next.js reads from the request's CSP header and puts on its own scripts;
 *       prerendered pages (an institute's website at "/") get the static policy. Route
 *       handlers (files, JSON) keep their own (src/server/security/csp.ts).
 *     - while a look-inside cookie is present, a write that isn't a server action and isn't on
 *       the team panel is refused, and the method is passed on (src/server/security/look-inside.ts);
 *  6. On an institute's address the request carries x-site-university, x-site-host and
 *     x-site-purpose to the page (src/server/site/context.ts).
 *  7. Every response it makes or passes on gets Strict-Transport-Security for what the
 *     address turned out to be (hstsForRequest in src/server/security/csp.ts).
 *
 * The other security headers (nosniff, Referrer-Policy, Permissions-Policy, COOP,
 * X-Frame-Options) are set by next.config.ts, static files included.
 */
import { NextResponse, type NextRequest } from "next/server";
import { clientIpFrom } from "@/server/security/client-ip";
import { buildCsp, cspModeFor, hstsForRequest, makeNonce, storageOrigins } from "@/server/security/csp";
import { isProductionServer, productionSecretProblems } from "@/server/security/env";
import { INSPECT_COOKIE, LOOK_INSIDE_WRITE_REFUSAL, METHOD_HEADER, lookInsideWriteRefused } from "@/server/security/look-inside";
import { checkWriteOrigin, requestHost } from "@/server/security/origin";
import { slidingWindow } from "@/server/security/rate-limit";
import { SITE_HEADERS, hostKind, isUnderFallbackDomain, normaliseHost } from "@/server/site/hosts";
import { PLATFORM_NOT_FOUND, mapInstituteRequest, refusedOnPlatform } from "@/server/site/paths";
import { resolveHost, type HostResolution, type InstituteAddress } from "@/server/site/resolve";

const g = globalThis as unknown as { __zinnySecurity?: { searches: ReturnType<typeof slidingWindow>; warned: boolean; lookupFailedAt: number } };
const state = (g.__zinnySecurity ??= {
  /** Marketplace searches: 60 a minute from one network, per server instance. */
  searches: slidingWindow({ limit: 60, windowMs: 60_000 }),
  warned: false,
  lookupFailedAt: 0,
});

const plain = (status: number, body: string, extra: Record<string, string> = {}) =>
  new NextResponse(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...extra } });

/**
 * The network a search counts against: the address our own proxy saw, read the way sign-in
 * reads it. Never the first X-Forwarded-For entry, which the caller writes themselves.
 */
const clientIp = (req: NextRequest): string => clientIpFrom(req.headers) ?? "unknown";

/** The request's headers without any x-site-* a client sent, and whether there were any. */
function withoutSiteHeaders(h: Headers): { headers: Headers; stripped: boolean } {
  const headers = new Headers(h);
  let stripped = false;
  for (const name of [...headers.keys()]) {
    if (name.toLowerCase().startsWith("x-site-")) {
      headers.delete(name);
      stripped = true;
    }
  }
  return { headers, stripped };
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const host = normaliseHost(requestHost(req.headers));
  const ownAddress = hostKind(host) === "platform";
  // Strict-Transport-Security for this response, refined once the host has been looked up.
  let hsts = hstsForRequest(host, { kind: "unknown" }, process.env);
  const send = (res: NextResponse) => {
    if (hsts) res.headers.set("Strict-Transport-Security", hsts);
    return res;
  };

  if (isProductionServer(process.env)) {
    const problems = productionSecretProblems(process.env);
    if (problems.length) {
      if (!state.warned) {
        state.warned = true;
        // Names and reasons only, never values.
        console.error(`[security] Refusing requests until these are fixed: ${problems.map((p) => `${p.name} (${p.problem})`).join("; ")}`);
      }
      return send(plain(503, ownAddress ? "Zinny isn't available right now. The site's settings are incomplete; the team has been told." : "This site isn't available right now. Try again in a few minutes.", { "retry-after": "300" }));
    }
  }

  const { headers, stripped } = withoutSiteHeaders(req.headers);

  let site: HostResolution;
  try {
    site = await resolveHost(host);
  } catch (e) {
    // Never Zinny's own site in its place: the visitor asked for an institute's address.
    if (Date.now() - state.lookupFailedAt > 60_000) {
      state.lookupFailedAt = Date.now();
      console.error(`[site] Looking up a web address failed: ${(e as Error).message}`);
    }
    return send(plain(503, "This site isn't available right now. Try again in a few minutes.", { "retry-after": "30" }));
  }
  hsts = hstsForRequest(host, site, process.env);

  // An institute's address being verified, or a name under the neutral domain no institute
  // holds, is not found: never Zinny's site at an address meant for an institute. Any other
  // host is Zinny's own site, as before addresses existed (an alias of Zinny's domain that
  // isn't listed in PLATFORM_HOSTS keeps working).
  if (site.kind === "inactive" || (site.kind === "unknown" && host && isUnderFallbackDomain(host) && isProductionServer(process.env))) {
    return send(plain(404, "There's no site at this address. Check the address and try again."));
  }
  if (site.kind === "unknown") site = { kind: "platform" };

  if (site.kind === "redirect") {
    // Built only from the stored address; the path and query come along (and, in development,
    // the port the visitor used).
    const https = req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
    const port = /:(\d+)$/.exec(requestHost(req.headers) ?? "")?.[1];
    const to = new URL(`${https ? "https" : "http"}://${site.to}${port ? `:${port}` : ""}`);
    to.pathname = pathname;
    to.search = req.nextUrl.search;
    return send(NextResponse.redirect(to, 308));
  }

  const institute: InstituteAddress | null = site.kind === "institute" ? site : null;
  let servedPath = pathname;
  if (institute) {
    const mapped = mapInstituteRequest(institute, req.method, pathname);
    if (mapped.kind === "redirect") {
      const to = req.nextUrl.clone();
      to.pathname = mapped.pathname;
      return send(NextResponse.redirect(to, 308));
    }
    if (mapped.kind === "rewrite" || mapped.kind === "notFound") servedPath = mapped.pathname;
    headers.set(SITE_HEADERS.university, institute.universityId);
    headers.set(SITE_HEADERS.host, institute.hostname);
    headers.set(SITE_HEADERS.purpose, institute.purpose);
  } else if (refusedOnPlatform(pathname)) {
    // The institute's own paused page: not a page on Zinny's address.
    servedPath = PLATFORM_NOT_FOUND;
  }

  const write = checkWriteOrigin(req.method, servedPath, req.headers);
  if (!write.ok) {
    return send(plain(403, institute ? "This request came from another website, so it was refused. Open the site directly and try again." : "This request came from another website, so it was refused. Open Zinny directly and try again."));
  }

  // Look inside: nothing may write while it is active (src/server/security/look-inside.ts).
  // Every request that isn't GET or HEAD is refused here, before any handler runs, except on the
  // team panel and for server actions (spaceContext allows only its read-only ones). The method
  // goes on to spaceContext, which refuses anything else for the look-inside actor.
  const inspectCookie = req.cookies.get(INSPECT_COOKIE)?.value;
  if (inspectCookie !== undefined) {
    if (lookInsideWriteRefused({ method: req.method, path: servedPath, headers: req.headers, cookie: inspectCookie })) return send(plain(403, LOOK_INSIDE_WRITE_REFUSAL));
    headers.set(METHOD_HEADER, req.method.toUpperCase());
  }

  if (!institute && req.method === "GET" && pathname.startsWith("/marketplace") && req.nextUrl.searchParams.get("q")?.trim()) {
    const hit = state.searches.take(clientIp(req));
    if (!hit.ok) {
      return send(plain(429, "Too many searches from your network. Wait a minute, then search again.", { "retry-after": String(hit.retryAfterSeconds) }));
    }
  }

  const mode = cspModeFor(servedPath);
  let csp: string | null = null;
  let nonce: string | undefined;
  if (mode !== "handler") {
    const dev = process.env.NODE_ENV === "development";
    const https = req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
    nonce = mode === "nonce" ? makeNonce() : undefined;
    csp = buildCsp({ mode, nonce, dev, https, storage: storageOrigins(process.env) });
    if (nonce) {
      // Next.js takes the nonce from the request's CSP header while rendering.
      headers.set("content-security-policy", csp);
      headers.set("x-nonce", nonce);
    }
  }

  // The request reaches the page unchanged unless a header had to go, or one was added.
  const touched = stripped || !!institute || !!nonce || inspectCookie !== undefined;
  const init = touched ? { request: { headers } } : undefined;
  let res: NextResponse;
  if (servedPath !== pathname) {
    const url = req.nextUrl.clone();
    url.pathname = servedPath;
    res = NextResponse.rewrite(url, init);
  } else {
    res = NextResponse.next(init);
  }
  // Route handlers (files, JSON, webhooks) keep whatever policy they set themselves.
  if (csp) res.headers.set("Content-Security-Policy", csp);
  return send(res);
}

export const config = {
  // Everything except build assets, which carry no HTML (next.config.ts still gives them the
  // other headers; they need no HSTS of their own, as the pages that load them carry it).
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|icon\\.png|apple-icon\\.png|opengraph-image\\.png).*)"],
};
