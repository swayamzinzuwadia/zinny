/** Zinny team panel: universities and support mode (PRD page 9). Runs on the system connection. */
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { systemDb } from "@/db/client";
import { auditLog, roleAssignments, supportSessions, universities, users } from "@/db/schema";
import { assertPlatform, isActive, type Actor } from "../authz/engine";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { emitFor } from "../events";
import { auditData } from "../tenant";

/** A support session lasts two hours (docs/v2/admin-redesign.md 3.5). */
export const SUPPORT_SESSION_MINUTES = 120;

/** A Super Admin may add this much to their own open session, once. */
export const SUPPORT_EXTEND_MINUTES = 60;

/**
 * Only the Zinny person themselves enters support mode: never someone signed in as them, a
 * session limited to one institute, a view as someone or a look inside, or an API key.
 */
function refuseIndirect(actor: Actor) {
  if (actor.impersonatedBy) throw new ForbiddenError("You're signed in as someone else. Go back to your own account to use support mode.");
  if (actor.limitedSession || actor.viewedBy || actor.apiKey || actor.dryRun) throw new ForbiddenError("Support mode needs your own full Zinny sign-in.");
}

/** Holds the platform Super Admin role on this actor (read from the database per request). */
function isSuperAdminActor(actor: Actor, now = new Date()): boolean {
  return actor.assignments.some((a) => a.scopeType === "platform" && a.role === "super_admin" && isActive(a, now));
}

export async function enterSupportMode(actor: Actor, universityId: string, reason: string) {
  refuseIndirect(actor);
  assertPlatform(actor, "platform.support_mode");
  if (reason.trim().length < 5) throw new ValidationError("Write a short reason for entering support mode.");
  const db = systemDb();
  return db.transaction(async (tx) => {
    // One open session per person per university.
    await tx
      .update(supportSessions)
      .set({ endedAt: new Date() })
      .where(
        and(
          eq(supportSessions.staffUserId, actor.userId),
          eq(supportSessions.universityId, universityId),
          isNull(supportSessions.endedAt),
        ),
      );
    const [session] = await tx
      .insert(supportSessions)
      .values({
        staffUserId: actor.userId,
        universityId,
        reason: reason.trim(),
        expiresAt: new Date(Date.now() + SUPPORT_SESSION_MINUTES * 60_000),
      })
      .returning();
    await tx.insert(auditLog).values({
      universityId,
      actorUserId: actor.userId,
      supportSessionId: session.id,
      action: "support.enter",
      entity: "support_session",
      entityId: session.id,
      data: auditData(actor, { reason: session.reason }),
    });
    return session;
  });
}

export async function exitSupportMode(actor: Actor, sessionId: string) {
  const db = systemDb();
  const [session] = await db
    .update(supportSessions)
    .set({ endedAt: new Date() })
    .where(and(eq(supportSessions.id, sessionId), eq(supportSessions.staffUserId, actor.userId)))
    .returning();
  if (session) {
    await db.insert(auditLog).values({
      universityId: session.universityId,
      actorUserId: actor.userId,
      supportSessionId: session.id,
      action: "support.exit",
      entity: "support_session",
      entityId: session.id,
      data: auditData(actor),
    });
  }
}

/**
 * Adds 60 minutes to your own open support session, once (docs/v2/admin-redesign.md 3.5).
 * Super Admins only. Logged as `support.extend` in the institute's log, with the session id;
 * that entry is also what says the session was already extended. The session row is locked
 * while this runs, so two clicks at once can't both add an hour.
 */
export async function extendSupportMode(actor: Actor, sessionId: string, now = new Date()): Promise<{ expiresAt: Date }> {
  refuseIndirect(actor);
  assertPlatform(actor, "platform.support_mode");
  if (!isSuperAdminActor(actor, now)) throw new ForbiddenError("Only a Super Admin can add time to a support session.");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId)) throw new NotFoundError("Support session");
  return systemDb().transaction(async (tx) => {
    const [session] = await tx.select().from(supportSessions).where(eq(supportSessions.id, sessionId)).for("update");
    if (!session || session.staffUserId !== actor.userId) throw new NotFoundError("Support session");
    if (session.endedAt || session.expiresAt <= now) throw new ConflictError("This session has already ended. Start a new one to keep working.");
    const [done] = await tx
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(and(eq(auditLog.action, "support.extend"), eq(auditLog.entityId, sessionId), eq(auditLog.universityId, session.universityId)))
      .limit(1);
    if (done) throw new ConflictError("You've already added 60 minutes to this session. Leave it and start a new one if you need more time.");
    const expiresAt = new Date(session.expiresAt.getTime() + SUPPORT_EXTEND_MINUTES * 60_000);
    await tx.update(supportSessions).set({ expiresAt }).where(eq(supportSessions.id, sessionId));
    await tx.insert(auditLog).values({
      universityId: session.universityId,
      actorUserId: actor.userId,
      supportSessionId: session.id,
      action: "support.extend",
      entity: "support_session",
      entityId: session.id,
      data: auditData(actor, { minutes: SUPPORT_EXTEND_MINUTES, was: session.expiresAt.toISOString(), now: expiresAt.toISOString() }),
    });
    return { expiresAt };
  });
}

/** Whether a support session has had its hour added (`support.extend` in its institute's log). */
export async function supportSessionExtended(sessionId: string): Promise<boolean> {
  const [row] = await systemDb()
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(auditLog)
    .where(and(eq(auditLog.action, "support.extend"), eq(auditLog.entityId, sessionId)));
  return (row?.n ?? 0) > 0;
}

export async function listUniversities(actor: Actor) {
  assertPlatform(actor, "platform.support_mode");
  return systemDb().select().from(universities).orderBy(universities.name);
}

export async function createUniversity(
  actor: Actor,
  input: { name: string; slug: string; adminEmail: string; adminName: string; invoicePrefix?: string },
) {
  assertPlatform(actor, "platform.manage_universities");
  const slug = input.slug.trim().toLowerCase();
  if (!/^[a-z0-9-]{2,40}$/.test(slug)) throw new ValidationError("Slug can use a–z, 0–9 and hyphens.");
  const db = systemDb();
  return db.transaction(async (tx) => {
    const [uni] = await tx
      .insert(universities)
      .values({ name: input.name.trim(), slug, invoicePrefix: (input.invoicePrefix ?? slug.slice(0, 4)).toUpperCase() })
      .returning();
    const [existing] = await tx.select().from(users).where(eq(users.email, input.adminEmail.toLowerCase()));
    const admin =
      existing ??
      (await tx.insert(users).values({ email: input.adminEmail.toLowerCase(), name: input.adminName }).returning())[0];
    await tx.insert(roleAssignments).values({
      userId: admin.id,
      role: "institute_admin",
      scopeType: "university",
      universityId: uni.id,
      createdBy: actor.userId,
    });
    await tx.insert(auditLog).values({
      universityId: uni.id,
      actorUserId: actor.userId,
      action: "university.create",
      entity: "university",
      entityId: uni.id,
      data: { name: uni.name, slug: uni.slug, admin: admin.email },
    });
    if (!admin.passwordHash) {
      await emitFor(tx, uni.id, actor.userId, "user.invited", { userId: admin.id, email: admin.email, name: admin.name, role: "institute_admin" });
    }
    return uni;
  });
}

/** The support trail for one university: who entered, why, and what they changed. */
export async function supportTrail(actor: Actor, universityId: string, limit = 100) {
  assertPlatform(actor, "platform.support_mode");
  return systemDb()
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.universityId, universityId)))
    .orderBy(desc(auditLog.at))
    .limit(limit);
}
