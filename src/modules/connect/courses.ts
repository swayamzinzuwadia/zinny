/**
 * Courses on the institute's website (conn_courses). A course appears here by itself the
 * first time an order names it (orders.ts). Staff then make one choice per course:
 *
 *  - "Put in <batch>": a student who pays for it is placed in that batch by rule.
 *  - "Ask me each time": every student who pays for it waits in Arrivals.
 *
 * A course nobody has chosen for yet behaves like "Ask me each time", and is shown in gold
 * until someone chooses. Choosing changes what happens to orders from now on; students
 * already waiting stay in Arrivals, where the chosen batch is now their suggestion.
 */
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { batches, courses } from "@/db/schema";
import { assertCan, audit, describeSlots, scheduledBatches, todayFor, withTenant, type Actor } from "@/server/core";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { connCourses } from "./schema";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uni(actor: Actor) {
  if (!actor.universityId) throw new ForbiddenError("No institute selected.");
  return actor.universityId;
}

export type SiteCourse = {
  id: string;
  externalId: string;
  name: string;
  orderCount: number;
  firstOrderAt: Date | null;
  lastOrderAt: Date | null;
  /** "new": nobody has chosen yet. "ask": ask me each time. "batch": put in `batch`. */
  choice: "new" | "ask" | "batch";
  batch: { id: string; name: string; course: string } | null;
};

/** A batch a website course can be matched to. */
export type BatchChoice = { id: string; label: string; timings: string };

const choiceOf = (c: { batchId: string | null; decidedAt: Date | null }): SiteCourse["choice"] => (c.batchId ? "batch" : c.decidedAt ? "ask" : "new");

/** Every course the website has sold, the ones still to choose for first. Needs `connection.manage`. */
export async function listSiteCourses(actor: Actor): Promise<SiteCourse[]> {
  assertCan(actor, "connection.manage", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const rows = await tx
      .select({ c: connCourses, batchName: batches.name, courseTitle: courses.title })
      .from(connCourses)
      .leftJoin(batches, eq(batches.id, connCourses.batchId))
      .leftJoin(courses, eq(courses.id, batches.courseId))
      .where(eq(connCourses.universityId, uni(actor)))
      .orderBy(sql`(${connCourses.batchId} is null and ${connCourses.decidedAt} is null) desc`, desc(connCourses.orderCount), asc(connCourses.name));
    return rows.map(({ c, batchName, courseTitle }) => ({
      id: c.id,
      externalId: c.externalId,
      name: c.name,
      orderCount: c.orderCount,
      firstOrderAt: c.firstOrderAt,
      lastOrderAt: c.lastOrderAt,
      choice: choiceOf(c),
      batch: c.batchId && batchName ? { id: c.batchId, name: batchName, course: courseTitle ?? "" } : null,
    }));
  });
}

/** The batches a website course can be matched to: live classes, still running, not archived. Needs `connection.manage`. */
export async function batchChoices(actor: Actor): Promise<BatchChoice[]> {
  assertCan(actor, "connection.manage", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const today = await todayFor(tx);
    const rows = await tx
      .select({ id: batches.id, name: batches.name, course: courses.title })
      .from(batches)
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .where(and(eq(batches.universityId, uni(actor)), eq(batches.recorded, false), sql`${batches.status} in ('open', 'closed')`, sql`${batches.endDate} >= ${today}`, sql`${courses.status} <> 'archived'`))
      .orderBy(asc(courses.title), asc(batches.startDate), asc(batches.name));
    const sched = new Map((await scheduledBatches(tx, rows.map((r) => r.id))).map((s) => [s.batchId, s]));
    return rows.map((r) => ({ id: r.id, label: `${r.course}, ${r.name}`, timings: describeSlots(sched.get(r.id)?.slots ?? []) }));
  });
}

/**
 * Sets the choice for one website course: a batch id, or "ask" for "Ask me each time".
 * Needs `connection.manage`. Refused for a key: the choice is a person's to make.
 */
export async function chooseForCourse(actor: Actor, connCourseId: string, choice: { batchId: string } | "ask"): Promise<SiteCourse["choice"]> {
  assertCan(actor, "connection.manage", { universityId: uni(actor) });
  if (actor.apiKey) throw new ForbiddenError("A website course is matched by a person, under Settings, Website connection.");
  if (!UUID.test(connCourseId)) throw new NotFoundError("Website course");
  return withTenant(actor, async (tx) => {
    const [row] = await tx.select().from(connCourses).where(and(eq(connCourses.universityId, uni(actor)), eq(connCourses.id, connCourseId))).for("update");
    if (!row) throw new NotFoundError("Website course");
    let batchId: string | null = null;
    if (choice !== "ask") {
      if (!UUID.test(choice.batchId)) throw new NotFoundError("Batch");
      const [b] = await tx.select().from(batches).where(and(eq(batches.universityId, uni(actor)), eq(batches.id, choice.batchId)));
      if (!b) throw new NotFoundError("Batch");
      if (b.recorded) throw new ValidationError("Recorded lessons have no classes to place a student in. Pick a batch with live classes.");
      if (b.status === "archived" || b.endDate < (await todayFor(tx))) throw new ValidationError(`${b.name} has ended. Pick a batch that is still running.`);
      batchId = b.id;
    }
    await tx.update(connCourses).set({ batchId, decidedAt: new Date() }).where(eq(connCourses.id, row.id));
    await audit(tx, actor, "connect.course_choice", "conn_course", row.id, { externalId: row.externalId, from: row.batchId ?? choiceOf(row), to: batchId ?? "ask" });
    return batchId ? "batch" : "ask";
  });
}
