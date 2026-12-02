/**
 * Who is calling the keyed API. A request carries `Authorization: Bearer <key>`; this file
 * turns the key into its institute and an actor to run as.
 *
 * It runs before any tenant is known, so, like sign-in (src/server/auth/session.ts), it is
 * allowed the system connection: one lookup of `api_keys` by the key's hash, and a note of
 * when the key was last used. Nothing else here touches the database.
 *
 * The key itself is never logged, stored or put in an error: only its SHA-256 leaves this file.
 */
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { systemDb } from "@/db/client";
import { apiKeys, universities } from "@/db/schema";
import { systemActorFor } from "../actor";
import { sha256 } from "../auth/tokens";
import type { Actor } from "../authz/engine";
import { API_KEY_RE, type ApiKeyMode } from "../services/api-keys";

export type ResolvedApiKey = {
  id: string;
  name: string;
  mode: ApiKeyMode;
  university: { id: string; slug: string; name: string; status: string };
};

/** `last_used_at` is written at most this often per key, so a busy website costs one write a minute. */
const TOUCH_EVERY_MS = 60_000;

/** The key from an Authorization header, or null when it isn't "Bearer <something shaped like a key>". */
export function bearerKey(header: string | null): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec((header ?? "").trim());
  return m ? m[1] : null;
}

/** The live (not revoked) key this string is, with its institute, or null. */
export async function resolveApiKey(key: string, now = new Date()): Promise<ResolvedApiKey | null> {
  if (typeof key !== "string" || !API_KEY_RE.test(key)) return null;
  const db = systemDb();
  const [row] = await db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      mode: apiKeys.mode,
      lastUsedAt: apiKeys.lastUsedAt,
      universityId: universities.id,
      slug: universities.slug,
      universityName: universities.name,
      status: universities.status,
    })
    .from(apiKeys)
    .innerJoin(universities, eq(universities.id, apiKeys.universityId))
    .where(and(eq(apiKeys.keyHash, sha256(key)), isNull(apiKeys.revokedAt)));
  if (!row) return null;
  // The key's mode is part of the key: "zk_test_…" can never resolve to a live key.
  if (!key.startsWith(`zk_${row.mode}_`)) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= TOUCH_EVERY_MS) {
    const stale = new Date(now.getTime() - TOUCH_EVERY_MS);
    await db.update(apiKeys).set({ lastUsedAt: now }).where(and(eq(apiKeys.id, row.id), or(isNull(apiKeys.lastUsedAt), lt(apiKeys.lastUsedAt, stale))));
  }
  return { id: row.id, name: row.name, mode: row.mode, university: { id: row.universityId, slug: row.slug, name: row.universityName, status: row.status } };
}

/**
 * The actor a key's calls run as: the institute's system actor (so everything stays under
 * that institute's row-level security), named for the key so the audit log says which key
 * did what. A test key's actor is a dry run: withTenant rolls back whatever it writes.
 */
export function apiKeyActor(key: ResolvedApiKey): Actor {
  return {
    ...systemActorFor(key.university.id),
    name: `API key: ${key.name}`,
    apiKey: { id: key.id, name: key.name },
    ...(key.mode === "test" ? { dryRun: true } : {}),
  };
}
