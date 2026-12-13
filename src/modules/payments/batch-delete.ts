/**
 * A batch with its own fee plan can't be deleted (admin redesign, part 8): the plan would go
 * with it. The `batchDeleteBlockers` slot.
 */
import { eq, sql } from "drizzle-orm";
import type { BatchDeleteBlocker } from "@/contracts/module";
import { payFeePlans } from "./schema";

export const batchDeleteBlockers: BatchDeleteBlocker[] = [
  {
    key: "fee-plan",
    reason: async (tx, batch) => {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(payFeePlans).where(eq(payFeePlans.batchId, batch.id));
      return n > 0 ? "it has its own fee plan" : null;
    },
  },
];
