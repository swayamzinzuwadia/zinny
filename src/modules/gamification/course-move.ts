/**
 * A course with a challenge can't change department (admin redesign, part 12d): a challenge
 * copies its course's department for its permission checks, so it would stay under the old one.
 * The `courseMoveBlockers` field.
 */
import { eq, sql } from "drizzle-orm";
import type { CourseMoveBlocker } from "@/contracts/module";
import { gamChallenges } from "./schema";

export const courseMoveBlockers: CourseMoveBlocker[] = [
  {
    key: "challenges",
    reason: async (tx, course) => {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(gamChallenges).where(eq(gamChallenges.courseId, course.id));
      return n === 0 ? null : n === 1 ? "a challenge is kept under its department" : `${n} challenges are kept under its department`;
    },
  },
];
