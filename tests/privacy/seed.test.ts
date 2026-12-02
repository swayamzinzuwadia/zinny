import { afterAll, describe, expect, it } from "vitest";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { users } from "@/db/schema";
import { setTestModules } from "@/server/registry";
import { seedDemo } from "@/db/seed";
import privacy from "@/modules/privacy";
import { dpdpRequests } from "@/modules/privacy/schema";

afterAll(async () => {
  setTestModules([]);
  await closeDb();
});

describe("privacy demo seed", () => {
  it("can run twice: requests that are already open are left alone, not filed again", async () => {
    setTestModules([privacy], { only: true });
    const quiet = console.log;
    console.log = () => {};
    try {
      await seedDemo();
      // A Zinny-level learner whose records survive a re-seed of the Demo University.
      await systemDb().insert(users).values({ email: "neha@zinny.demo", name: "Neha Kulkarni" }).onConflictDoNothing();
      await seedDemo();
      await seedDemo();
    } finally {
      console.log = quiet;
    }
    const [neha] = await systemDb().select({ id: users.id }).from(users).where(eq(users.email, "neha@zinny.demo"));
    const open = await systemDb()
      .select({ id: dpdpRequests.id })
      .from(dpdpRequests)
      .where(and(eq(dpdpRequests.userId, neha.id), isNull(dpdpRequests.universityId), inArray(dpdpRequests.status, ["open", "in_progress"])));
    expect(open).toHaveLength(1);
  });
});
