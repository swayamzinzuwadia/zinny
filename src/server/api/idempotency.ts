/**
 * Safe retries for writes. A website that isn't sure its call arrived sends it again with
 * the same `Idempotency-Key` header, and gets the first answer back instead of a second
 * order.
 *
 *  - The key belongs to one API key; two keys of an institute never collide.
 *  - The first request claims the key before its handler runs, and marks the claim as its
 *    own. A second one arriving while the first is still running is told to wait (409
 *    request_in_progress). Only the request holding the claim can store an answer on it or
 *    withdraw it.
 *  - Only an answer that succeeded is kept. A refusal (a full batch, a wrong field) leaves
 *    nothing behind, so the same key works once the problem is fixed.
 *  - The same key with a different method, path, query or body is refused: it is a different request.
 *  - A route can opt out (`neverStoreAnswer`) when its answer holds a secret.
 *  - Answers are kept for a day (core's daily job clears them).
 *
 * The claim and the stored answer are separate short transactions around the handler's own.
 * If the server dies between the handler's commit and storing the answer (or storing it
 * fails), the claim goes stale after CLAIM_STALE_MS and a retry runs the handler again. So a handler that takes
 * money must also be safe to repeat by its own key, as `recordExternalOrder` is by the
 * website's order ID.
 */
import { and, eq, lt } from "drizzle-orm";
import { apiIdempotency } from "@/db/schema";
import { randomToken, sha256 } from "../auth/tokens";
import type { Actor } from "../authz/engine";
import { withTenant } from "../tenant";
import { ApiError, describeForLog, type ApiReply } from "./errors";

export const IDEMPOTENCY_HEADER = "idempotency-key";
export const KEEP_MS = 24 * 3_600_000;
/**
 * A claim with no answer this old belongs to a request that died: no request lives this long
 * (the host ends them well before). Until then a repeat is told to wait, never run alongside.
 */
export const CLAIM_STALE_MS = 5 * 60_000;

/** "Ask again": the claim could neither be made nor read. Never returned to a caller. */
const RETRY = { status: 0, body: null, replayed: true } as const;

/** `path` includes the query string. */
export type IdempotentRequest = { actor: Actor; apiKeyId: string; key: string; method: string; path: string; body: string };

/** The header's value, checked: 1 to 200 plain characters. Throws the API's 422 otherwise. */
export function checkIdempotencyKey(value: string): string {
  const key = value.trim();
  if (!key || key.length > 200 || /[^\x20-\x7e]/.test(key)) {
    throw new ApiError(422, "invalid", "Idempotency-Key must be 1 to 200 plain characters.", [{ field: "Idempotency-Key", message: "1 to 200 plain characters" }]);
  }
  return key;
}

const inProgress = () =>
  new ApiError(409, "request_in_progress", "The first request with this Idempotency-Key is still running. Try again in a few seconds.", undefined, { "retry-after": "5" });

/** Runs `run` once per (API key, Idempotency-Key). A repeat gets the stored answer, marked `replayed`. */
export async function withIdempotency(req: IdempotentRequest, run: () => Promise<ApiReply>): Promise<ApiReply & { replayed?: boolean }> {
  const key = checkIdempotencyKey(req.key);
  const universityId = req.actor.universityId!;
  const requestHash = sha256(`${req.method}\n${req.path}\n${req.body}`);
  const mine = and(eq(apiIdempotency.apiKeyId, req.apiKeyId), eq(apiIdempotency.key, key));
  // This request's own mark on the claim. Only the request that holds the claim may store an
  // answer on it or withdraw it; one that was taken over finds its mark gone and leaves the row be.
  const claimId = randomToken(16);
  const held = and(mine, eq(apiIdempotency.claimId, claimId));

  const claim = (attempt: number): Promise<(ApiReply & { replayed: true }) | null> =>
    withTenant(req.actor, async (tx) => {
      // Times here are the app's clock on both sides of every comparison.
      const now = new Date();
      const [claimed] = await tx
        .insert(apiIdempotency)
        .values({ universityId, apiKeyId: req.apiKeyId, key, requestHash, claimId, createdAt: now })
        .onConflictDoNothing()
        .returning({ key: apiIdempotency.key });
      if (claimed) return null;
      const [row] = await tx.select().from(apiIdempotency).where(mine).for("update");
      if (!row) {
        // The other request's claim was withdrawn between the two statements (it was refused).
        // Nothing is claimed for this one yet, so it must not run: claim again.
        if (attempt >= 3) throw inProgress();
        return RETRY;
      }
      const age = now.getTime() - row.createdAt.getTime();
      const answered = row.responseStatus !== null;
      // An answer is good for a day, even if the daily clear-out hasn't reached it yet.
      if (answered && age < KEEP_MS) {
        if (row.requestHash !== requestHash) {
          throw new ApiError(409, "idempotency_key_reused", "This Idempotency-Key was already used for a different request. Use a new key for each new request.");
        }
        return { status: row.responseStatus!, body: row.responseBody, replayed: true };
      }
      if (!answered) {
        if (row.requestHash !== requestHash) {
          throw new ApiError(409, "idempotency_key_reused", "This Idempotency-Key was already used for a different request. Use a new key for each new request.");
        }
        if (age < CLAIM_STALE_MS) throw inProgress();
      }
      // An answer past its day, or a first request that died mid-way: this one takes the claim over.
      await tx.update(apiIdempotency).set({ requestHash, claimId, responseStatus: null, responseBody: null, createdAt: now }).where(mine);
      return null;
    });
  let stored = await claim(1);
  for (let attempt = 2; stored === RETRY; attempt++) stored = await claim(attempt);
  if (stored) return stored;

  /**
   * After the handler: keep a success, withdraw the claim otherwise. The handler's own work
   * is already committed (or refused), so a failure here must not change the answer: it is
   * logged, and the worst case is a claim that goes stale by itself.
   */
  const settle = async (reply: ApiReply | null) => {
    try {
      if (reply && reply.status >= 200 && reply.status < 300) {
        await withTenant(req.actor, (tx) => tx.update(apiIdempotency).set({ responseStatus: reply.status, responseBody: reply.body }).where(held));
      } else {
        await withTenant(req.actor, (tx) => tx.delete(apiIdempotency).where(held));
      }
    } catch (e) {
      console.error(`[api] couldn't ${reply ? "keep the answer for" : "withdraw"} an Idempotency-Key: ${describeForLog(e)}`);
    }
  };

  let reply: ApiReply;
  try {
    reply = await run();
  } catch (e) {
    await settle(null);
    throw e;
  }
  await settle(reply);
  return reply;
}

/** Housekeeping (core's daily job): stored answers older than a day, for the actor's institute. */
export async function pruneIdempotency(actor: Actor, now = new Date()): Promise<number> {
  const gone = await withTenant(actor, (tx) =>
    tx
      .delete(apiIdempotency)
      .where(and(eq(apiIdempotency.universityId, actor.universityId!), lt(apiIdempotency.createdAt, new Date(now.getTime() - KEEP_MS))))
      .returning({ key: apiIdempotency.key }),
  );
  return gone.length;
}
