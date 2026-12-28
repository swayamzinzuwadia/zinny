import { sql } from "drizzle-orm";
import { appDb, type Tx } from "@/db/client";
import { auditLog } from "@/db/schema";
import type { Actor } from "./authz/engine";
import { ForbiddenError, NotFoundError } from "./errors";

/** Thrown to end a transaction with a rollback once its result is in hand. */
const DISCARD = new Error("Read-only transaction discarded");

/**
 * Runs `fn` in a transaction that can only see the actor's university.
 * Row-level security in Postgres enforces this even if a query forgets a filter.
 */
export async function withTenant<T>(actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const universityId = actor.universityId;
  if (!universityId) throw new ForbiddenError("No institute selected.");
  const run = async (tx: Tx) => {
    await tx.execute(
      sql`select set_config('app.university_id', ${universityId}, true), set_config('app.user_id', ${actor.userId}, true)`,
    );
    return fn(tx);
  };
  if (!actor.viewedBy && !actor.dryRun) return appDb().transaction(run).catch(notAnId);

  // View as student is read only. Pages that write as they open (a lesson recording
  // progress) still work, but whatever they wrote is rolled back, so viewing leaves no trace.
  // A test API key is the same: its call runs, answers, and saves nothing.
  let result!: T;
  try {
    await appDb().transaction(async (tx) => {
      result = await run(tx);
      throw DISCARD;
    });
  } catch (e) {
    if (e !== DISCARD) notAnId(e);
  }
  return result;
}

/**
 * An id that isn't an id (a mistyped or cut-off link) is a record that doesn't exist. Postgres
 * refuses to compare it with a uuid column (code 22P02), which would reach the person as a
 * server error; here it becomes "not found", for every service at once. Any other error is
 * passed on untouched.
 */
function notAnId(e: unknown): never {
  for (let err: unknown = e, depth = 0; err && depth < 4; err = (err as { cause?: unknown }).cause, depth++) {
    const { code, message } = err as { code?: unknown; message?: unknown };
    if (code === "22P02" && typeof message === "string" && message.includes("type uuid")) throw new NotFoundError();
  }
  throw e;
}

/**
 * Every change is logged. Support-mode changes carry the support session, so they show who,
 * what and when. Changes made by a Super Admin signed in as someone are logged as that
 * person, with `data.impersonatedBy` saying who really did it.
 */
export async function audit(
  tx: Tx,
  actor: Actor,
  action: string,
  entity: string,
  entityId: string | null,
  data: Record<string, unknown> = {},
) {
  await tx.insert(auditLog).values({
    universityId: actor.universityId,
    actorUserId: actor.userId || null,
    supportSessionId: actor.supportSessionId,
    action,
    entity,
    entityId,
    data: auditData(actor, data),
  });
}

/**
 * An audit entry's data, with the Super Admin really behind it when the actor is someone they
 * are signed in as. For the core code that writes audit_log rows itself (the Zinny panel's).
 */
export function auditData(actor: Actor, data: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...data,
    ...(actor.impersonatedBy ? { impersonatedBy: actor.impersonatedBy } : {}),
    // Which API key did it: its id and name, never the key.
    ...(actor.apiKey ? { apiKey: actor.apiKey } : {}),
  };
}
