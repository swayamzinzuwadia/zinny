/**
 * withPlatformRead (admin redesign 3.4 c): the one way module code reads across institutes for
 * the Zinny team. It checks the platform action, refuses anyone who isn't really the Zinny person,
 * runs read only (Postgres refuses every write), and inside one institute it reads under that
 * institute's row-level security.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { count, eq, inArray, sql } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, departments, universities } from "@/db/schema";
import type { Actor } from "@/server/authz/engine";
import { withPlatformRead } from "@/server/core";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { makeDepartment, makeUniversity, person, uniqueCode } from "./fixtures";
import { team } from "./zinny-team-panel/helpers";

afterAll(closeDb);

let superAdmin: Actor;
let support: Actor;
let accountManager: Actor;
let instituteAdmin: Actor;
let uniA: { id: string; name: string };
let uniB: { id: string; name: string };
let deptA: { id: string };
let deptB: { id: string };

beforeAll(async () => {
  [superAdmin, support, accountManager] = await Promise.all([
    team("Reader Super", "super_admin"),
    team("Reader Support", "support_agent"),
    team("Reader Manager", "account_manager"),
  ]);
  uniA = await makeUniversity("Reader Institute A");
  uniB = await makeUniversity("Reader Institute B");
  deptA = await makeDepartment(uniA.id, uniqueCode(), "Commerce");
  deptB = await makeDepartment(uniB.id, uniqueCode(), "Science");
  instituteAdmin = await (await person("Reader Admin", "institute_admin", { universityId: uniA.id })).actor();
});

/** Postgres's own refusal of a write in a READ ONLY transaction (SQLSTATE 25006), as Drizzle passes it on. */
function readOnlyRefusal(e: unknown) {
  const err = e as { code?: string; cause?: { code?: string; message?: string } } | null;
  return err?.code === "25006" || err?.cause?.code === "25006";
}

async function refusedAsReadOnly(run: Promise<unknown>) {
  const outcome = await run.then(
    () => "wrote",
    (e) => (readOnlyRefusal(e) ? "refused" : e),
  );
  expect(outcome).toBe("refused");
}

describe("reads, and only reads", () => {
  it("returns what the function returns, in a transaction Postgres keeps read only", async () => {
    const across = await withPlatformRead(superAdmin, "platform.inspect", {}, async (tx) => {
      const [row] = await tx.execute<{ ro: string }>(sql`select current_setting('transaction_read_only') as ro`);
      return row.ro;
    });
    expect(across).toBe("on");
    const inside = await withPlatformRead(superAdmin, "platform.inspect", { universityId: uniA.id }, async (tx) => {
      const [row] = await tx.execute<{ ro: string }>(sql`select current_setting('transaction_read_only') as ro`);
      return row.ro;
    });
    expect(inside).toBe("on");
  });

  it("throws on an insert inside it, across institutes and inside one, and keeps nothing", async () => {
    const marker = `platform-read-test-${uniqueCode()}`;
    await refusedAsReadOnly(
      withPlatformRead(superAdmin, "platform.activity", {}, (tx) => tx.insert(auditLog).values({ universityId: uniB.id, action: marker, entity: "test", entityId: null, data: {} })),
    );
    await refusedAsReadOnly(
      withPlatformRead(superAdmin, "platform.inspect", { universityId: uniA.id }, (tx) => tx.insert(departments).values({ universityId: uniA.id, code: uniqueCode(), name: marker })),
    );
    const [logged] = await systemDb().select({ n: count() }).from(auditLog).where(eq(auditLog.action, marker));
    expect(logged.n).toBe(0);
    const [made] = await systemDb().select({ n: count() }).from(departments).where(eq(departments.name, marker));
    expect(made.n).toBe(0);
  });

  it("throws on an update or a delete too, even through the system connection that sees everything", async () => {
    await refusedAsReadOnly(withPlatformRead(superAdmin, "platform.monitor", {}, (tx) => tx.update(universities).set({ name: "Renamed by a reader" }).where(eq(universities.id, uniB.id))));
    await refusedAsReadOnly(withPlatformRead(superAdmin, "platform.monitor", {}, (tx) => tx.delete(departments).where(eq(departments.id, deptB.id))));
    await refusedAsReadOnly(withPlatformRead(superAdmin, "platform.inspect", { universityId: uniA.id }, (tx) => tx.delete(departments).where(eq(departments.id, deptA.id))));
    const [b] = await systemDb().select().from(universities).where(eq(universities.id, uniB.id));
    expect(b.name).toBe("Reader Institute B");
    expect(await systemDb().select().from(departments).where(eq(departments.id, deptB.id))).toHaveLength(1);
    expect(await systemDb().select().from(departments).where(eq(departments.id, deptA.id))).toHaveLength(1);
  });
});

describe("with an institute, row-level security applies", () => {
  it("sees that institute's rows and none of another's, even when asked for them by id", async () => {
    const seen = await withPlatformRead(superAdmin, "platform.inspect", { universityId: uniA.id }, async (tx) => ({
      unis: await tx.select({ id: universities.id }).from(universities),
      depts: await tx.select({ id: departments.id, universityId: departments.universityId }).from(departments),
      asked: await tx.select({ id: departments.id }).from(departments).where(eq(departments.universityId, uniB.id)),
      other: await tx.select({ id: universities.id }).from(universities).where(eq(universities.id, uniB.id)),
    }));
    expect(seen.unis.map((u) => u.id)).toEqual([uniA.id]);
    expect(seen.depts.map((d) => d.id)).toContain(deptA.id);
    expect(seen.depts.every((d) => d.universityId === uniA.id)).toBe(true);
    expect(seen.asked).toEqual([]);
    expect(seen.other).toEqual([]);
  });

  it("without one, reads across every institute", async () => {
    const rows = await withPlatformRead(superAdmin, "platform.inspect", {}, (tx) =>
      tx.select({ id: departments.id }).from(departments).where(inArray(departments.id, [deptA.id, deptB.id])),
    );
    expect(rows.map((d) => d.id).sort()).toEqual([deptA.id, deptB.id].sort());
  });

  it("refuses an institute id that isn't one, before reading", async () => {
    let ran = false;
    await expect(
      withPlatformRead(superAdmin, "platform.inspect", { universityId: "not-a-uuid" }, async () => {
        ran = true;
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(ran).toBe(false);
  });
});

describe("who may read", () => {
  /** Runs a read and says whether it ran, without the function ever running when refused. */
  async function tryRead(actor: Actor, action: Parameters<typeof withPlatformRead>[1], universityId?: string) {
    let ran = false;
    try {
      await withPlatformRead(actor, action, { universityId }, async (tx) => {
        ran = true;
        return tx.select({ id: universities.id }).from(universities).limit(1);
      });
      return ran ? "read" : "not run";
    } catch (e) {
      expect(ran).toBe(false);
      expect(e).toBeInstanceOf(ForbiddenError);
      return "refused";
    }
  }

  it("needs the platform action it names", async () => {
    expect(await tryRead(superAdmin, "platform.activity")).toBe("read");
    expect(await tryRead(support, "platform.activity")).toBe("read");
    expect(await tryRead(accountManager, "platform.activity")).toBe("refused");
    expect(await tryRead(accountManager, "platform.inspect", uniA.id)).toBe("read");
    expect(await tryRead(support, "platform.monitor")).toBe("refused");
  });

  it("refuses someone with no Zinny team role, even the institute's own admin inside it", async () => {
    expect(await tryRead(instituteAdmin, "platform.inspect", uniA.id)).toBe("refused");
    expect(await tryRead(instituteAdmin, "platform.inspect")).toBe("refused");
  });

  it("refuses a Super Admin signed in as someone, whatever that person holds", async () => {
    const signedInAs: Actor = { ...superAdmin, impersonatedBy: { userId: support.userId, name: support.name } };
    expect(await tryRead(signedInAs, "platform.inspect")).toBe("refused");
    expect(await tryRead(signedInAs, "platform.inspect", uniA.id)).toBe("refused");
  });

  it("refuses a session limited to one institute, by a mobile code or a website's link", async () => {
    for (const limitedSession of ["phone", "website"] as const) {
      expect(await tryRead({ ...superAdmin, limitedSession }, "platform.inspect"), limitedSession).toBe("refused");
      expect(await tryRead({ ...superAdmin, limitedSession }, "platform.inspect", uniA.id), limitedSession).toBe("refused");
    }
  });

  it("refuses someone viewing as a learner", async () => {
    const viewing: Actor = { ...superAdmin, viewedBy: { userId: superAdmin.userId, name: superAdmin.name } };
    expect(await tryRead(viewing, "platform.inspect")).toBe("refused");
    expect(await tryRead(viewing, "platform.inspect", uniA.id)).toBe("refused");
  });

  it("refuses an API key, live or test", async () => {
    expect(await tryRead({ ...superAdmin, apiKey: { id: "key-1", name: "Website" } }, "platform.inspect")).toBe("refused");
    expect(await tryRead({ ...superAdmin, apiKey: { id: "key-2", name: "Website test" }, dryRun: true }, "platform.inspect", uniA.id)).toBe("refused");
    expect(await tryRead({ ...superAdmin, dryRun: true }, "platform.inspect")).toBe("refused");
  });

  it("refuses a team role that has ended", async () => {
    const ended: Actor = { ...superAdmin, assignments: superAdmin.assignments.map((a) => ({ ...a, endsAt: new Date(Date.now() - 60_000) })) };
    expect(await tryRead(ended, "platform.inspect")).toBe("refused");
  });
});
