/**
 * "Send an order": the institute's website tells Zinny that a student paid for a course there.
 *
 * The order names the website's own course. Zinny finds that course in `conn_courses`, or
 * records it the first time it is seen (so it appears on the settings page by itself), and
 * then decides by rule:
 *
 *  - The course is matched to a batch, the amount paid equals the fee, the batch has a free
 *    seat and doesn't clash with a batch the student is in: the student is placed.
 *  - Anything else: the student has paid, so nothing is refused. They wait in Arrivals with
 *    one reason: not matched, amount differs, batch full, or clashes with a named batch
 *    (and, rarely, the two reasons core adds: the batch has closed, or they already study
 *    the course).
 *
 * A matched course means a Zinny course is known, so the order is recorded in core at once
 * (`recordExternalOrderTx`), with or without its seat. An unmatched course has no Zinny
 * course yet, and a Zinny order must name one, so the order is held in `conn_orders` until
 * staff choose a batch in Arrivals.
 *
 * The same website order ID twice changes nothing and answers with how the order stands now.
 * Everything runs in one `withTenant`, so a test key's call is rolled back whole.
 */
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { batches, courses, orders } from "@/db/schema";
import { assertCan, audit, recordExternalOrderTx, withTenant, type Actor } from "@/server/core";
import { AppError, ConflictError, ForbiddenError, ValidationError, isUniqueViolation } from "@/server/errors";
import { logEventTx, maskRef, rupees } from "./events";
import { connCourses, connEvents, connOrders } from "./schema";
import { SIGNED_UP, assertConnection, cleanRef, sendStudentTx, studentByRefTx } from "./students";

function uni(actor: Actor) {
  if (!actor.universityId) throw new ForbiddenError("No institute selected.");
  return actor.universityId;
}

export type SendOrderInput = {
  /** The website's ID of the student, as sent with "send a student". */
  studentRef: string;
  /** The website's own ID and name for the course that was bought. */
  courseId: string;
  courseName: string;
  /** What the student paid in all, tax included. Integer paise. */
  amountPaise: number;
  /** The tax inside that amount. Integer paise; 0 when the website doesn't split it. */
  taxPaise?: number;
  /** The payment gateway's reference. */
  paymentRef?: string | null;
  paidAt: Date;
};

export type WaitReason = "not_matched" | "amount_differs" | "batch_full" | "clash" | "already_enrolled" | "batch_closed";

export type SendOrderResult = {
  ref: string;
  /** False when this order ID was sent before. */
  created: boolean;
  status: "placed" | "waiting";
  /** The same in a sentence. */
  message: string;
  student: { ref: string; studentId: string };
  /** The batch the student now sits in. */
  batch: { id: string; name: string; course: string } | null;
  /** Why the student has no seat yet. They are in Arrivals for staff to place. */
  waiting: { reason: WaitReason; message: string } | null;
  /** Only with a test key, when the answer stands for a student who isn't saved. */
  note?: string;
};

/**
 * Whether what was paid is the course's fee: the fee is met by the price before tax or by
 * the total (some websites charge the fee with tax inside it). A course with no fee set in
 * Zinny is never a mismatch.
 */
export function feeMatches(pricePaise: number, basePaise: number, totalPaise: number) {
  return pricePaise === 0 || basePaise === pricePaise || totalPaise === pricePaise;
}

type CourseRow = typeof connCourses.$inferSelect;

/** How a recorded order stands now: placed, or waiting with its reason. */
async function standingTx(tx: Tx, held: typeof connOrders.$inferSelect, course: CourseRow): Promise<Pick<SendOrderResult, "status" | "batch" | "waiting">> {
  const unmatched = (): Pick<SendOrderResult, "status" | "batch" | "waiting"> => ({
    status: "waiting",
    batch: null,
    waiting: {
      reason: "not_matched",
      message: course.decidedAt && !course.batchId ? `You chose to place students of ${course.name} yourself.` : `${course.name} isn't matched to a batch yet.`,
    },
  });
  if (!held.orderId) return unmatched();
  const [order] = await tx.select().from(orders).where(eq(orders.id, held.orderId));
  if (!order) return unmatched();
  if (order.enrolmentId && order.batchId) {
    const [b] = await tx.select({ id: batches.id, name: batches.name, course: courses.title }).from(batches).innerJoin(courses, eq(courses.id, batches.courseId)).where(eq(batches.id, order.batchId));
    return { status: "placed", batch: b ?? null, waiting: null };
  }
  if (order.waitingReason === "no_batch" || !order.waitingReason) {
    const [c] = await tx.select({ price: courses.pricePaise, title: courses.title }).from(courses).where(eq(courses.id, order.courseId));
    if (c && !feeMatches(c.price, order.basePaise, order.totalPaise)) {
      return { status: "waiting", batch: null, waiting: { reason: "amount_differs", message: `Paid ${rupees(order.totalPaise)}. The fee is ${rupees(c.price)}.` } };
    }
    return unmatched();
  }
  return { status: "waiting", batch: null, waiting: { reason: order.waitingReason as WaitReason, message: order.waitingNote ?? "No seat yet." } };
}

/** "Send an order" inside the caller's transaction. Permission is the caller's job. */
export async function sendOrderTx(tx: Tx, actor: Actor, rawRef: string, input: SendOrderInput): Promise<SendOrderResult> {
  const ref = cleanRef(rawRef, "order");
  const studentRef = cleanRef(input.studentRef, "student");
  const courseExternalId = cleanRef(input.courseId, "course");
  // Braces would read as a placeholder in the sentence kept about this order.
  const courseName = input.courseName.replace(/[{}]/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (courseName.length < 1) throw new ValidationError("Send the course's name as it appears on your website.");
  const total = input.amountPaise;
  const gst = input.taxPaise ?? 0;
  for (const v of [total, gst]) {
    if (!Number.isSafeInteger(v) || v < 0 || v > 2_000_000_000) throw new ValidationError("Each amount must be a whole number of paise, zero or more.");
  }
  if (gst > total) throw new ValidationError("The tax can't be more than the amount paid. amount_paise is the total, tax included.");
  const base = total - gst;
  if (!(input.paidAt instanceof Date) || Number.isNaN(input.paidAt.getTime())) throw new ValidationError("Send the date and time the order was paid.");
  if (input.paidAt.getTime() > Date.now() + 86_400_000) throw new ValidationError("The paid time is in the future. Send when the order was really paid.");

  let student = await studentByRefTx(tx, uni(actor), studentRef);
  let note: string | undefined;
  if (!student && actor.dryRun) {
    // A student sent with a test key was not saved, so a test order would never find them.
    // The answer then says what would happen to a student who had just signed up; the
    // stand-in is rolled back with everything else this call does.
    await sendStudentTx(tx, actor, studentRef, { name: "A new student", email: `test-${randomUUID()}@zinny.invalid` });
    student = await studentByRefTx(tx, uni(actor), studentRef);
    note = `There is no student ${studentRef} yet, because a test key saves nothing. This answer is for a student who has just signed up. With a live key, send the student first.`;
  }
  if (!student) throw new AppError(`There is no student ${studentRef} yet. Send the student first (PUT /api/v1/students/${studentRef}), then the order.`, "student_not_found", 404);
  const who = { ref: studentRef, studentId: student.studentNo };

  // The same order ID again: nothing changes, and the answer is how the order stands now.
  const [before] = await tx.select().from(connOrders).where(and(eq(connOrders.universityId, uni(actor)), eq(connOrders.externalRef, ref)));
  if (before) {
    const [itsCourse] = await tx.select().from(connCourses).where(eq(connCourses.id, before.connCourseId));
    if (before.studentId !== student.id || itsCourse?.externalId !== courseExternalId || before.totalPaise !== total) {
      throw new ConflictError(`The order ID ${ref} was already used for a different order. Each order needs its own ID.`, "external_ref_reused");
    }
    const now = await standingTx(tx, before, itsCourse);
    return { ref, created: false, ...now, message: now.status === "placed" ? `${student.displayName} is placed in ${now.batch?.course}, ${now.batch?.name}.` : `${student.displayName} is waiting in Arrivals. ${now.waiting?.message}`, student: who };
  }

  // The website's course: found, or recorded now so it appears on the settings page by itself.
  const [course] = await tx
    .insert(connCourses)
    .values({ universityId: uni(actor), externalId: courseExternalId, name: courseName, orderCount: 1, firstOrderAt: input.paidAt, lastOrderAt: input.paidAt })
    .onConflictDoUpdate({
      target: [connCourses.universityId, connCourses.externalId],
      set: { name: courseName, orderCount: sql`${connCourses.orderCount} + 1`, lastOrderAt: sql`greatest(${connCourses.lastOrderAt}, excluded.last_order_at)`, firstOrderAt: sql`least(${connCourses.firstOrderAt}, excluded.first_order_at)` },
    })
    .returning();

  const matched = course.batchId
    ? (await tx.select({ batch: batches, course: courses }).from(batches).innerJoin(courses, eq(courses.id, batches.courseId)).where(eq(batches.id, course.batchId)))[0]
    : undefined;

  let orderId: string | null = null;
  let placedIn: SendOrderResult["batch"] = null;
  let waiting: SendOrderResult["waiting"] = null;
  if (!matched) {
    waiting = {
      reason: "not_matched",
      message: course.decidedAt ? `You chose to place students of ${courseName} yourself.` : `${courseName} isn't matched to a batch yet.`,
    };
  } else {
    const feeOk = feeMatches(matched.course.pricePaise, base, total);
    const recorded = await recordExternalOrderTx(tx, actor, {
      studentId: student.id,
      courseId: matched.course.id,
      batchId: feeOk ? matched.batch.id : null,
      basePaise: base,
      gstPaise: gst,
      totalPaise: total,
      externalRef: ref,
      paidAt: input.paidAt,
      paymentRef: input.paymentRef ?? null,
    });
    orderId = recorded.orderId;
    if (recorded.enrolmentId && recorded.batchId) {
      const [b] = await tx.select({ id: batches.id, name: batches.name, course: courses.title }).from(batches).innerJoin(courses, eq(courses.id, batches.courseId)).where(eq(batches.id, recorded.batchId));
      placedIn = b;
    } else if (!feeOk) {
      waiting = { reason: "amount_differs", message: `Paid ${rupees(total)}. The fee is ${rupees(matched.course.pricePaise)}.` };
    } else {
      const reason = recorded.waiting?.reason === "no_batch" || !recorded.waiting ? "not_matched" : recorded.waiting.reason;
      waiting = { reason, message: recorded.waiting?.note ?? "No seat yet." };
    }
  }

  const [held] = await tx
    .insert(connOrders)
    .values({ universityId: uni(actor), externalRef: ref, studentId: student.id, connCourseId: course.id, basePaise: base, gstPaise: gst, totalPaise: total, paidAt: input.paidAt, paymentRef: input.paymentRef?.trim().slice(0, 200) || null, orderId })
    .returning({ id: connOrders.id });
  await audit(tx, actor, "connect.order", "conn_order", held.id, { ref: maskRef(ref), studentId: student.id, connCourseId: course.id, orderId, totalPaise: total, waiting: waiting?.reason ?? null });

  // "Signed up and paid" reads as one piece of news when the order follows the sign-up.
  const signedUp = await tx
    .delete(connEvents)
    .where(and(eq(connEvents.universityId, uni(actor)), eq(connEvents.studentId, student.id), eq(connEvents.kind, "student"), eq(connEvents.sentence, SIGNED_UP)))
    .returning({ id: connEvents.id });
  const paid = signedUp.length > 0 ? `{student} signed up and paid ${rupees(total)} for ${courseName}.` : `{student} paid ${rupees(total)} for ${courseName}.`;
  // Core's note for "already studies it" names the student; the sentence kept here never does.
  const outcome = placedIn
    ? `Placed in ${placedIn.course}, ${placedIn.name}.`
    : `Waiting in Arrivals: ${waiting!.reason === "already_enrolled" ? `they already study ${matched?.course.title ?? "this course"}.` : lowerFirst(waiting!.message)}`;
  await logEventTx(tx, actor, {
    kind: "order",
    ok: true,
    sentence: `${paid} ${outcome.replace(/[{}]/g, "")}`,
    studentId: student.id,
    payload: { ref, student_ref: studentRef, course_id: courseExternalId, course_name: courseName, amount_paise: total, tax_paise: gst, payment_ref: input.paymentRef ?? null, paid_at: input.paidAt.toISOString() },
  });

  return {
    ref,
    created: true,
    status: placedIn ? "placed" : "waiting",
    message: placedIn ? `${student.displayName} is placed in ${placedIn.course}, ${placedIn.name}.` : `${student.displayName} is waiting in Arrivals. ${waiting!.message}`,
    student: who,
    batch: placedIn,
    waiting,
    ...(note ? { note } : {}),
  };
}

/** Keeps a name that starts the note ("Weekend is full.") and lowers a plain word ("Paid ₹20,000…"). */
function lowerFirst(s: string) {
  return /^(Paid|You|No) /.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

/**
 * "Send an order". Needs `connection.manage` and `finance.manage` (the website's key, or an
 * Institute Admin). Two requests for the same order at the same moment are settled by the
 * unique order ID: the one that lost runs once more and finds the other's order.
 */
export async function sendOrder(actor: Actor, ref: string, input: SendOrderInput): Promise<SendOrderResult> {
  assertConnection(actor);
  assertCan(actor, "finance.manage", { universityId: uni(actor) });
  const run = () => withTenant(actor, (tx) => sendOrderTx(tx, actor, ref, input));
  try {
    return await run();
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    return run();
  }
}


