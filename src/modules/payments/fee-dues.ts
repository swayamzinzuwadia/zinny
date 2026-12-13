/**
 * Dues (v2 fees, part 3): what each student owes for a seat, instalment by instalment.
 *
 *  - A student who gets a seat in a batch whose course has a fee plan gets one due per
 *    instalment (`enrolment.confirmed`), copied from the plan in force then. Staff can do
 *    the same by hand for anyone seated before the plan ("Set up fees").
 *  - A payment at the desk clears a due: it issues a receipt (a Course fees invoice, marked
 *    paid) for the amount less any concession, plus any late fee, with the due's GST.
 *  - A due can be waived with a reason, and the student reminded.
 *  - Concessions, from Zinny's concession types and within the limits in force, take an
 *    amount off the open instalments from the last one back.
 *
 * Reading needs `finance.view`; anything that changes money `finance.manage`. A learner
 * reads their own dues (`self.view_invoices`). Every write is audited.
 */
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { batches, courses, enrolments, orders, roleAssignments, students, users } from "@/db/schema";
import { assertCan, audit, can, feeRulesFor, listConcessionTypes, notify, todayIn, withTenant, type Actor } from "@/server/core";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { COURSE_FEES_ID } from "./categories";
import { feePlanForSeatTx } from "./fee-plans";
import { UUID_RE, dayIn, uni, universityRow } from "./internal";
import { createManualInvoiceTx, recordManualPaymentTx } from "./manual-invoices";
import { inr, invoiceAmounts } from "./money";
import { payFeeConcessions, payFeeDues, payManualInvoices } from "./schema";

export type DueStatus = "open" | "paid" | "waived";

export type DueRow = {
  id: string;
  enrolmentId: string;
  userId: string;
  /** The student record's id (the student page's address), when there is one. */
  studentId: string | null;
  studentName: string;
  studentNo: string | null;
  courseId: string;
  courseTitle: string;
  batchId: string;
  batchName: string;
  position: number;
  ofCount: number;
  amountPaise: number;
  concessionPaise: number;
  lateFeePaise: number;
  gstRateBp: number;
  /** What the student pays now: the amount less the concession plus the late fee, with GST. */
  payablePaise: number;
  dueOn: string;
  status: DueStatus;
  overdue: boolean;
  paidOn: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
  waivedReason: string | null;
  lastRemindedOn: string | null;
};

export const DUE_REMINDER_KIND = "payments.fee_due_reminder";

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * What is taxed on a due now, and the total with GST, worked out as the receipt will be (within
 * the state). `gstOn`: whether the institute charges GST today; a receipt charges none when it
 * doesn't, whatever rate the due was made with.
 */
export function duePayable(d: { amountPaise: number; concessionPaise: number; lateFeePaise: number; gstRateBp: number }, gstOn = true) {
  const taxable = d.amountPaise - d.concessionPaise + d.lateFeePaise;
  if (taxable <= 0) return { taxablePaise: 0, totalPaise: 0 };
  const a = invoiceAmounts({ lines: [{ quantity: 1, unitPricePaise: taxable }], discountPaise: 0, gstRateBp: gstOn ? d.gstRateBp : 0, intraState: true });
  return { taxablePaise: taxable, totalPaise: a.totalPaise };
}

/* ─────────────────────────── Making dues ─────────────────────────── */

export type Seat = { enrolmentId: string; userId: string; courseId: string; batchId: string; seatDate: string };

/**
 * The dues for a seat, from the plan in force for its batch, inside the caller's transaction.
 * Nothing when the seat already has dues, is self-paced (a marketplace seat), has no plan, or
 * was paid for by an order (checkout, the website): that price was the student's price for
 * the seat, whatever the plan says. Returns how many were made.
 */
export async function createDuesForSeatTx(tx: Tx, actor: Actor, seat: Seat): Promise<number> {
  const [batch] = await tx.select({ recorded: batches.recorded }).from(batches).where(eq(batches.id, seat.batchId));
  if (!batch || batch.recorded) return 0;
  const [had] = await tx.select({ n: sql<number>`count(*)::int` }).from(payFeeDues).where(eq(payFeeDues.enrolmentId, seat.enrolmentId));
  if (had.n > 0) return 0;
  const plan = await feePlanForSeatTx(tx, seat.courseId, seat.batchId);
  if (!plan) return 0;
  const [paid] = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.enrolmentId, seat.enrolmentId), eq(orders.status, "paid")))
    .limit(1);
  if (paid) return 0;
  const rows = plan.instalments.map((x, i) => ({
    universityId: uni(actor),
    enrolmentId: seat.enrolmentId,
    userId: seat.userId,
    courseId: seat.courseId,
    planId: plan.id,
    position: i + 1,
    ofCount: plan.instalments.length,
    amountPaise: x.amountPaise,
    gstRateBp: plan.gstRateBp,
    // A fixed date before the seat falls due on the student's first day.
    dueOn: plan.schedule === "dates" ? (x.dueOn! < seat.seatDate ? seat.seatDate : x.dueOn!) : addDays(seat.seatDate, x.afterDays ?? 0),
    createdBy: actor.userId || null,
  }));
  const made = await tx.insert(payFeeDues).values(rows).onConflictDoNothing().returning({ id: payFeeDues.id });
  if (made.length === 0) return 0;
  await audit(tx, actor, "fees.dues_create", "enrolment", seat.enrolmentId, {
    userId: seat.userId,
    planId: plan.id,
    instalments: rows.map((r) => ({ amountPaise: r.amountPaise, dueOn: r.dueOn })),
    totalPaise: rows.reduce((n, r) => n + r.amountPaise, 0),
  });
  return made.length;
}

/** A seat's start, as a date in the institute's time zone: when it was given, or today. */
export async function seatOf(tx: Tx, enrolmentId: string): Promise<Seat & { status: string }> {
  const [e] = UUID_RE.test(enrolmentId)
    ? await tx
        .select({ id: enrolments.id, userId: enrolments.userId, courseId: enrolments.courseId, batchId: enrolments.batchId, status: enrolments.status, enrolledAt: enrolments.enrolledAt })
        .from(enrolments)
        .where(eq(enrolments.id, enrolmentId))
    : [];
  if (!e) throw new NotFoundError("Seat");
  const tz = (await universityRow(tx)).timezone;
  return { enrolmentId: e.id, userId: e.userId, courseId: e.courseId, batchId: e.batchId, status: e.status, seatDate: e.enrolledAt ? dayIn(tz, e.enrolledAt) : todayIn(tz) };
}

/** "Set up fees" on the student page: dues for a seat given before its course had a plan. Needs `finance.manage`. */
export async function setUpFees(actor: Actor, enrolmentId: string): Promise<number> {
  assertCan(actor, "finance.manage", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const seat = await seatOf(tx, enrolmentId);
    if (seat.status !== "active" && seat.status !== "completed") throw new ValidationError("Only a seat the student holds can have fees set up.");
    const [batch] = await tx.select({ recorded: batches.recorded }).from(batches).where(eq(batches.id, seat.batchId));
    if (batch?.recorded) throw new ValidationError("A self-paced seat is paid at checkout, so it has no instalments.");
    // Set up late, instalments count from today, so an old seat doesn't owe everything at once.
    const today = todayIn((await universityRow(tx)).timezone);
    if (seat.seatDate < today) seat.seatDate = today;
    const [had] = await tx.select({ n: sql<number>`count(*)::int` }).from(payFeeDues).where(eq(payFeeDues.enrolmentId, seat.enrolmentId));
    if (had.n > 0) throw new ConflictError("This seat's fees are already set up.", "dues_exist");
    if (!(await feePlanForSeatTx(tx, seat.courseId, seat.batchId))) throw new ValidationError("This course has no fee plan. Add one in Finance, Fees first.");
    const made = await createDuesForSeatTx(tx, actor, seat);
    if (made === 0) throw new ConflictError("An order paid for this seat (at checkout or on your website), so it owes no instalments.", "paid_by_order");
    return made;
  });
}

/* ─────────────────────────── Reading ─────────────────────────── */

const dueColumns = {
  id: payFeeDues.id,
  enrolmentId: payFeeDues.enrolmentId,
  userId: payFeeDues.userId,
  userName: users.name,
  studentId: students.id,
  displayName: students.displayName,
  studentNo: students.studentNo,
  courseId: payFeeDues.courseId,
  courseTitle: courses.title,
  batchId: enrolments.batchId,
  batchName: batches.name,
  position: payFeeDues.position,
  ofCount: payFeeDues.ofCount,
  amountPaise: payFeeDues.amountPaise,
  concessionPaise: payFeeDues.concessionPaise,
  lateFeePaise: payFeeDues.lateFeePaise,
  gstRateBp: payFeeDues.gstRateBp,
  dueOn: payFeeDues.dueOn,
  status: payFeeDues.status,
  paidOn: payFeeDues.paidOn,
  invoiceId: payFeeDues.invoiceId,
  invoiceNumber: payManualInvoices.number,
  waivedReason: payFeeDues.waivedReason,
  lastRemindedOn: payFeeDues.lastRemindedOn,
};

function duesQuery(tx: Tx) {
  return tx
    .select(dueColumns)
    .from(payFeeDues)
    .innerJoin(courses, eq(courses.id, payFeeDues.courseId))
    .innerJoin(enrolments, eq(enrolments.id, payFeeDues.enrolmentId))
    .innerJoin(batches, eq(batches.id, enrolments.batchId))
    .innerJoin(users, eq(users.id, payFeeDues.userId))
    .leftJoin(students, and(eq(students.userId, payFeeDues.userId), eq(students.universityId, payFeeDues.universityId)))
    .leftJoin(payManualInvoices, eq(payManualInvoices.id, payFeeDues.invoiceId));
}

type RawDue = Awaited<ReturnType<ReturnType<typeof duesQuery>["execute"]>>[number];
const toDue = (r: RawDue, today: string, gstOn: boolean): DueRow => ({
  id: r.id,
  enrolmentId: r.enrolmentId,
  userId: r.userId,
  studentId: r.studentId ?? null,
  // The institute's copy of the name (rule 11), else the account's.
  studentName: r.displayName ?? r.userName,
  studentNo: r.studentNo ?? null,
  courseId: r.courseId,
  courseTitle: r.courseTitle,
  batchId: r.batchId,
  batchName: r.batchName,
  position: r.position,
  ofCount: r.ofCount,
  amountPaise: r.amountPaise,
  concessionPaise: r.concessionPaise,
  lateFeePaise: r.lateFeePaise,
  gstRateBp: gstOn ? r.gstRateBp : 0,
  payablePaise: duePayable(r, gstOn).totalPaise,
  dueOn: r.dueOn,
  status: r.status,
  overdue: r.status === "open" && r.dueOn < today,
  paidOn: r.paidOn,
  invoiceId: r.invoiceId,
  invoiceNumber: r.invoiceNumber ?? null,
  waivedReason: r.waivedReason,
  lastRemindedOn: r.lastRemindedOn,
});

export type DuesFilter = { status?: DueStatus | "all"; courseId?: string; batchId?: string; when?: "overdue" | "week" | "" };

export type DuesList = {
  rows: DueRow[];
  /** More rows than shown. */
  more: boolean;
  totals: { openPaise: number; openCount: number; overduePaise: number; overdueCount: number; weekPaise: number; weekCount: number };
  today: string;
};

const LIST_LIMIT = 200;

/**
 * The dues list: who owes what and when. Open ones by due date, so the overdue come first;
 * paid and waived ones newest first. Filters for course, batch, overdue and "due this week".
 * Needs `finance.view`.
 */
export async function listDues(actor: Actor, filter: DuesFilter = {}): Promise<DuesList> {
  assertCan(actor, "finance.view", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const u = await universityRow(tx);
    const today = todayIn(u.timezone);
    const week = addDays(today, 7);
    const status = filter.status ?? "open";
    const where = and(
      status === "all" ? undefined : eq(payFeeDues.status, status),
      filter.courseId && UUID_RE.test(filter.courseId) ? eq(payFeeDues.courseId, filter.courseId) : undefined,
      filter.batchId && UUID_RE.test(filter.batchId) ? eq(enrolments.batchId, filter.batchId) : undefined,
      filter.when === "overdue" ? and(eq(payFeeDues.status, "open"), lt(payFeeDues.dueOn, today)) : undefined,
      filter.when === "week" ? and(eq(payFeeDues.status, "open"), gte(payFeeDues.dueOn, today), lte(payFeeDues.dueOn, week)) : undefined,
    );
    const rows = await duesQuery(tx)
      .where(where)
      .orderBy(...(status === "open" ? [asc(payFeeDues.dueOn), asc(courses.title)] : [sql`${payFeeDues.paidOn} desc nulls last`, desc(payFeeDues.updatedAt)]))
      .limit(LIST_LIMIT + 1);
    // Totals over the open dues of the course and batch chosen (with GST worked out per due, as the receipts will).
    const open = await tx
      .select({ amountPaise: payFeeDues.amountPaise, concessionPaise: payFeeDues.concessionPaise, lateFeePaise: payFeeDues.lateFeePaise, gstRateBp: payFeeDues.gstRateBp, dueOn: payFeeDues.dueOn })
      .from(payFeeDues)
      .innerJoin(enrolments, eq(enrolments.id, payFeeDues.enrolmentId))
      .where(
        and(
          eq(payFeeDues.status, "open"),
          filter.courseId && UUID_RE.test(filter.courseId) ? eq(payFeeDues.courseId, filter.courseId) : undefined,
          filter.batchId && UUID_RE.test(filter.batchId) ? eq(enrolments.batchId, filter.batchId) : undefined,
        ),
      );
    const totals = { openPaise: 0, openCount: 0, overduePaise: 0, overdueCount: 0, weekPaise: 0, weekCount: 0 };
    for (const d of open) {
      const p = duePayable(d, u.gstEnabled).totalPaise;
      totals.openPaise += p;
      totals.openCount++;
      if (d.dueOn < today) {
        totals.overduePaise += p;
        totals.overdueCount++;
      } else if (d.dueOn <= week) {
        totals.weekPaise += p;
        totals.weekCount++;
      }
    }
    return { rows: rows.slice(0, LIST_LIMIT).map((r) => toDue(r, today, u.gstEnabled)), more: rows.length > LIST_LIMIT, totals, today };
  });
}

export type SeatFees = {
  enrolmentId: string;
  courseId: string;
  courseTitle: string;
  batchName: string;
  status: string;
  dues: DueRow[];
  concessions: { id: string; typeName: string; kind: "percent" | "flat"; value: number; amountPaise: number; reason: string; createdAt: Date }[];
  /** The seat has no dues yet and a plan is in force for it: "Set up fees" can make them. */
  canSetUp: boolean;
  /** The whole fee of the seat before GST, and what concessions may still take off it. */
  feePaise: number;
  concessionRoomPaise: number;
};

/** One student's fees, seat by seat, for the student page. Needs `finance.view`: anyone else gets nothing. */
export async function studentFees(actor: Actor, userId: string): Promise<SeatFees[]> {
  if (!can(actor, "finance.view", { universityId: uni(actor) }) || !UUID_RE.test(userId)) return [];
  const { limits } = await feeRulesFor(uni(actor));
  return withTenant(actor, async (tx) => {
    const u = await universityRow(tx);
    const today = todayIn(u.timezone);
    const seats = await tx
      .select({ id: enrolments.id, courseId: enrolments.courseId, batchId: enrolments.batchId, status: enrolments.status, courseTitle: courses.title, batchName: batches.name })
      .from(enrolments)
      .innerJoin(courses, eq(courses.id, enrolments.courseId))
      .innerJoin(batches, eq(batches.id, enrolments.batchId))
      .where(and(eq(enrolments.userId, userId), inArray(enrolments.status, ["active", "completed", "cancelled", "ended"]), eq(batches.recorded, false)))
      .orderBy(desc(enrolments.createdAt));
    const dues = (await duesQuery(tx).where(eq(payFeeDues.userId, userId)).orderBy(asc(payFeeDues.position))).map((r) => toDue(r, today, u.gstEnabled));
    const given = await tx.select().from(payFeeConcessions).where(eq(payFeeConcessions.userId, userId)).orderBy(asc(payFeeConcessions.createdAt));
    const out: SeatFees[] = [];
    for (const s of seats) {
      const mine = dues.filter((d) => d.enrolmentId === s.id);
      const conc = given.filter((c) => c.enrolmentId === s.id);
      const live = s.status === "active" || s.status === "completed";
      if (mine.length === 0 && !live) continue;
      const canSetUp = mine.length === 0 && !!(await feePlanForSeatTx(tx, s.courseId, s.batchId));
      if (mine.length === 0 && !canSetUp) continue;
      const feePaise = mine.reduce((n, d) => n + d.amountPaise, 0);
      const givenPaise = conc.reduce((n, c) => n + c.amountPaise, 0);
      const openRoom = mine.filter((d) => d.status === "open").reduce((n, d) => n + d.amountPaise - d.concessionPaise, 0);
      out.push({
        enrolmentId: s.id,
        courseId: s.courseId,
        courseTitle: s.courseTitle,
        batchName: s.batchName,
        status: s.status,
        dues: mine,
        concessions: conc.map((c) => ({ id: c.id, typeName: c.typeName, kind: c.kind, value: c.value, amountPaise: c.amountPaise, reason: c.reason, createdAt: c.createdAt })),
        canSetUp,
        feePaise,
        concessionRoomPaise: Math.max(0, Math.min(openRoom, Math.floor((feePaise * limits.maxConcessionBp) / 10_000) - givenPaise)),
      });
    }
    return out;
  });
}

/** The signed-in learner's own dues here: open ones first, then the latest paid. `self.view_invoices`. */
export async function myDues(actor: Actor): Promise<DueRow[]> {
  if (!actor.universityId || !can(actor, "self.view_invoices", { universityId: actor.universityId, ownerUserId: actor.userId })) return [];
  return withTenant(actor, async (tx) => {
    const u = await universityRow(tx);
    const today = todayIn(u.timezone);
    const rows = await duesQuery(tx)
      .where(and(eq(payFeeDues.userId, actor.userId), sql`${payFeeDues.status} <> 'waived'`))
      .orderBy(sql`case when ${payFeeDues.status} = 'open' then 0 else 1 end`, asc(payFeeDues.dueOn));
    return rows.map((r) => toDue(r, today, u.gstEnabled));
  });
}

/**
 * What each person owes now on dues that have fallen due, and the earliest such date, inside
 * the caller's transaction (the caller checks `finance.view`). For the students list's "Fees due".
 */
export async function openDueTotals(tx: Tx, today: string, gstOn: boolean, userIds?: readonly string[]) {
  const rows = await tx
    .select({ userId: payFeeDues.userId, amountPaise: payFeeDues.amountPaise, concessionPaise: payFeeDues.concessionPaise, lateFeePaise: payFeeDues.lateFeePaise, gstRateBp: payFeeDues.gstRateBp, dueOn: payFeeDues.dueOn })
    .from(payFeeDues)
    .where(and(eq(payFeeDues.status, "open"), userIds ? inArray(payFeeDues.userId, [...userIds]) : lte(payFeeDues.dueOn, today)));
  // Due now (fallen due), and still to come (with `userIds` only): the next date and what is left after today.
  const out = new Map<string, { duePaise: number; dueDate: string | null; upcomingPaise: number; nextDate: string | null }>();
  for (const r of rows) {
    const cur = out.get(r.userId) ?? { duePaise: 0, dueDate: null, upcomingPaise: 0, nextDate: null };
    const p = duePayable(r, gstOn).totalPaise;
    if (r.dueOn > today) {
      cur.upcomingPaise += p;
      if (!cur.nextDate || r.dueOn < cur.nextDate) cur.nextDate = r.dueOn;
    } else {
      cur.duePaise += p;
      if (!cur.dueDate || r.dueOn < cur.dueDate) cur.dueDate = r.dueOn;
    }
    out.set(r.userId, cur);
  }
  return out;
}

/* ─────────────────────────── Changing ─────────────────────────── */

async function lockDue(tx: Tx, id: string) {
  const [d] = UUID_RE.test(id) ? await tx.select().from(payFeeDues).where(eq(payFeeDues.id, id)).for("update") : [];
  if (!d) throw new NotFoundError("Due");
  return d;
}

const settled = (status: string) =>
  new ConflictError(status === "paid" ? "This instalment is already paid." : "This instalment was waived, so nothing is owed on it.", "due_settled");

/**
 * A payment at the desk against a due: a receipt for the amount less any concession, plus
 * any late fee, with the due's GST, marked paid, and the due cleared. Needs `finance.manage`.
 */
export async function recordDuePayment(actor: Actor, dueId: string, input: { mode: string; reference?: string; paidOn?: string }): Promise<{ invoiceId: string; number: string; totalPaise: number }> {
  assertCan(actor, "finance.manage", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const due = await lockDue(tx, dueId);
    if (due.status !== "open") throw settled(due.status);
    const [course] = await tx.select({ title: courses.title }).from(courses).where(eq(courses.id, due.courseId));
    const today = todayIn((await universityRow(tx)).timezone);
    const paidOn = input.paidOn?.trim() || today;
    const lines = [
      { description: `${course?.title ?? "Course"} fee, instalment ${due.position} of ${due.ofCount}`, quantity: 1, unitPricePaise: due.amountPaise - due.concessionPaise },
      { description: "Late fee", quantity: 1, unitPricePaise: due.lateFeePaise },
    ].filter((l) => l.unitPricePaise > 0);
    if (lines.length === 0) throw new ValidationError("Nothing is owed on this instalment. Waive it instead.");
    const inv = await createManualInvoiceTx(tx, actor, { categoryId: COURSE_FEES_ID, userId: due.userId, lines, gstRateBp: due.gstRateBp, issueDate: paidOn });
    const paid = await recordManualPaymentTx(tx, actor, inv.id, { paidOn, mode: input.mode, reference: input.reference });
    await tx.update(payFeeDues).set({ status: "paid", paidOn, invoiceId: inv.id, updatedAt: new Date() }).where(eq(payFeeDues.id, due.id));
    await audit(tx, actor, "fees.due_paid", "pay_fee_due", due.id, { userId: due.userId, invoiceId: inv.id, number: paid.number, totalPaise: paid.totalPaise, paidOn });
    return { invoiceId: inv.id, number: paid.number, totalPaise: paid.totalPaise };
  });
}

const cleanReason = (reason: unknown) => {
  const r = typeof reason === "string" ? reason.replace(/\s+/g, " ").trim() : "";
  if (r.length < 3) throw new ValidationError("Say why, in a few words.");
  if (r.length > 300) throw new ValidationError("Keep the reason under 300 characters.");
  return r;
};

/** Lets a due go, with a reason. Needs `finance.manage`. */
export async function waiveDue(actor: Actor, dueId: string, reason: string): Promise<void> {
  assertCan(actor, "finance.manage", { universityId: uni(actor) });
  const why = cleanReason(reason);
  await withTenant(actor, async (tx) => {
    const due = await lockDue(tx, dueId);
    if (due.status !== "open") throw settled(due.status);
    await tx.update(payFeeDues).set({ status: "waived", waivedReason: why, waivedBy: actor.userId || null, waivedAt: new Date(), updatedAt: new Date() }).where(eq(payFeeDues.id, due.id));
    await audit(tx, actor, "fees.due_waive", "pay_fee_due", due.id, { userId: due.userId, reason: why, payablePaise: duePayable(due, (await universityRow(tx)).gstEnabled).totalPaise });
  });
}

/** One reminder about an open due, in Zinny, to a student who still belongs here. At most one a day per due. Needs `finance.manage`. */
export async function remindDue(actor: Actor, dueId: string): Promise<void> {
  assertCan(actor, "finance.manage", { universityId: uni(actor) });
  await withTenant(actor, async (tx) => {
    const due = await lockDue(tx, dueId);
    if (due.status !== "open") throw settled(due.status);
    const today = todayIn((await universityRow(tx)).timezone);
    if (due.lastRemindedOn === today) throw new ConflictError("This student was already reminded about this instalment today.", "reminded_today");
    const [member] = await tx
      .select({ userId: roleAssignments.userId })
      .from(roleAssignments)
      .where(
        and(
          eq(roleAssignments.userId, due.userId),
          eq(roleAssignments.universityId, uni(actor)),
          isNull(roleAssignments.revokedAt),
          or(isNull(roleAssignments.endsAt), sql`${roleAssignments.endsAt} > now()`),
          inArray(roleAssignments.role, ["student", "alumni"]),
        ),
      )
      .limit(1);
    if (!member) throw new ValidationError("This student no longer belongs to the institute, so they can't be reminded here.");
    await sendDueReminderTx(tx, actor, due, today);
  });
}

/** The reminder itself, for "Remind now" and the daily job (part 4). Marks the due reminded today. */
export async function sendDueReminderTx(tx: Tx, actor: Actor, due: typeof payFeeDues.$inferSelect, today: string, opts: { afterDueDate?: boolean } = {}) {
  const [course] = await tx.select({ title: courses.title }).from(courses).where(eq(courses.id, due.courseId));
  const payable = inr(duePayable(due, (await universityRow(tx)).gstEnabled).totalPaise);
  const late = due.dueOn < today;
  await notify(tx, due.universityId, [due.userId], {
    kind: DUE_REMINDER_KIND,
    title: late ? `${course?.title ?? "Your course"}: instalment ${due.position} is overdue` : `${course?.title ?? "Your course"}: instalment ${due.position} falls due ${due.dueOn === today ? "today" : `on ${shortDate(due.dueOn)}`}`,
    body: late
      ? `${payable} was due on ${shortDate(due.dueOn)}. Please pay at the office, or tell the institute if you already have.`
      : `${payable} for instalment ${due.position} of ${due.ofCount}. Please pay at the office by then.`,
    data: { dueId: due.id, enrolmentId: due.enrolmentId },
  });
  await tx
    .update(payFeeDues)
    .set({ lastRemindedOn: today, remindersAfter: opts.afterDueDate ? due.remindersAfter + 1 : due.remindersAfter, updatedAt: new Date() })
    .where(eq(payFeeDues.id, due.id));
  await audit(tx, actor, "fees.due_remind", "pay_fee_due", due.id, { userId: due.userId, dueOn: due.dueOn, payable });
}

/**
 * A concession on a seat's fee: one of Zinny's concession types, its value (the type's usual
 * one when left out), and why. It may not take off more than the type allows, nor make the
 * seat's concessions more than Zinny's limit, nor more than is still owed. The amount comes
 * off the open instalments from the last one back; an instalment it covers whole is waived.
 * Needs `finance.manage`.
 */
export async function giveConcession(actor: Actor, input: { enrolmentId: string; typeId: string; value?: number | null; reason: string }): Promise<{ amountPaise: number }> {
  assertCan(actor, "finance.manage", { universityId: uni(actor) });
  const why = cleanReason(input.reason);
  const type = (await listConcessionTypes()).find((t) => t.id === input.typeId);
  if (!type) throw new ValidationError("Pick a concession type from the list.");
  const value = input.value ?? type.defaultValue;
  const what = type.kind === "percent" ? "percent" : "amount";
  if (!Number.isSafeInteger(value) || value <= 0) throw new ValidationError(`Enter the ${what} to take off.`);
  if (value > type.maxValue) {
    throw new ValidationError(`${type.name} takes off at most ${type.kind === "percent" ? `${type.maxValue / 100}%` : inr(type.maxValue)}.`);
  }
  const { limits } = await feeRulesFor(uni(actor));
  return withTenant(actor, async (tx) => {
    const dues = UUID_RE.test(input.enrolmentId) ? await tx.select().from(payFeeDues).where(eq(payFeeDues.enrolmentId, input.enrolmentId)).orderBy(asc(payFeeDues.position)).for("update") : [];
    if (dues.length === 0) throw new ValidationError("Set up this seat's fees first.");
    const feePaise = dues.reduce((n, d) => n + d.amountPaise, 0);
    // Rounded down, like the limit, so the most allowed is always accepted.
    const amountPaise = type.kind === "percent" ? Math.floor((feePaise * value) / 10_000) : value;
    if (amountPaise <= 0) throw new ValidationError("That takes nothing off. Enter a larger value.");
    const [{ given }] = await tx
      .select({ given: sql<number>`coalesce(sum(${payFeeConcessions.amountPaise}), 0)::int` })
      .from(payFeeConcessions)
      .where(eq(payFeeConcessions.enrolmentId, input.enrolmentId));
    const cap = Math.floor((feePaise * limits.maxConcessionBp) / 10_000);
    if (given + amountPaise > cap) {
      throw new ValidationError(
        `Concessions on one seat can take off at most ${inr(cap)} (${limits.maxConcessionBp / 100}% of the fee).${given > 0 ? ` ${inr(given)} is already given.` : ""}`,
      );
    }
    const open = dues.filter((d) => d.status === "open");
    const room = open.reduce((n, d) => n + d.amountPaise - d.concessionPaise, 0);
    if (amountPaise > room) throw new ValidationError(`Only ${inr(room)} is still owed on this seat, before GST. Take off that much at most.`);
    const [row] = await tx
      .insert(payFeeConcessions)
      .values({ universityId: uni(actor), enrolmentId: input.enrolmentId, userId: dues[0].userId, typeId: type.id, typeName: type.name, kind: type.kind, value, amountPaise, reason: why, createdBy: actor.userId || null })
      .returning({ id: payFeeConcessions.id });
    let left = amountPaise;
    const changed: { dueId: string; position: number; takenPaise: number; waived: boolean }[] = [];
    for (const d of [...open].reverse()) {
      if (left === 0) break;
      const take = Math.min(left, d.amountPaise - d.concessionPaise);
      if (take === 0) continue;
      left -= take;
      const concessionPaise = d.concessionPaise + take;
      const whole = concessionPaise === d.amountPaise && d.lateFeePaise === 0;
      await tx
        .update(payFeeDues)
        .set(whole ? { concessionPaise, status: "waived", waivedReason: `Covered by a concession: ${type.name}`, waivedBy: actor.userId || null, waivedAt: new Date(), updatedAt: new Date() } : { concessionPaise, updatedAt: new Date() })
        .where(eq(payFeeDues.id, d.id));
      changed.push({ dueId: d.id, position: d.position, takenPaise: take, waived: whole });
    }
    await audit(tx, actor, "fees.concession_give", "pay_fee_concession", row.id, { enrolmentId: input.enrolmentId, userId: dues[0].userId, type: type.name, kind: type.kind, value, amountPaise, reason: why, instalments: changed });
    return { amountPaise };
  });
}

/** Takes a due's late fee off, with a reason; no more is charged on it. Needs `finance.manage`. */
export async function waiveLateFee(actor: Actor, dueId: string, reason: string): Promise<void> {
  assertCan(actor, "finance.manage", { universityId: uni(actor) });
  const why = cleanReason(reason);
  await withTenant(actor, async (tx) => {
    const due = await lockDue(tx, dueId);
    if (due.status !== "open") throw settled(due.status);
    if (due.lateFeePaise === 0) throw new ValidationError("There is no late fee on this instalment.");
    // An instalment a concession already covers whole has nothing left on it once the late fee goes.
    const nothingLeft = due.concessionPaise === due.amountPaise;
    await tx
      .update(payFeeDues)
      .set({
        lateFeePaise: 0,
        lateFeeWaivedAt: new Date(),
        lateFeeWaivedReason: why,
        ...(nothingLeft ? { status: "waived" as const, waivedReason: "Covered by a concession", waivedBy: actor.userId || null, waivedAt: new Date() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(payFeeDues.id, due.id));
    await audit(tx, actor, "fees.late_fee_waive", "pay_fee_due", due.id, { userId: due.userId, before: { lateFeePaise: due.lateFeePaise }, reason: why });
  });
}

/** Open dues past their date: how many, how much with GST, and how many students. Null without `finance.view`. */
export async function overdueDues(actor: Actor): Promise<{ count: number; totalPaise: number; students: number } | null> {
  if (!actor.universityId || !can(actor, "finance.view", { universityId: actor.universityId })) return null;
  return withTenant(actor, async (tx) => {
    const u = await universityRow(tx);
    const today = todayIn(u.timezone);
    const rows = await tx
      .select({ userId: payFeeDues.userId, amountPaise: payFeeDues.amountPaise, concessionPaise: payFeeDues.concessionPaise, lateFeePaise: payFeeDues.lateFeePaise, gstRateBp: payFeeDues.gstRateBp })
      .from(payFeeDues)
      .where(and(eq(payFeeDues.status, "open"), lt(payFeeDues.dueOn, today)));
    return { count: rows.length, totalPaise: rows.reduce((n, r) => n + duePayable(r, u.gstEnabled).totalPaise, 0), students: new Set(rows.map((r) => r.userId)).size };
  });
}

/**
 * Undoes a payment at the desk (a cheque that bounced, a payment recorded on the wrong
 * instalment): the receipt is cancelled with the reason, and the instalment is owed again.
 * An instalment an order paid is refunded through the order instead. Needs `finance.manage`.
 */
export async function undoDuePayment(actor: Actor, dueId: string, reason: string): Promise<void> {
  assertCan(actor, "finance.manage", { universityId: uni(actor) });
  const why = cleanReason(reason);
  await withTenant(actor, async (tx) => {
    const due = await lockDue(tx, dueId);
    if (due.status !== "paid") throw new ConflictError("This instalment isn't paid, so there is no payment to undo.", "due_not_paid");
    if (!due.invoiceId) throw new ValidationError("An order paid this instalment. Refund the order in Finance, Sales instead.");
    const [inv] = await tx.select().from(payManualInvoices).where(eq(payManualInvoices.id, due.invoiceId)).for("update");
    if (inv && inv.status !== "cancelled") {
      await tx
        .update(payManualInvoices)
        .set({
          status: "cancelled",
          cancelReason: `Payment undone: ${why}`,
          cancelledAt: new Date(),
          cancelledBy: actor.userId || null,
          paidOn: null,
          paymentMode: null,
          paymentReference: null,
          paymentRecordedBy: null,
          updatedAt: new Date(),
        })
        .where(eq(payManualInvoices.id, inv.id));
      if (inv.userId) {
        await notify(tx, inv.universityId, [inv.userId], {
          kind: "payments.invoice",
          title: `Receipt ${inv.number} was cancelled`,
          body: `The payment it showed was undone, so instalment ${due.position} of ${due.ofCount} is owed again. Reason: ${why}`,
          data: { manualInvoiceId: inv.id, number: inv.number, dueId: due.id },
        });
      }
      await audit(tx, actor, "manual_invoice.cancel", "pay_manual_invoice", inv.id, { number: inv.number, reason: `Payment undone: ${why}`, totalPaise: inv.totalPaise, before: { paidOn: inv.paidOn, mode: inv.paymentMode, reference: inv.paymentReference } });
    }
    await tx.update(payFeeDues).set({ status: "open", paidOn: null, invoiceId: null, updatedAt: new Date() }).where(eq(payFeeDues.id, due.id));
    await audit(tx, actor, "fees.due_reopen", "pay_fee_due", due.id, { userId: due.userId, invoiceId: due.invoiceId, number: inv?.number ?? null, reason: why });
  });
}

/**
 * A seat that ended (removed from the batch, marked as left) owes nothing more: its open
 * instalments that haven't fallen due are waived. What fell due while the student held the
 * seat stays owed. For the `enrolment.ended` handler, with the event's time; returns how many were waived.
 */
export async function endSeatDuesTx(tx: Tx, actor: Actor, enrolmentId: string, endedAt: Date = new Date()): Promise<number> {
  // The day the seat ended, even if this runs later: what fell due after it isn't owed.
  const today = dayIn((await universityRow(tx)).timezone, endedAt);
  const ended = await tx
    .update(payFeeDues)
    .set({ status: "waived", waivedReason: "The seat ended before this fell due", waivedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(payFeeDues.enrolmentId, enrolmentId), eq(payFeeDues.status, "open"), sql`${payFeeDues.dueOn} > ${today}`))
    .returning({ id: payFeeDues.id, amountPaise: payFeeDues.amountPaise });
  if (ended.length > 0) {
    await audit(tx, actor, "fees.dues_end", "enrolment", enrolmentId, { waived: ended.map((d) => d.id), amountPaise: ended.reduce((n, d) => n + d.amountPaise, 0) });
  }
  return ended.length;
}
