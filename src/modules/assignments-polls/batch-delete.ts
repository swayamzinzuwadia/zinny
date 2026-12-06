/**
 * A batch an assignment or poll is set for can't be deleted (admin redesign, part 8): the
 * assignment's link, its work and the poll would go with it. The `batchDeleteBlockers` slot.
 */
import { eq, sql } from "drizzle-orm";
import type { BatchDeleteBlocker } from "@/contracts/module";
import { asgnAssignmentBatches, asgnSubmissions, pollPolls } from "./schema";

const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

export const batchDeleteBlockers: BatchDeleteBlocker[] = [
  {
    key: "assignments",
    reason: async (tx, batch) => {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(asgnAssignmentBatches).where(eq(asgnAssignmentBatches.batchId, batch.id));
      const [{ w }] = await tx.select({ w: sql<number>`count(*)::int` }).from(asgnSubmissions).where(eq(asgnSubmissions.batchId, batch.id));
      if (n > 0) return `${count(n, "an assignment is", "assignments are")} set for it`;
      return w > 0 ? "students' assignment work points to it" : null;
    },
  },
  {
    key: "polls",
    reason: async (tx, batch) => {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(pollPolls).where(eq(pollPolls.batchId, batch.id));
      return n > 0 ? `${count(n, "a poll is", "polls are")} set for it` : null;
    },
  },
];
