/**
 * Which institute a web address belongs to (tenant_domains), for the proxy and links().
 *
 * Zinny's own addresses are known from settings (./hosts.ts) and never reach the database.
 * Every other host is looked up once and then kept in this server instance's memory for
 * SITE_HOST_CACHE_SECONDS (default 60), unknown hosts included, so a stream of made-up
 * Host headers costs one query each per minute at most and the map stays bounded. A failed
 * lookup is not kept: the next request asks again. Changes made through the core API clear
 * this instance's copy (clearSiteCache); other instances catch up within the cache time.
 *
 * Reads with the system connection: the host is all there is to go on, before any institute
 * is known. One select per lookup, so it runs as its own transaction behind any pooler.
 */
import { and, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { systemDb } from "@/db/client";
import { tenantDomains, universities, type TenantDomainPurpose, type UniversityMode } from "@/db/schema";
import { isPlatformHost, normaliseHost } from "./hosts";

type Env = Record<string, string | undefined>;

export type InstituteAddress = {
  kind: "institute";
  universityId: string;
  slug: string;
  mode: UniversityMode;
  purpose: TenantDomainPurpose;
  addressId: string;
  /** The address as stored: lowercase, no port. */
  hostname: string;
  addressKind: "fallback" | "custom";
};

export type HostResolution =
  | { kind: "platform" }
  | InstituteAddress
  /** A redirect row: send the visitor to this stored address. */
  | { kind: "redirect"; to: string; universityId: string }
  /** An institute's claimed address that isn't live yet (being verified): not found, never Zinny's site. */
  | { kind: "inactive" }
  | { kind: "unknown" };

/** One tenant_domains row as the lookup finds it, with what the proxy needs from its institute. */
export type HostRow = {
  id: string;
  universityId: string;
  hostname: string;
  purpose: TenantDomainPurpose;
  kind: "fallback" | "custom";
  status: string;
  slug: string;
  mode: UniversityMode;
  redirectHost: string | null;
  redirectStatus: string | null;
  redirectUniversityId: string | null;
};

export type HostLookup = (host: string) => Promise<HostRow | null>;

/** The claimed row for a host: active, redirect or being verified (the claimed-host index allows only one). */
export const lookupHost: HostLookup = async (host) => {
  const target = alias(tenantDomains, "target");
  const [row] = await systemDb()
    .select({
      id: tenantDomains.id,
      universityId: tenantDomains.universityId,
      hostname: tenantDomains.hostname,
      purpose: tenantDomains.purpose,
      kind: tenantDomains.kind,
      status: tenantDomains.status,
      slug: universities.slug,
      mode: universities.mode,
      redirectHost: target.hostname,
      redirectStatus: target.status,
      redirectUniversityId: target.universityId,
    })
    .from(tenantDomains)
    .innerJoin(universities, eq(universities.id, tenantDomains.universityId))
    .leftJoin(target, eq(target.id, tenantDomains.redirectToId))
    .where(and(eq(tenantDomains.hostname, host), inArray(tenantDomains.status, ["active", "redirect", "verifying"])))
    .limit(1);
  return row ?? null;
};

/** What a looked-up row means. A redirect counts only to an active address of the same institute. */
export function resolutionOf(row: HostRow | null): HostResolution {
  if (!row) return { kind: "unknown" };
  if (row.status === "active") {
    return {
      kind: "institute",
      universityId: row.universityId,
      slug: row.slug,
      mode: row.mode,
      purpose: row.purpose,
      addressId: row.id,
      hostname: row.hostname,
      addressKind: row.kind,
    };
  }
  if (row.status === "redirect" && row.redirectHost && row.redirectStatus === "active" && row.redirectUniversityId === row.universityId) {
    return { kind: "redirect", to: row.redirectHost, universityId: row.universityId };
  }
  return { kind: "inactive" };
}

/* ─────────────────────────── The cache ─────────────────────────── */

/** Hosts kept at once per instance; the oldest go first. */
const MAX_HOSTS = 5_000;

type Entry = { expires: number; value: Promise<HostResolution>; resolved?: HostResolution };
type AddressEntry = { expires: number; value: Promise<SiteAddress[]> };
const ga = globalThis as unknown as { __zinnySiteAddresses?: Map<string, AddressEntry> };
const addressCache = (ga.__zinnySiteAddresses ??= new Map());
const g = globalThis as unknown as { __zinnySiteHosts?: Map<string, Entry> };
const hostCache = (g.__zinnySiteHosts ??= new Map());

/** Seconds a lookup is kept: SITE_HOST_CACHE_SECONDS, default 60; 0 turns the cache off. */
export function hostCacheSeconds(env: Env = process.env): number {
  const raw = env.SITE_HOST_CACHE_SECONDS?.trim();
  if (!raw) return 60;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 86_400 ? Math.floor(n) : 60;
}

/**
 * Forgets what this instance knows about addresses: one host (after its row changed), every
 * host and address of one institute (after a slug rename or a new primary address), or, with
 * no argument, everything (tests).
 */
export function clearSiteCache(which?: { host?: string; universityId?: string }) {
  if (!which) {
    hostCache.clear();
    addressCache.clear();
    return;
  }
  if (which.host !== undefined) {
    const h = normaliseHost(which.host);
    if (h) hostCache.delete(h);
  }
  if (which.universityId !== undefined) {
    addressCache.delete(which.universityId);
    for (const [h, e] of hostCache) {
      const r = e.resolved;
      // Still being looked up: forget it too, it may be about to say the old thing.
      if (!r || (r.kind !== "platform" && r.kind !== "unknown" && r.universityId === which.universityId)) hostCache.delete(h);
    }
  }
}

/**
 * What a request's host is: Zinny's own, an institute's address, a redirect to another of an
 * institute's addresses, or unknown. Throws only when the database can't be reached (the
 * proxy answers 503 then; it never falls back to Zinny's own site).
 */
export async function resolveHost(
  rawHost: string | null | undefined,
  opts: { env?: Env; lookup?: HostLookup; now?: number } = {},
): Promise<HostResolution> {
  const env = opts.env ?? process.env;
  const host = normaliseHost(rawHost);
  if (!host) return { kind: "unknown" };
  if (isPlatformHost(host, env)) return { kind: "platform" };

  const lookup = opts.lookup ?? lookupHost;
  const now = opts.now ?? Date.now();
  const ttl = hostCacheSeconds(env) * 1000;
  const hit = ttl > 0 ? hostCache.get(host) : undefined;
  if (hit && hit.expires > now) return hit.value;

  const value = lookup(host).then(resolutionOf);
  if (ttl > 0) {
    const entry: Entry = { expires: now + ttl, value };
    value.then((r) => (entry.resolved = r), () => {});
    hostCache.delete(host);
    hostCache.set(host, entry);
    if (hostCache.size > MAX_HOSTS) hostCache.delete(hostCache.keys().next().value!);
    // A failed lookup isn't remembered: the next request tries the database again.
    value.catch(() => {
      if (hostCache.get(host) === entry) hostCache.delete(host);
    });
  }
  return value;
}

/* ─────────────────────────── An institute's addresses ─────────────────────────── */

export type SiteAddress = {
  id: string;
  hostname: string;
  purpose: TenantDomainPurpose;
  kind: "fallback" | "custom";
  isPrimary: boolean;
};

/** An institute's active addresses (none for a shared institute), cached like hosts. */
export async function siteAddressesFor(universityId: string, opts: { env?: Env; now?: number } = {}): Promise<SiteAddress[]> {
  const now = opts.now ?? Date.now();
  const ttl = hostCacheSeconds(opts.env ?? process.env) * 1000;
  const hit = ttl > 0 ? addressCache.get(universityId) : undefined;
  if (hit && hit.expires > now) return hit.value;
  const value = systemDb()
    .select({ id: tenantDomains.id, hostname: tenantDomains.hostname, purpose: tenantDomains.purpose, kind: tenantDomains.kind, isPrimary: tenantDomains.isPrimary })
    .from(tenantDomains)
    .where(and(eq(tenantDomains.universityId, universityId), eq(tenantDomains.status, "active")));
  const promise = Promise.resolve(value);
  if (ttl > 0) {
    const entry: AddressEntry = { expires: now + ttl, value: promise };
    addressCache.delete(universityId);
    addressCache.set(universityId, entry);
    if (addressCache.size > MAX_HOSTS) addressCache.delete(addressCache.keys().next().value!);
    promise.catch(() => {
      if (addressCache.get(universityId) === entry) addressCache.delete(universityId);
    });
  }
  return promise;
}
