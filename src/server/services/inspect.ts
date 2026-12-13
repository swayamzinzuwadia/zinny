import "server-only";
/**
 * Look inside (docs/v2/admin-redesign.md 3.3 and 3.5): a Zinny team member who holds
 * `platform.inspect` opens an institute's own admin panel, read only, for 30 minutes.
 *
 *  - `inspectActorFor(staff, universityId, until, { panel: true })` is the actor they get in the
 *    institute's admin panel (spaceContext): one assignment in that institute with the
 *    Institute Admin's grants, so the rail and every page are the institute admin's; without
 *    `panel` (the control room's module panels) it holds read grants only (every `*.view`
 *    action and `view_*` read). Either way it holds no Zinny team role, carries `viewedBy`,
 *    so `withTenant` rolls back anything a page writes and `withPlatformRead` refuses it, and
 *    is a limited session, so every service that guards the whole account (rule 15) refuses it.
 *  - Nothing writes: the proxy refuses every write request before any handler runs, and
 *    spaceContext refuses every server action but a short read-only list, every form post and
 *    every method but GET and HEAD (../security/look-inside.ts).
 *  - `startInspect` and `stopInspect` write `plat.inspect.start` and `plat.inspect.stop` to
 *    the institute's own log. The cookie itself is ../auth/inspect.ts.
 */
import { eq } from "drizzle-orm";
import { systemDb } from "@/db/client";
import { auditLog, universities } from "@/db/schema";
import { assertPlatform, type Actor } from "../authz/engine";
import { ACTIONS, ROLE_GRANTS, type Action } from "../authz/roles";
import { ForbiddenError, NotFoundError } from "../errors";
import { INSPECT_MINUTES } from "../auth/inspect";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What a look inside may do: read. Nothing that creates, changes, sends or deletes. */
export const INSPECT_GRANTS: readonly Action[] = ACTIONS.filter(
  (a) => !a.startsWith("self.") && !a.startsWith("platform.") && (/\.view$/.test(a) || /\.view_/.test(a)),
);

/**
 * What the look-inside actor holds inside the institute's own admin panel (spaceContext): the
 * Institute Admin's grants, so the rail and every page match what the institute's admin sees
 * (spec 3.5, "the institute's own admin panel, read only"). It still writes nothing: the proxy
 * and spaceContext refuse every write request before it runs, and `viewedBy` rolls back
 * anything a page writes (../security/look-inside.ts). The control room's module panels keep
 * INSPECT_GRANTS.
 */
export const INSPECT_PANEL_GRANTS: readonly Action[] = ROLE_GRANTS.institute_admin.filter((a) => !a.startsWith("self.") && !a.startsWith("platform."));

/** The name the look-inside assignment carries in menus and the account menu. */
export const INSPECT_LABEL = "Looking inside, read only";

/** Why this actor may not look inside at all, whatever it holds. */
function refusal(staff: Actor): string | null {
  if (staff.impersonatedBy) return "You're signed in as someone else. Go back to your own account to look inside an institute.";
  if (staff.limitedSession) return "This sign-in counts only inside one institute, so it can't look inside another.";
  if (staff.viewedBy) return "You're already looking at someone else's view. Leave it first.";
  if (staff.apiKey || staff.dryRun) return "An API key can't look inside an institute.";
  return null;
}

/**
 * The read-only actor a Zinny team member gets inside one institute. Throws ForbiddenError
 * when they may not look inside. `until` is when the look ends (the cookie's end). With
 * `panel`, the actor for the institute's own admin panel (spaceContext only): the Institute
 * Admin's grants (INSPECT_PANEL_GRANTS); without it, read grants only (INSPECT_GRANTS).
 */
export function inspectActorFor(staff: Actor, universityId: string, until?: Date, opts: { panel?: boolean } = {}): Actor {
  const refused = refusal(staff);
  if (refused) throw new ForbiddenError(refused);
  assertPlatform(staff, "platform.inspect");
  if (!UUID.test(universityId)) throw new NotFoundError("Institute");
  const now = new Date();
  return {
    userId: staff.userId,
    name: staff.name,
    email: staff.email,
    universityId,
    supportSessionId: null,
    // No Zinny team role comes along: inside, canPlatform is false for this actor.
    assignments: [
      {
        role: opts.panel ? "institute_admin" : "board_owner",
        scopeType: "university",
        universityId,
        departmentId: null,
        batchId: null,
        startsAt: new Date(now.getTime() - 5_000),
        endsAt: until ?? new Date(now.getTime() + INSPECT_MINUTES * 60_000),
        grants: opts.panel ? INSPECT_PANEL_GRANTS : INSPECT_GRANTS,
        label: INSPECT_LABEL,
      },
    ],
    viewedBy: { userId: staff.userId, name: staff.name },
    limitedSession: "website",
  };
}

async function instituteOrThrow(universityId: string) {
  if (!UUID.test(universityId)) throw new NotFoundError("Institute");
  const [u] = await systemDb().select({ id: universities.id, slug: universities.slug, name: universities.name }).from(universities).where(eq(universities.id, universityId));
  if (!u) throw new NotFoundError("Institute");
  return u;
}

async function logInspect(staff: Actor, universityId: string, action: "plat.inspect.start" | "plat.inspect.stop", data: Record<string, unknown>) {
  await systemDb()
    .insert(auditLog)
    .values({ universityId, actorUserId: staff.userId, supportSessionId: null, action, entity: "university", entityId: universityId, data: { universityId, ...data } });
}

/**
 * Starts (or renews) a look inside: checks the person may, and logs `plat.inspect.start` in
 * the institute's own log. The caller then writes the cookie (writeInspect).
 */
export async function startInspect(staff: Actor, universityId: string, now = new Date()): Promise<{ slug: string; name: string; expiresAt: Date }> {
  // The same checks the actor gets on every request, before anything is written.
  inspectActorFor(staff, universityId);
  const u = await instituteOrThrow(universityId);
  const expiresAt = new Date(now.getTime() + INSPECT_MINUTES * 60_000);
  await logInspect(staff, u.id, "plat.inspect.start", { institute: u.name, expiresAt: expiresAt.toISOString() });
  return { slug: u.slug, name: u.name, expiresAt };
}

/** Ends a look inside: logs `plat.inspect.stop` in the institute's own log. */
export async function stopInspect(staff: Actor, universityId: string): Promise<void> {
  if (staff.impersonatedBy || staff.limitedSession || staff.viewedBy) throw new ForbiddenError();
  const u = await instituteOrThrow(universityId);
  await logInspect(staff, u.id, "plat.inspect.stop", { institute: u.name });
}
