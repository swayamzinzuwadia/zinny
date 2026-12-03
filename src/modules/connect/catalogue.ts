/**
 * "List courses": what the institute's website may show for sale. Published courses with the
 * batches a student could join today (open, not ended, with live classes), their fee,
 * timings and seats left. Nothing about people is in here.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { batchSlots, batches, courses } from "@/db/schema";
import { assertCan, describeSlots, gstEnabledFor, seatsTaken, todayFor, withTenant, type Actor } from "@/server/core";
import { ForbiddenError } from "@/server/errors";

function uni(actor: Actor) {
  if (!actor.universityId) throw new ForbiddenError("No institute selected.");
  return actor.universityId;
}

export type WebsiteBatch = {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  /** "Mon to Fri, 9 am to 11 am" */
  timings: string;
  /** weekday is 1 (Monday) to 7 (Sunday); times are "HH:MM" in the institute's time zone. */
  slots: { weekday: number; start: string; end: string }[];
  seats: number;
  seatsLeft: number;
};

export type WebsiteCourse = {
  id: string;
  title: string;
  description: string;
  /** The fee before tax, integer paise. */
  feePaise: number;
  /** The tax the institute adds to the fee, as a percentage. 0 when it charges none. */
  taxPercent: number;
  batches: WebsiteBatch[];
};

/** Needs `connection.manage` (the website's key, or an Institute Admin). */
export async function listWebsiteCourses(actor: Actor): Promise<WebsiteCourse[]> {
  assertCan(actor, "connection.manage", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const today = await todayFor(tx);
    const gst = await gstEnabledFor(tx, uni(actor));
    const open = await tx
      .select({ batch: batches, course: courses })
      .from(batches)
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .where(and(eq(batches.universityId, uni(actor)), eq(courses.status, "published"), eq(batches.status, "open"), eq(batches.recorded, false), sql`${batches.endDate} >= ${today}`))
      .orderBy(asc(courses.title), asc(batches.startDate), asc(batches.name));
    if (open.length === 0) return [];
    const slots = await tx
      .select()
      .from(batchSlots)
      .where(inArray(batchSlots.batchId, open.map((o) => o.batch.id)))
      .orderBy(asc(batchSlots.weekday), asc(batchSlots.startTime));
    const out = new Map<string, WebsiteCourse>();
    for (const { batch, course } of open) {
      const mine = slots.filter((s) => s.batchId === batch.id).map((s) => ({ weekday: s.weekday, startTime: s.startTime, endTime: s.endTime }));
      const entry =
        out.get(course.id) ??
        ({ id: course.id, title: course.title, description: course.description, feePaise: course.pricePaise, taxPercent: gst ? course.gstRateBp / 100 : 0, batches: [] } satisfies WebsiteCourse);
      entry.batches.push({
        id: batch.id,
        name: batch.name,
        startsOn: batch.startDate,
        endsOn: batch.endDate,
        timings: describeSlots(mine),
        slots: mine.map((s) => ({ weekday: s.weekday, start: s.startTime.slice(0, 5), end: s.endTime.slice(0, 5) })),
        seats: batch.seatLimit,
        seatsLeft: Math.max(0, batch.seatLimit - (await seatsTaken(tx, batch.id))),
      });
      out.set(course.id, entry);
    }
    return [...out.values()];
  });
}
