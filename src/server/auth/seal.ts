/**
 * Sealed cookie values (admin redesign part 9): view as (./view-as.ts) and look inside
 * (./inspect.ts). No "server-only" and no next/headers here, so the proxy can open a seal
 * before any handler runs (src/server/security/look-inside.ts).
 */
import { hmac, sameHex } from "./tokens";

/**
 * A cookie value that can't be forged or edited: the parts, when it ends (ms since 1970) and
 * an HMAC (AUTH_SECRET) over the kind, the parts and the end. Parts must not contain ".".
 */
export function sealCookie(kind: string, parts: readonly string[], expiresAt: Date): string {
  if (parts.some((p) => !p || p.includes("."))) throw new Error("A sealed cookie's parts can't be empty or contain a dot.");
  const body = [...parts, String(expiresAt.getTime())].join(".");
  return `${body}.${hmac(body, `cookie:${kind}`)}`;
}

/**
 * The parts of a sealed cookie, or null when it is missing, edited, sealed for another kind,
 * has the wrong number of parts, or has ended. The end is checked here, on the server, so
 * a browser that keeps the cookie longer gains nothing.
 */
export function openCookie(kind: string, value: string | undefined | null, count: number, now = new Date()): { parts: string[]; expiresAt: Date } | null {
  if (!value || value.length > 400) return null;
  const all = value.split(".");
  if (all.length !== count + 2) return null;
  const sig = all.pop()!;
  const body = all.join(".");
  if (!/^[0-9a-f]{64}$/.test(sig) || !sameHex(sig, hmac(body, `cookie:${kind}`))) return null;
  const ms = Number(all.pop());
  if (!Number.isSafeInteger(ms) || ms <= now.getTime()) return null;
  return { parts: all, expiresAt: new Date(ms) };
}

