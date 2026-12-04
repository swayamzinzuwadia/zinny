/**
 * An institute's web addresses: the table (tenant_domains), the core API that changes it
 * (setUniversityModeTx, ensureFallbackAddressTx: Zinny team only), the host lookup the proxy
 * uses (resolveHost), and the links built from it (links, originFor, hrefs).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, tenantDomains, universities } from "@/db/schema";
import type { Actor } from "@/server/authz/engine";
import { ensureFallbackAddressTx, setUniversityModeTx } from "@/server/core";
import { ConflictError, ForbiddenError, ValidationError } from "@/server/errors";
import { hrefsFor, siteContextFrom } from "@/server/site/context";
import { links, linksFrom, originFor, platformOrigin, siteAddressTag } from "@/server/site/links";
import { RETRY_MS, STALE_MS, clearSiteCache, resolveHost, siteAddressesFor, type HostLookup, type HostRow } from "@/server/site/resolve";
import { expectTenantIsolated } from "../helpers/isolation";
import { makeUniversity, person, uniqueCode } from "../fixtures";
import { makeWhiteLabel, zinnyTeam } from "./fixtures";

let team: Actor;

beforeAll(async () => {
  team = await zinnyTeam();
});
beforeEach(() => clearSiteCache());
afterAll(async () => {
  clearSiteCache();
  await closeDb();
});

const rowsOf = (universityId: string) => systemDb().select().from(tenantDomains).where(eq(tenantDomains.universityId, universityId));

/** That a write is refused by this very constraint, not by some other one. */
async function refusedBy(write: PromiseLike<unknown>, constraint: string) {
  const err = await Promise.resolve(write).then(
    () => null,
    (e: unknown) => e as { constraint_name?: string; cause?: { constraint_name?: string } },
  );
  expect(err, `expected ${constraint} to refuse the write`).not.toBeNull();
  expect(err!.constraint_name ?? err!.cause?.constraint_name).toBe(constraint);
}

describe("tenant_domains", () => {
  it("is isolated between institutes", () =>
    expectTenantIsolated(tenantDomains, (uni) => ({
      universityId: uni.id,
      hostname: `${uniqueCode("h").toLowerCase()}.isolation.test`,
      purpose: "both" as const,
      kind: "custom" as const,
      status: "pending" as const,
    })));

  it("lets a hostname be claimed by one institute only, while unproved claims don't block anyone", async () => {
    const a = await makeUniversity("Claim A");
    const b = await makeUniversity("Claim B");
    const hostname = `${uniqueCode("c").toLowerCase()}.claims.test`;
    const row = (universityId: string, status: "pending" | "verifying" | "active") => ({ universityId, hostname, purpose: "both" as const, kind: "custom" as const, status });
    // Two pending claims for the same name coexist.
    await systemDb().insert(tenantDomains).values([row(a.id, "pending"), row(b.id, "pending")]);
    await systemDb().insert(tenantDomains).values(row(a.id, "active"));
    await expect(systemDb().insert(tenantDomains).values(row(b.id, "verifying"))).rejects.toThrow();
  });

  it("keeps one primary address per purpose, with 'both' counting for the app and the website", async () => {
    const u = await makeUniversity("Primaries");
    const add = (purpose: "app" | "site" | "both") =>
      systemDb().insert(tenantDomains).values({ universityId: u.id, hostname: `${uniqueCode("p").toLowerCase()}.primary.test`, purpose, kind: "custom", status: "active", isPrimary: true });
    await add("app");
    await add("site");
    await expect(add("app")).rejects.toThrow();
    await expect(add("both")).rejects.toThrow();
    // Only an active address can be primary, and a redirect row needs its target.
    await expect(
      systemDb().insert(tenantDomains).values({ universityId: u.id, hostname: "pending.primary.test", purpose: "app", kind: "custom", status: "pending", isPrimary: true }),
    ).rejects.toThrow();
    await expect(systemDb().insert(tenantDomains).values({ universityId: u.id, hostname: "www.primary.test", purpose: "both", kind: "custom", status: "redirect" })).rejects.toThrow();
  });

  it("checks each purpose's primary on its own: a website primary blocks a 'both' one with no app primary, and the other way round", async () => {
    const add = (universityId: string, purpose: "app" | "site" | "both") =>
      systemDb().insert(tenantDomains).values({ universityId, hostname: `${uniqueCode("p").toLowerCase()}.primary.test`, purpose, kind: "custom", status: "active", isPrimary: true });
    const site = await makeUniversity("Website primary");
    await add(site.id, "site");
    await refusedBy(add(site.id, "both"), "tenant_domains_primary_site_uq");
    await add(site.id, "app");
    const app = await makeUniversity("App primary");
    await add(app.id, "app");
    await refusedBy(add(app.id, "both"), "tenant_domains_primary_app_uq");
    await add(app.id, "site");
  });

  it("keeps one fallback address per institute; a removed one makes room for the next", async () => {
    const u = await makeUniversity("Fallbacks");
    const fallback = (status: "active" | "pending") =>
      systemDb().insert(tenantDomains).values({ universityId: u.id, hostname: `${uniqueCode("f").toLowerCase()}.fallback.test`, purpose: "both", kind: "fallback", status }).returning();
    const [first] = await fallback("active");
    await refusedBy(fallback("pending"), "tenant_domains_fallback_uq");
    await systemDb().update(tenantDomains).set({ status: "removed" }).where(eq(tenantDomains.id, first.id));
    await fallback("active");
  });

  it("lets a redirect row hold its hostname against every other institute", async () => {
    const a = await makeUniversity("Redirect A");
    const b = await makeUniversity("Redirect B");
    const code = uniqueCode("r").toLowerCase();
    const [target] = await systemDb().insert(tenantDomains).values({ universityId: a.id, hostname: `${code}.redirect.test`, purpose: "both", kind: "custom", status: "active" }).returning();
    const www = `www.${code}.redirect.test`;
    await systemDb().insert(tenantDomains).values({ universityId: a.id, hostname: www, purpose: "both", kind: "custom", status: "redirect", redirectToId: target.id });
    await refusedBy(systemDb().insert(tenantDomains).values({ universityId: b.id, hostname: www, purpose: "both", kind: "custom", status: "active" }), "tenant_domains_claimed_host_uq");
  });

  it("stores host names only as normalised: lowercase, no port, no trailing dot", async () => {
    const u = await makeUniversity("Shapes");
    for (const hostname of ["Upper.test", "port.test:443", "dot.test.", "-dash.test", "spa ce.test"]) {
      await expect(systemDb().insert(tenantDomains).values({ universityId: u.id, hostname, purpose: "both", kind: "custom" }), hostname).rejects.toThrow();
    }
  });
});

describe("setUniversityModeTx (Zinny team only)", () => {
  it("sets the mode in the transaction that creates the institute, and logs it", async () => {
    const { uni } = await makeWhiteLabel(team);
    const [u] = await systemDb().select({ mode: universities.mode }).from(universities).where(eq(universities.id, uni.id));
    expect(u.mode).toBe("white_label");
    const [log] = await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, uni.id), eq(auditLog.action, "university.mode")));
    expect(log.actorUserId).toBe(team.userId);
    expect(log.data).toEqual({ from: "shared", to: "white_label" });
  });

  it("is refused to anyone outside the Zinny team, the institute's own admin included", async () => {
    const uni = await makeUniversity("Not yours");
    const admin = await (await person("Admin Ada", "institute_admin", { universityId: uni.id })).actor();
    const support = await zinnyTeam("support_agent");
    for (const who of [admin, support]) {
      await expect(systemDb().transaction((tx) => setUniversityModeTx(tx, who, uni.id, "white_label"))).rejects.toBeInstanceOf(ForbiddenError);
    }
    const [u] = await systemDb().select({ mode: universities.mode }).from(universities).where(eq(universities.id, uni.id));
    expect(u.mode).toBe("shared");
  });

  it("can't change an institute that already exists: today's institutes stay shared", async () => {
    const uni = await makeUniversity("Existing");
    await expect(systemDb().transaction((tx) => setUniversityModeTx(tx, team, uni.id, "white_label"))).rejects.toBeInstanceOf(ConflictError);
    const { uni: wl } = await makeWhiteLabel(team);
    await expect(systemDb().transaction((tx) => setUniversityModeTx(tx, team, wl.id, "shared"))).rejects.toBeInstanceOf(ConflictError);
    // Setting the mode it has changes nothing and is allowed.
    expect(await systemDb().transaction((tx) => setUniversityModeTx(tx, team, wl.id, "white_label"))).toEqual({ mode: "white_label", changed: false });
  });
});

describe("ensureFallbackAddressTx (Zinny team only)", () => {
  it("makes <slug>.<fallback domain>, active and primary for the app and the website, once", async () => {
    const { uni, address } = await makeWhiteLabel(team);
    expect(address).toMatchObject({ hostname: `${uni.slug}.localhost`, purpose: "both", kind: "fallback", status: "active", isPrimary: true, createdBy: team.userId });
    // Calling it again returns the same address.
    const again = await systemDb().transaction((tx) => ensureFallbackAddressTx(tx, team, uni.id));
    expect(again.id).toBe(address.id);
    expect(await rowsOf(uni.id)).toHaveLength(1);
    const [log] = await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, uni.id), eq(auditLog.action, "site_address.create")));
    expect(log).toMatchObject({ actorUserId: team.userId, entity: "tenant_domain", entityId: address.id });
  });

  it("keeps the stored address when the slug changes later", async () => {
    const { uni, address } = await makeWhiteLabel(team);
    await systemDb().update(universities).set({ slug: `${uni.slug}-renamed` }).where(eq(universities.id, uni.id));
    const again = await systemDb().transaction((tx) => ensureFallbackAddressTx(tx, team, uni.id));
    expect(again.hostname).toBe(address.hostname);
  });

  it("is refused to anyone outside the Zinny team", async () => {
    const { uni } = await makeWhiteLabel(team);
    await systemDb().delete(tenantDomains).where(eq(tenantDomains.universityId, uni.id));
    const admin = await (await person("Admin Ari", "institute_admin", { universityId: uni.id })).actor();
    await expect(systemDb().transaction((tx) => ensureFallbackAddressTx(tx, admin, uni.id))).rejects.toBeInstanceOf(ForbiddenError);
    const support = await zinnyTeam("support_agent");
    await expect(systemDb().transaction((tx) => ensureFallbackAddressTx(tx, support, uni.id))).rejects.toBeInstanceOf(ForbiddenError);
    expect(await rowsOf(uni.id)).toHaveLength(0);
  });

  it("is refused, with what to set, while Zinny's neutral domain isn't set", async () => {
    const { uni } = await makeWhiteLabel(team);
    await systemDb().delete(tenantDomains).where(eq(tenantDomains.universityId, uni.id));
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SITE_FALLBACK_DOMAIN", "");
    try {
      await expect(systemDb().transaction((tx) => ensureFallbackAddressTx(tx, team, uni.id))).rejects.toThrow("Set SITE_FALLBACK_DOMAIN, then try again.");
    } finally {
      vi.unstubAllEnvs();
    }
    expect(await rowsOf(uni.id)).toHaveLength(0);
  });

  it("is only for a white-label institute", async () => {
    const uni = await makeUniversity("Shared one");
    await expect(systemDb().transaction((tx) => ensureFallbackAddressTx(tx, team, uni.id))).rejects.toBeInstanceOf(ValidationError);
    expect(await rowsOf(uni.id)).toHaveLength(0);
  });

  it("refuses a host another institute already holds, and leaves the transaction usable", async () => {
    const { uni, address } = await makeWhiteLabel(team);
    const slug = `wl-clash-${uniqueCode("").toLowerCase()}`;
    await systemDb().update(tenantDomains).set({ hostname: `${slug}.localhost` }).where(eq(tenantDomains.id, address.id));
    await expect(
      systemDb().transaction(async (tx) => {
        const [other] = await tx.insert(universities).values({ name: "Clash", slug, invoicePrefix: "CL" }).returning();
        await setUniversityModeTx(tx, team, other.id, "white_label");
        try {
          await ensureFallbackAddressTx(tx, team, other.id);
        } catch (e) {
          // The savepoint keeps the transaction alive for whatever the caller does next.
          await tx.select().from(universities).where(eq(universities.id, uni.id));
          throw e;
        }
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("resolveHost", () => {
  const counting = () => {
    const calls: string[] = [];
    const lookup: HostLookup = async (h) => {
      calls.push(h);
      return null;
    };
    return { calls, lookup };
  };

  it("never asks the database about Zinny's own addresses, Vercel's included", async () => {
    const env = { NODE_ENV: "production", APP_URL: "https://app.zinny.in", PLATFORM_HOSTS: "zinny.in", VERCEL_URL: "zinny-x.vercel.app", VERCEL_BRANCH_URL: "zinny-git-b.vercel.app", VERCEL_PROJECT_PRODUCTION_URL: "zinny.vercel.app" };
    const { calls, lookup } = counting();
    for (const h of ["app.zinny.in", "APP.ZINNY.IN:443", "zinny.in", "zinny-x.vercel.app", "zinny-git-b.vercel.app", "zinny.vercel.app"]) {
      expect(await resolveHost(h, { env, lookup }), h).toEqual({ kind: "platform" });
    }
    expect(await resolveHost("localhost:3100", { env: { NODE_ENV: "test" }, lookup })).toEqual({ kind: "platform" });
    expect(calls).toEqual([]);
  });

  it("finds an institute's active address, whatever case or port the visitor typed", async () => {
    const { uni, address } = await makeWhiteLabel(team);
    const r = await resolveHost(`${address.hostname.toUpperCase()}:3100`);
    expect(r).toEqual({ kind: "institute", universityId: uni.id, slug: uni.slug, mode: "white_label", purpose: "both", addressId: address.id, hostname: address.hostname, addressKind: "fallback" });
  });

  it("knows unknown hosts, unproved claims and addresses being verified apart", async () => {
    expect(await resolveHost("nobody.localhost")).toEqual({ kind: "unknown" });
    expect(await resolveHost("not a host")).toEqual({ kind: "unknown" });
    const u = await makeUniversity("Pending one");
    await systemDb().insert(tenantDomains).values({ universityId: u.id, hostname: "pending-one.localhost", purpose: "both", kind: "custom", status: "verifying" });
    expect(await resolveHost("pending-one.localhost")).toEqual({ kind: "inactive" });
    // An unproved claim blocks nobody and changes nothing.
    await systemDb().insert(tenantDomains).values({ universityId: u.id, hostname: "pending-two.localhost", purpose: "both", kind: "custom", status: "pending" });
    expect(await resolveHost("pending-two.localhost")).toEqual({ kind: "unknown" });
  });

  it("answers a redirect row only with a stored, active address of the same institute", async () => {
    const { uni, address } = await makeWhiteLabel(team);
    const www = `www.${address.hostname}`;
    await systemDb().insert(tenantDomains).values({ universityId: uni.id, hostname: www, purpose: "both", kind: "custom", status: "redirect", redirectToId: address.id });
    expect(await resolveHost(www)).toEqual({ kind: "redirect", to: address.hostname, universityId: uni.id });

    // A row pointing at another institute's address is not followed.
    const { uni: other, address: theirs } = await makeWhiteLabel(team, "Other Academy");
    const stray = `stray.${address.hostname}`;
    await systemDb().insert(tenantDomains).values({ universityId: uni.id, hostname: stray, purpose: "both", kind: "custom", status: "redirect", redirectToId: theirs.id });
    // (It stays the institute's claimed host, so it is not found rather than Zinny's site.)
    expect(await resolveHost(stray)).toEqual({ kind: "inactive" });
    expect(other.id).not.toBe(uni.id);

    // Nor is one whose target is no longer active.
    await systemDb().update(tenantDomains).set({ status: "removed", isPrimary: false }).where(eq(tenantDomains.id, address.id));
    clearSiteCache();
    expect(await resolveHost(www)).toEqual({ kind: "inactive" });
  });

  it("keeps answers, unknown ones too, for SITE_HOST_CACHE_SECONDS, until cleared", async () => {
    const { calls, lookup } = counting();
    const env = { NODE_ENV: "test", SITE_HOST_CACHE_SECONDS: "60" };
    const t0 = 1_000_000;
    await resolveHost("cached.localhost", { env, lookup, now: t0 });
    await resolveHost("CACHED.localhost:3000", { env, lookup, now: t0 + 59_000 });
    expect(calls).toEqual(["cached.localhost"]);
    await resolveHost("cached.localhost", { env, lookup, now: t0 + 61_000 });
    expect(calls).toHaveLength(2);
    clearSiteCache({ host: "cached.localhost" });
    await resolveHost("cached.localhost", { env, lookup, now: t0 + 62_000 });
    expect(calls).toHaveLength(3);
    // 0 turns the cache off.
    await resolveHost("cached.localhost", { env: { NODE_ENV: "test", SITE_HOST_CACHE_SECONDS: "0" }, lookup, now: t0 + 62_001 });
    expect(calls).toHaveLength(4);
  });

  it("asks once for many requests at the same moment, and forgets a failed lookup", async () => {
    let calls = 0;
    let fail = true;
    const lookup: HostLookup = async () => {
      calls++;
      if (fail) throw new Error("connection refused");
      return null;
    };
    const env = { NODE_ENV: "test" };
    const results = await Promise.allSettled([1, 2, 3].map(() => resolveHost("flaky.localhost", { env, lookup })));
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    expect(calls).toBe(1);
    fail = false;
    expect(await resolveHost("flaky.localhost", { env, lookup })).toEqual({ kind: "unknown" });
    expect(calls).toBe(2);
  });

  it("gives up on a database that doesn't answer in time, and asks again next time", async () => {
    let calls = 0;
    const never: HostLookup = () => {
      calls++;
      return new Promise(() => {});
    };
    const env = { NODE_ENV: "test" };
    await expect(resolveHost("slow.localhost", { env, lookup: never, timeoutMs: 20 })).rejects.toThrow(/No answer from the database/);
    await expect(resolveHost("slow.localhost", { env, lookup: never, timeoutMs: 20 })).rejects.toThrow();
    expect(calls).toBe(2);
  });

  it("keeps a host's last answer through a database outage, for up to an hour, asking again every few seconds", async () => {
    const row: HostRow = {
      id: "00000000-0000-4000-8000-000000000001",
      universityId: "00000000-0000-4000-8000-000000000002",
      hostname: "outage.localhost",
      purpose: "both",
      kind: "custom",
      status: "active",
      slug: "outage",
      mode: "white_label",
      redirectHost: null,
      redirectStatus: null,
      redirectUniversityId: null,
    };
    let calls = 0;
    let down = false;
    let hang = false;
    const lookup: HostLookup = () => {
      calls++;
      if (hang) return new Promise(() => {});
      return down ? Promise.reject(new Error("connection refused")) : Promise.resolve(row);
    };
    const env = { NODE_ENV: "test", SITE_HOST_CACHE_SECONDS: "60" };
    const ask = (now: number) => resolveHost("outage.localhost", { env, lookup, now, timeoutMs: 20 });
    const t0 = 5_000_000;
    const live = await ask(t0);
    expect(live).toMatchObject({ kind: "institute", slug: "outage" });

    down = true;
    expect(await ask(t0 + 61_000)).toEqual(live);
    expect(calls).toBe(2);
    // While it stands in, the database is asked again only every RETRY_MS.
    expect(await ask(t0 + 61_000 + RETRY_MS - 1)).toEqual(live);
    expect(calls).toBe(2);
    // A database that hangs is no different from one that refuses.
    hang = true;
    expect(await ask(t0 + 61_000 + RETRY_MS + 1)).toEqual(live);
    expect(calls).toBe(3);
    hang = false;
    // An hour after the last real answer, it no longer stands in.
    await expect(ask(t0 + STALE_MS + 1)).rejects.toThrow(/connection refused/);
    expect(calls).toBe(4);
    // Back up: answered fresh again.
    down = false;
    expect(await ask(t0 + STALE_MS + 2)).toEqual(live);
    expect(calls).toBe(5);
  });

  it("forgets every host of an institute when asked to (a slug rename)", async () => {
    const { uni, address } = await makeWhiteLabel(team);
    expect((await resolveHost(address.hostname)).kind).toBe("institute");
    await systemDb().update(universities).set({ slug: `${uni.slug}-new` }).where(eq(universities.id, uni.id));
    expect(await resolveHost(address.hostname)).toMatchObject({ slug: uni.slug });
    clearSiteCache({ universityId: uni.id });
    expect(await resolveHost(address.hostname)).toMatchObject({ slug: `${uni.slug}-new` });
  });
});

describe("links and originFor", () => {
  const env = { NODE_ENV: "production", APP_URL: "https://app.zinny.in", SITE_FALLBACK_DOMAIN: "campus-sites.in" };

  it("give a shared institute Zinny's address with slug paths", async () => {
    const uni = await makeUniversity("Shared links");
    const l = await links(uni, env);
    expect(l.app("/learn/invoices")).toBe(`https://app.zinny.in/${uni.slug}/learn/invoices`);
    expect(l.site("/")).toBe(`https://app.zinny.in/site/${uni.slug}`);
    expect(l.site("/courses/1?x=1")).toBe(`https://app.zinny.in/site/${uni.slug}/courses/1?x=1`);
    expect(l.shared("/reset/tok")).toBe("https://app.zinny.in/reset/tok");
    expect(await originFor(uni.id, "app", env)).toBe("https://app.zinny.in");
  });

  it("give a white-label institute its own address with short paths", async () => {
    const { uni, address } = await makeWhiteLabel(team);
    const l = await links(uni, env);
    const origin = `https://${address.hostname}`;
    expect(l.appOrigin).toBe(origin);
    expect(l.app("/learn/invoices")).toBe(`${origin}/learn/invoices`);
    expect(l.site("/")).toBe(`${origin}/`);
    expect(l.shared("/reset/tok")).toBe(`${origin}/reset/tok`);
    expect(l.fromLegacy(`/${uni.slug}/learn/x?y=1`)).toBe(`${origin}/learn/x?y=1`);
    expect(l.fromLegacy(`/site/${uni.slug}/courses/1`)).toBe(`${origin}/courses/1`);
    expect(l.fromLegacy("/verify/ABC")).toBe(`${origin}/verify/ABC`);
    expect(l.fromLegacy("https://elsewhere.test/x")).toBe("https://elsewhere.test/x");
    expect(await originFor(uni.id, "site", env)).toBe(origin);
    expect(siteAddressTag(uni.id)).toBe(`site-address:${uni.id}`);
  });

  it("prefer the primary address, then the fallback, per purpose, and keep development's port", () => {
    const u = { slug: "sunrise" };
    const fallback = { id: "1", hostname: "sunrise.campus-sites.in", purpose: "both" as const, kind: "fallback" as const, isPrimary: false };
    const app = { id: "2", hostname: "learn.sunrise.edu", purpose: "app" as const, kind: "custom" as const, isPrimary: true };
    const l = linksFrom(u, [fallback, app], env);
    expect(l.app("/learn")).toBe("https://learn.sunrise.edu/learn");
    expect(l.site("/blog")).toBe("https://sunrise.campus-sites.in/blog");
    expect(linksFrom(u, [fallback], { NODE_ENV: "development", PORT: "3100" }).app("/admin")).toBe("http://sunrise.campus-sites.in:3100/admin");
    expect(platformOrigin({ NODE_ENV: "development", PORT: "3100" })).toBe("http://localhost:3100");
    expect(() => platformOrigin({ NODE_ENV: "production" })).toThrow(/APP_URL/);
  });

  it("cache an institute's addresses with the hosts, and clear them with it", async () => {
    const { uni } = await makeWhiteLabel(team);
    expect(await siteAddressesFor(uni.id)).toHaveLength(1);
    await systemDb().delete(tenantDomains).where(eq(tenantDomains.universityId, uni.id));
    expect(await siteAddressesFor(uni.id)).toHaveLength(1);
    clearSiteCache({ universityId: uni.id });
    expect(await siteAddressesFor(uni.id)).toHaveLength(0);
  });
});

describe("siteContext and hrefs", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  const id = "0b2f7e9c-1a2b-4c3d-8e9f-0123456789ab";

  it("is Zinny's own address without the proxy's headers, and the institute's with them", () => {
    expect(siteContextFrom(h({}))).toEqual({ kind: "platform" });
    expect(siteContextFrom(h({ "x-site-university": id, "x-site-host": "sunrise.localhost", "x-site-purpose": "both" }))).toEqual({ kind: "institute", universityId: id, host: "sunrise.localhost", purpose: "both" });
  });

  it("refuses a half-set or malformed set of headers rather than guess", () => {
    expect(() => siteContextFrom(h({ "x-site-university": id }))).toThrow();
    expect(() => siteContextFrom(h({ "x-site-university": "not-a-uuid", "x-site-host": "a", "x-site-purpose": "both" }))).toThrow();
    expect(() => siteContextFrom(h({ "x-site-university": id, "x-site-host": "a", "x-site-purpose": "everything" }))).toThrow();
  });

  it("gives short paths on the institute's address and slug paths on Zinny's", () => {
    const platform = hrefsFor({ kind: "platform" }, "sunrise");
    expect([platform.base, platform.app("/learn/x"), platform.site("/"), platform.site("/courses/1")]).toEqual(["/sunrise", "/sunrise/learn/x", "/site/sunrise", "/site/sunrise/courses/1"]);
    const both = hrefsFor({ kind: "institute", universityId: id, host: "sunrise.localhost", purpose: "both" }, "sunrise");
    expect([both.base, both.app("/learn/x"), both.site("/"), both.site("courses/1")]).toEqual(["", "/learn/x", "/", "/courses/1"]);
    const appOnly = hrefsFor({ kind: "institute", universityId: id, host: "learn.sunrise.edu", purpose: "app" }, "sunrise");
    expect([appOnly.base, appOnly.app("/admin"), appOnly.site("/blog")]).toEqual(["", "/admin", "/site/sunrise/blog"]);
  });
});
