import "server-only";
/**
 * "View as student": which learner a Super Admin is looking through, held in a short-lived
 * cookie. The cookie grants nothing: spaceContext checks on every request that the person
 * holding it is a Super Admin. Everything done while viewing is read only (see withTenant).
 *
 * The cookie is sealed (`sealCookie`): its value names the institute, the learner, the Super
 * Admin who opened it and when it ends, with an HMAC over all four. A value that was edited,
 * copied into another person's browser or kept past its end is read as no cookie at all. Look
 * inside (./inspect.ts) uses the same seal.
 */
import { cookies, headers } from "next/headers";
import { cookieOptions } from "./session";
import { hmac, sameHex } from "./tokens";

const COOKIE = "zinny_view_as";
const MINUTES = 30;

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

/** Reads a cookie by name in a request; outside one (jobs, scripts) there is none. */
export async function cookieValue(name: string): Promise<string | undefined> {
  try {
    return (await cookies()).get(name)?.value;
  } catch {
    return undefined;
  }
}

/** Who is being viewed, and by whom: `viewerUserId` must be the person signed in. */
export type ViewAsTarget = { universityId: string; userId: string; viewerUserId: string; expiresAt: Date };

export async function readViewAs(now = new Date()): Promise<ViewAsTarget | null> {
  const open = openCookie("view_as", await cookieValue(COOKIE), 3, now);
  if (!open) return null;
  const [universityId, userId, viewerUserId] = open.parts;
  return { universityId, userId, viewerUserId, expiresAt: open.expiresAt };
}

/** Starts viewing: the cookie is bound to the Super Admin who opened it and ends after 30 minutes. */
export async function writeViewAs(target: { universityId: string; userId: string }, viewerUserId: string, now = new Date()) {
  const expiresAt = new Date(now.getTime() + MINUTES * 60_000);
  (await cookies()).set(COOKIE, sealCookie("view_as", [target.universityId, target.userId, viewerUserId], expiresAt), cookieOptions(expiresAt));
}

export async function clearViewAs() {
  (await cookies()).delete(COOKIE);
}

/** True for a server action, which is how every change in the app is made. */
export async function isChangeRequest(): Promise<boolean> {
  const h = await headers();
  return h.has("next-action") || (h.get("content-type") ?? "").startsWith("multipart/form-data");
}
