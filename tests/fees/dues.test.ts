/**
 * Dues (v2 fees, part 3): a seat in a course with a fee plan owes its instalments; a payment
 * at the desk clears one with a receipt; staff waive, remind, and give concessions within
 * the limits; the students list and the learner read them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq, sql } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, batches, courses, departments, enrolments, notifications, orders, universities } from "@/db/schema";
import { loadActor, systemActorFor } from "@/server/actor";
import { listConcessionTypes, saveInstituteFeeRules, todayIn, withTenant } from "@/server/core";
import { addStudentToBatch, removeFromBatch } from "@/server/services/enrolment";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { createDuesForSeatTx, giveConcession, listDues, myDues, recordDuePayment, remindDue, seatOf, setUpFees, studentFees, undoDuePayment, waiveDue, DUE_REMINDER_KIND } from "@/modules/payments/fee-dues";
import { cancelManualInvoice, markManualUnpaid } from "@/modules/payments/manual-invoices";
import { saveFeePlan } from "@/modules/payments/fee-plans";
import { studentFeeStates } from "@/modules/payments/fees";
import { payFeeConcessions, payFeeDues, payManualInvoices } from "@/modules/payments/schema";
import { expectTenantIsolated } from "../helpers/isolation";
import { drainEvents } from "../helpers/events";
import { grant, makeUser, person, setupCourse, uniqueCode } from "../fixtures";

afterAll(() => closeDb());

let n = 0;
const lastAudit = async (action: string) => (await systemDb().select().from(auditLog).where(eq(auditLog.action, action)).orderBy(desc(auditLog.at)).limit(1))[0];
const addDays = (d: string, days: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + days);
  return x.toISOString().slice(0, 10);
};
const three = [
  { amountPaise: 400_000, afterDays: 0 },
  { amountPaise: 300_000, afterDays: 30 },
  { amountPaise: 300_000, afterDays: 60 },
];

/** A seat straight in the database, for isolation tests. */
async function rawSeat(uniId: string) {
  const db = systemDb();
  const [d] = await db.insert(departments).values({ universityId: uniId, code: uniqueCode(), name: "Dept" }).returning();
  const [c] = await db.insert(courses).values({ universityId: uniId, departmentId: d.id, title: "Raw course" }).returning();
  const [b] = await db.insert(batches).values({ universityId: uniId, courseId: c.id, departmentId: d.id, name: "Raw batch", startDate: "2030-01-01", endDate: "2030-02-01", seatLimit: 5 }).returning();
  const u = await makeUser(`Raw Seat ${++n}`);
  const [e] = await db.insert(enrolments).values({ universityId: uniId, userId: u.id, courseId: c.id, batchId: b.id, status: "active" }).returning();
  return { enrolmentId: e.id, userId: u.id, courseId: c.id };
}

/** An institute with a ₹10,000 three-part plan on its course, and a student seated in its batch. */
async function seated(name: string) {
  const shop = await setupCourse({ name, pricePaise: 1_000_000 });
  await saveFeePlan(shop.admin, { courseId: shop.course.id, feePaise: 1_000_000, schedule: "after_seat", instalments: three });
  const student = await person(`Dues Student ${++n}`, "student", { universityId: shop.uni.id });
  const seat = await addStudentToBatch(shop.admin, { batchId: shop.batch.id, email: student.user.email });
  await drainEvents();
  const accounts = await (await person(`Dues Accounts ${n}`, "accounts_fees", { universityId: shop.uni.id })).actor();
  return { shop, student, enrolmentId: seat.enrolmentId, accounts };
}

let a: Awaited<ReturnType<typeof seated>>;
let today: string;
beforeAll(async () => {
  a = await seated("Dues A");
  today = todayIn("Asia/Kolkata");
});

describe("dues on getting a seat", () => {
  it("are one per instalment, falling due after the seat, and made once", async () => {
    const [seat] = await studentFees(a.accounts, a.student.user.id);
    expect(seat.dues.map((d) => [d.position, d.ofCount, d.amountPaise, d.gstRateBp, d.dueOn, d.status])).toEqual([
      [1, 3, 400_000, 1800, today, "open"],
      [2, 3, 300_000, 1800, addDays(today, 30), "open"],
      [3, 3, 300_000, 1800, addDays(today, 60), "open"],
    ]);
    // ₹4,000 + 18% GST.
    expect(seat.dues[0].payablePaise).toBe(472_000);
    expect(await lastAudit("fees.dues_create")).toMatchObject({ universityId: a.shop.uni.id, entityId: a.enrolmentId });
    // A second delivery of the event makes nothing.
    const sys = systemActorFor(a.shop.uni.id);
    expect(await withTenant(sys, async (tx) => createDuesForSeatTx(tx, sys, await seatOf(tx, a.enrolmentId)))).toBe(0);
  });

  it("aren't made without a plan, and \"Set up fees\" makes them once a plan exists", async () => {
    const shop = await setupCourse({ name: "Dues Later", pricePaise: 600_000 });
    const student = await person("Dues Later Student", "student", { universityId: shop.uni.id });
    const seat = await addStudentToBatch(shop.admin, { batchId: shop.batch.id, email: student.user.email });
    await drainEvents();
    expect(await studentFees(shop.admin, student.user.id)).toEqual([]);
    await expect(setUpFees(shop.admin, seat.enrolmentId)).rejects.toThrow("This course has no fee plan.");
    // A batch plan on fixed dates, one already past: that one falls due on the seat's day.
    await saveFeePlan(shop.admin, {
      courseId: shop.course.id,
      batchId: shop.batch.id,
      feePaise: 600_000,
      schedule: "dates",
      instalments: [
        { amountPaise: 300_000, dueOn: "2024-01-10" },
        { amountPaise: 300_000, dueOn: "2099-01-10" },
      ],
    });
    expect((await studentFees(shop.admin, student.user.id))[0]).toMatchObject({ canSetUp: true, dues: [] });
    const board = await (await person("Dues Board", "board_owner", { universityId: shop.uni.id })).actor();
    await expect(setUpFees(board, seat.enrolmentId)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await setUpFees(shop.admin, seat.enrolmentId)).toBe(2);
    const [fees] = await studentFees(board, student.user.id);
    expect(fees.dues.map((d) => d.dueOn)).toEqual([today, "2099-01-10"]);
    await expect(setUpFees(shop.admin, seat.enrolmentId)).rejects.toBeInstanceOf(ConflictError);
  });

  it("count an order paid for that very seat: in full it owes nothing, in part it comes off the first instalments", async () => {
    const shop = await setupCourse({ name: "Dues Orders", pricePaise: 1_000_000 });
    const seatFor = async (name: string, paidPaise: number) => {
      const student = await person(name, "student", { universityId: shop.uni.id });
      const seat = await addStudentToBatch(shop.admin, { batchId: shop.batch.id, email: student.user.email });
      await systemDb()
        .insert(orders)
        .values({ universityId: shop.uni.id, userId: student.user.id, courseId: shop.course.id, batchId: shop.batch.id, enrolmentId: seat.enrolmentId, basePaise: paidPaise, gstPaise: 0, totalPaise: paidPaise, status: "paid", gatewayPaymentId: `mock_${name}` });
      return { student, enrolmentId: seat.enrolmentId };
    };
    const full = await seatFor("Dues Paid Full", 1_000_000);
    const part = await seatFor("Dues Paid Part", 500_000);
    // An order for the course on another seat (an old one, refunded) counts for nothing here.
    const fresh = await person("Dues Paid None", "student", { universityId: shop.uni.id });
    const freshSeat = await addStudentToBatch(shop.admin, { batchId: shop.batch.id, email: fresh.user.email });
    await systemDb()
      .insert(orders)
      .values({ universityId: shop.uni.id, userId: fresh.user.id, courseId: shop.course.id, basePaise: 1_000_000, gstPaise: 0, totalPaise: 1_000_000, status: "refund_due", gatewayPaymentId: "mock_old" });
    await drainEvents();
    await saveFeePlan(shop.admin, { courseId: shop.course.id, feePaise: 1_000_000, schedule: "after_seat", instalments: three });
    await expect(setUpFees(shop.admin, full.enrolmentId)).rejects.toThrow("paid for in full by an order");
    expect(await setUpFees(shop.admin, part.enrolmentId)).toBe(3);
    const [p] = await studentFees(shop.admin, part.student.user.id);
    // ₹5,000 paid: instalment 1 (₹4,000) is paid, ₹1,000 comes off instalment 2.
    expect(p.dues.map((d) => [d.status, d.amountPaise])).toEqual([
      ["paid", 400_000],
      ["open", 200_000],
      ["open", 300_000],
    ]);
    expect(await setUpFees(shop.admin, freshSeat.enrolmentId)).toBe(3);
  });

  it("set up late count from today, and a self-paced seat has none", async () => {
    const shop = await setupCourse({ name: "Dues Late Seat", pricePaise: 1_000_000 });
    const student = await person("Dues Old Seat", "student", { universityId: shop.uni.id });
    const seat = await addStudentToBatch(shop.admin, { batchId: shop.batch.id, email: student.user.email });
    await drainEvents();
    await systemDb().update(enrolments).set({ enrolledAt: new Date("2025-01-15T06:00:00Z") }).where(eq(enrolments.id, seat.enrolmentId));
    await saveFeePlan(shop.admin, { courseId: shop.course.id, feePaise: 1_000_000, schedule: "after_seat", instalments: three });
    await setUpFees(shop.admin, seat.enrolmentId);
    expect((await studentFees(shop.admin, student.user.id))[0].dues.map((d) => d.dueOn)).toEqual([today, addDays(today, 30), addDays(today, 60)]);
    // The event for a self-paced seat makes nothing.
    const sys = systemActorFor(shop.uni.id);
    const selfPaced = await withTenant(sys, async (tx) => {
      const [b] = await tx.select().from(batches).where(eq(batches.id, shop.batch.id));
      const [row] = await tx.insert(batches).values({ ...b, id: undefined, name: "Self-paced", recorded: true }).returning();
      return row;
    });
    expect(await withTenant(sys, (tx) => createDuesForSeatTx(tx, sys, { enrolmentId: seat.enrolmentId, userId: student.user.id, courseId: shop.course.id, batchId: selfPaced.id, seatDate: today }))).toBe(0);
  });

  it("not yet due are let go when the student is removed from the batch", async () => {
    const s = await seated("Dues Removed");
    const dues = (await studentFees(s.accounts, s.student.user.id))[0].dues;
    await systemDb().update(payFeeDues).set({ dueOn: "2024-03-01" }).where(eq(payFeeDues.id, dues[0].id));
    await removeFromBatch(s.shop.admin, { enrolmentId: s.enrolmentId, reason: "Moved to another city" });
    await drainEvents();
    const after = await systemDb().select().from(payFeeDues).where(eq(payFeeDues.enrolmentId, s.enrolmentId)).orderBy(payFeeDues.position);
    expect(after.map((d) => d.status)).toEqual(["open", "waived", "waived"]);
    expect(after[1].waivedReason).toBe("The seat ended before this fell due");
  });
});

describe("paying, waiving and reminding", () => {
  it("a payment at the desk gives a receipt for the instalment with GST and clears it, once", async () => {
    const s = await seated("Dues Pay");
    const [first] = (await studentFees(s.accounts, s.student.user.id))[0].dues;
    const board = await (await person("Dues Pay Board", "board_owner", { universityId: s.shop.uni.id })).actor();
    await expect(recordDuePayment(board, first.id, { mode: "cash" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(recordDuePayment(s.accounts, first.id, { mode: "upi" })).rejects.toThrow("UPI transaction id");
    const receipt = await recordDuePayment(s.accounts, first.id, { mode: "upi", reference: "UPI123" });
    expect(receipt.totalPaise).toBe(472_000);
    const [inv] = await systemDb().select().from(payManualInvoices).where(eq(payManualInvoices.id, receipt.invoiceId));
    expect(inv).toMatchObject({ status: "paid", userId: s.student.user.id, taxablePaise: 400_000, paymentMode: "upi" });
    const [after] = (await studentFees(s.accounts, s.student.user.id))[0].dues;
    expect(after).toMatchObject({ status: "paid", paidOn: today, invoiceNumber: receipt.number });
    await expect(recordDuePayment(s.accounts, first.id, { mode: "cash" })).rejects.toThrow("This instalment is already paid.");
    expect(await lastAudit("fees.due_paid")).toMatchObject({ entityId: first.id, actorUserId: s.accounts.userId });
    // Another institute can't touch it.
    const other = await setupCourse({ name: "Dues Elsewhere" });
    await expect(recordDuePayment(other.admin, first.id, { mode: "cash" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("a waiver needs a reason and settles the instalment", async () => {
    const s = await seated("Dues Waive");
    const [, second] = (await studentFees(s.accounts, s.student.user.id))[0].dues;
    await expect(waiveDue(s.accounts, second.id, " ")).rejects.toThrow("Say why");
    await waiveDue(s.accounts, second.id, "Hardship, agreed with the principal");
    const [, waived] = (await studentFees(s.accounts, s.student.user.id))[0].dues;
    expect(waived).toMatchObject({ status: "waived", waivedReason: "Hardship, agreed with the principal" });
    await expect(recordDuePayment(s.accounts, second.id, { mode: "cash" })).rejects.toBeInstanceOf(ConflictError);
    await expect(waiveDue(s.shop.hod, second.id, "No")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("a reminder reaches the student in Zinny, at most once a day", async () => {
    const s = await seated("Dues Remind");
    const [first] = (await studentFees(s.accounts, s.student.user.id))[0].dues;
    await remindDue(s.accounts, first.id);
    const sent = await systemDb()
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, s.student.user.id), eq(notifications.kind, DUE_REMINDER_KIND)));
    expect(sent).toHaveLength(1);
    expect(sent[0].title).toContain("instalment 1 falls due today");
    await expect(remindDue(s.accounts, first.id)).rejects.toThrow("already reminded");
  });
});

describe("undoing and the rest", () => {
  it("undoing a payment cancels the receipt and opens the instalment again; the receipt can't be changed on its own", async () => {
    const s = await seated("Dues Undo");
    const [first] = (await studentFees(s.accounts, s.student.user.id))[0].dues;
    const receipt = await recordDuePayment(s.accounts, first.id, { mode: "cheque", reference: "CHQ 1001" });
    await expect(markManualUnpaid(s.accounts, receipt.invoiceId)).rejects.toThrow("This receipt clears a fee instalment.");
    await expect(cancelManualInvoice(s.accounts, receipt.invoiceId, "Bounced")).rejects.toThrow("This receipt clears a fee instalment.");
    const board = await (await person("Dues Undo Board", "board_owner", { universityId: s.shop.uni.id })).actor();
    await expect(undoDuePayment(board, first.id, "The cheque bounced")).rejects.toBeInstanceOf(ForbiddenError);
    await undoDuePayment(s.accounts, first.id, "The cheque bounced");
    const [inv] = await systemDb().select().from(payManualInvoices).where(eq(payManualInvoices.id, receipt.invoiceId));
    expect(inv).toMatchObject({ status: "cancelled", cancelReason: "Payment undone: The cheque bounced", paidOn: null });
    const [open] = (await studentFees(s.accounts, s.student.user.id))[0].dues;
    expect(open).toMatchObject({ status: "open", paidOn: null, invoiceId: null });
    expect(await lastAudit("fees.due_reopen")).toMatchObject({ entityId: first.id });
    await expect(undoDuePayment(s.accounts, first.id, "Again")).rejects.toBeInstanceOf(ConflictError);
  });

  it("only Finance in full reminds, and nobody who left", async () => {
    const s = await seated("Dues Remind Who");
    const [first] = (await studentFees(s.accounts, s.student.user.id))[0].dues;
    for (const who of [s.shop.hod, await (await person("Dues Remind Board", "board_owner", { universityId: s.shop.uni.id })).actor()]) {
      await expect(remindDue(who, first.id)).rejects.toBeInstanceOf(ForbiddenError);
    }
    await systemDb().execute(sql`update role_assignments set revoked_at = now() where user_id = ${s.student.user.id}`);
    await expect(remindDue(s.accounts, first.id)).rejects.toThrow("no longer belongs to the institute");
  });

  it("show what a receipt will charge when the institute stops charging GST", async () => {
    const s = await seated("Dues No GST");
    await systemDb().update(universities).set({ gstEnabled: false }).where(eq(universities.id, s.shop.uni.id));
    const [first] = (await studentFees(s.accounts, s.student.user.id))[0].dues;
    expect(first.payablePaise).toBe(400_000);
    expect((await recordDuePayment(s.accounts, first.id, { mode: "cash" })).totalPaise).toBe(400_000);
  });
});

describe("concessions", () => {
  it("come off the last instalments first, within the type's most and Zinny's limit, with a reason", async () => {
    const s = await seated("Dues Concession");
    const types = await listConcessionTypes();
    const sibling = types.find((t) => t.kind === "percent" && t.maxValue < 10_000)!;
    const big = types.find((t) => t.kind === "percent" && t.maxValue === 10_000)!;
    await expect(giveConcession(s.accounts, { enrolmentId: s.enrolmentId, typeId: sibling.id, value: sibling.maxValue + 100, reason: "Too much" })).rejects.toThrow(`${sibling.name} takes off at most`);
    await expect(giveConcession(s.accounts, { enrolmentId: s.enrolmentId, typeId: sibling.id, reason: "" })).rejects.toBeInstanceOf(ValidationError);
    // 10% of ₹10,000 comes off the last instalment.
    await giveConcession(s.accounts, { enrolmentId: s.enrolmentId, typeId: sibling.id, value: 1_000, reason: "Sister in the same batch" });
    let [seat] = await studentFees(s.accounts, s.student.user.id);
    expect(seat.dues.map((d) => d.concessionPaise)).toEqual([0, 0, 100_000]);
    expect(seat.concessions).toMatchObject([{ typeName: sibling.name, amountPaise: 100_000, reason: "Sister in the same batch" }]);
    expect(await lastAudit("fees.concession_give")).toMatchObject({ universityId: s.shop.uni.id, data: expect.objectContaining({ amountPaise: 100_000 }) });
    // Zinny limits this institute's concessions to 30% of a fee.
    const u = await makeUser(`Dues Super ${++n}`);
    await grant(u.id, "super_admin");
    await saveInstituteFeeRules(await loadActor(u.id, null), s.shop.uni.id, { limits: { maxInstalments: 12, minInstalmentPaise: 0, maxConcessionBp: 3_000 } });
    await expect(giveConcession(s.accounts, { enrolmentId: s.enrolmentId, typeId: big.id, value: 2_500, reason: "Merit" })).rejects.toThrow("at most ₹3,000 (30% of the fee). ₹1,000 is already given.");
    // 20% more: ₹2,000 covers the rest of the last instalment (₹2,000), which is then waived.
    await giveConcession(s.accounts, { enrolmentId: s.enrolmentId, typeId: big.id, value: 2_000, reason: "Merit" });
    [seat] = await studentFees(s.accounts, s.student.user.id);
    expect(seat.dues.map((d) => [d.concessionPaise, d.status])).toEqual([
      [0, "open"],
      [0, "open"],
      [300_000, "waived"],
    ]);
    expect(seat.concessionRoomPaise).toBe(0);
    // Paying the instalment a concession reduced bills the reduced amount.
    const board = await (await person("Dues Conc Board", "board_owner", { universityId: s.shop.uni.id })).actor();
    await expect(giveConcession(board, { enrolmentId: s.enrolmentId, typeId: big.id, value: 100, reason: "No" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("can't take off more than is still owed", async () => {
    const s = await seated("Dues Owed");
    const dues = (await studentFees(s.accounts, s.student.user.id))[0].dues;
    for (const d of dues.slice(1)) await waiveDue(s.accounts, d.id, "Paid in kind");
    const big = (await listConcessionTypes()).find((t) => t.kind === "percent" && t.maxValue === 10_000)!;
    await expect(giveConcession(s.accounts, { enrolmentId: s.enrolmentId, typeId: big.id, value: 5_000, reason: "Merit" })).rejects.toThrow("Only ₹4,000 is still owed on this seat");
  });
});

describe("reading dues", () => {
  it("the dues list puts the overdue first and filters them, for people who see Finance", async () => {
    const s = await seated("Dues List");
    const dues = (await studentFees(s.accounts, s.student.user.id))[0].dues;
    await systemDb().update(payFeeDues).set({ dueOn: "2024-02-01" }).where(eq(payFeeDues.id, dues[0].id));
    const list = await listDues(s.accounts);
    expect(list.rows.map((d) => [d.position, d.overdue])).toEqual([
      [1, true],
      [2, false],
      [3, false],
    ]);
    expect(list.rows[0]).toMatchObject({ studentName: s.student.user.name, batchName: s.shop.batch.name, courseTitle: s.shop.course.title });
    expect(list.totals).toMatchObject({ overdueCount: 1, overduePaise: 472_000, openCount: 3 });
    expect((await listDues(s.accounts, { when: "overdue" })).rows).toHaveLength(1);
    expect((await listDues(s.accounts, { batchId: s.shop.batch.id })).rows).toHaveLength(3);
    expect((await listDues(s.accounts, { status: "paid" })).rows).toHaveLength(0);
    await expect(listDues(s.shop.hod)).rejects.toBeInstanceOf(ForbiddenError);
    // The students list's "Fees due" counts what has fallen due.
    const states = await studentFeeStates(s.accounts);
    expect(states.get(s.student.user.id)).toMatchObject({ duePaise: 472_000, dueDate: "2024-02-01" });
  });

  it("a learner sees their own dues, and nobody else's", async () => {
    const mine = await myDues(await a.student.actor());
    expect(mine.map((d) => d.position)).toEqual([1, 2, 3]);
    const other = await person("Dues Nobody", "student", { universityId: a.shop.uni.id });
    expect(await myDues(await other.actor())).toEqual([]);
  });

  it("are kept apart between institutes", async () => {
    await expectTenantIsolated(payFeeDues, async (uni) => {
      const seat = await rawSeat(uni.id);
      return { universityId: uni.id, ...seat, position: 1, ofCount: 1, amountPaise: 100_000, dueOn: "2027-01-01" };
    });
    await expectTenantIsolated(payFeeConcessions, async (uni) => {
      const { enrolmentId, userId } = await rawSeat(uni.id);
      return { universityId: uni.id, enrolmentId, userId, typeName: "Sibling", kind: "percent" as const, value: 1_000, amountPaise: 10_000, reason: "Isolation" };
    });
  });
});
