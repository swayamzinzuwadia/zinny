/**
 * The keyed API's one error shape:
 *
 *   { "error": { "code": "batch_full", "message": "Weekday morning is full.", "details": … } }
 *
 * `code` is stable and for programs; `message` is a sentence a person can act on. Services
 * already throw errors with both (src/server/errors.ts), so they pass straight through.
 * Anything unexpected becomes a plain 500 that says nothing about why: the cause is logged
 * for us with the route, and never with the request's key or body.
 */
import { AppError } from "../errors";

/** An error a route (or the kit) raises on purpose, with its HTTP status. */
export class ApiError extends AppError {
  constructor(status: number, code: string, message: string, details?: unknown, readonly headers: Record<string, string> = {}) {
    super(message, code, status, details);
  }
}

export type ApiErrorBody = { error: { code: string; message: string; details?: unknown } };

export type ApiReply = { status: number; body: unknown; headers?: Record<string, string> };

const INTERNAL: ApiReply = { status: 500, body: { error: { code: "internal", message: "Something went wrong on our side. Try again in a minute." } } };

/**
 * An unexpected error for our own log: its name and the first line of its message, cut
 * short, with anything shaped like an API key blanked. A database error's later lines can
 * carry the values of the failed query, which may be someone's personal details.
 */
export function describeForLog(e: unknown): string {
  const err = e as { name?: string; message?: string; cause?: { code?: unknown; constraint_name?: unknown } } | null;
  const first = String(err?.message ?? e).split("\n")[0].slice(0, 300);
  // Postgres's own error code and constraint say what went wrong without any of the row's values.
  const pg = [err?.cause?.code, err?.cause?.constraint_name].filter((v) => typeof v === "string" && /^[A-Za-z0-9_]{1,80}$/.test(v));
  return `${err?.name ?? "Error"}: ${first.replace(/zk_(live|test)_[A-Za-z0-9_-]+/g, "zk_$1_[hidden]")}${pg.length ? ` (database: ${pg.join(", ")})` : ""}`;
}

/** Turns anything thrown into the error shape. `where` names the route for our own log. */
export function errorReply(e: unknown, where: string): ApiReply {
  if (e instanceof AppError) {
    const error: ApiErrorBody["error"] = { code: e.code, message: e.message };
    if (e.details !== undefined) error.details = e.details;
    return { status: e.status, body: { error }, headers: e instanceof ApiError ? e.headers : undefined };
  }
  console.error(`[api] ${where} failed: ${describeForLog(e)}`);
  return INTERNAL;
}

export function jsonResponse(reply: ApiReply): Response {
  return new Response(JSON.stringify(reply.body), {
    status: reply.status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...(reply.headers ?? {}) },
  });
}
