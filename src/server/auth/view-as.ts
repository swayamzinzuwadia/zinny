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
import { openCookie, sealCookie } from "./seal";

export { openCookie, sealCookie };

const COOKIE = "zinny_view_as";
const MINUTES = 30;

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
