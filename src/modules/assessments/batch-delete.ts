/**
 * A batch a test is set for (or attempted in) can't be deleted (admin redesign, part 8): the
 * test's link to it would go with it. The `batchDeleteBlockers` slot.
 */
import { eq, sql } from "drizzle-orm";
import type { BatchDeleteBlocker } from "@/contracts/module";
import { assessAttempts, assessTestBatches } from "./schema";

export const batchDeleteBlockers: BatchDeleteBlocker[] = [
  {
    key: "tests",
    reason: async (tx, batch) => {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(assessTestBatches).where(eq(assessTestBatches.batchId, batch.id));
      const [{ a }] = await tx.select({ a: sql<number>`count(*)::int` }).from(assessAttempts).where(eq(assessAttempts.batchId, batch.id));
      if (n + a === 0) return null;
      return n === 1 ? "a test is set for it" : n > 1 ? `${n} tests are set for it` : "tests were taken in it";
    },
  },
];
