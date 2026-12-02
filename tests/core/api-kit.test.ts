/**
 * The keyed API kit (v2 first release, step 1, part 3): /api/v1/* answers a bearer key and
 * nothing else, with one error shape, validation, rate limits, safe retries, and a test
 * mode that saves nothing.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { closeDb, systemDb } from "@/db/client";
import { apiIdempotency, auditLog, departments, universities } from "@/db/schema";
import type { ApiRoute, ZinnyModule } from "@/contracts/module";
import { handleApi, matchRoute } from "@/server/api/handler";
import { apiKeyActor, resolveApiKey } from "@/server/api/auth";
import { withIdempotency } from "@/server/api/idempotency";
import { ApiError, parse } from "@/server/api";
import { describeForLog } from "@/server/api/errors";
import { createSession, sessionCookieName } from "@/server/auth/session";
import { createApiKey, revokeApiKey } from "@/server/core";
import { apiRoutes, setTestModules } from "@/server/registry";
import { checkWriteOrigin } from "@/server/security/origin";
import { createDepartment } from "@/server/services/departments";
import { CORE_JOBS } from "@/server/jobs";
import { systemActorFor } from "@/server/actor";
import { setupCourse, uniqueCode } from "../fixtures";

afterAll(() => closeDb());
afterEach(() => setTestModules([]));

let s: Awaited<ReturnType<typeof setupCourse>>;
let live: string;
let test: string;
let liveId: string;

beforeAll(async () => {
  s = await setupCourse({ name: "Kit University" });
  const a = await createApiKey(s.admin, { name: "Website", mode: "live" });
  live = a.key;
  liveId = a.info.id;
  test = (await createApiKey(s.admin, { name: "Trying it out", mode: "test" })).key;
});

let ipSeq = 0;
/** Each call comes from its own network unless told otherwise, so one test's wrong keys never lock another's. */
const nextIp = () => `10.77.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;

type CallOpts = { key?: string | null; method?: string; body?: unknown; raw?: string; headers?: Record<string, string>; ip?: string };
async function call(path: string, o: CallOpts = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": o.ip ?? nextIp(), ...(o.headers ?? {}) };
  if (o.key !== null) headers.authorization = `Bearer ${o.key ?? live}`;
  const hasBody = o.body !== undefined || o.raw !== undefined;
  if (hasBody && !("content-type" in headers)) headers["content-type"] = "application/json";
  const [pathname, query = ""] = path.split("?");
  const req = new Request(`http://localhost/api/v1/${pathname}${query ? `?${query}` : ""}`, {
    method: o.method ?? (hasBody ? "POST" : "GET"),
    headers,
    body: o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined),
  });
  const res = await handleApi(req, pathname.split("/").filter(Boolean));
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, json: text ? (JSON.parse(text) as Record<string, any>) : null }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** A module that exists only here: routes that write, validate and count their runs. */
let runs = 0;
const deptSchema = z.object({ code: z.string().min(2).max(8), name: z.string().min(2), seats: z.number().int().positive().optional() });
const routes: ApiRoute[] = [
  {
    method: "POST",
    path: "test/departments",
    async handle(ctx) {
      runs++;
      const input = parse(deptSchema, ctx.body);
      const d = await createDepartment(ctx.actor, { code: input.code, name: input.name });
      return { id: d.id, code: d.code, institute: ctx.university.name, key: ctx.key.name };
    },
  },
  { method: "GET", path: "test/departments/:code", handle: async (ctx) => ({ code: ctx.params.code, upper: ctx.query.get("upper") === "1" }) },
  { method: "POST", path: "test/limited", rateLimit: { limit: 2, windowMs: 60_000 }, handle: async () => ({ ok: true }) },
  { method: "POST", path: "test/secret", neverStoreAnswer: true, handle: async () => ({ link: `one-time-${Math.random()}` }) },
  {
    method: "POST",
    path: "test/broken",
    handle: async () => {
      throw new Error("the database password is hunter2");
    },
  },
  {
    method: "POST",
    path: "test/refused",
    handle: async () => {
      runs++;
      throw new ApiError(409, "course_not_matched", "Match this course to a batch first.", { course: "Physics" });
    },
  },
];
const fake = { id: "assessments", apiRoutes: routes } as ZinnyModule;
const withRoutes = () => setTestModules([fake]);
const deptCount = async (code: string) => (await systemDb().select().from(departments).where(and(eq(departments.universityId, s.uni.id), eq(departments.code, code)))).length;

describe("GET /api/v1/ping", () => {
  it("answers a live key and a test key with the institute's name and the key's mode", async () => {
    const a = await call("ping");
    expect(a.status).toBe(200);
    expect(a.json).toEqual({ data: { institute: "Kit University", mode: "live" }, mode: "live" });
    expect(a.headers.get("cache-control")).toBe("no-store");
    expect(a.headers.get("content-type")).toMatch(/^application\/json/);
    const b = await call("ping", { key: test });
    expect(b.json).toEqual({ data: { institute: "Kit University", mode: "test" }, mode: "test" });
  });

  it("refuses a revoked key", async () => {
    const extra = await createApiKey(s.admin, { name: "Old site", mode: "live" });
    expect((await call("ping", { key: extra.key })).status).toBe(200);
    await revokeApiKey(s.admin, extra.info.id);
    const r = await call("ping", { key: extra.key });
    expect(r.status).toBe(401);
    expect(r.json).toEqual({ error: { code: "invalid_key", message: "This API key isn't valid, or it has been revoked. Make a new key under Settings, Website connection." } });
  });

  it("refuses a request with no key, a wrong scheme or a made-up key, and never repeats the key back", async () => {
    const none = await call("ping", { key: null });
    expect(none.status).toBe(401);
    expect(none.json!.error.code).toBe("unauthorized");
    expect(none.headers.get("www-authenticate")).toBe("Bearer");
    const basic = await call("ping", { key: null, headers: { authorization: `Basic ${live}` } });
    expect(basic.json!.error.code).toBe("unauthorized");
    const made = `zk_live_${"x".repeat(43)}`;
    const bad = await call("ping", { key: made });
    expect(bad.status).toBe(401);
    expect(bad.text).not.toContain(made);
    expect(bad.text).not.toContain("x".repeat(10));
  });

  it("refuses cookie sign-in outright: a signed-in browser without a key gets nothing", async () => {
    const session = await createSession(s.admin.userId, "password", { ip: null, userAgent: null });
    const r = await call("ping", { key: null, headers: { cookie: `${sessionCookieName()}=${session.token}` } });
    expect(r.status).toBe(401);
    expect(r.json!.error.code).toBe("unauthorized");
    // A write is refused the same way, before anything runs.
    withRoutes();
    const before = runs;
    const w = await call("test/departments", { key: null, body: { code: "CK", name: "Cookie" }, headers: { cookie: `${sessionCookieName()}=${session.token}` } });
    expect(w.status).toBe(401);
    expect(runs).toBe(before);
    // Even next to a real key the cookie is refused, so no handler can ever find a session to act on.
    const both = await call("test/departments", { body: { code: "CK", name: "Cookie" }, headers: { cookie: `theme=dark; ${sessionCookieName()}=${session.token}` } });
    expect(both.status).toBe(400);
    expect(both.json!.error.code).toBe("cookie_not_allowed");
    expect(runs).toBe(before);
    // Any other cookie is none of our business.
    expect((await call("ping", { headers: { cookie: "theme=dark; _ga=1" } })).status).toBe(200);
  });

  it("refuses the key of an institute that is suspended", async () => {
    const other = await setupCourse({ name: "Kit Suspended University" });
    const k = await createApiKey(other.admin, { name: "Website", mode: "live" });
    await systemDb().update(universities).set({ status: "suspended" }).where(eq(universities.id, other.uni.id));
    const r = await call("ping", { key: k.key });
    expect(r.status).toBe(403);
    expect(r.json!.error.code).toBe("institute_unavailable");
  });
});

describe("one error shape", () => {
  it("unknown paths, wrong methods and bad bodies all answer { error: { code, message } }", async () => {
    withRoutes();
    const missing = await call("nothing/here");
    expect(missing.status).toBe(404);
    expect(missing.json).toEqual({ error: { code: "not_found", message: "There is no /api/v1/nothing/here. Check the address." } });

    const wrong = await call("ping", { method: "POST", body: {} });
    expect(wrong.status).toBe(405);
    expect(wrong.json!.error.code).toBe("method_not_allowed");
    expect(wrong.headers.get("allow")).toBe("GET");

    const notJson = await call("test/departments", { raw: "{ code: ", method: "POST" });
    expect(notJson.status).toBe(400);
    expect(notJson.json!.error.code).toBe("invalid_json");

    const form = await call("test/departments", { raw: "code=CS", method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" } });
    expect(form.status).toBe(415);
    expect(form.json!.error.code).toBe("unsupported_media_type");

    const huge = await call("test/departments", { body: { code: "BIG", name: "x".repeat(300_000) } });
    expect(huge.status).toBe(413);
    expect(huge.json!.error.code).toBe("too_large");
    // A body that hides its size is cut off as it arrives, not read whole first.
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        sent += 65_536;
        if (sent > 64 * 1_048_576) c.close();
        else c.enqueue(new Uint8Array(65_536).fill(120));
      },
    });
    const req = new Request("http://localhost/api/v1/test/departments", {
      method: "POST",
      headers: { authorization: `Bearer ${live}`, "content-type": "application/json", "x-forwarded-for": nextIp() },
      body: stream,
      duplex: "half",
    } as RequestInit);
    const res = await handleApi(req, ["test", "departments"]);
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(1_048_576);
  });

  it("validation says which fields are wrong", async () => {
    withRoutes();
    const r = await call("test/departments", { body: { code: "X", seats: -1 } });
    expect(r.status).toBe(422);
    expect(r.json!.error.code).toBe("invalid");
    expect(r.json!.error.message).toBe("Some fields are missing or wrong. See details.");
    const fields = (r.json!.error.details as { field: string; message: string }[]).map((d) => d.field).sort();
    expect(fields).toEqual(["code", "name", "seats"]);
  });

  it("a service's own refusal keeps its code and message; an unexpected failure says nothing about why", async () => {
    withRoutes();
    const code = uniqueCode("K");
    expect((await call("test/departments", { body: { code, name: "Kit Dept" } })).status).toBe(200);
    const dup = await call("test/departments", { body: { code, name: "Kit Dept again" } });
    expect(dup.status).toBe(409);
    expect(dup.json!.error.code).toBe("conflict");

    const refused = await call("test/refused", { body: {} });
    expect(refused.json).toEqual({ error: { code: "course_not_matched", message: "Match this course to a batch first.", details: { course: "Physics" } } });

    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = await call("test/broken", { body: {} });
    expect(broken.status).toBe(500);
    expect(broken.json).toEqual({ error: { code: "internal", message: "Something went wrong on our side. Try again in a minute." } });
    expect(broken.text).not.toContain("hunter2");
    // What is logged for us names the route as registered, never the key or the address as sent.
    expect(spy).toHaveBeenCalled();
    expect(String(spy.mock.calls[0][0])).toBe("[api] POST /api/v1/test/broken failed: Error: the database password is hunter2");
    expect(JSON.stringify(spy.mock.calls)).not.toContain(live.slice(12));
    spy.mockRestore();
    // Even an error that somehow quotes a key, or the values of a failed query, is cut down first.
    const line = describeForLog(new Error(`Failed query for ${live}\nparams: riya@example.com,9820011041`));
    expect(line).toBe("Error: Failed query for zk_live_[hidden]");
    // The database's own code and constraint are kept: they say what went wrong without anyone's details.
    const dbError = Object.assign(new Error("Failed query: insert into students\nparams: riya@example.com"), { cause: { code: "23505", constraint_name: "students_no_uq", detail: "Key (student_no)=(X) already exists." } });
    expect(describeForLog(dbError)).toBe("Error: Failed query: insert into students (database: 23505, students_no_uq)");
  });

  it("path parameters and the query reach the handler", async () => {
    withRoutes();
    const r = await call("test/departments/CS?upper=1");
    expect(r.json).toEqual({ data: { code: "CS", upper: true }, mode: "live" });
  });
});

describe("a test key", () => {
  it("checks the call and answers with what would have happened, and saves nothing", async () => {
    withRoutes();
    const code = uniqueCode("T");
    const dry = await call("test/departments", { key: test, body: { code, name: "Only A Test" } });
    expect(dry.status).toBe(200);
    expect(dry.json!.mode).toBe("test");
    expect(dry.json!.data).toMatchObject({ code, institute: "Kit University", key: "Trying it out" });
    expect(await deptCount(code)).toBe(0);
    // Not even a log entry or a stored reply.
    const logged = await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, s.uni.id), eq(auditLog.action, "department.create")));
    expect(logged.filter((l) => JSON.stringify(l.data).includes(code))).toEqual([]);
    // It still validates like the real thing.
    expect((await call("test/departments", { key: test, body: { code: "X" } })).status).toBe(422);

    const real = await call("test/departments", { body: { code, name: "For Real" } });
    expect(real.json!.mode).toBe("live");
    expect(await deptCount(code)).toBe(1);
  });

  it("ignores Idempotency-Key, because nothing is kept", async () => {
    withRoutes();
    const code = uniqueCode("T");
    const key = `idem-${code}`;
    const before = runs;
    await call("test/departments", { key: test, body: { code, name: "Twice" }, headers: { "idempotency-key": key } });
    await call("test/departments", { key: test, body: { code, name: "Twice" }, headers: { "idempotency-key": key } });
    expect(runs).toBe(before + 2);
    expect(await systemDb().select().from(apiIdempotency).where(eq(apiIdempotency.key, key))).toEqual([]);
  });
});

describe("safe retries with Idempotency-Key", () => {
  it("runs a write once and gives the same answer again", async () => {
    withRoutes();
    const code = uniqueCode("I");
    const headers = { "idempotency-key": `order-${code}` };
    const before = runs;
    const first = await call("test/departments", { body: { code, name: "Once" }, headers });
    const again = await call("test/departments", { body: { code, name: "Once" }, headers });
    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(again.json).toEqual(first.json);
    expect(first.headers.get("idempotent-replayed")).toBeNull();
    expect(again.headers.get("idempotent-replayed")).toBe("true");
    expect(runs).toBe(before + 1);
    expect(await deptCount(code)).toBe(1);
  });

  it("refuses the same key for a different request, and a key that is too long", async () => {
    withRoutes();
    const code = uniqueCode("I");
    const headers = { "idempotency-key": `order-${code}` };
    await call("test/departments", { body: { code, name: "Once" }, headers });
    const other = await call("test/departments", { body: { code: `${code}2`, name: "Different" }, headers });
    expect(other.status).toBe(409);
    expect(other.json!.error.code).toBe("idempotency_key_reused");
    expect(await deptCount(`${code}2`)).toBe(0);
    const long = await call("test/departments", { body: { code, name: "x" }, headers: { "idempotency-key": "k".repeat(201) } });
    expect(long.status).toBe(422);
    // The query string is part of the request too.
    const query = await call("test/departments?dry=1", { body: { code, name: "Once" }, headers });
    expect(query.status).toBe(409);
    expect(query.json!.error.code).toBe("idempotency_key_reused");
  });

  it("never keeps the answer of a route that says its answer holds a secret", async () => {
    withRoutes();
    const headers = { "idempotency-key": `secret-${uniqueCode("I")}` };
    const a = await call("test/secret", { body: {}, headers });
    const b = await call("test/secret", { body: {}, headers });
    expect(a.json!.data.link).not.toBe(b.json!.data.link);
    expect(b.headers.get("idempotent-replayed")).toBeNull();
    expect(await systemDb().select().from(apiIdempotency).where(eq(apiIdempotency.key, headers["idempotency-key"]))).toEqual([]);
  });

  it("does not keep a refusal: fixing the problem and retrying with the same key works", async () => {
    withRoutes();
    const headers = { "idempotency-key": `refused-${uniqueCode("I")}` };
    const before = runs;
    expect((await call("test/refused", { body: {}, headers })).status).toBe(409);
    expect((await call("test/refused", { body: {}, headers })).status).toBe(409);
    expect(runs).toBe(before + 2);
    expect(await systemDb().select().from(apiIdempotency).where(eq(apiIdempotency.key, headers["idempotency-key"]))).toEqual([]);
  });

  it("another key of the same institute may use the same Idempotency-Key", async () => {
    withRoutes();
    const second = await createApiKey(s.admin, { name: "Second site", mode: "live" });
    const a = uniqueCode("I");
    const b = uniqueCode("I");
    const headers = { "idempotency-key": `shared-${a}` };
    expect((await call("test/departments", { body: { code: a, name: "First key" }, headers })).status).toBe(200);
    const r = await call("test/departments", { key: second.key, body: { code: b, name: "Second key" }, headers });
    expect(r.status).toBe(200);
    expect(r.json!.data.code).toBe(b);
  });

  it("a repeat that arrives while the first is still running is told to wait, and runs nothing", async () => {
    const actor = apiKeyActor((await resolveApiKey(live))!);
    const req = { actor, apiKeyId: liveId, key: `slow-${uniqueCode("I")}`, method: "POST", path: "orders", body: "{}" };
    let finish!: (r: { status: number; body: unknown }) => void;
    let ran = 0;
    const first = withIdempotency(req, () => new Promise((resolve) => ((finish = resolve), ran++)));
    await vi.waitFor(() => expect(ran).toBe(1));
    await expect(withIdempotency(req, async () => ({ status: 200, body: { n: ++ran } }))).rejects.toMatchObject({ status: 409, code: "request_in_progress" });
    expect(ran).toBe(1);
    finish({ status: 200, body: { data: "first" } });
    expect(await first).toEqual({ status: 200, body: { data: "first" } });
    expect(await withIdempotency(req, async () => ({ status: 200, body: { n: ++ran } }))).toEqual({ status: 200, body: { data: "first" }, replayed: true });
    expect(ran).toBe(1);
  });

  it("a request that died is taken over after five minutes, and can't then wipe or overwrite the answer of the one that took over", async () => {
    const actor = apiKeyActor((await resolveApiKey(live))!);
    const key = `dead-${uniqueCode("I")}`;
    const req = { actor, apiKeyId: liveId, key, method: "POST", path: "orders", body: "{}" };
    const row = async () => (await systemDb().select().from(apiIdempotency).where(eq(apiIdempotency.key, key)))[0];
    let finish!: (r: { status: number; body: unknown }) => void;
    let started = false;
    const first = withIdempotency(req, () => new Promise((resolve) => ((finish = resolve), (started = true))));
    await vi.waitFor(() => expect(started).toBe(true));
    // Four minutes on, it still counts as running.
    await systemDb().update(apiIdempotency).set({ createdAt: new Date(Date.now() - 4 * 60_000) }).where(eq(apiIdempotency.key, key));
    await expect(withIdempotency(req, async () => ({ status: 200, body: {} }))).rejects.toMatchObject({ code: "request_in_progress" });
    // Six minutes on, no request is still alive: the retry takes the claim and does the work.
    await systemDb().update(apiIdempotency).set({ createdAt: new Date(Date.now() - 6 * 60_000) }).where(eq(apiIdempotency.key, key));
    expect(await withIdempotency(req, async () => ({ status: 200, body: { data: "second" } }))).toEqual({ status: 200, body: { data: "second" } });
    expect(await row()).toMatchObject({ responseStatus: 200, responseBody: { data: "second" } });
    // The first one turns out to be alive after all, and ends in a refusal: it no longer holds the claim.
    finish({ status: 409, body: { error: { code: "conflict", message: "Already there." } } });
    expect((await first).status).toBe(409);
    expect(await row()).toMatchObject({ responseStatus: 200, responseBody: { data: "second" } });
    expect(await withIdempotency(req, async () => ({ status: 200, body: { data: "third" } }))).toMatchObject({ body: { data: "second" }, replayed: true });
  });

  it("an answer is given again for a day, not longer, even before the daily clear-out", async () => {
    const actor = apiKeyActor((await resolveApiKey(live))!);
    const key = `aged-${uniqueCode("I")}`;
    const req = { actor, apiKeyId: liveId, key, method: "POST", path: "orders", body: "{}" };
    await withIdempotency(req, async () => ({ status: 200, body: { data: "monday" } }));
    await systemDb().update(apiIdempotency).set({ createdAt: new Date(Date.now() - 23 * 3_600_000) }).where(eq(apiIdempotency.key, key));
    expect(await withIdempotency(req, async () => ({ status: 200, body: { data: "tuesday" } }))).toMatchObject({ body: { data: "monday" }, replayed: true });
    await systemDb().update(apiIdempotency).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) }).where(eq(apiIdempotency.key, key));
    expect(await withIdempotency(req, async () => ({ status: 200, body: { data: "tuesday" } }))).toEqual({ status: 200, body: { data: "tuesday" } });
  });

  it("a test key refuses a badly shaped Idempotency-Key just as a live key does", async () => {
    withRoutes();
    const headers = { "idempotency-key": "k".repeat(201) };
    expect((await call("test/departments", { key: test, body: { code: uniqueCode("I"), name: "Shape" }, headers })).status).toBe(422);
    expect((await call("test/departments", { body: { code: uniqueCode("I"), name: "Shape" }, headers })).status).toBe(422);
  });

  it("the daily job clears replies older than a day", async () => {
    await systemDb().insert(apiIdempotency).values([
      { universityId: s.uni.id, apiKeyId: liveId, key: "old-one", requestHash: "h", claimId: "c", responseStatus: 200, responseBody: {}, createdAt: new Date(Date.now() - 25 * 3_600_000) },
      { universityId: s.uni.id, apiKeyId: liveId, key: "new-one", requestHash: "h", claimId: "c", responseStatus: 200, responseBody: {} },
    ]);
    for (const job of CORE_JOBS.filter((j) => j.every === "day")) await job.run(systemActorFor(s.uni.id));
    const left = (await systemDb().select().from(apiIdempotency).where(eq(apiIdempotency.apiKeyId, liveId))).map((r) => r.key);
    expect(left).toContain("new-one");
    expect(left).not.toContain("old-one");
  });
});

describe("rate limits", () => {
  it("answers 429 with Retry-After once a key has used up a route's limit", async () => {
    withRoutes();
    const k = await createApiKey(s.admin, { name: "Busy site", mode: "live" });
    expect((await call("test/limited", { key: k.key, body: {} })).status).toBe(200);
    expect((await call("test/limited", { key: k.key, body: {} })).status).toBe(200);
    const third = await call("test/limited", { key: k.key, body: {} });
    expect(third.status).toBe(429);
    expect(third.json!.error.code).toBe("rate_limited");
    expect(Number(third.headers.get("retry-after"))).toBeGreaterThan(0);
    // Another key has its own count.
    expect((await call("test/limited", { body: {} })).status).toBe(200);
  });

  it("stops a network that keeps sending wrong keys, without locking out a right one", async () => {
    const ip = "10.99.1.1";
    let last = 401;
    for (let i = 0; i < 25 && last === 401; i++) last = (await call("ping", { key: `zk_live_${String(i).padStart(43, "y")}`, ip })).status;
    expect(last).toBe(429);
    const blocked = await call("ping", { key: `zk_live_${"z".repeat(43)}`, ip });
    expect(blocked.json!.error.code).toBe("too_many_attempts");
    expect((await call("ping", { ip })).status).toBe(200);
  });
});

describe("the route slot and the cross-site check", () => {
  it("core registers ping, modules add theirs, and two routes can't share a method and path", () => {
    expect(apiRoutes().map((r) => `${r.method} ${r.path}`)).toContain("GET ping");
    withRoutes();
    expect(apiRoutes().map((r) => `${r.method} ${r.path}`)).toEqual(expect.arrayContaining(["GET ping", "POST test/departments"]));
    setTestModules([fake, { id: "payments", apiRoutes: [{ method: "POST", path: "/test/departments/", handle: async () => ({}) }] } as ZinnyModule]);
    expect(() => apiRoutes()).toThrow(/Two API routes/);
  });

  it("a fixed path beats one with a parameter whichever was registered first, and a HEAD is answered as a GET", async () => {
    const r = (method: ApiRoute["method"], path: string, tag: string): ApiRoute => ({ method, path, handle: async () => tag });
    for (const list of [[r("GET", "orders/:id", "by id"), r("GET", "orders/recent", "recent")], [r("GET", "orders/recent", "recent"), r("GET", "orders/:id", "by id")]]) {
      const hit = matchRoute(list, "GET", ["orders", "recent"]);
      expect("route" in hit && (await hit.route.handle({} as never))).toBe("recent");
      const other = matchRoute(list, "GET", ["orders", "42"]);
      expect("route" in other && other.params).toEqual({ id: "42" });
    }
    expect(matchRoute([r("GET", "orders/:id", "x"), r("DELETE", "orders/:id", "y")], "POST", ["orders", "1"])).toEqual({ allow: ["GET", "DELETE"] });
    expect(matchRoute([r("GET", "orders", "x")], "GET", ["orders", "1", "lines"])).toEqual({ allow: [] });
    // An uptime check that sends HEAD gets the same answer as GET.
    expect((await call("ping", { method: "HEAD" })).status).toBe(200);
    // ":id" and ":orderId" in the same place are one address.
    setTestModules([{ id: "payments", apiRoutes: [r("GET", "orders/:id", "a"), r("GET", "orders/:orderId", "b")] } as ZinnyModule]);
    expect(() => apiRoutes()).toThrow(/Two API routes/);
  });

  it("only /api/v1 is let past the cross-site write check, because it never reads a cookie", () => {
    const crossSite = { get: (n: string) => (n === "sec-fetch-site" ? "cross-site" : null) };
    expect(checkWriteOrigin("POST", "/api/v1/orders", crossSite)).toEqual({ ok: true });
    expect(checkWriteOrigin("POST", "/api/v1", crossSite)).toEqual({ ok: true });
    expect(checkWriteOrigin("POST", "/api/v10/orders", crossSite).ok).toBe(false);
    expect(checkWriteOrigin("POST", "/api/storage/a/b", crossSite).ok).toBe(false);
    expect(checkWriteOrigin("POST", "/demo/api/v1/orders", crossSite).ok).toBe(false);
  });
});
