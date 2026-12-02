/**
 * API keys for the website connection (v2 first release, step 1). An institute's website
 * sends students and orders to Zinny with a key; step 2 builds the screen that makes them.
 *
 *  - A key looks like "zk_live_…" or "zk_test_…" followed by 43 random characters (256 bits).
 *    The whole key is shown once, when it is made. Only its SHA-256 is stored, with the first
 *    few characters (`prefix`) so people can tell their keys apart in a list.
 *  - A test key runs every call for real and then rolls it back: nothing is saved (see
 *    src/server/api/handler.ts and withTenant).
 *  - Making, listing and revoking keys needs `connection.manage` (Institute Admin). Making
 *    and revoking is for a person who is really that admin: not an API key, not support
 *    mode, not a Super Admin signed in as them. Every create and revoke is audited, by key
 *    id and name; the key and its hash never are.
 *  - Revoking is for good. A revoked key answers like a key that never existed.
 *
 * Looking a key up for a request happens before any tenant is known, in
 * src/server/api/auth.ts.
 */
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { apiKeys, universities } from "@/db/schema";
import { randomToken, sha256 } from "../auth/tokens";
import { assertCan, type Actor } from "../authz/engine";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { audit, withTenant } from "../tenant";

export const API_KEY_MODES = ["live", "test"] as const;
export type ApiKeyMode = (typeof API_KEY_MODES)[number];

/** Keys that still work, per institute and mode. Plenty for several websites and a rotation. */
export const MAX_ACTIVE_KEYS = 20;
const PREFIX_LENGTH = 6;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What a key list shows. Never the key or its hash. */
export type ApiKeyInfo = {
  id: string;
  name: string;
  mode: ApiKeyMode;
  /** The start of the key, like "zk_live_a1B2c3". */
  prefix: string;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdBy: string | null;
  createdAt: Date;
};

const info = {
  id: apiKeys.id,
  name: apiKeys.name,
  mode: apiKeys.mode,
  prefix: apiKeys.prefix,
  lastUsedAt: apiKeys.lastUsedAt,
  revokedAt: apiKeys.revokedAt,
  createdBy: apiKeys.createdBy,
  createdAt: apiKeys.createdAt,
};

function uni(actor: Actor) {
  if (!actor.universityId) throw new ForbiddenError("No institute selected.");
  return actor.universityId;
}

/**
 * Who may make or revoke keys, beyond holding `connection.manage`:
 *  - never an API key itself, or a leaked key could mint its own replacement and outlive
 *    being revoked;
 *  - never the Zinny team in support mode or signed in as someone: a key they made would
 *    keep working after their two hours ended.
 * Listing keys is open to all of them: it shows no secret.
 */
function assertMayChangeKeys(actor: Actor) {
  assertCan(actor, "connection.manage", { universityId: uni(actor) });
  if (actor.apiKey) throw new ForbiddenError("An API key can't make or revoke keys. An Institute Admin does that under Settings, Website connection.");
  if (actor.supportSessionId) throw new ForbiddenError("In support mode you can't make or revoke the institute's API keys. Ask its Institute Admin to.");
  if (actor.impersonatedBy) throw new ForbiddenError(`You're signed in as ${actor.name} from the Zinny panel. Only they can make or revoke API keys.`);
  // A session the institute vouched for (a mobile code, a website link) is not proof enough to hand out its keys.
  if (actor.limitedSession) throw new ForbiddenError("Sign in to Zinny with your email and password to make or revoke API keys.");
}

/** The shape every key has. Anything else is refused without a database lookup. */
export const API_KEY_RE = /^zk_(live|test)_[A-Za-z0-9_-]{43}$/;

/** A new key, the part of it that may be shown later, and the hash to store. */
export function generateApiKey(mode: ApiKeyMode) {
  const key = `zk_${mode}_${randomToken()}`;
  return { key, prefix: key.slice(0, `zk_${mode}_`.length + PREFIX_LENGTH), keyHash: sha256(key) };
}

/**
 * Makes a key. The full key is in the result and nowhere else: show it to the person now,
 * because it can't be shown again. Needs `connection.manage`.
 */
export async function createApiKey(actor: Actor, input: { name: string; mode: ApiKeyMode }): Promise<{ key: string; info: ApiKeyInfo }> {
  assertMayChangeKeys(actor);
  const name = String(input.name ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2) throw new ValidationError("Give the key a name, like the website it is for.");
  if (name.length > 60) throw new ValidationError("Keep the key's name under 60 characters.");
  if (!API_KEY_MODES.includes(input.mode)) throw new ValidationError("A key is either live or test.");
  return withTenant(actor, async (tx) => {
    // One at a time per institute, so two requests can't both be "the twentieth".
    await tx.select({ id: universities.id }).from(universities).where(eq(universities.id, uni(actor))).for("update");
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(apiKeys)
      .where(and(eq(apiKeys.universityId, uni(actor)), eq(apiKeys.mode, input.mode), isNull(apiKeys.revokedAt)));
    if (n >= MAX_ACTIVE_KEYS) throw new ConflictError(`You already have ${MAX_ACTIVE_KEYS} ${input.mode} keys. Revoke one you no longer use, then make a new one.`, "too_many_keys");
    const made = generateApiKey(input.mode);
    const [row] = await tx
      .insert(apiKeys)
      .values({ universityId: uni(actor), name, mode: input.mode, prefix: made.prefix, keyHash: made.keyHash, createdBy: actor.userId || null })
      .returning(info);
    await audit(tx, actor, "api_key.create", "api_key", row.id, { name, mode: input.mode, prefix: made.prefix });
    return { key: made.key, info: row };
  });
}

/** The institute's keys, newest first, revoked ones included. Needs `connection.manage`. */
export async function listApiKeys(actor: Actor): Promise<ApiKeyInfo[]> {
  assertCan(actor, "connection.manage", { universityId: uni(actor) });
  return withTenant(actor, (tx) => tx.select(info).from(apiKeys).where(eq(apiKeys.universityId, uni(actor))).orderBy(desc(apiKeys.createdAt), desc(apiKeys.id)));
}

/** Stops a key working, for good. Revoking a revoked key changes nothing. Needs `connection.manage`. */
export async function revokeApiKey(actor: Actor, keyId: string): Promise<{ revoked: boolean }> {
  assertMayChangeKeys(actor);
  if (!UUID.test(keyId)) throw new NotFoundError("API key");
  return withTenant(actor, async (tx) => {
    const [key] = await tx.select(info).from(apiKeys).where(and(eq(apiKeys.universityId, uni(actor)), eq(apiKeys.id, keyId))).for("update");
    if (!key) throw new NotFoundError("API key");
    if (key.revokedAt) return { revoked: false };
    await tx.update(apiKeys).set({ revokedAt: new Date() }).where(eq(apiKeys.id, keyId));
    await audit(tx, actor, "api_key.revoke", "api_key", keyId, { name: key.name, mode: key.mode, prefix: key.prefix });
    return { revoked: true };
  });
}
