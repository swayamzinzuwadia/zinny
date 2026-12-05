/**
 * How a path on an institute's own web address maps onto the app's pages, which stay where
 * they are (`/[uni]/…` for the learner app and admin panel, `/site/[uni]/…` for the website).
 * The proxy uses `mapInstituteRequest` on every request to an institute's address, and
 * links (./links.ts) build the same paths the other way round, so the two always agree.
 *
 * On an address whose purpose is `both` (the fallback address):
 *
 *   /learn, /admin, /profile, /join-poster …   rewrite to /<slug>/…
 *   /, /courses/…, /blog/… (the website)       rewrite to /site/<slug>/…
 *   /login, /signup, /reset, /invite, /join,
 *   /enter, /privacy, /verify, /frozen,
 *   /api/storage, /api/v1                      served as they are (shared pages)
 *   /suspended                                 rewrite to /suspended/institute (Zinny's
 *                                              /suspended names Zinny; both are prerendered)
 *   /platform, /marketplace, /book-a-demo,
 *   /dev (the kit page), /signup/institute,
 *   /api/jobs, /api/payments,
 *   another institute                          the institute's own not-found page
 *   /<own-slug>/…, /site/<own-slug>/…          GET and HEAD: 308 to the short path;
 *                                              any other method is served as it is, so a
 *                                              form or upload posting there never loses its body
 *
 * An `app` address has no website (`/` is the institute's home in the app, website paths are
 * not found); a `site` address has only the website and its public pages.
 *
 * Plain module: no Node or Next imports.
 */

export type SitePurpose = "app" | "site" | "both";
export type SiteArea = "app" | "site";

export type SiteMapping =
  | { kind: "rewrite"; pathname: string }
  | { kind: "redirect"; pathname: string }
  | { kind: "notFound"; pathname: string }
  | { kind: "pass" };

/** The learner app and admin panel: the folders under src/app/[uni]. */
export const APP_SEGMENTS: ReadonlySet<string> = new Set(["learn", "admin", "profile", "join-poster"]);

/** The website: the folders under src/app/site/[uni], and its two text files. */
export const SITE_SEGMENTS: ReadonlySet<string> = new Set(["blog", "courses", "faculty", "media", "preview", "sitemap.xml", "robots.txt"]);

/**
 * The page an institute's address shows for a path that isn't there: the website's own
 * not-found, inside its header and footer (src/app/site/[uni]/missing).
 */
export const MISSING_SEGMENT = "missing";

/** Public pages that read nothing of a signed-in person: served on every institute address. */
export const SHARED_PUBLIC_SEGMENTS: ReadonlySet<string> = new Set(["privacy", "verify"]);

/** Signing in, signing up and the pages around them: served where the app is (app and both). */
export const SHARED_APP_SEGMENTS: ReadonlySet<string> = new Set(["login", "signup", "reset", "invite", "join", "enter", "frozen", "suspended"]);

/**
 * The institute's own "this space is paused" page. Zinny's /suspended stays a prerendered page
 * that reads nothing of the request, so the institute's version is a page of its own.
 */
export const SUSPENDED_HERE = "/suspended/institute";

/**
 * On Zinny's own address the institute's paused page is not found, as it was before it
 * existed: the proxy serves this path instead, which matches no page of its own (only the
 * catch-all src/app/[uni]/[...rest]), so Next answers with Zinny's not-found page (404). The
 * page stays prerendered for the rewrite above.
 */
export const PLATFORM_NOT_FOUND = `${SUSPENDED_HERE}/${MISSING_SEGMENT}`;

/** Whether Zinny's own address refuses this path (a page only an institute's address serves). */
export function refusedOnPlatform(pathname: string): boolean {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // Not valid percent-encoding: judged as sent.
  }
  return /^\/+suspended\/+institute\/*$/i.test(path);
}

/** Zinny's own pages, never shown on an institute's address. `dev` is the development-only kit page. */
export const REFUSED_SEGMENTS: ReadonlySet<string> = new Set(["platform", "marketplace", "book-a-demo", "sample-website", "dev"]);

/** Top-level entries of public/: served as files on every address (logos, images). */
export const PUBLIC_FILES: ReadonlySet<string> = new Set(["brand", "file.svg", "globe.svg", "next.svg", "vercel.svg", "window.svg"]);

/**
 * Web addresses an institute can't take, because the app already uses them at the top level
 * (zinny.app/<slug> would never reach it), or because they are a short path on an institute's
 * own address (where /<slug>/… still has to redirect).
 */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "platform", "login", "logout", "signup", "join", "marketplace", "api", "invite", "reset", "verify", "site", "admin", "learn", "_next", "static",
  "public", "brand", "favicon.ico", "robots.txt", "sitemap.xml", "help", "support", "www", "app", "zinny",
  // Every other top-level page, so no institute's address can shadow it (tests/security/auth-reserved-slugs).
  "privacy", "frozen", "suspended", "book-a-demo", "sample-website", "kyc", "terms", "legal", "grievance", "security", "status",
  "pricing", "about", "contact", "blog", "docs", "onboarding", "account", "settings",
  // The development-only kit page (src/app/dev/kit), not found in production.
  "dev",
  // One-time sign-in links from an institute's own website: /enter/<token>.
  "enter",
  // Short paths on an institute's own address (white label).
  ...APP_SEGMENTS, ...SITE_SEGMENTS, MISSING_SEGMENT,
]);

const SAFE_METHODS = new Set(["GET", "HEAD"]);

const hasApp = (p: SitePurpose) => p === "app" || p === "both";
const hasSite = (p: SitePurpose) => p === "site" || p === "both";

/**
 * Where a short path lives on Zinny's own address: `platformPath("demo", "app", "/learn")` is
 * "/demo/learn"; `platformPath("demo", "site", "/")` is "/site/demo". The proxy rewrites to it.
 */
export function platformPath(slug: string, area: SiteArea, path: string): string {
  const rest = path === "/" || path === "" ? "" : path.startsWith("/") ? path : `/${path}`;
  return area === "app" ? `/${slug}${rest}` : `/site/${slug}${rest}`;
}

/**
 * The short form of an old slug path of this institute: "/demo/learn/x" → app "/learn/x",
 * "/site/demo/courses/1" → site "/courses/1", "/demo" → app "/". Null for any other path.
 * The short form never starts with "//" or "/\": a browser reads those as another site, and
 * the proxy redirects to it.
 */
export function legacyToShort(slug: string, pathname: string): { area: SiteArea; short: string } | null {
  const segs = pathname.split("/");
  const short = (rest: string[]) => `/${rest.join("/").replace(/^[/\\]+/, "")}`;
  // segs[0] is "" (the path starts with "/").
  if (segs[1] === slug) return { area: "app", short: short(segs.slice(2)) };
  if (segs[1] === "site" && segs[2] === slug) return { area: "site", short: short(segs.slice(3)) };
  return null;
}

/** The institute's own not-found page, for a request on its address. */
const notFound = (slug: string): SiteMapping => ({ kind: "notFound", pathname: platformPath(slug, "site", `/${MISSING_SEGMENT}`) });

/**
 * What to do with a request on an institute's own address. `pathname` is the path as the
 * browser sent it (percent-encoded, no query string).
 */
export function mapInstituteRequest(site: { slug: string; purpose: SitePurpose }, method: string, pathname: string): SiteMapping {
  const { slug, purpose } = site;
  const segs = pathname.split("/");
  const first = segs[1] ?? "";
  const second = segs[2];
  const read = SAFE_METHODS.has(method.toUpperCase());

  // Next's own files (build output, hot reload in development) and public/ files.
  if (first === "_next" || first.startsWith("__nextjs")) return { kind: "pass" };
  if (PUBLIC_FILES.has(first) && (first.includes(".") ? segs.length === 2 : segs.length > 2)) return { kind: "pass" };

  if (first === "api") {
    if (second === "storage") return { kind: "pass" };
    // The keyed API answers only for the address's institute (src/server/api/handler.ts).
    if (second === "v1" && hasApp(purpose)) return { kind: "pass" };
    return notFound(slug);
  }

  if (REFUSED_SEGMENTS.has(first) || (first === "signup" && second === "institute")) return notFound(slug);
  if (SHARED_PUBLIC_SEGMENTS.has(first)) return { kind: "pass" };
  if (first === "suspended" && hasApp(purpose) && (pathname === "/suspended" || pathname === "/suspended/")) return { kind: "rewrite", pathname: SUSPENDED_HERE };
  if (SHARED_APP_SEGMENTS.has(first)) return hasApp(purpose) ? { kind: "pass" } : notFound(slug);
  if (APP_SEGMENTS.has(first)) return hasApp(purpose) ? { kind: "rewrite", pathname: platformPath(slug, "app", pathname) } : notFound(slug);

  // Old links that carry this institute's slug: redirect once to the short form. Writes are
  // served where they were sent, because a redirected POST would lose (or resend) its body.
  const legacy = legacyToShort(slug, pathname);
  if (legacy) {
    const here = legacy.area === "app" ? hasApp(purpose) : hasSite(purpose);
    if (!here) return notFound(slug);
    return read ? { kind: "redirect", pathname: legacy.short } : { kind: "pass" };
  }

  if (pathname === "/") return { kind: "rewrite", pathname: platformPath(slug, hasSite(purpose) ? "site" : "app", "/") };
  if (SITE_SEGMENTS.has(first)) {
    return hasSite(purpose) ? { kind: "rewrite", pathname: platformPath(slug, "site", pathname) } : notFound(slug);
  }

  // Another institute's slug, /site/<other>, or any path the app doesn't have.
  return notFound(slug);
}

/**
 * Whether a path on an institute's address (with or without its query) is one of that
 * institute's own app or website pages, as a short path or its old slug path. The shared pages
 * (/join, /privacy/my, /reset…) and anything not found there are not.
 */
export function isInstitutePage(site: { slug: string; purpose: SitePurpose }, path: string): boolean {
  const pathname = path.split(/[?#]/)[0];
  const m = mapInstituteRequest(site, "GET", pathname);
  if (m.kind === "redirect") return true;
  return m.kind === "rewrite" && legacyToShort(site.slug, m.pathname) !== null;
}

/**
 * The website's home for a page the browser shows at `browserPath`: "/site/<slug>" on Zinny's
 * address, "/" on the institute's own, where the website is at the root. For client code on
 * the website (its not-found page), which is cached once for both addresses and so can't be
 * told which one it is on.
 */
/**
 * The browser's path as the app's chrome reads it on an institute's own address, where the app
 * lives at short paths: "/<slug>/admin/x" becomes "/admin/x". A server action or old link can
 * still leave the browser on the slug path (Next follows the proxy's 308 on the server and
 * keeps the address it was sent to), and the trail and the menus must still match it. Any
 * other path is unchanged. Only for an address that serves the app at short paths.
 */
export function shortAppPath(path: string, slug: string | undefined): string {
  if (!slug) return path;
  const legacy = legacyToShort(slug, path);
  return legacy?.area === "app" ? legacy.short : path;
}

export function websiteHome(browserPath: string, slug: string): string {
  const legacy = platformPath(slug, "site", "/");
  return slug && (browserPath === legacy || browserPath.startsWith(`${legacy}/`)) ? legacy : "/";
}
