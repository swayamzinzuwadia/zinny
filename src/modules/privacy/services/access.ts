/**
 * Who may do what with personal data.
 *  - A person always acts on their own records: inside an institute that is `self.profile` on
 *    their own record; outside any institute (a marketplace learner, someone who signed an
 *    institute up) being signed in is enough, and every query is limited to their user id and
 *    to Zinny's own rows.
 *  - An institute's requests, consents and retention: `privacy.manage` (Institute Admin).
 *  - Zinny's own requests and the breach register: `platform.manage_universities`
 *    (Super Admin and Account Managers, the Zinny privacy desk).
 */
import { assertCan, assertPlatform, canPlatform, todayFor, todayIn, type Actor } from "@/server/core";
import { ForbiddenError } from "@/server/errors";
import type { Tx } from "@/db/client";

export type Self = { userId: string; universityId: string | null };

export function selfOf(actor: Actor): Self {
  if (!actor.userId) throw new ForbiddenError("Sign in to see your privacy settings.");
  if (actor.universityId) assertCan(actor, "self.profile", { universityId: actor.universityId, ownerUserId: actor.userId });
  return { userId: actor.userId, universityId: actor.universityId };
}

/**
 * A session limited to one institute (opened by a mobile code or by a link from the
 * institute's website) acts on that institute's records only: Zinny's own records about the
 * person belong to their whole account.
 */
export function assertNotLimited(actor: Actor, what: string) {
  if (actor.limitedSession) throw new ForbiddenError(`${what} is part of your whole Zinny account. Sign in to Zinny with your email and password to change it.`);
}

/**
 * A session a website opened for the person proves nothing about them by itself, so it
 * can't state facts about the whole person (their age) or ask for their account to be erased.
 */
export function assertNotWebsiteLink(actor: Actor, what: string) {
  if (actor.limitedSession === "website") throw new ForbiddenError(`${what}, sign in to Zinny yourself, with your email and password or a code sent to your mobile.`);
}

export function assertHandler(actor: Actor): string {
  if (!actor.universityId) throw new ForbiddenError("No institute selected.");
  assertCan(actor, "privacy.manage", { universityId: actor.universityId });
  return actor.universityId;
}

export const PLATFORM_PRIVACY = "platform.manage_universities" as const;

export function assertPlatformPrivacy(actor: Actor) {
  assertPlatform(actor, PLATFORM_PRIVACY);
}

export function canPlatformPrivacy(actor: Actor) {
  return canPlatform(actor, PLATFORM_PRIVACY);
}

/** Today in the institute's time zone, or India's for Zinny's own records. */
export async function todayOf(tx: Tx | null): Promise<string> {
  return tx ? todayFor(tx) : todayIn("Asia/Kolkata");
}
