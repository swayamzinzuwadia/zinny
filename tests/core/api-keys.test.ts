/**
 * API keys for the website connection (v2 first release, step 1, part 3): made once, stored
 * only as a hash, listed without the secret, revoked for good.
 */
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { apiIdempotency, apiKeys, auditLog } from "@/db/schema";
import { sha256 } from "@/server/auth/tokens";
import { apiKeyActor, resolveApiKey } from "@/server/api/auth";
import { systemActorFor } from "@/server/actor";
import { setTrialState } from "@/server/services/core-api";
import { can } from "@/server/authz/engine";
import { createApiKey, listApiKeys, revokeApiKey } from "@/server/core";
import { expectTenantIsolated } from "../helpers/isolation";
import { makeUser, person, setupCourse } from "../fixtures";

afterAll(() => closeDb());

describe("tenant isolation", () => {
  it("api_keys is isolated", () =>
    expectTenantIsolated(apiKeys, (uni) => ({ universityId: uni.id, name: "Website", mode: "live" as const, prefix: "zk_live_abc123", keyHash: sha256(`k-${Math.random()}`) })));

  it("api_idempotency is isolated", () =>
    expectTenantIsolated(apiIdempotency, async (uni) => {
      const [k] = await systemDb()
        .insert(apiKeys)
        .values({ universityId: uni.id, name: "Website", mode: "live", prefix: "zk_live_abc123", keyHash: sha256(`k-${Math.random()}`) })
        .returning();
      return { universityId: uni.id, apiKeyId: k.id, key: `idem-${Math.random()}`, requestHash: sha256("x"), claimId: "c1" };
    }));
});

describe("making, listing and revoking keys", () => {
  it("returns the full key once, stores only its hash, and lists it by a short prefix", async () => {
    const { uni, admin } = await setupCourse({ name: "Keys University" });
    const made = await createApiKey(admin, { name: "  Our  WordPress site ", mode: "live" });
    expect(made.key).toMatch(/^zk_live_[A-Za-z0-9_-]{43}$/);
    expect(made.info).toMatchObject({ name: "Our WordPress site", mode: "live", revokedAt: null, lastUsedAt: null });
    expect(made.info.prefix).toBe(made.key.slice(0, 14));
    expect(made.info).not.toHaveProperty("keyHash");

    const [row] = await systemDb().select().from(apiKeys).where(eq(apiKeys.id, made.info.id));
    expect(row).toMatchObject({ universityId: uni.id, keyHash: sha256(made.key), prefix: made.info.prefix, createdBy: admin.userId });
    // Nothing stored holds the key itself.
    expect(JSON.stringify(row)).not.toContain(made.key);
    expect(JSON.stringify(row)).not.toContain(made.key.slice(20));

    const test = await createApiKey(admin, { name: "Trying it out", mode: "test" });
    expect(test.key).toMatch(/^zk_test_/);
    const listed = await listApiKeys(admin);
    expect(listed.map((k) => [k.name, k.mode])).toEqual([
      ["Trying it out", "test"],
      ["Our WordPress site", "live"],
    ]);
    expect(JSON.stringify(listed)).not.toContain(made.key.slice(20));
    expect(JSON.stringify(listed)).not.toContain(sha256(made.key));
  });

  it("logs every create and revoke, and the log never holds the key or its hash", async () => {
    const { uni, admin } = await setupCourse({ name: "Keys Audit University" });
    const made = await createApiKey(admin, { name: "Website", mode: "live" });
    expect(await revokeApiKey(admin, made.info.id)).toEqual({ revoked: true });
    expect(await revokeApiKey(admin, made.info.id)).toEqual({ revoked: false });
    const rows = await systemDb().select().from(auditLog).where(eq(auditLog.universityId, uni.id));
    const mine = rows.filter((r) => r.action.startsWith("api_key."));
    expect(mine.map((r) => r.action).sort()).toEqual(["api_key.create", "api_key.revoke"]);
    expect(mine.every((r) => r.entityId === made.info.id && r.actorUserId === admin.userId)).toBe(true);
    const everything = JSON.stringify(rows);
    expect(everything).not.toContain(made.key);
    expect(everything).not.toContain(made.key.slice(20));
    expect(everything).not.toContain(sha256(made.key));
    expect((await listApiKeys(admin))[0].revokedAt).toBeInstanceOf(Date);
  });

  it("only someone who manages the website connection may: an Institute Admin, not a HOD, accounts, faculty or a student", async () => {
    const { uni, admin, hod, student, facultyUserId } = await setupCourse({ name: "Keys Rights University" });
    const accounts = await (await person("Arun Accounts", "accounts_fees", { universityId: uni.id })).actor();
    const { loadActor } = await import("@/server/actor");
    const faculty = await loadActor(facultyUserId, uni.id);
    const learner = await student("Learner Lina");
    expect(can(admin, "connection.manage", { universityId: uni.id })).toBe(true);
    const made = await createApiKey(admin, { name: "Website", mode: "live" });
    for (const actor of [hod, accounts, faculty, learner]) {
      expect(can(actor, "connection.manage", { universityId: uni.id })).toBe(false);
      await expect(createApiKey(actor, { name: "Mine", mode: "live" })).rejects.toMatchObject({ code: "forbidden" });
      await expect(listApiKeys(actor)).rejects.toMatchObject({ code: "forbidden" });
      await expect(revokeApiKey(actor, made.info.id)).rejects.toMatchObject({ code: "forbidden" });
    }
    // Another institute's admin can't see or revoke it.
    const other = await setupCourse({ name: "Keys Rights Other University" });
    expect(await listApiKeys(other.admin)).toEqual([]);
    await expect(revokeApiKey(other.admin, made.info.id)).rejects.toMatchObject({ code: "not_found" });
    expect((await listApiKeys(admin))[0].revokedAt).toBeNull();
  });

  it("a key can't make or revoke keys, and neither can the Zinny team in support mode or signed in as the admin", async () => {
    const { uni, admin } = await setupCourse({ name: "Keys Who University" });
    const made = await createApiKey(admin, { name: "Website", mode: "live" });
    const asKey = apiKeyActor((await resolveApiKey(made.key))!);
    // A leaked key must not be able to mint its own replacement.
    expect(can(asKey, "connection.manage", { universityId: uni.id })).toBe(true);
    await expect(createApiKey(asKey, { name: "Replacement", mode: "live" })).rejects.toMatchObject({ code: "forbidden", message: expect.stringMatching(/API key can't make or revoke keys/) });
    await expect(revokeApiKey(asKey, made.info.id)).rejects.toMatchObject({ code: "forbidden" });
    // A key made from support mode, or by a Super Admin signed in as the admin, would outlive their two hours.
    const support = { ...admin, supportSessionId: "11111111-1111-4111-8111-111111111111" };
    const impersonated = { ...admin, impersonatedBy: { userId: "22222222-2222-4222-8222-222222222222", name: "Zara Zinny" } };
    await expect(createApiKey(support, { name: "Left behind", mode: "live" })).rejects.toMatchObject({ code: "forbidden", message: expect.stringMatching(/support mode/) });
    await expect(createApiKey(impersonated, { name: "Left behind", mode: "live" })).rejects.toMatchObject({ code: "forbidden", message: expect.stringMatching(/signed in as/) });
    await expect(revokeApiKey(support, made.info.id)).rejects.toMatchObject({ code: "forbidden" });
    // They may still look: the list shows no secret.
    expect((await listApiKeys(support)).map((k) => k.name)).toEqual(["Website"]);
    expect(await listApiKeys(admin)).toHaveLength(1);
  });

  it("a key's actor is not taken for the institute's own system jobs", async () => {
    const { uni, admin } = await setupCourse({ name: "Keys Trial University" });
    const made = await createApiKey(admin, { name: "Website", mode: "live" });
    const asKey = apiKeyActor((await resolveApiKey(made.key))!);
    await expect(setTrialState(asKey, uni.id, { trialEndsAt: "2099-01-01" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(setTrialState(systemActorFor(uni.id), uni.id, { trialEndsAt: "2099-01-01" })).resolves.toMatchObject({ trialEndsAt: "2099-01-01" });
  });

  it("refuses a missing name, an unknown mode and a twenty-first live key", async () => {
    const { admin } = await setupCourse({ name: "Keys Validation University" });
    await expect(createApiKey(admin, { name: " ", mode: "live" })).rejects.toThrow(/name/);
    await expect(createApiKey(admin, { name: "Website", mode: "prod" as never })).rejects.toThrow(/live or test/);
    for (let i = 0; i < 20; i++) await createApiKey(admin, { name: `Key ${i}`, mode: "live" });
    await expect(createApiKey(admin, { name: "One more", mode: "live" })).rejects.toThrow(/Revoke one/);
  });
});

describe("resolving a key", () => {
  it("finds the institute and mode of a live key, and notes when it was last used", async () => {
    const { uni, admin } = await setupCourse({ name: "Resolve University" });
    const live = await createApiKey(admin, { name: "Website", mode: "live" });
    const test = await createApiKey(admin, { name: "Testing", mode: "test" });
    const r = await resolveApiKey(live.key);
    expect(r).toMatchObject({ id: live.info.id, name: "Website", mode: "live", university: { id: uni.id, name: "Resolve University", status: "active" } });
    expect((await resolveApiKey(test.key))?.mode).toBe("test");
    const [row] = await systemDb().select().from(apiKeys).where(eq(apiKeys.id, live.info.id));
    expect(row.lastUsedAt).toBeInstanceOf(Date);
  });

  it("refuses a revoked key, a key with one character changed, and anything that isn't a key", async () => {
    const { admin } = await setupCourse({ name: "Resolve Refuse University" });
    const made = await createApiKey(admin, { name: "Website", mode: "live" });
    const last = made.key.slice(-1);
    expect(await resolveApiKey(made.key.slice(0, -1) + (last === "A" ? "B" : "A"))).toBeNull();
    expect(await resolveApiKey(made.key.replace("zk_live_", "zk_test_"))).toBeNull();
    expect(await resolveApiKey("")).toBeNull();
    expect(await resolveApiKey("zk_live_short")).toBeNull();
    expect(await resolveApiKey((await makeUser("Not A Key")).id)).toBeNull();
    await revokeApiKey(admin, made.info.id);
    expect(await resolveApiKey(made.key)).toBeNull();
  });
});
