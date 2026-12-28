/**
 * Enrolment (PRD pages 5 and 6):
 *  - The student sees every open batch and picks one. A full batch is shown but can't be picked.
 *  - The seat is held for 10 minutes while they pay, so two students can't get the last seat.
 *  - A student can't hold seats in two batches whose weekly classes overlap. Joining, asking
 *    to switch, being accepted, being added by staff and buying a seat are all refused with
 *    the clashing batch named. There is no way round it (docs/v2/first-release.md, 2a).
 *  - After enrolling they can ask to switch; the HOD approves only if the new batch has a free seat.
 *  - A batch can ask its faculty to accept each student first ("requested"). Accepting a free
 *    seat enrols the student; accepting a paid one keeps the seat ("approved") until they pay.
 *  - A student only sees the courses of the departments they belong to (students.ts).
 */
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import {
  batchSwitchRequests,
  batches,
  courses,
  departments,
  enrolments,
  orders,
  roleAssignments,
  universities,
  users,
} from "@/db/schema";
import { systemActorFor } from "../actor";
import { assertCan, reach, type Actor } from "../authz/engine";
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError, isUniqueViolation } from "../errors";
import { clashSentence } from "../lib/clashes";
import { earliestStart, formatDate, todayIn } from "../lib/dates";
import { emit } from "../events";
import { gateway } from "../payments/gateway";
import { audit, withTenant } from "../tenant";
import { loadBatch, lockStudentSeatsTx, scheduledBatches, seatsTaken } from "./batches";
import { issueInvoice, orderGst } from "./finance";
import { hodsOf, notify, settleNotifications } from "./notifications";
import { describeSlots, findClashes, weeklyClashes, type Clash } from "./schedule";
import { addStudentDepartmentsTx, learnerDepartmentScope } from "./students";

export const SEAT_HOLD_MINUTES = 10;

function uni(actor: Actor) {
  return actor.universityId!;
}

async function universityToday(tx: Tx, universityId: string) {
  const [u] = await tx.select({ tz: universities.timezone }).from(universities).where(eq(universities.id, universityId));
  return todayIn(u?.tz ?? "Asia/Kolkata");
}

/**
 * Marks holds that ran out as expired and frees their seats. A hold on a seat faculty had
 * accepted goes back to "approved" instead: the student keeps the place and can pay again.
 */
export async function expireStaleHolds(tx: Tx, filter: { batchId?: string; userId?: string } = {}) {
  const stale = and(
    eq(enrolments.status, "held"),
    lte(enrolments.holdExpiresAt, sql`now()`),
    filter.batchId ? eq(enrolments.batchId, filter.batchId) : undefined,
    filter.userId ? eq(enrolments.userId, filter.userId) : undefined,
  );
  const kept = await tx
    .update(enrolments)
    .set({ status: "approved", holdExpiresAt: null })
    .where(and(stale, sql`${enrolments.decidedAt} is not null`))
    .returning({ id: enrolments.id });
  const expired = [
    ...kept,
    ...(await tx.update(enrolments).set({ status: "expired" }).where(stale).returning({ id: enrolments.id })),
  ];
  if (expired.length) {
    await tx
      .update(orders)
      .set({ status: "expired" })
      .where(and(eq(orders.status, "pending"), inArray(orders.enrolmentId, expired.map((e) => e.id))));
  }
  return expired.length;
}

/** Today in the time zone of the institute the batch belongs to. */
async function todayOfBatch(tx: Tx, batchId: string) {
  const [u] = await tx
    .select({ tz: universities.timezone })
    .from(batches)
    .innerJoin(universities, eq(universities.id, batches.universityId))
    .where(eq(batches.id, batchId));
  return todayIn(u?.tz ?? "Asia/Kolkata");
}

/**
 * Batch ids that count for the clash rule: the ones on the student's timetable (active),
 * plus a seat held and not yet expired. A batch they only asked for, were accepted into but
 * haven't joined, or asked to switch to isn't on their timetable, so it never clashes.
 */
async function liveBatchIds(tx: Tx, userId: string, opts: { excludeCourseId?: string; excludeEnrolmentId?: string } = {}) {
  const rows = await tx
    .select({ batchId: enrolments.batchId, courseId: enrolments.courseId, id: enrolments.id })
    .from(enrolments)
    .where(
      and(
        eq(enrolments.userId, userId),
        or(eq(enrolments.status, "active"), and(eq(enrolments.status, "held"), gt(enrolments.holdExpiresAt, sql`now()`))),
      ),
    );
  return rows
    .filter((r) => r.courseId !== opts.excludeCourseId && r.id !== opts.excludeEnrolmentId)
    .map((r) => r.batchId);
}

/**
 * Every overlap of the batch with the student's other live batches, from today on. With
 * `lock` (any path that is about to give the seat) the student's seats are locked first.
 */
async function clashesFor(
  tx: Tx,
  userId: string,
  candidateBatchId: string,
  opts: { excludeCourseId?: string; excludeEnrolmentId?: string; lock?: boolean },
) {
  if (opts.lock) await lockStudentSeatsTx(tx, userId);
  const mine = await liveBatchIds(tx, userId, opts);
  const [candidate] = await scheduledBatches(tx, [candidateBatchId]);
  return findClashes(candidate, await scheduledBatches(tx, mine), { from: await todayOfBatch(tx, candidateBatchId) });
}

/**
 * The clashes that stop a student taking a seat: batches on their timetable whose weekly
 * classes overlap this batch's. A class moved or added on one date is never one of them;
 * that overlap only shows on the timetable. The student's other places in the same course
 * don't count, and neither does overlap that is already over.
 *
 * It locks the student's seats until the transaction ends (`lockStudentSeatsTx`), so call it
 * in the same transaction that then gives the seat.
 */
export async function firmClashesTx(tx: Tx, userId: string, batchId: string, courseId: string): Promise<Clash[]> {
  return weeklyClashes(await clashesFor(tx, userId, batchId, { excludeCourseId: courseId, lock: true }));
}

export { lockStudentSeatsTx, weeklyClashes };

/**
 * The refusal every way into a batch gives when its weekly classes overlap a batch the
 * student is already in. `sentence` names the clashing batch and when; `fix` says what to do.
 */
function clashRefusal(clashes: Clash[], subject: string, fix: string) {
  return new ConflictError(`${clashSentence(clashes, subject)} ${fix}`, "clash", { clashes });
}

/* ─────────────────────────── Learner: browse ─────────────────────────── */

export async function browseCatalog(actor: Actor) {
  assertCan(actor, "catalog.browse", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const today = await universityToday(tx, uni(actor));
    const scope = await learnerDepartmentScope(tx, actor);
    if (scope && scope.size === 0) return [];
    const rows = await tx
      .select({ course: courses, departmentName: departments.name })
      .from(courses)
      .innerJoin(departments, eq(departments.id, courses.departmentId))
      .where(and(eq(courses.status, "published"), scope ? inArray(courses.departmentId, [...scope]) : undefined))
      .orderBy(courses.title);
    const out = [];
    for (const { course, departmentName } of rows) {
      const open = await tx
        .select({ id: batches.id, seatLimit: batches.seatLimit })
        .from(batches)
        .where(and(eq(batches.courseId, course.id), eq(batches.status, "open"), sql`${batches.endDate} >= ${today}`));
      let seatsLeft = 0;
      for (const b of open) seatsLeft += Math.max(0, b.seatLimit - (await seatsTaken(tx, b.id)));
      out.push({ ...course, departmentName, openBatches: open.length, seatsLeft });
    }
    return out;
  });
}

export type BatchOption = {
  batchId: string;
  name: string;
  timings: string;
  startDate: string;
  endDate: string;
  seatsLeft: number;
  full: boolean;
  faculty: string[];
  /** Every overlap with the student's timetable, one-off classes included. */
  clashes: Clash[];
  /** The weekly overlaps: with any of these the batch can't be chosen. */
  blockedBy: Clash[];
  mine: boolean;
  /** Faculty accept each student before they get a seat. */
  approvalRequired: boolean;
  /** Earliest class time, for ordering. */
  earliest: string;
};

/** The student's open request (or last answer) for a course, for the course page. */
export type MyRequest = { enrolmentId: string; batchId: string; batchName: string; status: "requested" | "approved" | "declined"; note: string | null };

/** The batch picker: every open batch, seats left, and whether it clashes with the student's timetable (then it can't be chosen). */
export async function batchOptions(actor: Actor, courseId: string) {
  assertCan(actor, "catalog.browse", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const [course] = await tx.select().from(courses).where(and(eq(courses.id, courseId), eq(courses.status, "published")));
    if (!course) throw new NotFoundError("Course");
    const today = await universityToday(tx, uni(actor));
    const scope = await learnerDepartmentScope(tx, actor);
    if (scope && !scope.has(course.departmentId)) {
      // Already studying it (e.g. moved out of the department later): they can still switch batch.
      const [mine] = await tx
        .select({ id: enrolments.id })
        .from(enrolments)
        .where(and(eq(enrolments.userId, actor.userId), eq(enrolments.courseId, courseId), eq(enrolments.status, "active")));
      if (!mine) throw new NotFoundError("Course");
    }
    const approvalById = new Map(
      (await tx.select({ id: batches.id, approvalRequired: batches.approvalRequired }).from(batches).where(eq(batches.courseId, courseId))).map((b) => [
        b.id,
        b.approvalRequired,
      ]),
    );
    const ids = (
      await tx
        .select({ id: batches.id })
        .from(batches)
        .where(and(eq(batches.courseId, courseId), eq(batches.status, "open"), sql`${batches.endDate} >= ${today}`))
    ).map((b) => b.id);
    const sched = await scheduledBatches(tx, ids);
    const [myEnrolment] = await tx
      .select()
      .from(enrolments)
      .where(
        and(
          eq(enrolments.userId, actor.userId),
          eq(enrolments.courseId, courseId),
          or(eq(enrolments.status, "active"), and(eq(enrolments.status, "held"), gt(enrolments.holdExpiresAt, sql`now()`))),
        ),
      );
    const others = await scheduledBatches(tx, await liveBatchIds(tx, actor.userId, { excludeCourseId: courseId }));
    const options: BatchOption[] = [];
    for (const b of sched) {
      const left = Math.max(0, b.seatLimit - (await seatsTaken(tx, b.batchId)));
      const clashes = findClashes(b, others, { from: today });
      options.push({
        batchId: b.batchId,
        name: b.batchName,
        timings: describeSlots(b.slots),
        startDate: b.startDate,
        endDate: b.endDate,
        seatsLeft: left,
        full: left === 0,
        faculty: b.faculty ?? [],
        clashes,
        blockedBy: weeklyClashes(clashes),
        mine: myEnrolment?.batchId === b.batchId,
        approvalRequired: approvalById.get(b.batchId) ?? false,
        earliest: earliestStart(b.slots),
      });
    }
    options.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.earliest.localeCompare(b.earliest) || a.name.localeCompare(b.name));
    const [req] = await tx
      .select({ enrolment: enrolments, batchName: batches.name })
      .from(enrolments)
      .innerJoin(batches, eq(batches.id, enrolments.batchId))
      .where(
        and(
          eq(enrolments.userId, actor.userId),
          eq(enrolments.courseId, courseId),
          // A declined request is "cancelled" with a decision on it.
          or(inArray(enrolments.status, ["requested", "approved"]), and(eq(enrolments.status, "cancelled"), sql`${enrolments.decidedAt} is not null`)),
        ),
      )
      .orderBy(desc(enrolments.createdAt))
      .limit(1);
    const myRequest: MyRequest | null = req
      ? {
          enrolmentId: req.enrolment.id,
          batchId: req.enrolment.batchId,
          batchName: req.batchName,
          status: req.enrolment.status === "cancelled" ? "declined" : (req.enrolment.status as MyRequest["status"]),
          note: req.enrolment.decisionNote,
        }
      : null;
    return { course, options, myEnrolment: myEnrolment ?? null, myRequest };
  });
}

/* ─────────────────────────── Learner: enrol ─────────────────────────── */

export type EnrolResult = { status: "enrolled"; enrolmentId: string } | { status: "requested"; enrolmentId: string };

/** A marketplace purchase waiting for payment. */
export type HoldResult = {
  status: "held";
  enrolmentId: string;
  orderId: string;
  totalPaise: number;
  expiresAt: Date;
  gateway: string;
  checkout: Record<string, unknown>;
};

/** Creates the payment order with the gateway after the seat is safely held (no network call inside the lock). */
async function startGatewayOrder<T extends HoldResult>(actor: Actor, held: T): Promise<T> {
  if (Object.keys(held.checkout).length > 0) return held;
  const go = await gateway().createOrder({ amountPaise: held.totalPaise, receipt: held.orderId, notes: { orderId: held.orderId, universityId: uni(actor) } });
  await withTenant(actor, (tx) => tx.update(orders).set({ gatewayOrderId: go.gatewayOrderId }).where(eq(orders.id, held.orderId)));
  return { ...held, checkout: go.checkout };
}

/**
 * A student takes a seat in one of their institute's batches. Institute courses are free for
 * the institute's own students, whatever the course's price (that is for the marketplace and
 * the institute's website): they're enrolled at once, or, where faculty accept each student,
 * they send a request and are enrolled when it's accepted. A batch whose weekly classes
 * overlap one they are already in is refused (code "clash"), whether joining or asking.
 */
export async function holdSeat(actor: Actor, input: { batchId: string }): Promise<EnrolResult> {
  // Marketplace buyers can't browse into live batches.
  assertCan(actor, "catalog.browse", { universityId: uni(actor) });
  assertCan(actor, "self.enrol", { universityId: uni(actor), ownerUserId: actor.userId });

  return withTenant(actor, async (tx): Promise<EnrolResult> => {
    // Locking the batch row makes seat counting safe when many students click at once.
    const { batch } = await loadBatch(tx, uni(actor), input.batchId, { lock: true });
    const [course] = await tx.select().from(courses).where(eq(courses.id, batch.courseId));
    const today = await universityToday(tx, uni(actor));
    if (course.status !== "published" || batch.status !== "open" || batch.endDate < today) {
      throw new ConflictError("This batch is not open for enrolment.", "batch_closed");
    }
    const scope = await learnerDepartmentScope(tx, actor);
    if (scope && !scope.has(course.departmentId)) {
      throw new ForbiddenError("This course isn't open to you. Your institute adds you to the departments whose courses you can join.");
    }
    await expireStaleHolds(tx, { batchId: batch.id });
    await expireStaleHolds(tx, { userId: actor.userId });

    const [live] = await tx
      .select()
      .from(enrolments)
      .where(
        and(
          eq(enrolments.userId, actor.userId),
          eq(enrolments.courseId, course.id),
          inArray(enrolments.status, ["held", "active", "requested", "approved"]),
        ),
      );
    if (live?.status === "active") throw new ConflictError("You're already enrolled in this course.", "already_enrolled");
    if (live?.status === "requested" && live.batchId === batch.id) return { status: "requested", enrolmentId: live.id };
    // Accepted into this batch before acceptance enrolled students at once: enrol them now
    // (the seat is already counted as taken).
    const accepted = live?.status === "approved" && live.batchId === batch.id ? live : null;
    if (live && !accepted && (live.status === "requested" || live.status === "approved")) {
      // Asked for (or was accepted into) another batch and picked this one instead.
      await tx.update(enrolments).set({ status: "cancelled", decidedAt: null, decidedBy: null, decisionNote: null }).where(eq(enrolments.id, live.id));
      await settleNotifications(tx, { kind: "enrolment.requested", key: "enrolmentId", id: live.id }, `Withdrawn: ${actor.name} picked another batch.`);
      await audit(tx, actor, "enrolment.request_cancel", "enrolment", live.id, { movedTo: batch.id });
    }
    if (live?.status === "held") {
      // A seat held for payment from before institute courses were free, or a marketplace
      // purchase never paid for: release it.
      await tx.update(enrolments).set({ status: "cancelled" }).where(eq(enrolments.id, live.id));
      await tx.update(orders).set({ status: "expired" }).where(and(eq(orders.enrolmentId, live.id), eq(orders.status, "pending")));
    }

    if (!accepted && (await seatsTaken(tx, batch.id)) >= batch.seatLimit) {
      throw new ConflictError("This batch is full. Pick another batch.", "batch_full");
    }

    const clashes = await firmClashesTx(tx, actor.userId, batch.id, course.id);
    if (clashes.length > 0) throw clashRefusal(clashes, batch.name, "You can't be in two classes at once. Pick a batch at another time.");

    if (batch.approvalRequired && !accepted) {
      const [e] = await tx
        .insert(enrolments)
        .values({ universityId: uni(actor), userId: actor.userId, courseId: course.id, batchId: batch.id, status: "requested" })
        .returning();
      await notify(tx, uni(actor), await approversOf(tx, batch), {
        kind: "enrolment.requested",
        title: `${actor.name} asked to join ${course.title}`,
        body: `${batch.name}: accept or decline the request.`,
        data: { courseId: course.id, batchId: batch.id, enrolmentId: e.id },
      });
      await audit(tx, actor, "enrolment.request", "enrolment", e.id, { batchId: batch.id });
      return { status: "requested", enrolmentId: e.id };
    }

    const [e] = accepted
      ? await tx.update(enrolments).set({ status: "active", enrolledAt: new Date() }).where(eq(enrolments.id, accepted.id)).returning()
      : await tx
          .insert(enrolments)
          .values({ universityId: uni(actor), userId: actor.userId, courseId: course.id, batchId: batch.id, status: "active", enrolledAt: new Date() })
          .returning();
    await notify(tx, uni(actor), [actor.userId], {
      kind: "enrolment.confirmed",
      title: `You're enrolled in ${course.title}`,
      body: batch.startDate > today ? `${batch.name} starts on ${formatDate(batch.startDate)}. It's on your timetable.` : `${batch.name} is on your timetable now.`,
      data: { courseId: course.id, batchId: batch.id },
    });
    await audit(tx, actor, "enrolment.create", "enrolment", e.id, { batchId: batch.id });
    await emit(tx, actor, "enrolment.confirmed", { enrolmentId: e.id, userId: actor.userId, courseId: course.id, batchId: batch.id });
    return { status: "enrolled", enrolmentId: e.id };
  }).catch((err) => {
    // Two tabs racing for the same course: the unique index stops a second live seat.
    if (isUniqueViolation(err)) throw new ConflictError("You already have a seat in this course.", "already_enrolled");
    throw err;
  });
}

/**
 * A marketplace purchase: a seat in a course's recorded batch, at the listing's price.
 * Recorded batches have no classes and no real seat limit, so nothing can fill up or
 * clash. The person gets nothing until confirmPayment activates the seat.
 */
export async function holdRecordedSeat(actor: Actor, input: { batchId: string; pricePaise: number }) {
  assertCan(actor, "self.enrol", { universityId: uni(actor), ownerUserId: actor.userId });

  const held = await withTenant(actor, async (tx) => {
    const { batch } = await loadBatch(tx, uni(actor), input.batchId, { lock: true });
    if (!batch.recorded) throw new ConflictError("This course isn't on sale here.", "not_recorded");
    const [course] = await tx.select().from(courses).where(eq(courses.id, batch.courseId));
    await expireStaleHolds(tx, { userId: actor.userId });

    const [live] = await tx
      .select()
      .from(enrolments)
      .where(and(eq(enrolments.userId, actor.userId), eq(enrolments.courseId, course.id), inArray(enrolments.status, ["held", "active", "completed", "requested", "approved"])));
    if (live && live.status !== "held") {
      // A request to join a batch of this course holds their place in it too, and they don't own anything yet.
      throw new ConflictError(
        live.status === "requested" || live.status === "approved" ? `You have already asked to join ${course.title} at this institute.` : "You already own this.",
        "already_enrolled",
      );
    }
    if (live?.batchId === batch.id) {
      const [order] = await tx.select().from(orders).where(eq(orders.enrolmentId, live.id));
      return {
        status: "held" as const,
        enrolmentId: live.id,
        orderId: order.id,
        totalPaise: order.totalPaise,
        expiresAt: live.holdExpiresAt!,
        gateway: order.gateway,
        checkout: order.gatewayOrderId ? { order_id: order.gatewayOrderId, resumed: true } : {},
      };
    }
    if (live) {
      // A seat held in one of the course's live batches gives way to this purchase.
      await tx.update(enrolments).set({ status: "cancelled" }).where(eq(enrolments.id, live.id));
      await tx.update(orders).set({ status: "expired" }).where(and(eq(orders.enrolmentId, live.id), eq(orders.status, "pending")));
    }

    const expiresAt = new Date(Date.now() + SEAT_HOLD_MINUTES * 60_000);
    const [e] = await tx
      .insert(enrolments)
      .values({ universityId: uni(actor), userId: actor.userId, courseId: course.id, batchId: batch.id, status: "held", holdExpiresAt: expiresAt })
      .returning();
    const gst = await orderGst(tx, uni(actor), input.pricePaise, course.gstRateBp);
    const [order] = await tx
      .insert(orders)
      .values({
        universityId: uni(actor),
        userId: actor.userId,
        courseId: course.id,
        batchId: batch.id,
        enrolmentId: e.id,
        basePaise: input.pricePaise,
        gstPaise: gst,
        totalPaise: input.pricePaise + gst,
        gateway: gateway().name,
        channel: "marketplace",
      })
      .returning();
    await audit(tx, actor, "enrolment.hold", "enrolment", e.id, { batchId: batch.id, orderId: order.id, marketplace: true });
    return { status: "held" as const, enrolmentId: e.id, orderId: order.id, totalPaise: order.totalPaise, expiresAt, gateway: order.gateway, checkout: {} };
  }).catch((err) => {
    if (isUniqueViolation(err)) throw new ConflictError("You already own this.", "already_enrolled");
    throw err;
  });

  return startGatewayOrder(actor, held);
}

/**
 * A marketplace purchase of a seat in one of the institute's real, live batches, at the
 * listing's price. The seat limit holds exactly as it does for the institute's own students:
 * the seat is kept for SEAT_HOLD_MINUTES while the buyer pays, and a full batch can't be bought.
 * Nobody decides on marketplace buyers one by one, so a batch whose faculty accept each student
 * can't be sold this way. `lateJoin` lets people buy after the batch has started. A batch
 * whose weekly classes overlap one the buyer is already in at this institute is refused.
 * The person gets nothing until confirmPayment activates the seat.
 */
export async function holdMarketplaceSeat(actor: Actor, input: { batchId: string; pricePaise: number; lateJoin: boolean }) {
  assertCan(actor, "self.enrol", { universityId: uni(actor), ownerUserId: actor.userId });

  const held = await withTenant(actor, async (tx) => {
    const { batch } = await loadBatch(tx, uni(actor), input.batchId, { lock: true });
    if (batch.recorded) throw new ConflictError("This isn't a live batch.", "not_live");
    const [course] = await tx.select().from(courses).where(eq(courses.id, batch.courseId));
    const today = await universityToday(tx, uni(actor));
    if (batch.status !== "open" || batch.endDate < today || batch.approvalRequired || course.status === "archived") {
      throw new ConflictError(`${batch.name} is no longer open for new students.`, "batch_closed");
    }
    if (!input.lateJoin && batch.startDate <= today) {
      throw new ConflictError(`${batch.name} has started and isn't taking new students any more.`, "batch_started");
    }
    await expireStaleHolds(tx, { batchId: batch.id });
    await expireStaleHolds(tx, { userId: actor.userId });

    const [live] = await tx
      .select()
      .from(enrolments)
      .where(
        and(
          eq(enrolments.userId, actor.userId),
          eq(enrolments.courseId, course.id),
          inArray(enrolments.status, ["held", "active", "completed", "requested", "approved"]),
        ),
      );
    if (live && live.status !== "held") {
      throw new ConflictError(
        live.status === "requested" || live.status === "approved" ? `You have already asked to join ${course.title} at this institute.` : "You already have this course.",
        "already_enrolled",
      );
    }
    if (live?.batchId === batch.id) {
      const [order] = await tx.select().from(orders).where(eq(orders.enrolmentId, live.id));
      return {
        status: "held" as const,
        enrolmentId: live.id,
        orderId: order.id,
        totalPaise: order.totalPaise,
        expiresAt: live.holdExpiresAt!,
        gateway: order.gateway,
        checkout: order.gatewayOrderId ? { order_id: order.gatewayOrderId, resumed: true } : {},
      };
    }
    if (live) {
      // A purchase of the course's recordings (or of another of its batches) that was never paid for gives way to this one.
      await tx.update(enrolments).set({ status: "cancelled" }).where(eq(enrolments.id, live.id));
      await tx.update(orders).set({ status: "expired" }).where(and(eq(orders.enrolmentId, live.id), eq(orders.status, "pending")));
    }

    if ((await seatsTaken(tx, batch.id)) >= batch.seatLimit) {
      throw new ConflictError(`${batch.name} is full.`, "batch_full");
    }
    // The same rule as for the institute's own students: no two batches at the same time.
    const clashes = await firmClashesTx(tx, actor.userId, batch.id, course.id);
    if (clashes.length > 0) throw clashRefusal(clashes, batch.name, "You can't be in two classes at once, so this seat can't be bought.");

    const expiresAt = new Date(Date.now() + SEAT_HOLD_MINUTES * 60_000);
    const [e] = await tx
      .insert(enrolments)
      .values({ universityId: uni(actor), userId: actor.userId, courseId: course.id, batchId: batch.id, status: "held", holdExpiresAt: expiresAt })
      .returning();
    const gst = await orderGst(tx, uni(actor), input.pricePaise, course.gstRateBp);
    const [order] = await tx
      .insert(orders)
      .values({
        universityId: uni(actor),
        userId: actor.userId,
        courseId: course.id,
        batchId: batch.id,
        enrolmentId: e.id,
        basePaise: input.pricePaise,
        gstPaise: gst,
        totalPaise: input.pricePaise + gst,
        gateway: gateway().name,
        channel: "marketplace",
      })
      .returning();
    await audit(tx, actor, "enrolment.hold", "enrolment", e.id, { batchId: batch.id, orderId: order.id, marketplace: true, live: true });
    return { status: "held" as const, enrolmentId: e.id, orderId: order.id, totalPaise: order.totalPaise, expiresAt, gateway: order.gateway, checkout: {} };
  }).catch((err) => {
    if (isUniqueViolation(err)) throw new ConflictError("You already have this course.", "already_enrolled");
    throw err;
  });

  return startGatewayOrder(actor, held);
}

export type PaymentOutcome ={ status: "enrolled" | "already_paid" | "refund_due"; enrolmentId: string; invoiceNumber?: string };

/**
 * Called when the gateway confirms payment (webhook or verified checkout callback).
 * If the hold ran out but a seat is still free, the student still gets in.
 * If the batch filled up meanwhile, the order is flagged for a refund.
 */
export async function confirmPayment(universityId: string, input: { orderId: string; gatewayPaymentId: string }): Promise<PaymentOutcome> {
  const sys = systemActorFor(universityId);
  return withTenant(sys, async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).for("update");
    // Gateway payments are for a held seat. An order paid on the institute's website arrives
    // already paid, through recordExternalOrder, and never comes here without its seat.
    if (!order || !order.enrolmentId || !order.batchId) throw new NotFoundError("Order");
    if (order.status === "paid") return { status: "already_paid", enrolmentId: order.enrolmentId };
    if (order.status === "refund_due" || order.status === "refunded")
      return { status: "refund_due", enrolmentId: order.enrolmentId };

    const { batch } = await loadBatch(tx, universityId, order.batchId, { lock: true });
    const [course] = await tx.select().from(courses).where(eq(courses.id, order.courseId));
    const [enrolment] = await tx.select().from(enrolments).where(eq(enrolments.id, order.enrolmentId));

    const holdValid = enrolment.status === "held" && enrolment.holdExpiresAt! > new Date();
    let canActivate = holdValid;
    let alreadyEnrolled = false;
    // Asked to join (or was accepted into) another batch of this course after the hold ran out.
    let askedElsewhere = false;
    // Once the hold has run out the seat stopped counting, so the student may have joined a batch at the same time since.
    let clashed: Clash[] = [];
    if (!holdValid) {
      // Every state the one-seat-per-course rule counts (`enrolments_one_live_per_course`): a
      // request or an acceptance holds the student's place in the course as much as a seat does,
      // so this payment can't become a second one.
      const [otherLive] = await tx
        .select({ id: enrolments.id, status: enrolments.status })
        .from(enrolments)
        .where(
          and(
            eq(enrolments.userId, order.userId),
            eq(enrolments.courseId, order.courseId),
            inArray(enrolments.status, ["held", "active", "requested", "approved"]),
            sql`${enrolments.id} <> ${enrolment.id}`,
          ),
        );
      askedElsewhere = otherLive?.status === "requested" || otherLive?.status === "approved";
      alreadyEnrolled = !!otherLive && !askedElsewhere;
      if (!otherLive && !batch.recorded) clashed = await firmClashesTx(tx, order.userId, batch.id, order.courseId);
      canActivate = !otherLive && clashed.length === 0 && (await seatsTaken(tx, batch.id, enrolment.id)) < batch.seatLimit;
    }

    await tx.update(orders).set({ gatewayPaymentId: input.gatewayPaymentId, paidAt: new Date() }).where(eq(orders.id, order.id));

    if (!canActivate) {
      await tx.update(orders).set({ status: "refund_due" }).where(eq(orders.id, order.id));
      await tx.update(enrolments).set({ status: "expired" }).where(eq(enrolments.id, enrolment.id));
      const finance = await tx
        .select({ userId: roleAssignments.userId })
        .from(roleAssignments)
        .where(and(inArray(roleAssignments.role, ["accounts_fees", "institute_admin"]), isNull(roleAssignments.revokedAt)));
      // Four causes: a second checkout for a course the student already has a seat in, a request
      // they have since made for another batch of it, a batch they joined since that meets at the
      // same time, or a full batch.
      const clashNote = clashed.length > 0 ? clashSentence(clashed, batch.name) : "";
      await notify(tx, universityId, [order.userId], {
        kind: "payment.refund_due",
        title: alreadyEnrolled
          ? `You already have a place in ${course.title}`
          : askedElsewhere
            ? `You have asked to join another batch of ${course.title}`
            : clashNote
              ? `${batch.name} now clashes with another of your classes`
              : `${batch.name} filled up before your payment finished`,
        body: alreadyEnrolled
          ? "This payment was for a second seat in the same course, so it will be refunded in full. Your place stays as it is."
          : askedElsewhere
            ? `Your seat hold for ${batch.name} ran out before the payment finished, and you have since asked to join another batch of this course. Your payment will be refunded in full. Your request stays as it is.`
            : clashNote
              ? `Your seat hold ran out before the payment finished. ${clashNote} You can't be in two classes at once, so your payment will be refunded in full.`
              : "Your payment will be refunded in full. You can pick another batch.",
        data: { orderId: order.id },
      });
      await notify(tx, universityId, finance.map((f) => f.userId), {
        kind: "finance.refund_due",
        title: "Refund needed",
        body: alreadyEnrolled
          ? `${course.title} — ${batch.name}: the student paid twice for this course and already has a seat.`
          : askedElsewhere
            ? `${course.title} — ${batch.name}: paid after the seat hold ran out, and the student has since asked to join another batch of this course.`
            : clashNote
              ? `${course.title} — ${batch.name}: paid after the seat hold ran out, and the student is now in a batch that meets at the same time.`
              : `${course.title} — ${batch.name}: paid after the seat hold ran out and the batch was full.`,
        data: { orderId: order.id },
      });
      await audit(tx, sys, "payment.refund_due", "order", order.id, { gatewayPaymentId: input.gatewayPaymentId });
      return { status: "refund_due", enrolmentId: enrolment.id };
    }

    await tx
      .update(enrolments)
      .set({ status: "active", enrolledAt: new Date(), holdExpiresAt: null })
      .where(eq(enrolments.id, enrolment.id));
    await tx.update(orders).set({ status: "paid" }).where(eq(orders.id, order.id));
    const invoice = await issueInvoice(tx, order.id);
    await notify(tx, universityId, [order.userId], {
      kind: "enrolment.confirmed",
      title: batch.recorded ? `${course.title} is in your library` : `You're enrolled in ${course.title}`,
      body: batch.recorded
        ? `Invoice ${invoice.number} is ready.`
        : `${batch.startDate > (await universityToday(tx, universityId)) ? `${batch.name} starts on ${formatDate(batch.startDate)}` : `${batch.name} is on your timetable now`}. Invoice ${invoice.number} is ready.`,
      data: { courseId: course.id, batchId: batch.id, invoiceId: invoice.id },
    });
    await audit(tx, sys, "payment.confirmed", "order", order.id, { gatewayPaymentId: input.gatewayPaymentId, invoice: invoice.number });
    await emit(tx, sys, "payment.confirmed", {
      orderId: order.id,
      userId: order.userId,
      courseId: order.courseId,
      batchId: order.batchId,
      totalPaise: order.totalPaise,
      invoiceNumber: invoice.number,
    });
    await emit(tx, sys, "enrolment.confirmed", { enrolmentId: enrolment.id, userId: order.userId, courseId: order.courseId, batchId: order.batchId });
    return { status: "enrolled", enrolmentId: enrolment.id, invoiceNumber: invoice.number };
  });
}

/** Payment failed or was abandoned: free the seat now instead of waiting for the hold to run out. */
export async function failPayment(universityId: string, orderId: string) {
  const sys = systemActorFor(universityId);
  return withTenant(sys, async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!order || order.status !== "pending") return;
    await tx.update(orders).set({ status: "failed" }).where(eq(orders.id, orderId));
    if (order.enrolmentId) {
      await tx.update(enrolments).set({ status: "cancelled" }).where(and(eq(enrolments.id, order.enrolmentId), eq(enrolments.status, "held")));
    }
    await audit(tx, sys, "payment.failed", "order", orderId);
  });
}

/** The student cancels their own pending checkout. */
export async function cancelHold(actor: Actor, enrolmentId: string) {
  return withTenant(actor, async (tx) => {
    const [e] = await tx.select().from(enrolments).where(eq(enrolments.id, enrolmentId));
    if (!e || e.userId !== actor.userId) throw new NotFoundError("Enrolment");
    if (e.status !== "held") return;
    await tx.update(enrolments).set({ status: "cancelled" }).where(eq(enrolments.id, enrolmentId));
    await tx.update(orders).set({ status: "expired" }).where(and(eq(orders.enrolmentId, enrolmentId), eq(orders.status, "pending")));
    await audit(tx, actor, "enrolment.cancel_hold", "enrolment", enrolmentId);
  });
}

/* ─────────────────────────── Batch switching ─────────────────────────── */

export type SwitchResult = { status: "requested"; requestId: string };

/** Asks to move to another batch of the same course. A batch that clashes with the student's other batches is refused. */
export async function requestSwitch(actor: Actor, input: { enrolmentId: string; toBatchId: string; reason?: string }): Promise<SwitchResult> {
  assertCan(actor, "self.switch_batch", { universityId: uni(actor), ownerUserId: actor.userId });
  return withTenant(actor, async (tx) => {
    const [e] = await tx.select().from(enrolments).where(eq(enrolments.id, input.enrolmentId));
    if (!e || e.userId !== actor.userId) throw new NotFoundError("Enrolment");
    if (e.status !== "active") throw new ConflictError("Only an active enrolment can switch batch.");
    const { batch: to } = await loadBatch(tx, uni(actor), input.toBatchId);
    const today = await universityToday(tx, uni(actor));
    if (to.courseId !== e.courseId) throw new ValidationError("You can only switch to a batch of the same course.");
    if (to.id === e.batchId) throw new ValidationError("You're already in this batch.");
    if (to.status !== "open" || to.endDate < today) throw new ConflictError("That batch is not open.", "batch_closed");
    if ((await seatsTaken(tx, to.id)) >= to.seatLimit) throw new ConflictError("That batch is full.", "batch_full");

    const [pending] = await tx
      .select()
      .from(batchSwitchRequests)
      .where(and(eq(batchSwitchRequests.enrolmentId, e.id), eq(batchSwitchRequests.status, "pending")));
    if (pending) throw new ConflictError("You already have a switch request waiting for approval.", "switch_pending");

    const clashes = weeklyClashes(await clashesFor(tx, actor.userId, to.id, { excludeEnrolmentId: e.id }));
    if (clashes.length > 0) throw clashRefusal(clashes, to.name, "You can't be in two classes at once. Pick a batch at another time.");

    const [req] = await tx
      .insert(batchSwitchRequests)
      .values({ universityId: uni(actor), enrolmentId: e.id, fromBatchId: e.batchId, toBatchId: to.id, reason: input.reason?.trim() || null })
      .returning();
    const [course] = await tx.select().from(courses).where(eq(courses.id, e.courseId));
    const [from] = await tx.select().from(batches).where(eq(batches.id, e.batchId));
    await notify(tx, uni(actor), await hodsOf(tx, to.departmentId), {
      kind: "switch.requested",
      title: `Batch switch request: ${course.title}`,
      body: `${actor.name} wants to move from ${from.name} to ${to.name}.`,
      data: { requestId: req.id },
    });
    await audit(tx, actor, "switch.request", "batch_switch_request", req.id, { from: e.batchId, to: to.id });
    return { status: "requested", requestId: req.id };
  });
}

export async function cancelSwitch(actor: Actor, requestId: string) {
  return withTenant(actor, async (tx) => {
    const [req] = await tx.select().from(batchSwitchRequests).where(eq(batchSwitchRequests.id, requestId));
    if (!req) throw new NotFoundError("Request");
    const [e] = await tx.select().from(enrolments).where(eq(enrolments.id, req.enrolmentId));
    if (e.userId !== actor.userId) throw new NotFoundError("Request");
    if (req.status !== "pending") return;
    await tx.update(batchSwitchRequests).set({ status: "cancelled" }).where(eq(batchSwitchRequests.id, requestId));
    await audit(tx, actor, "switch.cancel", "batch_switch_request", requestId);
  });
}

export type DecisionResult = { status: "approved" | "rejected"; reason?: "batch_full" | "batch_closed" | "not_active" | "by_hod" | "clash" };

export async function decideSwitch(actor: Actor, requestId: string, input: { approve: boolean; note?: string }): Promise<DecisionResult> {
  return withTenant(actor, async (tx) => {
    const [req] = await tx.select().from(batchSwitchRequests).where(eq(batchSwitchRequests.id, requestId)).for("update");
    if (!req) throw new NotFoundError("Request");
    const { batch: to, target } = await loadBatch(tx, uni(actor), req.toBatchId, { lock: true });
    assertCan(actor, "batch.switch.decide", target);
    if (req.status !== "pending") throw new ConflictError("This request was already decided.");
    const [e] = await tx.select().from(enrolments).where(eq(enrolments.id, req.enrolmentId));
    const [course] = await tx.select().from(courses).where(eq(courses.id, e.courseId));

    const close = async (status: "approved" | "rejected", note: string | null) => {
      await tx
        .update(batchSwitchRequests)
        .set({ status, decidedBy: actor.userId || null, decidedAt: new Date(), decisionNote: note })
        .where(eq(batchSwitchRequests.id, requestId));
    };

    let result: DecisionResult;
    let clash: Clash[] = [];
    let clashNote = "";
    if (!input.approve) {
      await close("rejected", input.note?.trim() || null);
      result = { status: "rejected", reason: "by_hod" };
    } else if (e.status !== "active") {
      await close("rejected", "Enrolment is no longer active.");
      result = { status: "rejected", reason: "not_active" };
    } else if (to.status !== "open" || to.endDate < (await universityToday(tx, uni(actor)))) {
      // The batch closed, was archived or finished after the student asked. Asking for it now
      // would be refused, and so would a staff move, so an old request can't get in either.
      await close("rejected", `${to.name} is no longer open.`);
      result = { status: "rejected", reason: "batch_closed" };
    } else if ((await seatsTaken(tx, to.id)) >= to.seatLimit) {
      await close("rejected", `No free seat in ${to.name}.`);
      result = { status: "rejected", reason: "batch_full" };
    } else if ((clash = weeklyClashes(await clashesFor(tx, e.userId, to.id, { excludeEnrolmentId: e.id, lock: true }))).length > 0) {
      // The student's timetable changed since they asked: the move would now put them in two classes at once.
      clashNote = clashSentence(clash, to.name);
      await close("rejected", clashNote);
      result = { status: "rejected", reason: "clash" };
    } else {
      await tx.update(enrolments).set({ batchId: to.id }).where(eq(enrolments.id, e.id));
      await close("approved", input.note?.trim() || null);
      await emit(tx, actor, "enrolment.switched", { enrolmentId: e.id, userId: e.userId, courseId: e.courseId, fromBatchId: e.batchId, toBatchId: to.id });
      result = { status: "approved" };
    }

    await notify(tx, uni(actor), [e.userId], {
      kind: `switch.${result.status}`,
      title:
        result.status === "approved"
          ? `You've moved to ${to.name} (${course.title})`
          : `Your switch to ${to.name} was not approved`,
      body:
        result.status === "approved"
          ? "Your timetable is updated."
          : result.reason === "batch_full"
            ? "That batch has no free seat now."
            : result.reason === "batch_closed"
              ? "That batch is no longer open. You keep your place in your current batch."
              : result.reason === "clash"
              ? `${clashNote} You can't be in two classes at once.`
              : (input.note ?? ""),
      data: { requestId },
    });
    await audit(tx, actor, `switch.${result.status}`, "batch_switch_request", requestId, { reason: result.reason ?? null });
    return result;
  });
}

/** Approvals inbox for HODs (and admins). */
export async function listSwitchRequests(actor: Actor, status: "pending" | "approved" | "rejected" | "cancelled" = "pending") {
  const r = reach(actor, "batch.switch.decide", uni(actor));
  if (!r.all && r.departmentIds.size === 0) return [];
  return withTenant(actor, async (tx) => {
    const rows = await tx
      .select({
        id: batchSwitchRequests.id,
        status: batchSwitchRequests.status,
        reason: batchSwitchRequests.reason,
        createdAt: batchSwitchRequests.createdAt,
        decisionNote: batchSwitchRequests.decisionNote,
        student: users.name,
        studentEmail: users.email,
        course: courses.title,
        courseId: courses.id,
        fromBatchId: batchSwitchRequests.fromBatchId,
        toBatchId: batchSwitchRequests.toBatchId,
        departmentId: batches.departmentId,
        toBatchName: batches.name,
        toSeatLimit: batches.seatLimit,
      })
      .from(batchSwitchRequests)
      .innerJoin(enrolments, eq(enrolments.id, batchSwitchRequests.enrolmentId))
      .innerJoin(users, eq(users.id, enrolments.userId))
      .innerJoin(courses, eq(courses.id, enrolments.courseId))
      .innerJoin(batches, eq(batches.id, batchSwitchRequests.toBatchId))
      .where(eq(batchSwitchRequests.status, status))
      .orderBy(desc(batchSwitchRequests.createdAt));
    const visible = rows.filter((x) => r.all || r.departmentIds.has(x.departmentId));
    const fromNames = new Map(
      (visible.length
        ? await tx.select({ id: batches.id, name: batches.name }).from(batches).where(inArray(batches.id, visible.map((v) => v.fromBatchId)))
        : []
      ).map((b) => [b.id, b.name]),
    );
    const out = [];
    for (const v of visible) {
      out.push({ ...v, fromBatchName: fromNames.get(v.fromBatchId) ?? "", toSeatsLeft: Math.max(0, v.toSeatLimit - (await seatsTaken(tx, v.toBatchId))) });
    }
    return out;
  });
}

/* ─────────────────────────── Enrolment requests ─────────────────────────── */

/** Who is asked to accept a seat: the batch's current faculty, its incharge and the department's HODs. */
async function approversOf(tx: Tx, batch: { id: string; departmentId: string; inchargeUserId?: string | null }) {
  const now = new Date();
  const faculty = (
    await tx
      .select({ userId: roleAssignments.userId, endsAt: roleAssignments.endsAt })
      .from(roleAssignments)
      .where(and(eq(roleAssignments.batchId, batch.id), isNull(roleAssignments.revokedAt)))
  )
    .filter((f) => !f.endsAt || f.endsAt > now)
    .map((f) => f.userId);
  return [...new Set([...faculty, ...(batch.inchargeUserId ? [batch.inchargeUserId] : []), ...(await hodsOf(tx, batch.departmentId))])];
}

export type EnrolmentRequest = {
  enrolmentId: string;
  student: { id: string; name: string; email: string };
  course: { id: string; title: string };
  batch: { id: string; name: string; seatsLeft: number; seatLimit: number };
  requestedAt: Date;
  /**
   * The asked-for batch overlaps the student's other batches now (they joined one after
   * asking, or a class was moved). A weekly overlap means the request can't be accepted.
   */
  clashes: Clash[];
  clashWarning: string | null;
  /** True when the overlap is weekly: accepting is refused until the student is free at that time. */
  clashBlocks: boolean;
};

/**
 * Requests waiting for an answer, for faculty (their batches), HODs (their department) and
 * admins (everything). Optionally just one batch or one course.
 */
export async function listEnrolmentRequests(actor: Actor, filter: { batchId?: string; courseId?: string } = {}): Promise<EnrolmentRequest[]> {
  const r = reach(actor, "enrolment.approve", uni(actor));
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0) return [];
  return withTenant(actor, async (tx) => {
    const rows = await tx
      .select({ e: enrolments, b: batches, c: courses, u: { id: users.id, name: users.name, email: users.email } })
      .from(enrolments)
      .innerJoin(batches, eq(batches.id, enrolments.batchId))
      .innerJoin(courses, eq(courses.id, enrolments.courseId))
      .innerJoin(users, eq(users.id, enrolments.userId))
      .where(
        and(
          eq(enrolments.status, "requested"),
          filter.batchId ? eq(enrolments.batchId, filter.batchId) : undefined,
          filter.courseId ? eq(enrolments.courseId, filter.courseId) : undefined,
        ),
      )
      .orderBy(enrolments.createdAt);
    const out: EnrolmentRequest[] = [];
    for (const { e, b, c, u } of rows) {
      if (!(r.all || r.departmentIds.has(b.departmentId) || r.batchIds.has(b.id))) continue;
      const clashes = await clashesFor(tx, u.id, b.id, { excludeCourseId: c.id });
      const weekly = weeklyClashes(clashes);
      out.push({
        enrolmentId: e.id,
        student: u,
        course: { id: c.id, title: c.title },
        batch: { id: b.id, name: b.name, seatLimit: b.seatLimit, seatsLeft: Math.max(0, b.seatLimit - (await seatsTaken(tx, b.id))) },
        requestedAt: e.createdAt,
        clashes,
        clashWarning: clashes.length > 0 ? clashSentence(weekly.length > 0 ? weekly : clashes, `${b.name}`) : null,
        clashBlocks: weekly.length > 0,
      });
    }
    return out;
  });
}

/**
 * Faculty, HOD or admin answers a request. Accepting needs a free seat, and enrols the
 * student at once: institute courses are free for their students.
 */
export async function decideEnrolment(actor: Actor, enrolmentId: string, accept: boolean, note?: string) {
  return withTenant(actor, async (tx) => {
    const [e] = await tx.select().from(enrolments).where(eq(enrolments.id, enrolmentId)).for("update");
    if (!e) throw new NotFoundError("Request");
    const { batch, target } = await loadBatch(tx, uni(actor), e.batchId, { lock: true });
    assertCan(actor, "enrolment.approve", target);
    if (e.status !== "requested") throw new ConflictError("This request has already been answered.", "already_decided");
    const [course] = await tx.select().from(courses).where(eq(courses.id, e.courseId));
    const decided = { decidedAt: new Date(), decidedBy: actor.userId || null, decisionNote: note?.trim() || null };

    if (!accept) {
      await tx.update(enrolments).set({ status: "cancelled", ...decided }).where(eq(enrolments.id, e.id));
      await settleNotifications(tx, { kind: "enrolment.requested", key: "enrolmentId", id: e.id }, `Declined by ${actor.name}.`);
      await notify(tx, uni(actor), [e.userId], {
        kind: "enrolment.declined",
        title: `Your request for ${course.title} wasn't accepted`,
        body: decided.decisionNote ? `${batch.name}: ${decided.decisionNote}` : `${batch.name} didn't accept this request. You can pick another batch.`,
        data: { courseId: course.id, batchId: batch.id },
      });
      await audit(tx, actor, "enrolment.decline", "enrolment", e.id, { note: decided.decisionNote });
      return { status: "declined" as const };
    }

    if ((await seatsTaken(tx, batch.id)) >= batch.seatLimit) {
      throw new ConflictError(`${batch.name} is full. Add seats to the batch first, or decline the request.`, "batch_full");
    }
    // The student may have joined another batch since they asked.
    const clashes = await firmClashesTx(tx, e.userId, batch.id, course.id);
    if (clashes.length > 0) throw clashRefusal(clashes, batch.name, "A student can't be in two classes at once, so this request can't be accepted. Decline it, and ask them to pick a batch at another time.");
    const today = await universityToday(tx, uni(actor));
    await tx.update(enrolments).set({ status: "active", enrolledAt: new Date(), ...decided }).where(eq(enrolments.id, e.id));
    await settleNotifications(tx, { kind: "enrolment.requested", key: "enrolmentId", id: e.id }, `Accepted by ${actor.name}.`);
    await notify(tx, uni(actor), [e.userId], {
      kind: "enrolment.confirmed",
      title: `You're enrolled in ${course.title}`,
      body: [
        decided.decisionNote,
        batch.startDate > today ? `${batch.name} starts on ${formatDate(batch.startDate)}. It's on your timetable.` : `${batch.name} is on your timetable now.`,
      ]
        .filter(Boolean)
        .join(" "),
      data: { courseId: course.id, batchId: batch.id },
    });
    await audit(tx, actor, "enrolment.accept", "enrolment", e.id, { note: decided.decisionNote });
    await emit(tx, actor, "enrolment.confirmed", { enrolmentId: e.id, userId: e.userId, courseId: course.id, batchId: batch.id });
    return { status: "enrolled" as const };
  });
}

/** The student withdraws a request (or an accepted seat from before acceptance enrolled them). */
export async function withdrawEnrolmentRequest(actor: Actor, enrolmentId: string) {
  return withTenant(actor, async (tx) => {
    const [e] = await tx.select().from(enrolments).where(eq(enrolments.id, enrolmentId)).for("update");
    if (!e || e.userId !== actor.userId) throw new NotFoundError("Request");
    if (e.status !== "requested" && e.status !== "approved") return;
    // No decision kept: a withdrawal must not read as "declined" on the course page.
    await tx.update(enrolments).set({ status: "cancelled", decidedAt: null, decidedBy: null, decisionNote: null }).where(eq(enrolments.id, e.id));
    await settleNotifications(tx, { kind: "enrolment.requested", key: "enrolmentId", id: e.id }, "Withdrawn by the student.");
    await audit(tx, actor, "enrolment.request_cancel", "enrolment", e.id);
  });
}

/* ─────────────────────────── Staff: add a student to a batch ─────────────────────────── */

export type AddStudentResult = {
  status: "enrolled";
  student: { id: string; name: string };
  enrolmentId: string;
  /** One-off classes (moved or extra) that overlap the student's other batches. Their timetable marks them. */
  clashes: Clash[];
  batch: { id: string; name: string; departmentId: string };
  courseTitle: string;
};

/** The institute's students (by active student role) who could be added to this batch: not already studying its course. */
export async function studentsToAdd(actor: Actor, batchId: string) {
  return withTenant(actor, async (tx) => {
    const { batch, target } = await loadBatch(tx, uni(actor), batchId);
    assertCan(actor, "batch.update", target);
    const now = new Date();
    const rows = await tx
      .selectDistinct({ id: users.id, name: users.name, email: users.email, endsAt: roleAssignments.endsAt })
      .from(roleAssignments)
      .innerJoin(users, eq(users.id, roleAssignments.userId))
      .where(and(eq(roleAssignments.universityId, uni(actor)), eq(roleAssignments.role, "student"), isNull(roleAssignments.revokedAt)))
      .orderBy(users.name);
    const taken = new Set(
      (
        await tx
          .select({ userId: enrolments.userId })
          .from(enrolments)
          .where(and(eq(enrolments.courseId, batch.courseId), inArray(enrolments.status, ["active", "completed"])))
      ).map((r) => r.userId),
    );
    const seen = new Set<string>();
    return rows
      .filter((r) => (!r.endsAt || r.endsAt > now) && !taken.has(r.id) && !seen.has(r.id) && seen.add(r.id))
      .map(({ id, name, email }) => ({ id, name, email }));
  });
}

/**
 * Staff put one of the institute's students straight into a batch, with no request and no
 * payment: institute courses are free for its students. The seat limit holds, and so does
 * "no two batches at the same time": a batch whose weekly classes overlap one the student is
 * already in is refused (code "clash"), naming that batch. A request or accepted seat the
 * student had in this course gives way to the new place, and an unpaid hold is released. The
 * student joins the batch's department, so they see its other courses too.
 *
 * This is the one rule set for every way staff add students: the batch page, the
 * dashboard's "Add a student", the Students list and a CSV import all come through here.
 */
export async function addStudentToBatch(actor: Actor, input: { batchId: string; email: string }): Promise<AddStudentResult> {
  return withTenant(actor, (tx) => addStudentToBatchTx(tx, actor, input)).catch((err) => {
    if (isUniqueViolation(err)) throw new ConflictError("That student already has a place in this course.", "already_enrolled");
    throw err;
  });
}

/** `addStudentToBatch` inside an open transaction. The student is found by email or by id. */
export async function addStudentToBatchTx(
  tx: Tx,
  actor: Actor,
  input: { batchId: string; email?: string; userId?: string },
): Promise<AddStudentResult> {
  const { batch, target } = await loadBatch(tx, uni(actor), input.batchId, { lock: true });
  assertCan(actor, "batch.update", target);
  if (batch.recorded) throw new ConflictError("Marketplace buyers join this batch by buying the recordings. Add students to a live batch instead.", "not_live");
  if (batch.status === "archived") throw new ConflictError(`${batch.name} is archived. Pick a batch that is still running.`, "batch_closed");
  const today = await universityToday(tx, uni(actor));
  if (batch.endDate < today) throw new ConflictError(`${batch.name} has ended. Pick a batch that is still running.`, "batch_closed");

  const email = (input.email ?? "").trim().toLowerCase();
  if (!email && !input.userId) throw new ValidationError("Pick a student to add.");
  const now = new Date();
  const [student] = (
    await tx
      .select({ id: users.id, name: users.name, endsAt: roleAssignments.endsAt })
      .from(users)
      .innerJoin(roleAssignments, eq(roleAssignments.userId, users.id))
      .where(
        and(
          input.userId ? eq(users.id, input.userId) : sql`lower(${users.email}) = ${email}`,
          eq(roleAssignments.universityId, uni(actor)),
          eq(roleAssignments.role, "student"),
          isNull(roleAssignments.revokedAt),
        ),
      )
  ).filter((r) => !r.endsAt || r.endsAt > now);
  if (!student) {
    throw new ValidationError(
      input.userId ? "That person isn't a student here yet. Add them under Users, Students first." : `No student with the email ${email} in this institute. Add them under Users, Students first.`,
    );
  }
  const who = { id: student.id, name: student.name };
  const [course] = await tx.select().from(courses).where(eq(courses.id, batch.courseId));

  await expireStaleHolds(tx, { batchId: batch.id });
  await expireStaleHolds(tx, { userId: student.id });
  const [live] = await tx
    .select()
    .from(enrolments)
    .where(and(eq(enrolments.userId, student.id), eq(enrolments.courseId, course.id), inArray(enrolments.status, ["held", "active", "completed", "requested", "approved"])));
  if (live?.status === "active" || live?.status === "completed") {
    if (live.batchId === batch.id) throw new ConflictError(`${student.name} is already in ${batch.name}.`, "already_enrolled");
    const [other] = await tx.select({ name: batches.name }).from(batches).where(eq(batches.id, live.batchId));
    throw new ConflictError(`${student.name} already studies ${course.title} in ${other?.name ?? "another batch"}. Move them with a batch switch instead.`, "already_enrolled");
  }
  // A request or accepted seat for this very batch already counts as taken.
  const ownSeat = live && live.batchId === batch.id && (live.status === "approved" || live.status === "held");
  if (!ownSeat && (await seatsTaken(tx, batch.id)) >= batch.seatLimit) {
    throw new ConflictError(`${batch.name} is full. Add seats under Seats first.`, "batch_full");
  }

  const overlaps = await clashesFor(tx, student.id, batch.id, { excludeCourseId: course.id, lock: true });
  const firm = weeklyClashes(overlaps);
  if (firm.length > 0) {
    throw clashRefusal(firm, `${student.name}'s place in ${batch.name}`, "A student can't be in two classes at once. Pick a batch at another time.");
  }
  const clashes = overlaps;

  if (live) {
    // Their request, accepted seat or unpaid hold in this course gives way to the place staff gave them.
    await tx.update(enrolments).set({ status: "cancelled", decidedAt: null, decidedBy: null, decisionNote: null }).where(eq(enrolments.id, live.id));
    if (live.status === "held") await tx.update(orders).set({ status: "expired" }).where(and(eq(orders.enrolmentId, live.id), eq(orders.status, "pending")));
    if (live.status === "requested") await settleNotifications(tx, { kind: "enrolment.requested", key: "enrolmentId", id: live.id }, `${actor.name} added ${student.name} to ${batch.name}.`);
    await audit(tx, actor, "enrolment.request_cancel", "enrolment", live.id, { movedTo: batch.id, byStaff: true });
  }
  await addStudentDepartmentsTx(tx, actor, student.id, [batch.departmentId]);
  const [e] = await tx
    .insert(enrolments)
    .values({ universityId: uni(actor), userId: student.id, courseId: course.id, batchId: batch.id, status: "active", enrolledAt: new Date(), decidedAt: new Date(), decidedBy: actor.userId || null })
    .returning();
  await notify(tx, uni(actor), [student.id], {
    kind: "enrolment.confirmed",
    title: `You're enrolled in ${course.title}`,
    body: batch.startDate > today ? `${actor.name} added you to ${batch.name}. It starts on ${formatDate(batch.startDate)} and is on your timetable.` : `${actor.name} added you to ${batch.name}. It's on your timetable now.`,
    data: { courseId: course.id, batchId: batch.id },
  });
  await audit(tx, actor, "enrolment.add_by_staff", "enrolment", e.id, { batchId: batch.id, userId: student.id });
  await emit(tx, actor, "enrolment.confirmed", { enrolmentId: e.id, userId: student.id, courseId: course.id, batchId: batch.id });
  return {
    status: "enrolled",
    student: who,
    enrolmentId: e.id,
    clashes,
    batch: { id: batch.id, name: batch.name, departmentId: batch.departmentId },
    courseTitle: course.title,
  };
}

/* ─────────────────────────── Learner: my courses ─────────────────────────── */

export async function myLearning(actor: Actor) {
  assertCan(actor, "self.view_learning", { universityId: uni(actor), ownerUserId: actor.userId });
  return withTenant(actor, async (tx) => {
    await expireStaleHolds(tx, { userId: actor.userId });
    const rows = await tx
      .select({ enrolment: enrolments, course: courses, batchName: batches.name })
      .from(enrolments)
      .innerJoin(courses, eq(courses.id, enrolments.courseId))
      .innerJoin(batches, eq(batches.id, enrolments.batchId))
      .where(and(eq(enrolments.userId, actor.userId), inArray(enrolments.status, ["active", "held", "completed"])))
      .orderBy(courses.title);
    const sched = await scheduledBatches(tx, rows.map((r) => r.enrolment.batchId));
    const requests = rows.length
      ? await tx
          .select()
          .from(batchSwitchRequests)
          .where(inArray(batchSwitchRequests.enrolmentId, rows.map((r) => r.enrolment.id)))
          .orderBy(desc(batchSwitchRequests.createdAt))
      : [];
    return rows.map((r) => {
      const s = sched.find((x) => x.batchId === r.enrolment.batchId)!;
      return {
        enrolmentId: r.enrolment.id,
        status: r.enrolment.status,
        holdExpiresAt: r.enrolment.holdExpiresAt,
        course: { id: r.course.id, title: r.course.title },
        batch: { id: r.enrolment.batchId, name: r.batchName, timings: describeSlots(s.slots), startDate: s.startDate, endDate: s.endDate, faculty: s.faculty ?? [] },
        switchRequest: requests.find((q) => q.enrolmentId === r.enrolment.id && q.status === "pending") ?? null,
        lastDecision: requests.find((q) => q.enrolmentId === r.enrolment.id && q.status !== "pending") ?? null,
      };
    });
  });
}

/**
 * One of the student's own enrolments, for the course hub: course, batch, timings,
 * faculty, switch state and the other batches they could switch to.
 * Active and completed enrolments only; anyone else's is "not found".
 */
export async function myEnrolment(actor: Actor, enrolmentId: string) {
  assertCan(actor, "self.view_learning", { universityId: uni(actor), ownerUserId: actor.userId });
  const row = (await myLearning(actor)).find((l) => l.enrolmentId === enrolmentId && (l.status === "active" || l.status === "completed"));
  if (!row) throw new NotFoundError("Course");
  const details = await withTenant(actor, async (tx) => {
    const [course] = await tx.select().from(courses).where(eq(courses.id, row.course.id));
    const [batch] = await tx.select().from(batches).where(eq(batches.id, row.batch.id));
    return { course, batch };
  });
  const switchOptions = row.status === "active" ? await batchOptions(actor, row.course.id).catch(() => null) : null;
  return {
    ...row,
    course: details.course,
    batchRecord: details.batch,
    /** Every open batch of the course (the student's own is marked `mine`), for the switch picker. */
    allOptions: switchOptions?.options ?? [],
  };
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}

/* ─────────────────────────── Staff: move and remove (v2 step 3) ─────────────────────────── */

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A student's seat and its batch, for staff who admit students to that batch's department. Locks the seat. */
async function managedSeatTx(tx: Tx, actor: Actor, enrolmentId: string) {
  if (!ID_RE.test(enrolmentId)) throw new NotFoundError("Seat");
  const [e] = await tx.select().from(enrolments).where(and(eq(enrolments.universityId, uni(actor)), eq(enrolments.id, enrolmentId))).for("update");
  if (!e) throw new NotFoundError("Seat");
  const { batch, target } = await loadBatch(tx, uni(actor), e.batchId);
  assertCan(actor, "user.admit", target);
  const [student] = await tx.select({ name: users.name }).from(users).where(eq(users.id, e.userId));
  return { e, batch, name: student?.name ?? "This student" };
}

/** A pending request to switch out of this seat is closed: staff have settled where the student sits. */
async function closeSwitchRequestsTx(tx: Tx, actor: Actor, enrolmentId: string, note: string) {
  await tx
    .update(batchSwitchRequests)
    .set({ status: "cancelled", decidedBy: actor.userId || null, decidedAt: new Date(), decisionNote: note })
    .where(and(eq(batchSwitchRequests.enrolmentId, enrolmentId), eq(batchSwitchRequests.status, "pending")));
}

/**
 * Staff move a student to another batch of the same course, in one action. Needs `user.admit`
 * for the batch's department: an admin anywhere, a HOD in their own department. The seat
 * rules are firm, as for every way into a batch: a full batch is refused, and so is one whose
 * weekly classes overlap a batch the student is already in (`firmClashesTx`, which also locks
 * the student's seats). The refusal says why. Emits `enrolment.switched`.
 */
export async function moveStudentToBatch(actor: Actor, input: { enrolmentId: string; toBatchId: string }): Promise<{ student: string; from: string; to: string }> {
  return withTenant(actor, async (tx) => {
    const { e, batch: from, name } = await managedSeatTx(tx, actor, input.enrolmentId);
    if (!ID_RE.test(input.toBatchId)) throw new NotFoundError("Batch");
    const { batch: to, target } = await loadBatch(tx, uni(actor), input.toBatchId, { lock: true });
    assertCan(actor, "user.admit", target);
    const [course] = await tx.select().from(courses).where(eq(courses.id, e.courseId));
    if (e.status !== "active") throw new ConflictError(`${name} has no seat in ${from.name} now, so there is nothing to move.`, "not_active");
    if (to.id === from.id) throw new ConflictError(`${name} is already in ${to.name}.`, "already_enrolled");
    if (to.courseId !== e.courseId) throw new ValidationError(`A student moves between batches of the same course. Pick another batch of ${course.title}.`);
    if (from.recorded || to.recorded) throw new ValidationError("Recordings have no batch to move between.");
    const today = await universityToday(tx, uni(actor));
    if (to.status !== "open" || to.endDate < today) throw new ConflictError(`${to.name} is not open. Pick a batch that is still running.`, "batch_closed");
    if ((await seatsTaken(tx, to.id)) >= to.seatLimit) throw new ConflictError(`${to.name} is full. Add seats under Seats first, or pick another batch.`, "batch_full");
    // The firm rule: no student in two classes at once. Their place in this course is the one being moved, so it doesn't count.
    const firm = await firmClashesTx(tx, e.userId, to.id, e.courseId);
    if (firm.length > 0) throw clashRefusal(firm, `${name}'s place in ${to.name}`, "A student can't be in two classes at once. Pick a batch at another time.");

    await tx.update(enrolments).set({ batchId: to.id }).where(eq(enrolments.id, e.id));
    await closeSwitchRequestsTx(tx, actor, e.id, `${actor.name} moved ${name} to ${to.name}.`);
    // The move is kept as an approved switch, as a student's own request would be: it is the
    // only record of the day they joined this batch, and attendance reads it so that classes
    // the batch held before then don't count against them.
    await tx.insert(batchSwitchRequests).values({
      universityId: uni(actor),
      enrolmentId: e.id,
      fromBatchId: from.id,
      toBatchId: to.id,
      status: "approved",
      decidedBy: actor.userId || null,
      decidedAt: new Date(),
      decisionNote: `${actor.name} moved ${name} to ${to.name}.`,
    });
    await notify(tx, uni(actor), [e.userId], {
      kind: "switch.approved",
      title: `You've moved to ${to.name} (${course.title})`,
      body: `${actor.name} moved you from ${from.name}. Your timetable is updated.`,
      data: { courseId: course.id, batchId: to.id },
    });
    await audit(tx, actor, "enrolment.move", "enrolment", e.id, { userId: e.userId, fromBatchId: from.id, toBatchId: to.id });
    await emit(tx, actor, "enrolment.switched", { enrolmentId: e.id, userId: e.userId, courseId: e.courseId, fromBatchId: from.id, toBatchId: to.id });
    return { student: name, from: from.name, to: to.name };
  });
}

/**
 * Staff remove a student from a batch: the seat is free again and the enrolment ends (it
 * becomes "cancelled", keeping the day they were enrolled), with the reason kept on it. Attendance, marks, payments and invoices stay as they are, and the
 * student stays a student of the institute. Needs `user.admit` for the batch's department.
 * Emits `enrolment.ended`.
 */
export async function removeFromBatch(actor: Actor, input: { enrolmentId: string; reason: string }): Promise<{ student: string; batch: string }> {
  const reason = (input.reason ?? "").replace(/\s+/g, " ").trim();
  if (reason.length < 3) throw new ValidationError("Say why in a few words. The reason is kept with the student's record.");
  if (reason.length > 300) throw new ValidationError("Keep the reason under 300 characters.");
  return withTenant(actor, async (tx) => {
    const { e, batch, name } = await managedSeatTx(tx, actor, input.enrolmentId);
    if (e.status !== "active") throw new ConflictError(`${name} has no seat in ${batch.name} now.`, "not_active");
    if (batch.recorded) throw new ValidationError("Recordings someone bought are not a seat in a batch. A refund is made from Sales.");
    const [course] = await tx.select().from(courses).where(eq(courses.id, e.courseId));
    // "cancelled", not "ended": "ended" is a course a graduate finished with, which certificates and
    // reports still count. No decision date, so it never reads as a request that was declined
    // (those have one, and never had `enrolledAt`).
    await tx.update(enrolments).set({ status: "cancelled", decidedAt: null, decidedBy: actor.userId || null, decisionNote: reason }).where(eq(enrolments.id, e.id));
    await closeSwitchRequestsTx(tx, actor, e.id, `${actor.name} removed ${name} from ${batch.name}.`);
    await notify(tx, uni(actor), [e.userId], {
      kind: "enrolment.ended",
      title: `You are no longer in ${batch.name} (${course.title})`,
      body: `${actor.name} removed you from the batch. Your attendance, marks and invoices are kept.`,
      data: { courseId: course.id, batchId: batch.id },
    });
    await audit(tx, actor, "enrolment.remove", "enrolment", e.id, { userId: e.userId, batchId: batch.id, reason });
    await emit(tx, actor, "enrolment.ended", { enrolmentId: e.id, userId: e.userId, courseId: e.courseId, reason: "cancelled" });
    return { student: name, batch: batch.name };
  });
}

export type MoveChoice = {
  enrolmentId: string;
  batchId: string;
  batchName: string;
  courseTitle: string;
  /** The other open batches of the same course. */
  batches: { id: string; name: string; timings: string; seatsLeft: number }[];
};

/**
 * The seats of a student that this viewer may move or end, each with the other open batches
 * of its course, for the student page. Empty for anyone who admits nobody.
 */
export async function batchMoveChoices(actor: Actor, userId: string): Promise<MoveChoice[]> {
  const r = reach(actor, "user.admit", uni(actor));
  if (!ID_RE.test(userId) || (!r.all && r.departmentIds.size === 0)) return [];
  return withTenant(actor, async (tx) => {
    const today = await universityToday(tx, uni(actor));
    const seats = await tx
      .select({ id: enrolments.id, courseId: enrolments.courseId, batchId: batches.id, batchName: batches.name, departmentId: batches.departmentId, courseTitle: courses.title })
      .from(enrolments)
      .innerJoin(batches, eq(batches.id, enrolments.batchId))
      .innerJoin(courses, eq(courses.id, enrolments.courseId))
      .where(and(eq(enrolments.universityId, uni(actor)), eq(enrolments.userId, userId), eq(enrolments.status, "active"), eq(batches.recorded, false)))
      .orderBy(asc(courses.title), asc(batches.name));
    const out: MoveChoice[] = [];
    for (const seat of seats.filter((x) => r.all || r.departmentIds.has(x.departmentId))) {
      const others = await tx
        .select()
        .from(batches)
        .where(and(eq(batches.universityId, uni(actor)), eq(batches.courseId, seat.courseId), eq(batches.status, "open"), eq(batches.recorded, false), gte(batches.endDate, today), ne(batches.id, seat.batchId)))
        .orderBy(asc(batches.name));
      const sched = new Map((await scheduledBatches(tx, others.map((b) => b.id))).map((x) => [x.batchId, x]));
      const choices: MoveChoice["batches"] = [];
      for (const b of others) choices.push({ id: b.id, name: b.name, timings: describeSlots(sched.get(b.id)?.slots ?? []), seatsLeft: Math.max(0, b.seatLimit - (await seatsTaken(tx, b.id))) });
      out.push({ enrolmentId: seat.id, batchId: seat.batchId, batchName: seat.batchName, courseTitle: seat.courseTitle, batches: choices });
    }
    return out;
  });
}
