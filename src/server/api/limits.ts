/**
 * Rate limits for the keyed API, kept in Postgres through the core throttle
 * (src/server/auth/throttle.ts), so they hold across every server instance.
 *
 *  - Each key may make DEFAULT_RATE calls a minute to each route. A route can set its own.
 *  - A network that keeps sending keys that don't exist is refused for a while. A real key
 *    is never caught by this: it is checked first, so a website whose old key was replaced
 *    starts working the moment it is given the new one.
 */
import { consume, lockedUntil, recordFailure, throttleKey, type Rule } from "../auth/throttle";

const MIN = 60_000;

export const DEFAULT_RATE: Rule = { limit: 300, windowMs: MIN };

/** Wrong keys from one network: 20 in ten minutes, then nothing for ten minutes (longer each time). */
export const BAD_KEY_RULE: Rule = { limit: 20, windowMs: 10 * MIN, lockMs: 10 * MIN };

const badKeyThrottle = (ip: string | null) => throttleKey("api-bad-key", ip ?? "unknown");

/** Counts one call. `retryAfterSeconds` is set once the key has used up this route's limit. */
export async function takeApiCall(keyId: string, route: string, rule: Rule = DEFAULT_RATE, now = new Date()): Promise<{ ok: true } | { ok: false; retryAfterSeconds: number }> {
  const r = await consume(throttleKey("api-call", `${keyId} ${route}`), rule, now);
  return r.ok ? { ok: true } : { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((r.retryAt.getTime() - now.getTime()) / 1000)) };
}

/** When this network is shut out for sending wrong keys, until when. */
export function badKeysLockedUntil(ip: string | null, now = new Date()) {
  return lockedUntil(badKeyThrottle(ip), now);
}

/** Counts one wrong key. Returns the lock it caused, if any. */
export async function countBadKey(ip: string | null, now = new Date()) {
  return (await recordFailure(badKeyThrottle(ip), BAD_KEY_RULE, now)).lockedUntil;
}
