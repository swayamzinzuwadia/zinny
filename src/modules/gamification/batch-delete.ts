/**
 * A batch a challenge is set for can't be deleted (admin redesign, part 8): the challenge
 * would go with it. The `batchDeleteBlockers` slot.
 */
import { eq, sql } from "drizzle-orm";
import type { BatchDeleteBlocker } from "@/contracts/module";
import { gamChallenges } from "./schema";

export const batchDeleteBlockers: BatchDeleteBlocker[] = [
  {
    key: "challenges",
    reason: async (tx, batch) => {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(gamChallenges).where(eq(gamChallenges.batchId, batch.id));
      return n === 0 ? null : n === 1 ? "a challenge is set for it" : `${n} challenges are set for it`;
    },
  },
];
