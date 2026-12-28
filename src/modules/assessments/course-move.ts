/**
 * A course with a test can't change department (admin redesign, part 12d): a test copies its
 * course's department for its permission checks, so it would stay under the old one. The
 * `courseMoveBlockers` field.
 */
import { eq, sql } from "drizzle-orm";
import type { CourseMoveBlocker } from "@/contracts/module";
import { assessTests } from "./schema";

export const courseMoveBlockers: CourseMoveBlocker[] = [
  {
    key: "tests",
    reason: async (tx, course) => {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(assessTests).where(eq(assessTests.courseId, course.id));
      return n === 0 ? null : n === 1 ? "a test is kept under its department" : `${n} tests are kept under its department`;
    },
  },
];
