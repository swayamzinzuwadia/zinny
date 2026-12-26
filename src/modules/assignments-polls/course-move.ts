/**
 * A course with an assignment or a poll can't change department (admin redesign, part 12d):
 * both copy their course's department for their permission checks, so they would stay under the
 * old one. The `courseMoveBlockers` field.
 */
import { eq, sql } from "drizzle-orm";
import type { CourseMoveBlocker } from "@/contracts/module";
import { asgnAssignments, pollPolls } from "./schema";

export const courseMoveBlockers: CourseMoveBlocker[] = [
  {
    key: "assignments",
    reason: async (tx, course) => {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(asgnAssignments).where(eq(asgnAssignments.courseId, course.id));
      return n === 0 ? null : n === 1 ? "an assignment is kept under its department" : `${n} assignments are kept under its department`;
    },
  },
  {
    key: "polls",
    reason: async (tx, course) => {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(pollPolls).where(eq(pollPolls.courseId, course.id));
      return n === 0 ? null : n === 1 ? "a poll is kept under its department" : `${n} polls are kept under its department`;
    },
  },
];
