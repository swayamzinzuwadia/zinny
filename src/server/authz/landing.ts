/**
 * Where the admin panel opens for someone (admin redesign 4.1 and 7.1): Live classes › Today
 * for people whose Home reach is "Own batches" (faculty, from their actions, not role names),
 * Home for everyone else. One rule for every place that picks a landing: signing in, an
 * institute's bare address, accepting an invitation, and the Zinny team's "Sign in as". `/admin`
 * itself always shows Home, so the rail's Home stays theirs.
 */
import { loadActor } from "../actor";
import { landsOnLive } from "./area-map";
import type { Actor } from "./engine";
import { areasFor } from "./menu";

/** "/admin/live" or "/admin", through `here` (an address's `app`, or a slug prefix). */
export function adminLanding(actor: Actor, here: (path: string) => string = (p) => p): string {
  const uni = actor.universityId;
  return here(uni && landsOnLive(areasFor(actor, uni)) ? "/admin/live" : "/admin");
}

/** adminLanding for a person by id, at one institute, from their roles there (no session's limits). */
export async function adminLandingFor(userId: string, universityId: string, here?: (path: string) => string): Promise<string> {
  return adminLanding(await loadActor(userId, universityId, { session: null }), here);
}
