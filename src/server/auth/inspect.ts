import "server-only";
/**
 * "Look inside" (docs/v2/admin-redesign.md 3.3 and 3.5): which institute a Zinny team member
 * is looking at, read only, held in a sealed 30-minute cookie, like view as (./view-as.ts).
 *
 * The cookie grants nothing by itself. On every request spaceContext checks that:
 *  - the seal holds (nobody edited it) and it hasn't ended, by the server's clock;
 *  - it was opened by the person signed in now, for the institute being asked for;
 *  - that person is themselves (not signed in as someone, not a session limited to an
 *    institute) and still holds `platform.inspect`, read from the database.
 * Only then does the request get the read-only actor from `inspectActorFor`.
 */
import { cookies } from "next/headers";
import { cookieOptions } from "./session";
import { INSPECT_COOKIE } from "../security/look-inside";
import { cookieValue, openCookie, sealCookie } from "./view-as";

const COOKIE = INSPECT_COOKIE;

/** A look inside ends this long after it was opened. Opening it again renews it. */
export const INSPECT_MINUTES = 30;

export type InspectTarget = { universityId: string; staffUserId: string; expiresAt: Date };

/** The look inside this browser holds, if it is sealed, current and well formed. */
export async function readInspect(now = new Date()): Promise<InspectTarget | null> {
  const open = openCookie("inspect", await cookieValue(COOKIE), 2, now);
  if (!open) return null;
  const [universityId, staffUserId] = open.parts;
  return { universityId, staffUserId, expiresAt: open.expiresAt };
}

/** Opens (or renews) a look inside for this browser. Call from a server action. */
export async function writeInspect(target: { universityId: string; staffUserId: string }, now = new Date()): Promise<Date> {
  const expiresAt = new Date(now.getTime() + INSPECT_MINUTES * 60_000);
  (await cookies()).set(COOKIE, sealCookie("inspect", [target.universityId, target.staffUserId], expiresAt), { ...cookieOptions(expiresAt), sameSite: "strict" });
  return expiresAt;
}

export async function clearInspect() {
  (await cookies()).delete(COOKIE);
}

/** The cookie's name, for tests that build a browser's jar. */
export const inspectCookieName = () => COOKIE;
