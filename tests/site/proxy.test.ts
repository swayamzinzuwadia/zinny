/**
 * The proxy on an institute's own web address (src/proxy.ts): spoofed x-site-* headers,
 * rewrites with the security work done on the served path, old slug links, redirect rows,
 * unknown hosts, other institutes, and a database that can't be reached.
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import nextConfig from "../../next.config";
import { closeDb, systemDb } from "@/db/client";
import { tenantDomains } from "@/db/schema";
import { proxy } from "@/proxy";
import { HSTS } from "@/server/security/csp";
import { clearSiteCache } from "@/server/site/resolve";
import { makeUniversity } from "../fixtures";
import { makeWhiteLabel, zinnyTeam } from "./fixtures";

const PLATFORM = "app.zinny.test";

let wl: Awaited<ReturnType<typeof makeWhiteLabel>>;
let other: Awaited<ReturnType<typeof makeWhiteLabel>>;
let host: string;

beforeAll(async () => {
  const team = await zinnyTeam();
  wl = await makeWhiteLabel(team, "Sunrise Academy");
  other = await makeWhiteLabel(team, "Moonlight Institute");
  host = wl.address.hostname;
});
beforeEach(() => {
  vi.stubEnv("APP_URL", `https://${PLATFORM}`);
  clearSiteCache();
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  clearSiteCache();
  await closeDb();
});

type Init = { method?: string; headers?: Record<string, string> };
const req = (h: string, path: string, init: Init = {}) =>
  new NextRequest(new URL(path, `https://${h}`), { method: init.method ?? "GET", headers: { host: h, ...init.headers } });

/** The request headers the proxy handed on to the page (NextResponse's x-middleware-request-*). */
const passedOn = (res: Response, name: string) => res.headers.get(`x-middleware-request-${name}`);
const overridden = (res: Response) => (res.headers.get("x-middleware-override-headers") ?? "").split(",").filter(Boolean);
const rewrittenTo = (res: Response) => {
  const r = res.headers.get("x-middleware-rewrite");
  return r ? new URL(r).pathname : null;
};

const productionEnv = () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("AUTH_SECRET", "y".repeat(48));
  vi.stubEnv("CRON_SECRET", "x".repeat(40));
  vi.stubEnv("KYC_ENCRYPTION_KEY", "a".repeat(64));
  vi.stubEnv("SITE_FALLBACK_DOMAIN", "campus-sites.test");
  vi.stubEnv("ZINNY_DEMO", "");
};

describe("spoofed x-site-* headers", () => {
  const spoof = { "x-site-university": randomUUID(), "x-site-host": "evil.test", "x-site-purpose": "both", "X-Site-Extra": "1" };

  it("are deleted on Zinny's own address, whatever the page", async () => {
    for (const path of ["/demo/learn", "/site/demo", "/api/storage/a/b.pdf", "/login"]) {
      const res = await proxy(req(PLATFORM, path, { headers: spoof }));
      expect(res.status, path).toBe(200);
      for (const name of ["x-site-university", "x-site-host", "x-site-purpose", "x-site-extra"]) {
        expect(passedOn(res, name), `${path} ${name}`).toBeNull();
        expect(overridden(res), path).not.toContain(name);
      }
      // The request was rewritten without them, rather than passed through as sent.
      expect(overridden(res).length, path).toBeGreaterThan(0);
    }
  });

  it("are replaced by the address's own on an institute's address", async () => {
    const res = await proxy(req(host, "/learn", { headers: spoof }));
    expect(passedOn(res, "x-site-university")).toBe(wl.uni.id);
    expect(passedOn(res, "x-site-host")).toBe(host);
    expect(passedOn(res, "x-site-purpose")).toBe("both");
    expect(passedOn(res, "x-site-extra")).toBeNull();
  });

  it("leave a request on Zinny's address untouched when none were sent", async () => {
    const res = await proxy(req(PLATFORM, "/site/demo"));
    expect(res.headers.get("x-middleware-override-headers")).toBeNull();
  });
});

describe("an institute's address", () => {
  it("serves its website at / with the static policy its prerendered pages need", async () => {
    const res = await proxy(req(host, "/"));
    expect(rewrittenTo(res)).toBe(`/site/${wl.uni.slug}`);
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toContain("'unsafe-inline'");
    expect(csp).not.toContain("'nonce-");
    expect(passedOn(res, "content-security-policy")).toBeNull();
    expect(passedOn(res, "x-site-university")).toBe(wl.uni.id);
    // The same for its other ISR pages.
    for (const p of ["/courses/c1", "/blog/hello"]) expect((await proxy(req(host, p))).headers.get("content-security-policy"), p).not.toContain("'nonce-");
  });

  it("serves the learner app with a fresh nonce, handed to Next.js on the rewritten request", async () => {
    const res = await proxy(req(host, "/learn/courses"));
    expect(rewrittenTo(res)).toBe(`/${wl.uni.slug}/learn/courses`);
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toMatch(/'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(passedOn(res, "content-security-policy")).toBe(csp);
  });

  it("leaves files and feeds to set their own policy, judged on the served path", async () => {
    for (const p of ["/learn/invoices/1", "/learn/lessons/1/file", "/media/m1", "/robots.txt", "/sitemap.xml"]) {
      const res = await proxy(req(host, p));
      expect(rewrittenTo(res), p).not.toBeNull();
      expect(res.headers.get("content-security-policy"), p).toBeNull();
    }
  });

  it("serves public files and shared pages as they are", async () => {
    for (const p of ["/brand/zinny-logo.png", "/login", "/verify/ABC"]) {
      const res = await proxy(req(host, p));
      expect(res.headers.get("x-middleware-next"), p).toBe("1");
      expect(rewrittenTo(res), p).toBeNull();
    }
  });

  it("shows its own not-found page for Zinny's pages and for other institutes", async () => {
    const missing = `/site/${wl.uni.slug}/missing`;
    for (const p of ["/platform", "/marketplace", "/book-a-demo", "/signup/institute", "/api/jobs/run", "/api/payments/razorpay", `/${other.uni.slug}/learn`, `/site/${other.uni.slug}`, "/demo/admin"]) {
      expect(rewrittenTo(await proxy(req(host, p))), p).toBe(missing);
    }
    // Searching there isn't counted against Zinny's marketplace limit; it simply isn't there.
    expect(rewrittenTo(await proxy(req(host, "/marketplace?q=maths")))).toBe(missing);
  });

  it("redirects old slug links once (GET and HEAD) and keeps the query", async () => {
    const res = await proxy(req(host, `/${wl.uni.slug}/learn/timetable?week=2`));
    expect(res.status).toBe(308);
    const to = new URL(res.headers.get("location")!);
    expect([to.host, to.pathname, to.search]).toEqual([host, "/learn/timetable", "?week=2"]);
    const head = await proxy(req(host, `/site/${wl.uni.slug}/courses/c1`, { method: "HEAD" }));
    expect(head.status).toBe(308);
    expect(new URL(head.headers.get("location")!).pathname).toBe("/courses/c1");
  });

  it("keeps an old slug link with a double slash on the institute's own address", async () => {
    for (const path of [`/${wl.uni.slug}//evil.test/login`, `/site/${wl.uni.slug}//evil.test`]) {
      const res = await proxy(req(host, path));
      expect(res.status, path).toBe(308);
      const location = res.headers.get("location")!;
      expect(location, path).not.toMatch(/^\/\//);
      expect(new URL(location, `https://${host}`).host, path).toBe(host);
    }
  });

  it("never redirects a write to an old slug link: it is served where it was sent", async () => {
    for (const method of ["POST", "PUT", "DELETE"]) {
      const res = await proxy(req(host, `/${wl.uni.slug}/admin/website/upload`, { method, headers: { "sec-fetch-site": "same-origin", origin: `https://${host}` } }));
      expect(res.status, method).toBe(200);
      expect(res.headers.get("location")).toBeNull();
      expect(res.headers.get("x-middleware-next")).toBe("1");
      expect(passedOn(res, "x-site-university")).toBe(wl.uni.id);
    }
  });

  it("refuses a write from another site, judged after the rewrite, and says so without Zinny's name", async () => {
    const res = await proxy(req(host, "/admin/settings", { method: "POST", headers: { "sec-fetch-site": "cross-site", origin: "https://evil.test" } }));
    expect(res.status).toBe(403);
    expect(await res.text()).not.toMatch(/zinny/i);
    // The one-click unsubscribe is exempt on the short path too (it is /<slug>/learn/… once rewritten).
    const unsub = await proxy(req(host, "/learn/settings/notifications/unsubscribe", { method: "POST", headers: { "sec-fetch-site": "cross-site" } }));
    expect(unsub.status).toBe(200);
    expect(rewrittenTo(unsub)).toBe(`/${wl.uni.slug}/learn/settings/notifications/unsubscribe`);
  });
});

describe("the institute's own paused page", () => {
  it("is served for /suspended on an institute's address", async () => {
    const res = await proxy(req(host, "/suspended"));
    expect(rewrittenTo(res)).toBe("/suspended/institute");
    expect(res.headers.get("content-security-policy")).not.toContain("'nonce-");
  });

  it("is not found on Zinny's own address, as before it existed, while Zinny's /suspended is unchanged", async () => {
    for (const p of ["/suspended/institute", "/suspended/institute/", "/suspended/%69nstitute", "/suspended//institute"]) {
      const res = await proxy(req(PLATFORM, p));
      // Served from a path that matches no page, so Next answers with its not-found page.
      expect(rewrittenTo(res), p).toMatch(/^\/suspended\/institute\/missing\/?$/);
      // The policy is the one an unmatched path always had.
      expect(res.headers.get("content-security-policy"), p).toContain("'nonce-");
    }
    const zinny = await proxy(req(PLATFORM, "/suspended?uni=demo"));
    expect(zinny.headers.get("x-middleware-next")).toBe("1");
    expect(rewrittenTo(zinny)).toBeNull();
  });
});

describe("redirect rows", () => {
  it("send the visitor to the stored address they point at, with the path and query", async () => {
    const www = `www.${host}`;
    await systemDb().insert(tenantDomains).values({ universityId: wl.uni.id, hostname: www, purpose: "both", kind: "custom", status: "redirect", redirectToId: wl.address.id });
    try {
      const res = await proxy(req(www, "/learn?tab=1"));
      expect(res.status).toBe(308);
      expect(res.headers.get("location")).toBe(`https://${host}/learn?tab=1`);
      // Nothing in the request can choose the target: not a path, nor a forwarded host.
      const sly = await proxy(req(www, "//evil.example/x", { headers: { "x-forwarded-host": www } }));
      expect(new URL(sly.headers.get("location")!).host).toBe(host);
    } finally {
      await systemDb().delete(tenantDomains).where(eq(tenantDomains.hostname, www));
    }
  });
});

describe("unknown hosts", () => {
  it("are Zinny's own site in development and tests", async () => {
    const res = await proxy(req("nobody-here.localhost", "/login"));
    expect(res.status).toBe(200);
    expect(passedOn(res, "x-site-university")).toBeNull();
  });

  it("are Zinny's own site in production too, as before addresses existed", async () => {
    productionEnv();
    // An alias of Zinny's domain nobody listed in PLATFORM_HOSTS keeps working.
    const res = await proxy(req("www.zinny-alias.example", "/login"));
    expect(res.status).toBe(200);
    expect(passedOn(res, "x-site-university")).toBeNull();
    // Zinny's own address and an institute's still work.
    expect((await proxy(req(PLATFORM, "/login"))).status).toBe(200);
    expect(rewrittenTo(await proxy(req(host, "/learn")))).toBe(`/${wl.uni.slug}/learn`);
  });

  it("under the neutral domain, with no institute holding the name, are not found in production, never Zinny's site", async () => {
    productionEnv();
    const res = await proxy(req(`nobody-here.${process.env.SITE_FALLBACK_DOMAIN}`, "/login"));
    expect(res.status).toBe(404);
    expect(await res.text()).not.toMatch(/zinny/i);
  });

  it("an institute's address being verified is not found, never Zinny's site, in every environment", async () => {
    const u = await makeUniversity("Verifying");
    const pending = `verifying-${randomUUID().slice(0, 8)}.example`;
    await systemDb().insert(tenantDomains).values({ universityId: u.id, hostname: pending, purpose: "both", kind: "custom", status: "verifying" });
    expect((await proxy(req(pending, "/"))).status).toBe(404);
    productionEnv();
    clearSiteCache();
    expect((await proxy(req(pending, "/login"))).status).toBe(404);
  });
});

describe("when the database can't be reached", () => {
  it("an institute's address answers 503, never Zinny's site; Zinny's own address is unaffected", async () => {
    await closeDb();
    vi.stubEnv("DATABASE_URL_OWNER", "postgres://nobody:nothing@127.0.0.1:1/none");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await proxy(req(host, "/learn"));
      expect(res.status).toBe(503);
      expect(res.headers.get("retry-after")).toBeTruthy();
      expect(await res.text()).not.toMatch(/zinny/i);
      expect(passedOn(res, "x-site-university")).toBeNull();
      // Zinny's own address never asks the database.
      expect((await proxy(req(PLATFORM, "/demo/learn"))).status).toBe(200);
    } finally {
      quiet.mockRestore();
      await closeDb();
      vi.unstubAllEnvs();
    }
    // Once it's back, the address works again: the failure wasn't remembered.
    vi.stubEnv("APP_URL", `https://${PLATFORM}`);
    expect(rewrittenTo(await proxy(req(host, "/learn")))).toBe(`/${wl.uni.slug}/learn`);
  });
});

describe("HSTS from the proxy", () => {
  const hsts = (res: Response) => res.headers.get("strict-transport-security");

  it("gives Zinny's own addresses and the fallback domain the full value, on pages, redirects and refusals alike", async () => {
    expect(hsts(await proxy(req(PLATFORM, "/login")))).toBe(HSTS.full);
    expect(hsts(await proxy(req(PLATFORM, "/demo/learn")))).toBe(HSTS.full);
    expect(hsts(await proxy(req(host, "/learn")))).toBe(HSTS.full);
    const old = await proxy(req(host, `/${wl.uni.slug}/learn`));
    expect(old.status).toBe(308);
    expect(hsts(old)).toBe(HSTS.full);
    const refused = await proxy(req(host, "/learn/x", { method: "POST", headers: { origin: "https://evil.test" } }));
    expect(refused.status).toBe(403);
    expect(hsts(refused)).toBe(HSTS.full);
  });

  it("gives an institute's custom address one year for that host only, live or being verified", async () => {
    const live = `learn-${randomUUID().slice(0, 8)}.example`;
    const verifying = `verify-${randomUUID().slice(0, 8)}.example`;
    await systemDb().insert(tenantDomains).values([
      { universityId: wl.uni.id, hostname: live, purpose: "both", kind: "custom", status: "active" },
      { universityId: wl.uni.id, hostname: verifying, purpose: "both", kind: "custom", status: "verifying" },
    ]);
    try {
      const page = await proxy(req(live, "/learn"));
      expect(rewrittenTo(page)).toBe(`/${wl.uni.slug}/learn`);
      expect(hsts(page)).toBe(HSTS.custom);
      const notYet = await proxy(req(verifying, "/"));
      expect(notYet.status).toBe(404);
      expect(hsts(notYet)).toBe(HSTS.custom);
    } finally {
      await systemDb().delete(tenantDomains).where(eq(tenantDomains.hostname, live));
      await systemDb().delete(tenantDomains).where(eq(tenantDomains.hostname, verifying));
    }
  });

  it("sends none on a host no setting or address names, so a browser keeps what it holds", async () => {
    productionEnv();
    const res = await proxy(req("www.zinny-alias.example", "/login"));
    expect(res.status).toBe(200);
    expect(hsts(res)).toBeNull();
    // Listed, the alias gets the full value.
    vi.stubEnv("PLATFORM_HOSTS", "www.zinny-alias.example");
    expect(hsts(await proxy(req("www.zinny-alias.example", "/login")))).toBe(HSTS.full);
  });

  it("with white label off (no neutral domain in production), sends the full value on every host, as before", async () => {
    productionEnv();
    vi.stubEnv("SITE_FALLBACK_DOMAIN", "");
    expect(hsts(await proxy(req("www.zinny-alias.example", "/login")))).toBe(HSTS.full);
    expect(hsts(await proxy(req(PLATFORM, "/login")))).toBe(HSTS.full);
  });

  it("isn't fixed at build time any more: next.config.ts sets none", async () => {
    const rules = await nextConfig.headers!();
    expect(rules.some((r) => r.headers.some((h) => h.key === "Strict-Transport-Security"))).toBe(false);
  });
});

describe("next.config.ts", () => {
  it("lets the PDF viewer's frame work on short paths too", async () => {
    const rules = await nextConfig.headers!();
    const frameable = rules.filter((r) => r.headers.some((h) => h.key === "X-Frame-Options" && h.value === "SAMEORIGIN")).map((r) => r.source);
    expect(frameable).toEqual(expect.arrayContaining(["/learn/lessons/:lessonId/file", "/admin/products/content/lessons/:lessonId/file"]));
  });
});
