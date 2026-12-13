/**
 * A batch listed on the marketplace can't be deleted (admin redesign, part 8): the listing,
 * its codes and buyers' carts would go with it. The `batchDeleteBlockers` slot.
 */
import { eq, sql } from "drizzle-orm";
import type { BatchDeleteBlocker } from "@/contracts/module";
import { mktListings } from "./schema";

export const batchDeleteBlockers: BatchDeleteBlocker[] = [
  {
    key: "listing",
    reason: async (tx, batch) => {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(mktListings).where(eq(mktListings.batchId, batch.id));
      return n > 0 ? "it is listed on the marketplace" : null;
    },
  },
];
