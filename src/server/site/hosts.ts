/**
 * Which web address a request came to, and what kind of address it is.
 *
 *  - Zinny's own addresses ("platform"): APP_URL's host, PLATFORM_HOSTS, the public addresses
 *    other settings name (SITE_ORIGIN for websites' sitemaps, CERTIFICATE_VERIFY_BASE_URL),
 *    and the addresses Vercel gives a deployment (VERCEL_URL, VERCEL_BRANCH_URL,
 *    VERCEL_PROJECT_PRODUCTION_URL). They are known from settings alone, so the proxy never
 *    asks the database about them.
 *  - Fallback addresses: `<slug>.<SITE_FALLBACK_DOMAIN>`, one per white-label institute, made
 *    when the institute is created and stored (tenant_domains), so renaming the slug never
 *    moves it. Dev and tests use `localhost` (`<slug>.localhost:PORT`).
 *  - Anything else is a custom address an institute brings (or nobody's).
 *
 * Plain module: no Node or Next imports, so the proxy, next.config.ts and tests can use it.
 */

type Env = Record<string, string | undefined>;

/**
 * The request headers the proxy sets on an institute's address (src/server/site/context.ts
 * reads them). Any a client sends are deleted first, on every host.
 */
export const SITE_HEADERS = { university: "x-site-university", host: "x-site-host", purpose: "x-site-purpose" } as const;

export type HostKind = "platform" | "fallback" | "custom";

/** Characters a Host header may hold. Anything else (userinfo, paths, spaces) is refused, not repaired. */
const HOST_CHARS = /^[\p{L}\p{M}\p{N}.\-:[\]]+$/u;

/**
 * A host as stored and compared: lowercase, punycode, no port, no trailing dot. Null when it
 * isn't a host name at all. Takes the first value of a comma-separated list (X-Forwarded-Host).
 */
export function normaliseHost(raw: string | null | undefined): string | null {
  const first = raw?.split(",")[0]?.trim();
  if (!first || first.length > 260 || !HOST_CHARS.test(first)) return null;
  let host: string;
  try {
    // The URL parser lowercases, punycodes and drops the port.
    host = new URL(`http://${first}`).hostname;
  } catch {
    return null;
  }
  host = host.replace(/\.+$/, "");
  if (!host || host.length > 253) return null;
  // An IPv6 literal keeps its brackets; anything else must be dot-separated labels.
  if (host.startsWith("[")) return /^\[[0-9a-f:.]+\]$/.test(host) ? host : null;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(host) && host.split(".").every((l) => l.length >= 1 && l.length <= 63) ? host : null;
}

/** The host of a URL or bare host name in a setting ("https://app.zinny.in/", "app.zinny.in"). */
function hostOfSetting(value: string | undefined): string | null {
  const v = value?.trim();
  if (!v) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) {
    try {
      return normaliseHost(new URL(v).host);
    } catch {
      return null;
    }
  }
  return normaliseHost(v.split("/")[0]);
}

/**
 * Zinny's own addresses. Outside production, with no APP_URL, the app runs at localhost.
 */
export function platformHosts(env: Env = process.env): Set<string> {
  const hosts = new Set<string>();
  const add = (h: string | null) => h && hosts.add(h);
  add(hostOfSetting(env.APP_URL));
  for (const h of (env.PLATFORM_HOSTS ?? "").split(",")) add(hostOfSetting(h));
  // Public addresses other settings already give as Zinny's (src/modules/website-builder/ENV.md,
  // src/modules/certificates/ENV.md).
  add(hostOfSetting(env.SITE_ORIGIN));
  add(hostOfSetting(env.CERTIFICATE_VERIFY_BASE_URL));
  add(hostOfSetting(env.VERCEL_URL));
  add(hostOfSetting(env.VERCEL_BRANCH_URL));
  add(hostOfSetting(env.VERCEL_PROJECT_PRODUCTION_URL));
  if (!env.APP_URL?.trim() && env.NODE_ENV !== "production") {
    add("localhost");
    add("127.0.0.1");
  }
  return hosts;
}

export function isPlatformHost(host: string, env: Env = process.env): boolean {
  return platformHosts(env).has(host);
}

/**
 * The neutral domain fallback addresses live under (SITE_FALLBACK_DOMAIN). `localhost` outside
 * production when it isn't set; null in production when it isn't, and then white label is off:
 * no institute can be made white label (site-addresses.ts refuses), and every host is Zinny's.
 */
export function fallbackDomain(env: Env = process.env): string | null {
  const set = normaliseHost(env.SITE_FALLBACK_DOMAIN);
  if (set) return set;
  return env.NODE_ENV === "production" ? null : "localhost";
}

/** A white-label institute's fallback address: `<slug>.<SITE_FALLBACK_DOMAIN>`. */
export function fallbackHostFor(slug: string, env: Env = process.env): string {
  const domain = fallbackDomain(env);
  if (!domain) throw new Error("SITE_FALLBACK_DOMAIN is not set, so an institute's own address can't be made (src/server/site/ENV.md).");
  const host = normaliseHost(`${slug}.${domain}`);
  if (!host) throw new Error("This institute's web address can't be used as a host name.");
  return host;
}

/** Whether a host is the fallback domain or under it. */
export function isUnderFallbackDomain(host: string, env: Env = process.env): boolean {
  const domain = fallbackDomain(env);
  return !!domain && (host === domain || host.endsWith(`.${domain}`));
}

/** What kind of address a host is, from settings alone (no database). */
export function hostKind(host: string | null, env: Env = process.env): HostKind {
  if (host && isPlatformHost(host, env)) return "platform";
  if (host && isUnderFallbackDomain(host, env)) return "fallback";
  return "custom";
}
