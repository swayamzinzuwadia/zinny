/**
 * Arrivals: everyone who paid on the institute's website and has no seat yet.
 *
 * Two kinds of order wait here, and the page shows them the same way:
 *  - a Zinny order with no seat (`orders`: channel website, paid, no enrolment), and
 *  - an order still held by the connection because its website course has no Zinny course
 *    yet (`conn_orders` with no `order_id`).
 *
 * For each, the suggested batch and the one reason a person is needed are worked out when the
 * page is read, from how things stand now, so a card never shows a stale reason:
 *  - the batch the website course is matched to, or the batch staff last placed one of its
 *    students in;
 *  - when that batch is full, closed or clashes with a batch the student is in, another open
 *    batch of the same course that fits is suggested instead, and the card says why.
 *
 * Placing is done by core (`placeExternalOrderTx`), where the seat rules are firm: nobody is
 * ever placed in a full batch or one that clashes. A held order becomes a Zinny order in the
 * same transaction that gives it its seat.
 *
 * Who sees what follows `user.admit`: admins see every arrival; a HOD sees those whose
 * course or suggested batch is in their department, and can place only into their own batches.
 */
import { and, asc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { batches, courses, enrolments, orders, students } from "@/db/schema";
import {
  assertCan,
  audit,
  can,
  describeSlots,
  findClashes,
  getStudent,
  placeExternalOrderTx,
  reach,
  recordExternalOrderTx,
  scheduledBatches,
  seatsTaken,
  todayFor,
  weeklyClashes,
  withTenant,
  type Actor,
} from "@/server/core";
import { ConflictError, ForbiddenError, NotFoundError, isUniqueViolation } from "@/server/errors";
import { clashSentence } from "@/server/lib/clashes";
import { rupees } from "./events";
import { feeMatches } from "./orders";
import { connCourses, connOrders } from "./schema";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uni(actor: Actor) {
  if (!actor.universityId) throw new ForbiddenError("No institute selected.");
  return actor.universityId;
}

export type SuggestedBatch = {
  id: string;
  name: string;
  course: string;
  timings: string;
  seatLimit: number;
  taken: number;
};

export type ArrivalReason = "not_matched" | "amount_differs" | "batch_full" | "clash" | "batch_closed" | "already_enrolled";

export type Arrival = {
  /** "o:<order id>" for a Zinny order, "h:<held order id>" for one the connection still holds. */
  key: string;
  student: { id: string; name: string; studentNo: string };
  /** What they paid, in paise. Null for a viewer who may not see money. */
  paidPaise: number | null;
  /** The course as the website named it (or the Zinny course, for an order loaded by CSV). */
  bought: string;
  paidAt: Date;
  /** Why a person is needed. Null when the suggestion can simply be taken. */
  reason: { kind: ArrivalReason; text: string } | null;
  suggestion: SuggestedBatch | null;
  /** The Zinny course of a recorded order; null for one the connection still holds, which may go in any batch. */
  courseId: string | null;
  /** Every running batch this order may go in that the viewer may place into, with why not where it can't. */
  choices: BatchOption[];
};

/** One batch in "Choose another batch". `blocked` says why this student can't take it: "Full", or the batch it clashes with. */
export type BatchOption = { id: string; label: string; timings: string; seatsLeft: number; blocked: string | null };

type Waiting = {
  key: string;
  student: typeof students.$inferSelect;
  totalPaise: number;
  basePaise: number;
  paidAt: Date;
  /** The Zinny course of a recorded order; null for a held one. */
  courseId: string | null;
  site: typeof connCourses.$inferSelect | null;
  courseTitle: string | null;
};

/** Everything waiting, oldest first, before reach is applied. */
async function waitingTx(tx: Tx, universityId: string): Promise<Waiting[]> {
  const recorded = await tx
    .select({ order: orders, student: students, held: connOrders, site: connCourses, courseTitle: courses.title })
    .from(orders)
    .innerJoin(students, and(eq(students.universityId, orders.universityId), eq(students.userId, orders.userId)))
    .innerJoin(courses, eq(courses.id, orders.courseId))
    .leftJoin(connOrders, eq(connOrders.orderId, orders.id))
    .leftJoin(connCourses, eq(connCourses.id, connOrders.connCourseId))
    .where(and(eq(orders.universityId, universityId), eq(orders.channel, "website"), eq(orders.status, "paid"), isNull(orders.enrolmentId)));
  const held = await tx
    .select({ held: connOrders, student: students, site: connCourses })
    .from(connOrders)
    .innerJoin(students, eq(students.id, connOrders.studentId))
    .innerJoin(connCourses, eq(connCourses.id, connOrders.connCourseId))
    .where(and(eq(connOrders.universityId, universityId), isNull(connOrders.orderId)));
  const all: Waiting[] = [
    ...recorded.map((r) => ({
      key: `o:${r.order.id}`,
      student: r.student,
      totalPaise: r.order.totalPaise,
      basePaise: r.order.basePaise,
      paidAt: r.order.paidAt ?? r.order.createdAt,
      courseId: r.order.courseId,
      site: r.site,
      courseTitle: r.courseTitle,
    })),
    ...held.map((h) => ({ key: `h:${h.held.id}`, student: h.student, totalPaise: h.held.totalPaise, basePaise: h.held.basePaise, paidAt: h.held.paidAt, courseId: null, site: h.site, courseTitle: null })),
  ];
  return all.sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
}

type Sched = Awaited<ReturnType<typeof scheduledBatches>>[number];
type BatchInfo = { batch: typeof batches.$inferSelect; course: typeof courses.$inferSelect; sched: Sched | null; timings: string; taken: number };

/** Loads batches once per page, with their course, timings and seats taken. */
function batchLoader(tx: Tx, universityId: string) {
  const seen = new Map<string, BatchInfo | null>();
  const lists = new Map<string, BatchInfo[]>();
  const load = async (ids: string[]) => {
    const want = [...new Set(ids)].filter((id) => !seen.has(id));
    if (want.length === 0) return;
    const rows = await tx
      .select({ batch: batches, course: courses })
      .from(batches)
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .where(and(eq(batches.universityId, universityId), inArray(batches.id, want)));
    const sched = new Map((await scheduledBatches(tx, rows.map((r) => r.batch.id))).map((s) => [s.batchId, s]));
    for (const id of want) seen.set(id, null);
    for (const r of rows) {
      const mine = sched.get(r.batch.id) ?? null;
      seen.set(r.batch.id, { ...r, sched: mine, timings: describeSlots(mine?.slots ?? []), taken: await seatsTaken(tx, r.batch.id) });
    }
  };
  return {
    async one(id: string | null | undefined) {
      if (!id) return null;
      await load([id]);
      return seen.get(id) ?? null;
    },
    async many(ids: string[]) {
      await load(ids);
      return ids.map((id) => seen.get(id)).filter((b): b is BatchInfo => !!b);
    },
    /** Batches with live classes that are still running (open or closed to new sign-ups), of one course or of all. */
    async running(courseId: string | null, today: string) {
      const key = courseId ?? "*";
      if (!lists.has(key)) {
        const ids = (
          await tx
            .select({ id: batches.id })
            .from(batches)
            .innerJoin(courses, eq(courses.id, batches.courseId))
            .where(
              and(
                eq(batches.universityId, universityId),
                eq(batches.recorded, false),
                sql`${batches.status} in ('open', 'closed')`,
                sql`${batches.endDate} >= ${today}`,
                courseId ? eq(batches.courseId, courseId) : sql`${courses.status} <> 'archived'`,
              ),
            )
            .orderBy(asc(courses.title), asc(batches.startDate), asc(batches.name))
        ).map((b) => b.id);
        await load(ids);
        lists.set(key, ids.map((id) => seen.get(id)).filter((b): b is BatchInfo => !!b));
      }
      return lists.get(key)!;
    },
  };
}

/** The batches on the student's timetable now, with their timings: what a new seat must not clash with. */
async function timetableOf(tx: Tx, userId: string, loader: ReturnType<typeof batchLoader>) {
  const rows = await tx
    .select({ batchId: enrolments.batchId })
    .from(enrolments)
    .where(and(eq(enrolments.userId, userId), or(eq(enrolments.status, "active"), and(eq(enrolments.status, "held"), gt(enrolments.holdExpiresAt, sql`now()`)))))
    // Oldest seat first, so "Clashes with A and B" reads the same on every load.
    .orderBy(asc(enrolments.createdAt), asc(enrolments.id));
  return loader.many(rows.map((r) => r.batchId));
}

const toSuggestion = (b: BatchInfo): SuggestedBatch => ({ id: b.batch.id, name: b.batch.name, course: b.course.title, timings: b.timings, seatLimit: b.batch.seatLimit, taken: b.taken });

type Fit = { ok: true } | { ok: false; kind: "batch_full" | "clash" | "batch_closed"; text: string; short: string };

/**
 * Whether this batch can take this student today, and if not, why. Reads only and takes no
 * lock: it is for showing. Placing checks again, firmly, in core.
 */
function fits(b: BatchInfo, timetable: BatchInfo[], today: string): Fit {
  if (b.batch.status === "archived" || b.batch.endDate < today) return { ok: false, kind: "batch_closed", text: `${b.batch.name} has ended.`, short: "Ended" };
  if (b.taken >= b.batch.seatLimit) return { ok: false, kind: "batch_full", text: `${b.batch.name} is full.`, short: "Full" };
  // A seat in the same course gives way to the new one, so it never counts as a clash.
  const others = timetable.filter((t) => t.course.id !== b.course.id && t.sched).map((t) => t.sched!);
  const clashes = b.sched ? weeklyClashes(findClashes(b.sched, others, { from: today })) : [];
  if (clashes.length > 0) {
    const names = [...new Set(clashes.map((c) => `${c.courseTitle}, ${c.batchName}`))];
    return { ok: false, kind: "clash", text: clashSentence(clashes, b.batch.name), short: `Clashes with ${names.join(" and ")}` };
  }
  return { ok: true };
}

/** "9 seats free" */
const free = (b: BatchInfo) => {
  const n = b.batch.seatLimit - b.taken;
  return `${n} ${n === 1 ? "seat" : "seats"} free`;
};

async function describe(tx: Tx, actor: Actor, w: Waiting, loader: ReturnType<typeof batchLoader>, today: string, seesMoney: boolean): Promise<{ arrival: Omit<Arrival, "paidPaise">; departmentIds: string[] }> {
  const r = reach(actor, "user.admit", uni(actor));
  const timetable = await timetableOf(tx, w.student.userId, loader);
  const departmentIds = new Set<string>();
  if (w.courseId) {
    const [c] = await tx.select({ departmentId: courses.departmentId }).from(courses).where(eq(courses.id, w.courseId));
    if (c) departmentIds.add(c.departmentId);
  }
  // A recorded order stays in its own Zinny course; a held one may go in any running batch.
  const running = await loader.running(w.courseId, today);
  const choices: BatchOption[] = running
    .filter((b) => r.all || r.departmentIds.has(b.batch.departmentId))
    .map((b) => {
      const fit = fits(b, timetable, today);
      return { id: b.batch.id, label: `${b.course.title}, ${b.batch.name}`, timings: b.timings, seatsLeft: Math.max(0, b.batch.seatLimit - b.taken), blocked: fit.ok ? null : fit.short };
    });
  const base = {
    key: w.key,
    student: { id: w.student.id, name: w.student.displayName, studentNo: w.student.studentNo },
    bought: w.site?.name ?? w.courseTitle ?? "A course",
    paidAt: w.paidAt,
    courseId: w.courseId,
    choices,
  };
  const done = (reason: Arrival["reason"], suggestion: BatchInfo | null, placeable = true) => {
    if (suggestion) departmentIds.add(suggestion.batch.departmentId);
    return { arrival: { ...base, choices: placeable ? choices : [], reason, suggestion: suggestion ? toSuggestion(suggestion) : null }, departmentIds: [...departmentIds] };
  };

  // They already study the course: no batch will take them, and a person has to sort it out.
  if (w.courseId) {
    const [seat] = await tx
      .select({ name: batches.name })
      .from(enrolments)
      .innerJoin(batches, eq(batches.id, enrolments.batchId))
      .where(and(eq(enrolments.userId, w.student.userId), eq(enrolments.courseId, w.courseId), inArray(enrolments.status, ["active", "completed"])));
    if (seat) return done({ kind: "already_enrolled", text: `${w.student.displayName} already studies ${w.courseTitle} in ${seat.name}. Refund this order on your website.` }, null, false);
  }

  // Where to start: the matched batch, else the one staff used last for this website course.
  let first = await loader.one(w.site?.batchId ?? w.site?.lastBatchId);
  if (first && w.courseId && first.course.id !== w.courseId) first = null;
  // The other batches of the same course a student could simply join: open ones.
  const inCourse = w.courseId ?? first?.course.id;
  const siblings = inCourse ? (await loader.running(inCourse, today)).filter((b) => b.batch.status === "open") : [];
  if (!first && w.courseId && siblings.length === 1) first = siblings[0];

  if (!first) {
    const unmatched = !w.site || (!w.site.batchId && !w.site.decidedAt);
    const text = !w.site ? "No batch was chosen for this order." : unmatched ? `${w.site.name} isn't matched to a batch yet.` : null;
    return done(text ? { kind: "not_matched", text } : null, null);
  }

  const fit = fits(first, timetable, today);
  if (!fit.ok) {
    // Another batch of the same course that does fit, if there is one.
    const other = siblings.find((b) => b.batch.id !== first!.batch.id && fits(b, timetable, today).ok);
    if (other) return done({ kind: fit.kind, text: `${fit.text} ${other.batch.name} has ${free(other)}.` }, other);
    return done({ kind: fit.kind, text: `${fit.text} ${fit.kind === "batch_full" ? "Add seats to it, or add another batch." : `No other batch of ${first.course.title} fits them yet.`}` }, null);
  }
  if (!feeMatches(first.course.pricePaise, w.basePaise, w.totalPaise)) {
    // Someone who may not see money is told there is a difference, not what it is.
    return done({ kind: "amount_differs", text: seesMoney ? `Paid ${rupees(w.totalPaise)}. The fee is ${rupees(first.course.pricePaise)}.` : "Paid an amount that isn't the fee. Ask whoever looks after fees before placing." }, first);
  }
  return done(null, first);
}

function visibleTo(actor: Actor, departmentIds: string[]) {
  const r = reach(actor, "user.admit", uni(actor));
  return r.all || departmentIds.some((d) => r.departmentIds.has(d));
}

function assertPlaces(actor: Actor) {
  const r = reach(actor, "user.admit", uni(actor));
  if (!r.all && r.departmentIds.size === 0) throw new ForbiddenError("Only an admin or a head of department places students.");
}

/** Everyone waiting for a seat that this viewer may place, oldest first. Needs `user.admit` somewhere in the institute. */
export async function listArrivals(actor: Actor): Promise<Arrival[]> {
  assertPlaces(actor);
  const seesMoney = can(actor, "finance.view", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const today = await todayFor(tx);
    const loader = batchLoader(tx, uni(actor));
    const out: Arrival[] = [];
    for (const w of await waitingTx(tx, uni(actor))) {
      const { arrival, departmentIds } = await describe(tx, actor, w, loader, today, seesMoney);
      if (visibleTo(actor, departmentIds)) out.push({ ...arrival, paidPaise: seesMoney ? w.totalPaise : null });
    }
    return out;
  });
}

/**
 * How many are waiting, for the menu and the dashboard. For an admin it is two counts; a
 * HOD's is worked out the long way, because which arrivals are theirs depends on the suggestion.
 */
export async function countArrivals(actor: Actor): Promise<number> {
  const r = reach(actor, "user.admit", uni(actor));
  if (!r.all) return r.departmentIds.size === 0 ? 0 : (await listArrivals(actor)).length;
  return withTenant(actor, async (tx) => {
    const [a] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(and(eq(orders.universityId, uni(actor)), eq(orders.channel, "website"), eq(orders.status, "paid"), isNull(orders.enrolmentId)));
    const [b] = await tx.select({ n: sql<number>`count(*)::int` }).from(connOrders).where(and(eq(connOrders.universityId, uni(actor)), isNull(connOrders.orderId)));
    return (a?.n ?? 0) + (b?.n ?? 0);
  });
}

/**
 * The record ids of every student who paid on the website and has no seat yet, for the
 * students list's "Waiting for a seat". Only ids: the list itself decides who the viewer may
 * see. Needs `user.view` somewhere in the institute.
 */
export async function waitingStudentIds(actor: Actor): Promise<string[]> {
  const r = reach(actor, "user.view", uni(actor));
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0) return [];
  return withTenant(actor, async (tx) => [...new Set((await waitingTx(tx, uni(actor))).map((w) => w.student.id))]);
}

export type StudentWait = {
  /** The course as the website named it (or the Zinny course it was recorded against). */
  courseName: string;
  paidAt: Date;
  /** Null for a viewer who may not see money. */
  totalPaise: number | null;
  /** True once the payment is an order in Sales; false while it is held because its course matches nothing yet. */
  recorded: boolean;
  /** The held payment's own id (its audit entries are about it); null once it is an order. */
  heldId: string | null;
};

/**
 * What one student paid for on the website and has no seat for yet, oldest first, for the
 * student page. For staff whose `user.view` reaches this student (core's `getStudent` says
 * who); the amount is filled in only for `finance.view`. A HOD is told only of courses in
 * their own department, and nothing of a payment that matches no course yet.
 */
export async function studentWaiting(actor: Actor, studentId: string): Promise<StudentWait[]> {
  const r = reach(actor, "user.view", uni(actor));
  if (!UUID.test(studentId) || (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0)) return [];
  // Only for a viewer who may see this very student: core decides that, the same way the page does.
  const visible = await getStudent(actor, studentId).then(
    (s) => s.userId !== actor.userId,
    () => false,
  );
  if (!visible) return [];
  const money = can(actor, "finance.view", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    let waits = (await waitingTx(tx, uni(actor))).filter((w) => w.student.id === studentId);
    if (!r.all) {
      // A scoped viewer is told of payments for their own department's courses, and of none that match no course yet.
      const courseIds = waits.flatMap((w) => (w.courseId ? [w.courseId] : []));
      const own = new Set(
        (courseIds.length ? await tx.select({ id: courses.id, departmentId: courses.departmentId }).from(courses).where(inArray(courses.id, courseIds)) : []).filter((c) => r.departmentIds.has(c.departmentId)).map((c) => c.id),
      );
      waits = waits.filter((w) => w.courseId && own.has(w.courseId));
    }
    return waits.map((w) => ({ courseName: w.site?.name ?? w.courseTitle ?? "A course", paidAt: w.paidAt, totalPaise: money ? w.totalPaise : null, recorded: w.key.startsWith("o:"), heldId: w.key.startsWith("h:") ? w.key.slice(2) : null }));
  });
}

export type Placed = { student: string; batch: string; course: string };

/**
 * Gives one arrival its seat in the chosen batch. Needs `user.admit` for that batch. The seat
 * rules are firm: a full batch, or one that clashes with a batch the student is in, is
 * refused with the reason and nothing changes.
 */
export async function placeArrival(actor: Actor, key: string, batchId: string): Promise<Placed> {
  const [kind, id] = [key.slice(0, 2), key.slice(2)];
  // Permission first: someone who places nobody learns nothing about which batches or arrivals exist.
  assertPlaces(actor);
  if ((kind !== "o:" && kind !== "h:") || !UUID.test(id)) throw new NotFoundError("Arrival");
  if (!UUID.test(batchId)) throw new NotFoundError("Batch");
  return withTenant(actor, async (tx) => {
    const [target] = await tx
      .select({ batch: batches, course: courses })
      .from(batches)
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .where(and(eq(batches.universityId, uni(actor)), eq(batches.id, batchId)));
    if (!target) throw new NotFoundError("Batch");
    assertCan(actor, "user.admit", { universityId: uni(actor), departmentIds: [target.batch.departmentId], batchIds: [target.batch.id] });

    let orderId: string;
    let held: typeof connOrders.$inferSelect | undefined;
    if (kind === "h:") {
      [held] = await tx.select().from(connOrders).where(and(eq(connOrders.universityId, uni(actor)), eq(connOrders.id, id))).for("update");
      if (!held) throw new NotFoundError("Arrival");
      if (held.orderId) {
        orderId = held.orderId;
      } else {
        // The batch names the Zinny course, so the order can be recorded now; the seat follows below.
        const recorded = await recordExternalOrderTx(tx, actor, {
          studentId: held.studentId,
          courseId: target.course.id,
          batchId: null,
          basePaise: held.basePaise,
          gstPaise: held.gstPaise,
          totalPaise: held.totalPaise,
          externalRef: held.externalRef,
          paidAt: held.paidAt,
          paymentRef: held.paymentRef,
        });
        orderId = recorded.orderId;
        await tx.update(connOrders).set({ orderId }).where(eq(connOrders.id, held.id));
      }
    } else {
      orderId = id;
      [held] = await tx.select().from(connOrders).where(and(eq(connOrders.universityId, uni(actor)), eq(connOrders.orderId, id)));
    }
    const [order] = await tx
      .select({ courseId: orders.courseId, userId: orders.userId, channel: orders.channel, basePaise: orders.basePaise, totalPaise: orders.totalPaise })
      .from(orders)
      .where(and(eq(orders.universityId, uni(actor)), eq(orders.id, orderId)));
    if (!order || order.channel !== "website") throw new NotFoundError("Arrival");
    // A student who paid an amount that isn't the fee is placed only by someone who looks after fees.
    if (!feeMatches(target.course.pricePaise, order.basePaise, order.totalPaise) && !can(actor, "finance.manage", { universityId: uni(actor) })) {
      throw new ForbiddenError("This student paid an amount that isn't the fee. Someone who looks after fees places them.");
    }
    if (order.courseId !== target.course.id) {
      const [c] = await tx.select({ title: courses.title }).from(courses).where(eq(courses.id, order.courseId));
      throw new ConflictError(`This order is for ${c?.title ?? "another course"}. Choose one of its batches.`, "other_course");
    }
    await placeExternalOrderTx(tx, actor, { orderId, batchId });
    if (held) {
      // Next time, this is where a student of the same website course is suggested.
      await tx.update(connCourses).set({ lastBatchId: batchId }).where(eq(connCourses.id, held.connCourseId));
      await audit(tx, actor, "connect.place", "conn_order", held.id, { orderId, batchId });
    }
    const [student] = await tx.select({ name: students.displayName }).from(students).where(and(eq(students.universityId, uni(actor)), eq(students.userId, order.userId)));
    return { student: student?.name ?? "The student", batch: target.batch.name, course: target.course.title };
  }).catch((err) => {
    if (isUniqueViolation(err)) throw new ConflictError("That student already has a place in this course.", "already_enrolled");
    throw err;
  });
}

export type PlaceAllResult = { placed: Placed[]; left: { student: string; why: string }[] };

/**
 * "Place all where suggested": every arrival that has a suggested batch is placed in it, one
 * at a time, each in its own transaction. Seats run out as it goes, so a later student whose
 * suggestion has just filled is left in Arrivals with the reason. Nobody is ever placed in a
 * full or clashing batch.
 */
/** Whether "Place all where suggested" takes this arrival: it has a suggestion and paid the fee. */
export function placedByPlaceAll(a: Pick<Arrival, "suggestion" | "reason">): boolean {
  return !!a.suggestion && a.reason?.kind !== "amount_differs";
}

export async function placeAllSuggested(actor: Actor): Promise<PlaceAllResult> {
  const result: PlaceAllResult = { placed: [], left: [] };
  for (const a of await listArrivals(actor)) {
    if (!a.suggestion) continue;
    // A payment that isn't the fee is a person's decision, one student at a time.
    if (a.reason?.kind === "amount_differs") {
      result.left.push({ student: a.student.name, why: a.reason.text });
      continue;
    }
    try {
      result.placed.push(await placeArrival(actor, a.key, a.suggestion.id));
    } catch (e) {
      if (!(e instanceof ConflictError) && !(e instanceof ForbiddenError) && !(e instanceof NotFoundError)) throw e;
      result.left.push({ student: a.student.name, why: e.message });
    }
  }
  return result;
}
