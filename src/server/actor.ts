import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { systemDb } from "@/db/client";
import { customRoles, roleAssignments, supportSessions, users } from "@/db/schema";
import { effectiveGrants } from "./authz/abilities";
import type { Actor, Assignment } from "./authz/engine";
import { canPlatform } from "./authz/engine";
import { NotFoundError } from "./errors";

/**
 * What loadActor needs to know about the session it is building an actor for.
 * `scopeUniversityId` is set for a phone-code or website-link session: it carries roles only in that institute.
 */
export type ActorSession = { userId: string; impersonatorUserId: string | null; scopeUniversityId?: string | null; limitedBy?: "phone" | "website" };

/** The roles a session opened by a website's sign-in link carries: the student's own, never a staff role. */
const WEBSITE_LINK_ROLES: readonly string[] = ["student", "alumni", "individual_learner"];

/**
 * The session of the request in progress, or null outside one (jobs, scripts, tests).
 * Loaded on demand: the session code needs a request, which this file must work without.
 */
async function requestSession(): Promise<ActorSession | null> {
  try {
    const { currentSession } = await import("./auth/session");
    return await currentSession();
  } catch {
    return null;
  }
}

/** The Super Admin signed in as `userId` in this session, if that is what the session is. */
async function impersonatorOf(userId: string, s: ActorSession | null): Promise<Actor["impersonatedBy"]> {
  if (!s?.impersonatorUserId || s.userId !== userId) return undefined;
  const [who] = await systemDb().select({ id: users.id, name: users.name }).from(users).where(eq(users.id, s.impersonatorUserId));
  return who ? { userId: who.id, name: who.name } : undefined;
}

/**
 * Builds the actor for one request: who they are and every role they hold in
 * this university (plus Zinny team roles). Reads through the system connection
 * because it runs before the tenant is set — it is part of sign-in.
 *
 * When the request's session is a Super Admin signed in as this person, the actor carries
 * `impersonatedBy`, which `audit` writes into every entry. `opts.session` replaces the
 * request's own session (tests; null means "no session").
 */
export async function loadActor(userId: string, universityId: string | null, opts: { session?: ActorSession | null } = {}): Promise<Actor> {
  const db = systemDb();
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) throw new NotFoundError("User");
  const session = opts.session === undefined ? await requestSession() : opts.session;

  // A phone-code session proves the person only to the institute the code was entered at.
  // Anywhere else, including the Zinny panel, this request holds none of their roles; inside
  // it, only that institute's (never a Zinny team role, so never support mode either).
  const scope = session && session.userId === userId ? (session.scopeUniversityId ?? null) : null;
  const limitedBy = scope ? (session?.limitedBy ?? "phone") : undefined;
  const learnerOnly = limitedBy === "website" || (limitedBy === "phone" && user.phoneBoundBy === "website");
  if (scope && scope !== universityId) {
    return { userId: user.id, name: user.name, email: user.email, universityId, assignments: [], supportSessionId: null, limitedSession: limitedBy };
  }

  // Each assignment comes with this institute's custom role, or its edit of a built-in role, or
  // (when the institute hasn't changed that role) the Zinny-wide edit a Super Admin made, which
  // has no institute. The university check means a row can never pick up another institute's role.
  const sameInstitute = sql`${customRoles.universityId} is not distinct from ${roleAssignments.universityId}`;
  const joined = await db
    .select({ assignment: roleAssignments, roleName: customRoles.name, stored: customRoles.actions, archivedAt: customRoles.archivedAt, ownedBy: customRoles.universityId })
    .from(roleAssignments)
    .leftJoin(
      customRoles,
      or(
        and(sameInstitute, eq(customRoles.id, roleAssignments.customRoleId)),
        and(isNull(roleAssignments.customRoleId), isNull(customRoles.name), eq(customRoles.kind, roleAssignments.role), or(sameInstitute, isNull(customRoles.universityId))),
      ),
    )
    .where(
      and(
        eq(roleAssignments.userId, userId),
        isNull(roleAssignments.revokedAt),
        universityId
          ? or(eq(roleAssignments.universityId, universityId), eq(roleAssignments.scopeType, "platform"))
          : eq(roleAssignments.scopeType, "platform"),
      ),
    );

  // An assignment can match both its institute's edit and the Zinny-wide one: the institute's wins.
  const best = new Map<string, (typeof joined)[number]>();
  for (const row of joined) {
    const had = best.get(row.assignment.id);
    if (!had || (had.ownedBy === null && row.ownedBy !== null)) best.set(row.assignment.id, row);
  }
  const rows = [...best.values()];

  const assignments: Assignment[] = rows.map(({ assignment: r, roleName, stored, archivedAt }) => {
    const grants = effectiveGrants(r.role, archivedAt ? [] : stored);
    return {
      role: r.role,
      scopeType: r.scopeType,
      universityId: r.universityId,
      departmentId: r.departmentId,
      batchId: r.batchId,
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      ...(grants ? { grants } : {}),
      ...(roleName ? { label: roleName } : {}),
    };
  });

  const actor: Actor = {
    userId: user.id,
    name: user.name,
    email: user.email,
    universityId,
    // A website's link is for the student: it opens their learning, and none of the staff
    // roles the same person may hold there. Otherwise whoever holds the website's API key
    // could ask for a link for a student who is also an admin, and walk in as that admin.
    // The same holds for a mobile code to a number a website put on the login (the first visit):
    // the website's word opens learning, never staff roles (users.phone_bound_by).
    assignments: scope ? assignments.filter((a) => a.universityId === scope && (!learnerOnly || WEBSITE_LINK_ROLES.includes(a.role))) : assignments,
    supportSessionId: null,
  };
  if (limitedBy) actor.limitedSession = limitedBy;
  const impersonatedBy = await impersonatorOf(userId, session);
  if (impersonatedBy) {
    actor.impersonatedBy = impersonatedBy;
    // Signed in as someone never carries Zinny team powers, even a team role given to that
    // person after the session started (resolveSession also ends such a session).
    actor.assignments = actor.assignments.filter((a) => a.scopeType !== "platform");
  }

  // Support mode: a Zinny team member with an open session acts as an Institute Admin
  // until the session ends or expires. Everything they do is logged with the session id.
  if (universityId && canPlatform(actor, "platform.support_mode")) {
    const [session] = await db
      .select()
      .from(supportSessions)
      .where(
        and(
          eq(supportSessions.staffUserId, userId),
          eq(supportSessions.universityId, universityId),
          isNull(supportSessions.endedAt),
          gt(supportSessions.expiresAt, new Date()),
        ),
      );
    if (session) {
      actor.supportSessionId = session.id;
      actor.assignments.push({
        role: "institute_admin",
        scopeType: "university",
        universityId,
        departmentId: null,
        batchId: null,
        startsAt: session.startedAt,
        endsAt: session.expiresAt,
      });
    }
  }

  return actor;
}

/**
 * The actor used by payment webhooks and scheduled jobs for one university.
 * It works under row-level security like everyone else, so a job can never
 * touch another university's data. Its log entries have no person attached.
 */
export function systemActorFor(universityId: string): Actor {
  return {
    userId: "",
    name: "Zinny system",
    email: "system@zinny",
    universityId,
    supportSessionId: null,
    assignments: [
      {
        role: "institute_admin",
        scopeType: "university",
        universityId,
        departmentId: null,
        batchId: null,
        startsAt: new Date(0),
        endsAt: null,
      },
    ],
  };
}
