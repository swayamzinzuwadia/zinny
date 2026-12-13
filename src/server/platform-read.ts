/**
 * Reading across institutes for the Zinny team (docs/v2/admin-redesign.md 3.4 c).
 *
 *   await withPlatformRead(actor, "platform.marketplace", {}, (tx) => tx.select().from(sellerAccess));
 *   await withPlatformRead(actor, "platform.inspect", { universityId }, (tx) => tx.select().from(batches));
 *
 * It is the one way module code reads across institutes for Zinny's screens: the Needs attention
 * sources, the module panels and every Zinny page that lists more than one institute.
 *  - It checks the platform action first, and refuses whoever isn't really the Zinny person:
 *    a Super Admin signed in as someone, a session limited to one institute, someone viewing as
 *    a learner, and an API key (or its dry run).
 *  - `fn` runs in a READ ONLY transaction, so Postgres itself refuses any insert, update or
 *    delete inside it, whatever the code asks for.
 *  - With a `universityId` it runs on the app connection under that institute's row-level
 *    security, exactly as the institute's own pages do; without one, on the system connection,
 *    which sees every institute.
 * It writes nothing, not even an audit entry: a page that shows people across institutes logs
 * its view itself, outside this transaction.
 */
import { sql } from "drizzle-orm";
import { appDb, systemDb, type Tx } from "@/db/client";
import { canPlatform, type Actor } from "./authz/engine";
import type { ZinnyTeamAction } from "./authz/roles";
import { ForbiddenError, NotFoundError } from "./errors";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Postgres's own guard: anything that writes inside it fails with "cannot execute … in a read-only transaction". */
const READ_ONLY = { accessMode: "read only" } as const;

/** Why this actor may not read across institutes at all, whatever actions it holds. */
function refusal(actor: Actor): string | null {
  if (actor.impersonatedBy) return "You're signed in as someone else. Go back to your own account to see across institutes.";
  if (actor.limitedSession) return "This sign-in counts only inside one institute, so it can't see across institutes.";
  if (actor.viewedBy) return "You're viewing as someone else, so only their own app can be read.";
  if (actor.apiKey || actor.dryRun) return "An API key works inside its own institute only.";
  return null;
}

/**
 * Runs `fn` read only, for a Zinny team member who holds `action`: across every institute, or
 * inside one (`universityId`) under its row-level security. Throws ForbiddenError before
 * anything is read when the actor may not.
 */
export async function withPlatformRead<T>(
  actor: Actor,
  action: ZinnyTeamAction,
  scope: { universityId?: string | null },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const refused = refusal(actor);
  if (refused) throw new ForbiddenError(refused);
  if (!canPlatform(actor, action)) throw new ForbiddenError();
  const universityId = scope.universityId ?? null;
  if (universityId === null) return systemDb().transaction(fn, READ_ONLY);
  if (!UUID.test(universityId)) throw new NotFoundError("Institute");
  return appDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.university_id', ${universityId}, true), set_config('app.user_id', ${actor.userId}, true)`);
    return fn(tx);
  }, READ_ONLY);
}
