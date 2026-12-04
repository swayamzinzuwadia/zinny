/**
 * Web addresses (src/server/site/hosts.ts): how a Host header is read, which hosts are Zinny's
 * own (from settings alone, Vercel's included), the fallback address, and HSTS per kind of
 * address as next.config.ts applies it.
 */
import { describe, expect, it } from "vitest";
import { fallbackDomain, fallbackHostFor, hostKind, isPlatformHost, normaliseHost, platformHosts } from "@/server/site/hosts";
import { HSTS, fullHstsHostPattern, hstsFor, hstsHeaderRules } from "@/server/security/csp";

describe("normaliseHost", () => {
  it("lowercases and drops the port and trailing dots", () => {
    expect(normaliseHost("App.Zinny.IN")).toBe("app.zinny.in");
    expect(normaliseHost("app.zinny.in:443")).toBe("app.zinny.in");
    expect(normaliseHost("sunrise.localhost:3100")).toBe("sunrise.localhost");
    expect(normaliseHost("learn.sunrise.edu.")).toBe("learn.sunrise.edu");
    expect(normaliseHost("learn.sunrise.edu.:8443")).toBe("learn.sunrise.edu");
    expect(normaliseHost("  learn.sunrise.edu  ")).toBe("learn.sunrise.edu");
  });

  it("writes international names in punycode, as they are stored", () => {
    expect(normaliseHost("शिक्षा.भारत")).toBe("xn--11b9de2ac9f.xn--h2brj9c");
    expect(normaliseHost("Bücher.de")).toBe("xn--bcher-kva.de");
  });

  it("takes the first of a forwarded list", () => {
    expect(normaliseHost("learn.sunrise.edu, proxy.internal")).toBe("learn.sunrise.edu");
  });

  it("refuses anything that isn't a host name, rather than repairing it", () => {
    for (const bad of ["", "   ", "evil.com@app.zinny.in", "app.zinny.in/path", "app zinny.in", "a\\b.com", "app.zinny.in?x", "app.zinny.in#x", "%61pp.zinny.in", "a..b", null, undefined, "x".repeat(300)]) {
      expect(normaliseHost(bad), String(bad)).toBeNull();
    }
    expect(normaliseHost("[::1]:3000")).toBe("[::1]");
  });
});

describe("Zinny's own addresses", () => {
  const env = {
    NODE_ENV: "production",
    APP_URL: "https://App.Zinny.in/",
    PLATFORM_HOSTS: "zinny.in, www.zinny.in ,",
    VERCEL_URL: "zinny-abc123.vercel.app",
    VERCEL_BRANCH_URL: "zinny-git-main-team.vercel.app",
    VERCEL_PROJECT_PRODUCTION_URL: "zinny.vercel.app",
  };

  it("come from APP_URL, PLATFORM_HOSTS and the three addresses Vercel gives a deployment", () => {
    expect([...platformHosts(env)].sort()).toEqual(["app.zinny.in", "www.zinny.in", "zinny-abc123.vercel.app", "zinny-git-main-team.vercel.app", "zinny.in", "zinny.vercel.app"].sort());
    for (const h of platformHosts(env)) expect(hostKind(h, env)).toBe("platform");
    expect(isPlatformHost("sunrise.campus-sites.in", env)).toBe(false);
  });

  it("are localhost in development and tests when APP_URL isn't set, and never without settings in production", () => {
    expect([...platformHosts({ NODE_ENV: "development" })].sort()).toEqual(["127.0.0.1", "localhost"]);
    expect([...platformHosts({ NODE_ENV: "test" })].sort()).toEqual(["127.0.0.1", "localhost"]);
    expect([...platformHosts({ NODE_ENV: "development", APP_URL: "http://localhost:3100" })]).toEqual(["localhost"]);
    expect([...platformHosts({ NODE_ENV: "production" })]).toEqual([]);
  });
});

describe("fallback addresses", () => {
  it("are <slug>.<SITE_FALLBACK_DOMAIN>, and <slug>.localhost in development and tests", () => {
    expect(fallbackHostFor("sunrise", { SITE_FALLBACK_DOMAIN: "campus-sites.in" })).toBe("sunrise.campus-sites.in");
    expect(fallbackHostFor("sunrise", { NODE_ENV: "development" })).toBe("sunrise.localhost");
    expect(fallbackHostFor("sunrise", { NODE_ENV: "test" })).toBe("sunrise.localhost");
    expect(fallbackDomain({ NODE_ENV: "production" })).toBeNull();
    expect(() => fallbackHostFor("sunrise", { NODE_ENV: "production" })).toThrow(/SITE_FALLBACK_DOMAIN/);
  });

  it("never say zinny when the domain doesn't", () => {
    expect(fallbackHostFor("sunrise", { SITE_FALLBACK_DOMAIN: "campus-sites.in" })).not.toMatch(/zinny/i);
  });

  it("are their own kind of address, as is everything under the domain", () => {
    const env = { NODE_ENV: "production", APP_URL: "https://app.zinny.in", SITE_FALLBACK_DOMAIN: "campus-sites.in" };
    expect(hostKind("sunrise.campus-sites.in", env)).toBe("fallback");
    expect(hostKind("campus-sites.in", env)).toBe("fallback");
    expect(hostKind("learn.sunrise.edu", env)).toBe("custom");
    expect(hostKind("evilcampus-sites.in", env)).toBe("custom");
    expect(hostKind(null, env)).toBe("custom");
  });
});

describe("HSTS per kind of address", () => {
  const env = {
    NODE_ENV: "production",
    APP_URL: "https://app.zinny.in",
    PLATFORM_HOSTS: "zinny.in",
    VERCEL_URL: "zinny-abc123.vercel.app",
    SITE_FALLBACK_DOMAIN: "campus-sites.in",
  };

  /** What Next does with a `headers()` rule's `has`/`missing` host (prepare-destination.js matchHas). */
  const valueFor = (host: string) => {
    const hostname = host.split(":", 1)[0].toLowerCase();
    const hits = hstsHeaderRules(env).filter((r) => {
      const has = "has" in r ? r.has!.every((h) => new RegExp(`^${h.value}$`).test(hostname)) : true;
      const missing = "missing" in r ? r.missing!.some((h) => new RegExp(`^${h.value}$`).test(hostname)) : false;
      return has && !missing;
    });
    expect(hits, host).toHaveLength(1);
    return hits[0].headers[0].value;
  };

  it("keeps the full value (two years, subdomains, preload) on Zinny's own addresses and the fallback domain", () => {
    expect(hstsFor("platform")).toBe("max-age=63072000; includeSubDomains; preload");
    expect(hstsFor("fallback")).toBe(HSTS.full);
    for (const h of ["app.zinny.in", "zinny.in", "zinny-abc123.vercel.app", "sunrise.campus-sites.in", "SUNRISE.campus-sites.in:443"]) expect(valueFor(h), h).toBe(HSTS.full);
  });

  it("gives an institute's own domain one year for that host only, never its other subdomains", () => {
    expect(hstsFor("custom")).toBe("max-age=31536000");
    for (const h of ["learn.sunrise.edu", "sunrise.edu", "app.zinny.in.evil.com", "appxzinny.in", "evilcampus-sites.in", "campus-sites.in.evil.com"]) {
      expect(valueFor(h), h).toBe(HSTS.custom);
      expect(valueFor(h)).not.toMatch(/includeSubDomains|preload/);
    }
  });

  it("escapes the dots in host names, so a look-alike host doesn't get Zinny's value", () => {
    expect(fullHstsHostPattern(env)).toContain("app\\.zinny\\.in");
    expect(valueFor("appXzinny.in")).toBe(HSTS.custom);
  });

  it("sends the one-year value everywhere when a build knows no hosts (it refuses to serve then)", () => {
    expect(hstsHeaderRules({ NODE_ENV: "production" })).toEqual([{ source: "/:path*", headers: [{ key: "Strict-Transport-Security", value: HSTS.custom }] }]);
  });
});
