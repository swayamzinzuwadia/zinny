/**
 * Orders paid outside Zinny (v2 first release, step 1). The institute's own website takes
 * the money; Zinny is told afterwards and records a paid order.
 *
 *  - `recordExternalOrder` records the order with the website's own order ID, and gives the
 *    student the seat when a batch came with it. The student has already paid, so nothing
 *    about the seat is an error here: a full batch, a clash with a batch they are already in,
 *    a closed batch or a place they already hold leaves the order without a batch, with the
 *    reason kept on it (`waiting_reason`, `waiting_note`) for staff to sort out.
 *  - `placeExternalOrder` attaches the batch later. Staff are choosing then, so the seat rules
 *    are firm: a full or clashing batch is refused and they pick another.
 *  - The same website order ID twice changes nothing: the first order is returned.
 *  - No Zinny GST invoice unless the caller asks; the website has usually invoiced already.
 *
 * Orders written here have `channel = 'website'`, `gateway = 'website'` and are paid from the
 * start. An order without a batch has no enrolment.
 */
import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { batches, courses, enrolments, invoices, orders, students, universities } from "@/db/schema";
import { assertCan, type Actor } from "../authz/engine";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError, isUniqueViolation } from "../errors";
import { emit } from "../events";
import { clashSentence } from "../lib/clashes";
import { formatDate, todayIn } from "../lib/dates";
import { audit, withTenant } from "../tenant";
import { loadBatch, seatsTaken } from "./batches";
import { expireStaleHolds, firmClashesTx } from "./enrolment";
import { issueInvoice } from "./finance";
import { notify, settleNotifications } from "./notifications";
import { addStudentDepartmentsTx, ensureStudentRoleTx } from "./students";
import { wasErasedTx } from "./student-records";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uni(actor: Actor) {
  if (!actor.universityId) throw new ForbiddenError("No institute selected.");
  return actor.universityId;
}

/** Why a paid order has no seat yet. */
export type WaitingReason = "no_batch" | "batch_full" | "clash" | "already_enrolled" | "batch_closed";

export type ExternalOrderInput = {
  /** The institute's record of the student (`students.id`). */
  studentId: string;
  courseId: string;
  /** The batch already chosen for them. Left out or null, the order waits for staff to choose. */
  batchId?: string | null;
  /** Integer paise. `totalPaise` must be `basePaise + gstPaise`. */
  basePaise: number;
  gstPaise: number;
  totalPaise: number;
  /** The website's own order ID. Unique per institute. */
  externalRef: string;
  paidAt: Date;
  /** The website's payment reference, when it sent one. */
  paymentRef?: string | null;
  /** Issue a Zinny GST invoice for this order. Off by default: the website has usually invoiced already. */
  issueInvoice?: boolean;
};

export type ExternalOrderResult = {
  orderId: string;
  /** False when this website order ID was recorded before, or the order was only given its batch now. */
  created: boolean;
  enrolmentId: string | null;
  batchId: string | null;
  /** Why the student has no seat yet; null once they have one. */
  waiting: { reason: WaitingReason; note: string } | null;
  invoiceNumber: string | null;
};

type OrderRow = typeof orders.$inferSelect;

async function resultOf(tx: Tx, order: OrderRow, created: boolean): Promise<ExternalOrderResult> {
  const [inv] = await tx.select({ number: invoices.number }).from(invoices).where(eq(invoices.orderId, order.id));
  return {
    orderId: order.id,
    created,
    enrolmentId: order.enrolmentId,
    batchId: order.batchId,
    waiting: order.waitingReason ? { reason: order.waitingReason as WaitingReason, note: order.waitingNote ?? "" } : null,
    invoiceNumber: inv?.number ?? null,
  };
}

async function universityToday(tx: Tx, universityId: string) {
  const [u] = await tx.select({ tz: universities.timezone }).from(universities).where(eq(universities.id, universityId));
  return todayIn(u?.tz ?? "Asia/Kolkata");
}

type Seat = { ok: true; batch: typeof batches.$inferSelect; live: typeof enrolments.$inferSelect | null } | { ok: false; reason: WaitingReason; note: string };

/**
 * Whether this student can take a seat in this batch now, by the seat rules: one seat per
 * course, never over the seat limit, no two batches at the same time. Locks the batch row.
 * `byStaff` follows the rule for staff adding a student (any batch still running); a website
 * order goes only into a batch that is open.
 */
async function seatFor(tx: Tx, actor: Actor, student: { userId: string; name: string }, course: typeof courses.$inferSelect, batchId: string, byStaff: boolean): Promise<Seat> {
  if (!UUID.test(batchId)) throw new NotFoundError("Batch");
  const { batch } = await loadBatch(tx, uni(actor), batchId, { lock: true });
  if (batch.courseId !== course.id) throw new ValidationError(`${batch.name} belongs to another course. Pick a batch of ${course.title}.`);
  if (batch.recorded) throw new ValidationError("Recorded lessons have no classes to place a student in. Pick a batch with live classes.");
  const today = await universityToday(tx, uni(actor));
  if (batch.status === "archived" || batch.endDate < today || (!byStaff && batch.status !== "open")) {
    return { ok: false, reason: "batch_closed", note: batch.endDate < today ? `${batch.name} ended on ${formatDate(batch.endDate)}.` : `${batch.name} is not open for new students.` };
  }
  await expireStaleHolds(tx, { batchId: batch.id });
  await expireStaleHolds(tx, { userId: student.userId });
  const [live] = await tx
    .select()
    .from(enrolments)
    .where(and(eq(enrolments.userId, student.userId), eq(enrolments.courseId, course.id), inArray(enrolments.status, ["held", "active", "completed", "requested", "approved"])));
  if (live?.status === "active" || live?.status === "completed") {
    const [other] = await tx.select({ name: batches.name }).from(batches).where(eq(batches.id, live.batchId));
    return { ok: false, reason: "already_enrolled", note: `${student.name} already studies ${course.title} in ${other?.name ?? "another batch"}.` };
  }
  // An accepted seat or a hold in this very batch already counts as taken.
  const ownSeat = !!live && live.batchId === batch.id && (live.status === "approved" || live.status === "held");
  if (!ownSeat && (await seatsTaken(tx, batch.id)) >= batch.seatLimit) return { ok: false, reason: "batch_full", note: `${batch.name} is full.` };
  const clashes = await firmClashesTx(tx, student.userId, batch.id, course.id);
  if (clashes.length > 0) return { ok: false, reason: "clash", note: clashSentence(clashes, batch.name) };
  return { ok: true, batch, live: live ?? null };
}

/** Gives the seat: the enrolment, the department, the notice and the event. The caller has checked `seatFor`. */
async function takeSeat(tx: Tx, actor: Actor, student: { userId: string; name: string }, course: typeof courses.$inferSelect, seat: Extract<Seat, { ok: true }>) {
  const { batch, live } = seat;
  if (live) {
    // A request, an accepted seat or an unpaid hold in this course gives way to the place they paid for.
    await tx.update(enrolments).set({ status: "cancelled", decidedAt: null, decidedBy: null, decisionNote: null }).where(eq(enrolments.id, live.id));
    if (live.status === "held") await tx.update(orders).set({ status: "expired" }).where(and(eq(orders.enrolmentId, live.id), eq(orders.status, "pending")));
    if (live.status === "requested") await settleNotifications(tx, { kind: "enrolment.requested", key: "enrolmentId", id: live.id }, `${student.name} paid on the website and was placed in ${batch.name}.`);
    await audit(tx, actor, "enrolment.request_cancel", "enrolment", live.id, { movedTo: batch.id, byWebsiteOrder: true });
  }
  await addStudentDepartmentsTx(tx, actor, student.userId, [batch.departmentId]);
  const [e] = await tx
    .insert(enrolments)
    .values({ universityId: uni(actor), userId: student.userId, courseId: course.id, batchId: batch.id, status: "active", enrolledAt: new Date(), decidedAt: new Date(), decidedBy: actor.userId || null })
    .returning();
  const today = await universityToday(tx, uni(actor));
  await notify(tx, uni(actor), [student.userId], {
    kind: "enrolment.confirmed",
    title: `You're enrolled in ${course.title}`,
    body: batch.startDate > today ? `${batch.name} starts on ${formatDate(batch.startDate)}. It's on your timetable.` : `${batch.name} is on your timetable now.`,
    data: { courseId: course.id, batchId: batch.id },
  });
  await emit(tx, actor, "enrolment.confirmed", { enrolmentId: e.id, userId: student.userId, courseId: course.id, batchId: batch.id });
  return e;
}

function checkInput(input: ExternalOrderInput) {
  const externalRef = (input.externalRef ?? "").trim();
  if (!externalRef) throw new ValidationError("Send the website's own order ID with the order.");
  if (externalRef.length > 200) throw new ValidationError("The website's order ID is too long. Keep it under 200 characters.");
  for (const v of [input.basePaise, input.gstPaise, input.totalPaise]) {
    if (!Number.isSafeInteger(v) || v < 0 || v > 2_000_000_000) throw new ValidationError("Each amount must be a whole number of paise, zero or more.");
  }
  if (input.totalPaise !== input.basePaise + input.gstPaise) throw new ValidationError("The amounts don't add up: the total must be the price plus the tax.");
  if (!(input.paidAt instanceof Date) || Number.isNaN(input.paidAt.getTime())) throw new ValidationError("Send the date and time the order was paid.");
  if (input.paidAt.getTime() > Date.now() + 86_400_000) throw new ValidationError("The paid time is in the future. Send when the order was really paid.");
  if (!UUID.test(input.studentId)) throw new NotFoundError("Student");
  if (!UUID.test(input.courseId)) throw new NotFoundError("Course");
  return externalRef;
}

/**
 * `recordExternalOrder` inside a transaction the caller already holds, so a keyed API route
 * can do its whole work in one `withTenant` (contracts.md section 11). Permission is the
 * caller's job (`finance.manage`). A unique violation thrown from here (two requests for the
 * same order, or for the student's one seat in the course) ends the caller's transaction:
 * run the whole transaction once more, as `recordExternalOrder` does.
 */
export async function recordExternalOrderTx(tx: Tx, actor: Actor, input: ExternalOrderInput): Promise<ExternalOrderResult> {
  const externalRef = checkInput(input);
  const [student] = await tx.select().from(students).where(and(eq(students.universityId, uni(actor)), eq(students.id, input.studentId)));
  if (!student) throw new NotFoundError("Student");
  // An order never makes a person whose details were erased at their request a student again.
  if (student.status === "left" && (await wasErasedTx(tx, uni(actor), student.id))) {
    throw new ConflictError("This student asked your institute to erase their details, so Zinny keeps none for them. If they join again, ask them to sign up afresh with your institute.", "student_erased");
  }
  const [before] = await tx.select().from(orders).where(and(eq(orders.universityId, uni(actor)), eq(orders.externalRef, externalRef)));
  if (before) {
    if (before.userId !== student.userId || before.courseId !== input.courseId || before.totalPaise !== input.totalPaise) {
      throw new ConflictError(`The website order ID ${externalRef} was already used for a different order. Each order needs its own ID.`, "external_ref_reused");
    }
    return resultOf(tx, before, false);
  }
  const [course] = await tx.select().from(courses).where(eq(courses.id, input.courseId));
  if (!course) throw new NotFoundError("Course");
  const who = { userId: student.userId, name: student.displayName };

  // Paying on the website makes them a student here, if they weren't one already.
  await ensureStudentRoleTx(tx, actor, student.userId, { source: "website" });
  const seat: Seat = input.batchId ? await seatFor(tx, actor, who, course, input.batchId, false) : { ok: false, reason: "no_batch", note: "No batch was chosen for this order yet." };
  const enrolment = seat.ok ? await takeSeat(tx, actor, who, course, seat) : null;

  const [order] = await tx
    .insert(orders)
    .values({
      universityId: uni(actor),
      userId: student.userId,
      courseId: course.id,
      batchId: seat.ok ? seat.batch.id : null,
      enrolmentId: enrolment?.id ?? null,
      basePaise: input.basePaise,
      gstPaise: input.gstPaise,
      totalPaise: input.totalPaise,
      status: "paid",
      gateway: "website",
      gatewayPaymentId: input.paymentRef?.trim().slice(0, 200) || null,
      paidAt: input.paidAt,
      channel: "website",
      externalRef,
      waitingReason: seat.ok ? null : seat.reason,
      waitingNote: seat.ok ? null : seat.note,
    })
    .returning();
  const invoice = input.issueInvoice ? await issueInvoice(tx, order.id) : null;
  await audit(tx, actor, "order.external_record", "order", order.id, {
    externalRef,
    studentId: student.id,
    courseId: course.id,
    batchId: order.batchId,
    totalPaise: order.totalPaise,
    waiting: order.waitingReason,
    invoice: invoice?.number ?? null,
  });
  await emit(tx, actor, "payment.confirmed", {
    orderId: order.id,
    userId: student.userId,
    courseId: course.id,
    batchId: order.batchId,
    totalPaise: order.totalPaise,
    invoiceNumber: invoice?.number ?? null,
  });
  return resultOf(tx, order, true);
}

/**
 * Records a paid order that arrived from the institute's website. Needs `finance.manage`
 * (Institute Admin, Accounts and fees, or the website connection's own key).
 *
 * With a batch, the student is enrolled at once and `enrolment.confirmed` goes out. Whatever
 * happens to the seat, the order is recorded as paid and `payment.confirmed` goes out (with
 * no batch and no invoice number where there is none).
 */
export async function recordExternalOrder(actor: Actor, input: ExternalOrderInput): Promise<ExternalOrderResult> {
  assertCan(actor, "finance.manage", { universityId: uni(actor) });
  checkInput(input);
  const run = () => withTenant(actor, (tx) => recordExternalOrderTx(tx, actor, input));
  try {
    return await run();
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // Two requests for the same order raced; the other one's order is the answer. (A race for
    // the student's one seat in the course ends here too: the second try finds the seat taken.)
    return run();
  }
}

/**
 * Gives a waiting website order its batch. Needs `user.admit` for the batch (admins, and the
 * HOD of its department), as placing any student does. The seat rules are firm here: a full
 * batch or one that clashes with a batch the student is already in is refused with the
 * reason, and staff pick another.
 */
export async function placeExternalOrder(actor: Actor, input: { orderId: string; batchId: string }): Promise<ExternalOrderResult> {
  return withTenant(actor, (tx) => placeExternalOrderTx(tx, actor, input)).catch((err) => {
    if (isUniqueViolation(err)) throw new ConflictError("That student already has a place in this course.", "already_enrolled");
    throw err;
  });
}

/**
 * `placeExternalOrder` inside a transaction the caller already holds. It checks `user.admit`
 * for the batch itself. A unique violation thrown from here means the student already holds a
 * place in the course; the caller's transaction is over by then.
 */
export async function placeExternalOrderTx(tx: Tx, actor: Actor, input: { orderId: string; batchId: string }): Promise<ExternalOrderResult> {
  if (!UUID.test(input.orderId)) throw new NotFoundError("Order");
  const [order] = await tx.select().from(orders).where(and(eq(orders.universityId, uni(actor)), eq(orders.id, input.orderId))).for("update");
  if (!order) throw new NotFoundError("Order");
  if (!UUID.test(input.batchId)) throw new NotFoundError("Batch");
  const { target } = await loadBatch(tx, uni(actor), input.batchId);
  assertCan(actor, "user.admit", target);
  if (order.enrolmentId) throw new ConflictError("This order already has its seat.", "already_placed");
  if (order.status !== "paid") throw new ConflictError("Only a paid order can be given a seat.", "not_paid");
  const [course] = await tx.select().from(courses).where(eq(courses.id, order.courseId));
  const [student] = await tx.select().from(students).where(and(eq(students.universityId, uni(actor)), eq(students.userId, order.userId)));
  const who = { userId: order.userId, name: student?.displayName ?? "This student" };
  const seat = await seatFor(tx, actor, who, course, input.batchId, true);
  if (!seat.ok) throw new ConflictError(seat.reason === "batch_full" ? `${seat.note} Add seats to the batch first, or pick another batch.` : seat.note, seat.reason);
  await ensureStudentRoleTx(tx, actor, order.userId, { source: "website" });
  const enrolment = await takeSeat(tx, actor, who, course, seat);
  const [after] = await tx
    .update(orders)
    .set({ batchId: seat.batch.id, enrolmentId: enrolment.id, waitingReason: null, waitingNote: null })
    .where(eq(orders.id, order.id))
    .returning();
  await audit(tx, actor, "order.external_place", "order", order.id, { batchId: seat.batch.id, enrolmentId: enrolment.id, userId: order.userId });
  return resultOf(tx, after, false);
}
