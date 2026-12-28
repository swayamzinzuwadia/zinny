/**
 * The caller's network address, read the same way everywhere a per-network limit counts:
 * sign-in and codes (src/server/auth/session.ts), keyed API calls (src/server/api/handler.ts)
 * and the search limit in the request hook (src/proxy.ts).
 *
 * Plain module: no Node or Next imports, so the request hook can load it.
 */

/** How many proxies in front of the app append to x-forwarded-for (TRUSTED_PROXY_HOPS, default 1). */
export function trustedProxyHops(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.TRUSTED_PROXY_HOPS ?? "1");
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : 1;
}

/**
 * The caller's IP from the request headers. Each proxy appends the address it got the request
 * from to x-forwarded-for, so only the entries our own proxies added can be trusted: the one
 * `hops` from the right. Anything to its left was sent by the caller and is ignored, so nobody
 * can dodge (or set off) another network's sign-in limits by sending the header themselves.
 * Vercel replaces the header with the caller's address alone; an AWS load balancer appends it.
 */
export function clientIpFrom(h: { get(name: string): string | null }, hops = trustedProxyHops()): string | null {
  const chain = (h.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const ip = chain.length > 0 ? chain[Math.max(0, chain.length - hops)] : h.get("x-real-ip")?.trim() || null;
  return ip ? ip.slice(0, 64) : null;
}
