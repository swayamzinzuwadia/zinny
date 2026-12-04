/**
 * The mapping table for an institute's own web address (src/server/site/paths.ts): every kind
 * of path, on each kind of address (app and site, app only, site only), and the reverse
 * direction links() uses. It also checks the table against the app's folders, so a new page
 * can't be added without deciding what an institute's address does with it.
 */
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  APP_SEGMENTS,
  MISSING_SEGMENT,
  PUBLIC_FILES,
  REFUSED_SEGMENTS,
  RESERVED_SLUGS,
  SHARED_APP_SEGMENTS,
  SHARED_PUBLIC_SEGMENTS,
  SITE_SEGMENTS,
  isInstitutePage,
  legacyToShort,
  mapInstituteRequest,
  refusedOnPlatform,
  platformPath,
  type SitePurpose,
} from "@/server/site/paths";

const slug = "sunrise";
const map = (purpose: SitePurpose, path: string, method = "GET") => mapInstituteRequest({ slug, purpose }, method, path);
const rewrite = (pathname: string) => ({ kind: "rewrite", pathname });
const redirect = (pathname: string) => ({ kind: "redirect", pathname });
const pass = { kind: "pass" };
const notFound = { kind: "notFound", pathname: `/site/${slug}/missing` };
const PURPOSES: SitePurpose[] = ["both", "app", "site"];
const WRITES = ["POST", "PUT", "PATCH", "DELETE"];

const appDir = new URL("../../src/app/", import.meta.url);
const folders = (dir: string) =>
  readdirSync(new URL(dir, appDir), { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("[") && !d.name.startsWith("(") && !d.name.startsWith("_"))
    .map((d) => d.name)
    .sort();

describe("the table covers the app", () => {
  it("knows every folder of the learner app and admin panel, and of the website", () => {
    expect(folders("[uni]/")).toEqual([...APP_SEGMENTS].sort());
    expect(folders("site/[uni]/")).toEqual([...SITE_SEGMENTS, MISSING_SEGMENT].sort());
  });

  it("decides every top-level page: shared, refused, the website, or the API", () => {
    const decided = new Set([...SHARED_PUBLIC_SEGMENTS, ...SHARED_APP_SEGMENTS, ...REFUSED_SEGMENTS, "site", "api"]);
    for (const name of folders("")) expect(decided.has(name), `src/app/${name} isn't in src/server/site/paths.ts`).toBe(true);
  });

  it("serves every file in public/ as a file", () => {
    const entries = readdirSync(new URL("../../public/", import.meta.url), { withFileTypes: true });
    expect(entries.map((e) => e.name).sort()).toEqual([...PUBLIC_FILES].sort());
    for (const e of entries) {
      const path = e.isDirectory() ? `/${e.name}/${readdirSync(new URL(`../../public/${e.name}/`, import.meta.url))[0]}` : `/${e.name}`;
      for (const p of PURPOSES) expect(map(p, path), `${p} ${path}`).toEqual(pass);
    }
    // A folder of public/ alone is not a file.
    expect(map("both", "/brand")).toEqual(notFound);
  });

  it("reserves every short path, so no institute's slug can be one", () => {
    for (const s of [...APP_SEGMENTS, ...SITE_SEGMENTS, MISSING_SEGMENT]) expect(RESERVED_SLUGS.has(s), s).toBe(true);
  });
});

describe("an address with the app and the website (both)", () => {
  it("rewrites the learner app, admin panel, profile and joining poster onto /<slug>/…", () => {
    expect(map("both", "/learn")).toEqual(rewrite("/sunrise/learn"));
    expect(map("both", "/learn/courses/abc")).toEqual(rewrite("/sunrise/learn/courses/abc"));
    expect(map("both", "/admin/finance/sales")).toEqual(rewrite("/sunrise/admin/finance/sales"));
    expect(map("both", "/profile")).toEqual(rewrite("/sunrise/profile"));
    expect(map("both", "/join-poster")).toEqual(rewrite("/sunrise/join-poster"));
    // Server actions post to the page's own (short) address.
    expect(map("both", "/admin/settings", "POST")).toEqual(rewrite("/sunrise/admin/settings"));
  });

  it("rewrites / and the website's pages onto /site/<slug>/…", () => {
    expect(map("both", "/")).toEqual(rewrite("/site/sunrise"));
    expect(map("both", "/courses/c1")).toEqual(rewrite("/site/sunrise/courses/c1"));
    expect(map("both", "/courses/c1/enrol")).toEqual(rewrite("/site/sunrise/courses/c1/enrol"));
    expect(map("both", "/blog")).toEqual(rewrite("/site/sunrise/blog"));
    expect(map("both", "/blog/page/2")).toEqual(rewrite("/site/sunrise/blog/page/2"));
    expect(map("both", "/faculty/f1")).toEqual(rewrite("/site/sunrise/faculty/f1"));
    expect(map("both", "/media/m1")).toEqual(rewrite("/site/sunrise/media/m1"));
    expect(map("both", "/preview")).toEqual(rewrite("/site/sunrise/preview"));
    expect(map("both", "/sitemap.xml")).toEqual(rewrite("/site/sunrise/sitemap.xml"));
    expect(map("both", "/robots.txt")).toEqual(rewrite("/site/sunrise/robots.txt"));
  });

  it("serves the shared pages as they are", () => {
    for (const p of ["/login", "/signup", "/signup/phone", "/reset", "/reset/tok", "/invite/tok", "/join", "/enter/tok", "/enter/email/tok", "/privacy", "/privacy/guardian/tok", "/verify/ABC123", "/frozen", "/suspended/institute", "/api/storage/u/a.png", "/api/v1/ping"]) {
      expect(map("both", p), p).toEqual(pass);
      expect(map("both", p, "POST"), `POST ${p}`).toEqual(pass);
    }
  });

  it("serves the institute's own paused page at /suspended, so Zinny's stays prerendered", () => {
    expect(map("both", "/suspended")).toEqual(rewrite("/suspended/institute"));
    expect(map("both", "/suspended/")).toEqual(rewrite("/suspended/institute"));
    expect(map("app", "/suspended")).toEqual(rewrite("/suspended/institute"));
    expect(map("site", "/suspended")).toEqual(notFound);
  });

  it("refuses Zinny's own pages and other institutes with the institute's not-found page", () => {
    for (const p of ["/platform", "/platform/institutes", "/marketplace", "/marketplace/library", "/book-a-demo", "/signup/institute", "/api/jobs/run", "/api/payments/razorpay", "/api", "/api/other", "/site", "/site/other-uni", "/site/other-uni/courses/1", "/other-uni", "/other-uni/learn", "/demo/admin", "/no-such-page", "/missing", "//learn"]) {
      expect(map("both", p), p).toEqual(notFound);
      for (const m of WRITES) expect(map("both", p, m), `${m} ${p}`).toEqual(notFound);
    }
  });

  it("redirects old slug links (GET and HEAD) to the short path, once", () => {
    expect(map("both", "/sunrise/learn")).toEqual(redirect("/learn"));
    expect(map("both", "/sunrise/learn/lessons/1", "HEAD")).toEqual(redirect("/learn/lessons/1"));
    expect(map("both", "/sunrise/admin/")).toEqual(redirect("/admin/"));
    expect(map("both", "/sunrise")).toEqual(redirect("/"));
    expect(map("both", "/site/sunrise")).toEqual(redirect("/"));
    expect(map("both", "/site/sunrise/courses/c1")).toEqual(redirect("/courses/c1"));
    // Where the short path then goes is decided again: no loop.
    expect(map("both", "/learn")).toEqual(rewrite("/sunrise/learn"));
  });

  it("never redirects to a path a browser would read as another site (//host or /\\host)", () => {
    for (const [p, to] of [
      ["/sunrise//evil.test/login", "/evil.test/login"],
      ["/sunrise///evil.test", "/evil.test"],
      ["/sunrise/\\evil.test", "/evil.test"],
      ["/site/sunrise//evil.test", "/evil.test"],
      ["/site/sunrise/\\/evil.test", "/evil.test"],
    ]) {
      const m = map("both", p);
      expect(m, p).toEqual(redirect(to));
      expect((m as { pathname: string }).pathname, p).not.toMatch(/^\/[/\\]/);
    }
  });

  it("serves writes to old slug links where they were sent, so a body is never lost to a redirect", () => {
    for (const m of WRITES) {
      expect(map("both", "/sunrise/admin/website/upload", m), m).toEqual(pass);
      expect(map("both", "/site/sunrise/courses/c1/enrol", m), m).toEqual(pass);
    }
  });

  it("gives Next's own files and the dev server's endpoints straight through", () => {
    expect(map("both", "/_next/webpack-hmr")).toEqual(pass);
    expect(map("both", "/__nextjs_original-stack-frames", "POST")).toEqual(pass);
  });
});

describe("an app-only address", () => {
  it("serves the app, sign-in pages and the institute's home in the app at /", () => {
    expect(map("app", "/")).toEqual(rewrite("/sunrise"));
    expect(map("app", "/learn/x")).toEqual(rewrite("/sunrise/learn/x"));
    for (const p of ["/login", "/signup", "/privacy", "/verify/A", "/api/storage/a", "/api/v1/ping"]) expect(map("app", p), p).toEqual(pass);
    expect(map("app", "/sunrise/admin")).toEqual(redirect("/admin"));
    expect(map("app", "/sunrise/admin", "POST")).toEqual(pass);
  });

  it("has no website: its pages and old links to it are not found", () => {
    for (const p of ["/courses/c1", "/blog", "/sitemap.xml", "/site/sunrise", "/site/sunrise/courses/c1"]) expect(map("app", p), p).toEqual(notFound);
    expect(map("app", "/site/sunrise/courses/c1/enrol", "POST")).toEqual(notFound);
  });
});

describe("a website-only address", () => {
  it("serves the website, its public pages and files", () => {
    expect(map("site", "/")).toEqual(rewrite("/site/sunrise"));
    expect(map("site", "/courses/c1")).toEqual(rewrite("/site/sunrise/courses/c1"));
    for (const p of ["/privacy", "/verify/A", "/api/storage/a"]) expect(map("site", p), p).toEqual(pass);
    expect(map("site", "/site/sunrise/blog")).toEqual(redirect("/blog"));
  });

  it("has no app: the app, sign-in pages, the keyed API and old app links are not found", () => {
    for (const p of ["/learn", "/admin", "/profile", "/login", "/signup", "/reset/x", "/join", "/enter/x", "/api/v1/ping", "/sunrise", "/sunrise/learn"]) {
      expect(map("site", p), p).toEqual(notFound);
    }
    expect(map("site", "/sunrise/admin/x", "POST")).toEqual(notFound);
  });
});

describe("the same table, the other way round (links)", () => {
  it("builds the slug path the proxy rewrites to, and reads it back", () => {
    expect(platformPath(slug, "app", "/")).toBe("/sunrise");
    expect(platformPath(slug, "app", "/learn/x")).toBe("/sunrise/learn/x");
    expect(platformPath(slug, "site", "/")).toBe("/site/sunrise");
    expect(platformPath(slug, "site", "/courses/1")).toBe("/site/sunrise/courses/1");
    expect(legacyToShort(slug, "/sunrise/learn/x")).toEqual({ area: "app", short: "/learn/x" });
    expect(legacyToShort(slug, "/site/sunrise/courses/1")).toEqual({ area: "site", short: "/courses/1" });
    expect(legacyToShort(slug, "/sunrise")).toEqual({ area: "app", short: "/" });
    expect(legacyToShort(slug, "/sunrisex/learn")).toBeNull();
    expect(legacyToShort(slug, "/site/other/x")).toBeNull();
    expect(legacyToShort(slug, "/reset/x")).toBeNull();
  });

  it("round-trips every app and website path: short → served path → short", () => {
    const app = ["/learn", "/learn/invoices/1", "/admin", "/admin/settings/web-address", "/profile", "/join-poster"];
    const site = ["/courses/c1", "/blog", "/blog/hello", "/faculty/f1", "/media/m1", "/sitemap.xml", "/robots.txt"];
    for (const p of app) {
      expect(map("both", p)).toEqual(rewrite(platformPath(slug, "app", p)));
      expect(legacyToShort(slug, platformPath(slug, "app", p))).toEqual({ area: "app", short: p });
      expect(map("both", platformPath(slug, "app", p))).toEqual(redirect(p));
    }
    for (const p of [...site, "/"]) {
      expect(map("both", p)).toEqual(rewrite(platformPath(slug, "site", p)));
      expect(legacyToShort(slug, platformPath(slug, "site", p))).toEqual({ area: "site", short: p });
      expect(map("both", platformPath(slug, "site", p))).toEqual(redirect(p));
    }
  });
});

describe("refusedOnPlatform", () => {
  it("refuses the institute's own paused page on Zinny's address, however it is spelled", () => {
    for (const p of ["/suspended/institute", "/suspended/institute/", "/suspended//institute", "/suspended/%69nstitute", "/Suspended/Institute"]) expect(refusedOnPlatform(p), p).toBe(true);
  });

  it("leaves every other path alone, Zinny's own /suspended included", () => {
    for (const p of ["/suspended", "/suspended/", "/suspended/institutes", "/suspended/institute/x", "/demo/suspended/institute", "/", "/login", "/%E0%A4"]) expect(refusedOnPlatform(p), p).toBe(false);
  });
});

describe("isInstitutePage", () => {
  const site = { slug, purpose: "both" as const };

  it("is true for the institute's app and website, short or by its old slug path, with a query", () => {
    for (const p of ["/learn", "/admin/users?tab=staff", "/profile", "/courses/1", "/blog/hello", "/", `/${slug}/learn/x`, `/site/${slug}/courses/1`]) expect(isInstitutePage(site, p), p).toBe(true);
  });

  it("is false for shared pages, Zinny's pages, other institutes and anything not there", () => {
    for (const p of ["/join", "/privacy/my", "/privacy/my?x=1", "/login", "/signup", "/reset/t", "/verify/A", "/frozen", "/suspended", "/marketplace", "/platform", "/other/learn", "/nope"]) {
      expect(isInstitutePage(site, p), p).toBe(false);
    }
  });

  it("follows the address's purpose", () => {
    expect(isInstitutePage({ slug, purpose: "site" }, "/learn")).toBe(false);
    expect(isInstitutePage({ slug, purpose: "app" }, "/courses/1")).toBe(false);
  });
});
