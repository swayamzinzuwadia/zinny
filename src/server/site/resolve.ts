/**
 * Which institute a web address belongs to (tenant_domains), for the proxy and links().
 *
 * Zinny's own addresses are known from settings (./hosts.ts) and never reach the database.
 * Every other host is looked up once and then kept in this server instance's memory for
 * SITE_HOST_CACHE_SECONDS (default 60), unknown hosts included, so a stream of made-up
 * Host headers costs one query each per minute at most and the map stays bounded. Changes
 * made through the core API clear this instance's copy (clearSiteCache); other instances
 * catch up within the cache time.
 *
 * When the database is slow or down: a lookup that takes longer than LOOKUP_TIMEOUT_MS fails
 * like any other. A host that had an answer in the last STALE_MS keeps that answer (asked
 * again every RETRY_MS), so an institute's address and Zinny's unlisted aliases stay up
 * through a short outage; a host with no recent answer gets the proxy's 503. A failure is
 * never remembered as an answer.
 *
 * Reads on the owner connection, through the proxy's own small pool (siteLookupDb): the host
 * is all there is to go on, before any institute is known. One select per lookup, so it runs
 * as its own transaction behind any pooler.
 */
import { and, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { siteLookupDb, systemDb } from "@/db/client";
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
  const [row] = await siteLookupDb()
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
/** How long the proxy waits for the database to answer a lookup. */
export const LOOKUP_TIMEOUT_MS = 3_000;
/** How long a host's last answer may stand in while the database can't answer. */
export const STALE_MS = 60 * 60_000;
/** While a last answer stands in, how often the database is asked again. */
export const RETRY_MS = 10_000;

/** `resolved` and `at`: the answer this entry holds once settled, and when it was looked up. */
type Entry = { expires: number; value: Promise<HostResolution>; resolved?: HostResolution; at?: number };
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

/** Rejects if `p` hasn't settled within `ms`. The query itself runs on; its answer is dropped. */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer from the database within ${ms} ms.`)), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/**
 * What a request's host is: Zinny's own, an institute's address, a redirect to another of an
 * institute's addresses, an institute's address that isn't live, or unknown. Throws only when
 * the database can't answer in time and the host has no recent answer to fall back on (the
 * proxy answers 503 then; it never falls back to Zinny's own site).
 */
export async function resolveHost(
  rawHost: string | null | undefined,
  opts: { env?: Env; lookup?: HostLookup; now?: number; timeoutMs?: number } = {},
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

  const fresh = within(lookup(host), opts.timeoutMs ?? LOOKUP_TIMEOUT_MS).then(resolutionOf);
  if (ttl <= 0) return fresh;

  // The host's last answer, if recent enough to stand in should the database fail now.
  const last = hit?.resolved && hit.at !== undefined && now - hit.at <= STALE_MS ? { resolved: hit.resolved, at: hit.at } : null;
  const entry: Entry = { expires: now + ttl, value: last ? fresh.catch(() => last.resolved) : fresh };
  fresh.then(
    (r) => {
      entry.resolved = r;
      entry.at = now;
    },
    () => {
      if (hostCache.get(host) !== entry) return;
      if (!last) {
        // Nothing to fall back on, and a failure isn't an answer: the next request asks again.
        hostCache.delete(host);
        return;
      }
      // Keep the last answer (from when it was looked up), and ask again shortly.
      entry.resolved = last.resolved;
      entry.at = last.at;
      entry.expires = now + RETRY_MS;
    },
  );
  hostCache.delete(host);
  hostCache.set(host, entry);
  if (hostCache.size > MAX_HOSTS) hostCache.delete(hostCache.keys().next().value!);
  return entry.value;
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
