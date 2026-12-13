/**
 * The keyed API: every request to /api/v1/* comes through here (src/app/api/v1/[...path]).
 *
 * In order:
 *  1. The caller is a bearer key and nothing else. No session is ever read, and a request
 *     that carries Zinny's session cookie is refused even with a good key, so a signed-in
 *     browser has no standing here. That is what lets these routes skip the cross-site
 *     write check (src/server/security/origin.ts): there is no ambient sign-in to abuse.
 *  2. The key resolves to its institute. An unknown or revoked key is 401; a network that
 *     keeps sending wrong keys is shut out for a while. On an institute's own web address
 *     (white label) only that institute's keys work.
 *  3. The institute must be active.
 *  4. The route is found among core's and the modules' (`apiRoutes`).
 *  5. The key's rate limit for that route.
 *  6. A write's body must be JSON, and small.
 *  7. The handler runs as the key's system actor. For a test key that actor is a dry run:
 *     everything the handler writes is rolled back, and the answer says what would have
 *     happened. For a live write with an Idempotency-Key, a repeat gets the first answer.
 *
 * Every answer is JSON with `cache-control: no-store`. Success is `{ data, mode }`; anything
 * else is `{ error: { code, message, details? } }` (./errors.ts).
 */
import type { ApiContext, ApiMethod, ApiRoute } from "@/contracts/module";
import { returnCookieName } from "../auth/impersonation";
import { clientIpFrom, sessionCookieName } from "../auth/session";
import { apiRoutes } from "../registry";
import { SITE_HEADERS } from "../site/hosts";
import { apiKeyActor, bearerKey, resolveApiKey } from "./auth";
import { ApiError, errorReply, jsonResponse, type ApiReply } from "./errors";
import { IDEMPOTENCY_HEADER, checkIdempotencyKey, withIdempotency } from "./idempotency";
import { badKeysLockedUntil, countBadKey, takeApiCall } from "./limits";

/** Bodies above this are refused before they are parsed. */
export const MAX_BODY_BYTES = 256 * 1024;

const normalise = (path: string) => path.split("/").filter(Boolean);

/** Whether a Cookie header holds Zinny's session cookie, or a Super Admin's way back to theirs. */
function carriesSession(cookie: string | null): boolean {
  if (!cookie) return false;
  const names = new Set([sessionCookieName(), returnCookieName()]);
  return cookie.split(";").some((part) => names.has(part.split("=")[0].trim()));
}

/** The route for a method and path, with the values of its ":name" parts; or the methods that path does answer. */
export function matchRoute(routes: ApiRoute[], method: string, segments: string[]): { route: ApiRoute; params: Record<string, string> } | { allow: ApiMethod[] } {
  const allow = new Set<ApiMethod>();
  let found: { route: ApiRoute; params: Record<string, string> } | null = null;
  for (const route of routes) {
    const parts = normalise(route.path);
    if (parts.length !== segments.length) continue;
    const params: Record<string, string> = {};
    const fits = parts.every((p, i) => {
      if (!p.startsWith(":")) return p === segments[i];
      params[p.slice(1)] = segments[i];
      return true;
    });
    if (!fits) continue;
    allow.add(route.method);
    // A fixed path beats one with parameters ("orders/recent" before "orders/:id").
    if (route.method === method && (!found || !parts.some((p) => p.startsWith(":")))) found = { route, params };
  }
  return found ?? { allow: [...allow] };
}

const tooLarge = () => new ApiError(413, "too_large", "The request body is too large. Keep it under 256 KB.");

/**
 * The body as text, read piece by piece and given up on the moment it passes the limit. A
 * body sent without a Content-Length (or with a false one) is never held in memory whole.
 */
async function readCapped(req: Request): Promise<string> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) throw tooLarge();
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readBody(req: Request): Promise<{ text: string; value: unknown }> {
  const text = await readCapped(req);
  if (!text.trim()) return { text: "", value: undefined };
  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") throw new ApiError(415, "unsupported_media_type", "Send the body as JSON, with Content-Type: application/json.");
  try {
    return { text, value: JSON.parse(text) };
  } catch {
    throw new ApiError(400, "invalid_json", "The body isn't valid JSON. Check for a missing quote, comma or bracket.");
  }
}

async function answer(req: Request, segments: string[]): Promise<ApiReply & { replayed?: boolean }> {
  // A HEAD is a GET whose body the server leaves out (Next answers it from the GET handler).
  const method = req.method.toUpperCase() === "HEAD" ? "GET" : req.method.toUpperCase();

  // 1 and 2: a bearer key, and only that.
  const key = bearerKey(req.headers.get("authorization"));
  if (!key) {
    throw new ApiError(401, "unauthorized", "Send your API key with every request, as the header Authorization: Bearer followed by the key.", undefined, { "www-authenticate": "Bearer" });
  }
  // A browser's sign-in has no place here, even next to a real key. Refusing it outright means
  // no handler can ever find a session to act on, whatever it calls, so the exemption from
  // the cross-site check holds by construction and not by every route's good manners.
  if (carriesSession(req.headers.get("cookie"))) {
    throw new ApiError(400, "cookie_not_allowed", "This request carried a Zinny sign-in cookie. Call the API from your server with the key alone, never from a signed-in browser.");
  }
  const ip = clientIpFrom(req.headers);
  const resolved = await resolveApiKey(key);
  if (!resolved) {
    const until = (await badKeysLockedUntil(ip)) ?? (await countBadKey(ip));
    if (until) {
      const seconds = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000));
      throw new ApiError(429, "too_many_attempts", "Too many requests with keys that don't exist came from your network. Check the key, wait a few minutes, then try again.", undefined, { "retry-after": String(seconds) });
    }
    throw new ApiError(401, "invalid_key", "This API key isn't valid, or it has been revoked. Make a new key under Settings, Website connection.", undefined, { "www-authenticate": "Bearer" });
  }

  // On an institute's own web address only its own keys work (src/proxy.ts sets this header,
  // after deleting any the caller sent). Another institute's key gets the unknown-key answer.
  const addressOf = req.headers.get(SITE_HEADERS.university);
  if (addressOf && addressOf !== resolved.university.id) {
    throw new ApiError(401, "invalid_key", "This API key isn't valid, or it has been revoked. Make a new key under Settings, Website connection.", undefined, { "www-authenticate": "Bearer" });
  }

  // 3
  if (resolved.university.status !== "active") {
    throw new ApiError(403, "institute_unavailable", `${resolved.university.name} isn't active on Zinny right now, so its API is turned off. Ask the institute's admin, or write to Zinny support.`);
  }

  // 4
  const match = matchRoute(apiRoutes(), method, segments);
  if ("allow" in match) {
    if (match.allow.length === 0) throw new ApiError(404, "not_found", `There is no /api/v1/${segments.join("/")}. Check the address.`);
    throw new ApiError(405, "method_not_allowed", `/api/v1/${segments.join("/")} answers ${match.allow.join(", ")}, not ${method}.`, undefined, { allow: match.allow.join(", ") });
  }
  const { route, params } = match;
  // For our own log: the route as registered, never the address as sent (which is the caller's text).
  const where = `${route.method} /api/v1/${normalise(route.path).join("/")}`;

  // 5
  const taken = await takeApiCall(resolved.id, `${route.method} ${route.path}`, route.rateLimit);
  if (!taken.ok) {
    throw new ApiError(429, "rate_limited", "This key is sending requests too quickly. Wait, then carry on.", undefined, { "retry-after": String(taken.retryAfterSeconds) });
  }

  // 6
  const body = method === "GET" ? { text: "", value: undefined } : await readBody(req);

  // 7
  const actor = apiKeyActor(resolved);
  const ctx: ApiContext = {
    actor,
    university: { id: resolved.university.id, slug: resolved.university.slug, name: resolved.university.name },
    key: { id: resolved.id, name: resolved.name, mode: resolved.mode },
    params,
    query: new URL(req.url).searchParams,
    body: body.value,
  };
  const run = async (): Promise<ApiReply> => {
    try {
      return { status: 200, body: { data: (await route.handle(ctx)) ?? null, mode: resolved.mode } };
    } catch (e) {
      return errorReply(e, where);
    }
  };
  const idempotencyKey = req.headers.get(IDEMPOTENCY_HEADER);
  // Checked for every write that sends one, so a test key refuses what a live key would.
  if (method !== "GET" && idempotencyKey !== null) checkIdempotencyKey(idempotencyKey);
  // A test key keeps nothing, so there is no first answer to give again. Nor does a route
  // whose answer holds a secret.
  if (method === "GET" || resolved.mode === "test" || route.neverStoreAnswer || idempotencyKey === null) return run();
  const url = new URL(req.url);
  return withIdempotency({ actor, apiKeyId: resolved.id, key: idempotencyKey, method, path: `${segments.join("/")}${url.search}`, body: body.text }, run);
}

/** Answers one request to /api/v1/<segments>. Never throws. */
export async function handleApi(req: Request, segments: string[]): Promise<Response> {
  try {
    const reply = await answer(req, segments);
    return jsonResponse(reply.replayed ? { ...reply, headers: { ...(reply.headers ?? {}), "idempotent-replayed": "true" } } : reply);
  } catch (e) {
    return jsonResponse(errorReply(e, `${req.method.replace(/[^A-Za-z]/g, "").slice(0, 10)} /api/v1 (before a route was run)`));
  }
}
