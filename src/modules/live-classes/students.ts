/**
 * A student's recent classes as dots, for the students list and the student page (v2 step 3).
 * Read through the same engine as every attendance figure, so a dot here always agrees with
 * the register and the percentages.
 */
import { and, eq, inArray } from "drizzle-orm";
import { batches, enrolments } from "@/db/schema";
import { reach, scheduledBatches, withTenant, type Actor } from "@/server/core";
import { clockFor, evaluateBatches } from "./engine";
import { uniOf } from "./scope";
import { addDays } from "./time";

export type ClassDot = { date: string; startTime: string; status: "present" | "late" | "absent"; batchName: string; courseTitle: string };

/** How far back the classes are read. */
const LOOK_BACK_DAYS = 120;

/**
 * The last `n` classes that count for each of these students, oldest first, across the
 * batches they are in now. Limited to the batches the viewer's `attendance.view` reaches:
 * a student in none of them simply has no dots.
 */
export async function recentClasses(actor: Actor, userIds: readonly string[], n = 8): Promise<Map<string, ClassDot[]>> {
  const out = new Map<string, ClassDot[]>();
  const r = reach(actor, "attendance.view", uniOf(actor));
  if (userIds.length === 0 || (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0)) return out;
  return withTenant(actor, async (tx) => {
    const seats = await tx
      .select({ userId: enrolments.userId, batchId: enrolments.batchId, departmentId: batches.departmentId })
      .from(enrolments)
      .innerJoin(batches, eq(batches.id, enrolments.batchId))
      .where(and(eq(enrolments.universityId, uniOf(actor)), eq(enrolments.status, "active"), eq(batches.recorded, false), inArray(enrolments.userId, [...userIds])));
    const mine = seats.filter((s) => r.all || r.departmentIds.has(s.departmentId) || r.batchIds.has(s.batchId));
    const batchIds = [...new Set(mine.map((s) => s.batchId))];
    if (batchIds.length === 0) return out;
    const clock = await clockFor(tx);
    const { sessions } = await evaluateBatches(tx, await scheduledBatches(tx, batchIds), addDays(clock.today, -LOOK_BACK_DAYS), clock.today, clock);
    const wanted = new Set(userIds);
    for (const s of [...sessions].sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))) {
      if (!s.counts) continue;
      for (const e of s.entries) {
        if (!e.status || !wanted.has(e.userId)) continue;
        out.set(e.userId, [...(out.get(e.userId) ?? []), { date: s.date, startTime: s.startTime, status: e.status, batchName: s.batchName, courseTitle: s.courseTitle }]);
      }
    }
    for (const [userId, dots] of out) out.set(userId, dots.slice(-n));
    return out;
  });
}
