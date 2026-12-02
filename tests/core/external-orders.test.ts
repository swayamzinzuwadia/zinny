/**
 * Orders paid outside Zinny (v2 first release, step 1, part 2): where an order came from,
 * the website's own order ID, and `recordExternalOrder` for a paid order from the website.
 */
import { afterAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, batches, enrolments, invoices, notifications, orders, studentDepartments } from "@/db/schema";
import { systemActorFor } from "@/server/actor";
import { ensureStudentRecordTx, placeExternalOrder, recordExternalOrder, type ExternalOrderInput } from "@/server/core";
import { createBatch, seatsTaken } from "@/server/services/batches";
import { createCourse, updateCourse } from "@/server/services/courses";
import { addStudentToBatch, confirmPayment, holdSeat } from "@/server/services/enrolment";
import { listSales } from "@/server/services/finance";
import { withTenant } from "@/server/tenant";
import { salesOverview } from "@/modules/payments/sales";
import { runTransactions } from "@/modules/reports-board/reports";
import { applyBackfill } from "../../scripts/db-push";
import { eventsOfType } from "../helpers/events";
import { buyRecordings, person, setupCourse, slots, WEEKDAYS } from "../fixtures";

afterAll(() => closeDb());

type Shop = Awaited<ReturnType<typeof setupCourse>>;

/** A student of the institute with its record, the way a website sign-up leaves them. */
async function websiteStudent(s: Shop, name: string) {
  const p = await person(name, "student", { universityId: s.uni.id });
  const sys = systemActorFor(s.uni.id);
  const { student } = await withTenant(sys, (tx) => ensureStudentRecordTx(tx, sys, p.user.id, { source: "website", sourceRef: `wp-${p.user.id.slice(0, 8)}` }));
  return { user: p.user, actor: p.actor, student };
}

let n = 0;
const paid = (studentId: string, courseId: string, over: Partial<ExternalOrderInput> = {}): ExternalOrderInput => ({
  studentId,
  courseId,
  basePaise: 1_800_000,
  gstPaise: 324_000,
  totalPaise: 2_124_000,
  externalRef: `WC-${Date.now()}-${++n}`,
  paidAt: new Date("2026-11-20T10:15:00+05:30"),
  ...over,
});

const orderRow = async (id: string) => (await systemDb().select().from(orders).where(eq(orders.id, id)))[0];
const taken = (batchId: string) => systemDb().transaction((tx) => seatsTaken(tx, batchId));

/** Another published course in the same department, with one batch at the given time. */
async function secondCourse(s: Shop, title: string, start: string, end: string, days = WEEKDAYS) {
  const course = await createCourse(s.hod, { departmentId: s.dept.id, title, pricePaise: 0 });
  const batch = await createBatch(s.hod, {
    courseId: course.id,
    name: "Morning",
    startDate: "2030-11-04",
    endDate: "2031-01-31",
    seatLimit: 20,
    slots: slots(days, start, end),
    faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
  });
  await updateCourse(s.hod, course.id, { status: "published" });
  return { course, batch };
}

describe("a paid order from the website, with the batch already chosen", () => {
  it("enrols the student at once, records the order as paid from the website, and emits both events", async () => {
    const s = await setupCourse({ name: "External University" });
    const w = await websiteStudent(s, "Riya Website");
    const input = paid(w.student.id, s.course.id, { batchId: s.batch.id, paymentRef: "pay_site_1" });
    const r = await recordExternalOrder(s.admin, input);
    expect(r).toMatchObject({ created: true, batchId: s.batch.id, waiting: null, invoiceNumber: null });

    const order = await orderRow(r.orderId);
    expect(order).toMatchObject({
      userId: w.user.id,
      courseId: s.course.id,
      batchId: s.batch.id,
      enrolmentId: r.enrolmentId,
      status: "paid",
      channel: "website",
      externalRef: input.externalRef,
      basePaise: 1_800_000,
      gstPaise: 324_000,
      totalPaise: 2_124_000,
      gateway: "website",
      gatewayPaymentId: "pay_site_1",
      waitingReason: null,
    });
    expect(order.paidAt?.toISOString()).toBe(input.paidAt.toISOString());
    const [seat] = await systemDb().select().from(enrolments).where(eq(enrolments.id, r.enrolmentId!));
    expect(seat).toMatchObject({ userId: w.user.id, batchId: s.batch.id, status: "active" });
    // The student sees the batch's department's courses, and is told.
    expect((await systemDb().select().from(studentDepartments).where(eq(studentDepartments.userId, w.user.id))).map((d) => d.departmentId)).toContain(s.dept.id);
    const told = await systemDb().select().from(notifications).where(and(eq(notifications.userId, w.user.id), eq(notifications.kind, "enrolment.confirmed")));
    expect(told).toHaveLength(1);

    // No Zinny invoice: the website has invoiced already.
    expect(await systemDb().select().from(invoices).where(eq(invoices.orderId, r.orderId))).toEqual([]);
    const pay = (await eventsOfType("payment.confirmed", s.uni.id)).filter((e) => (e.payload as { orderId: string }).orderId === r.orderId);
    expect(pay.map((e) => e.payload)).toEqual([{ orderId: r.orderId, userId: w.user.id, courseId: s.course.id, batchId: s.batch.id, totalPaise: 2_124_000, invoiceNumber: null }]);
    const enr = (await eventsOfType("enrolment.confirmed", s.uni.id)).filter((e) => (e.payload as { enrolmentId: string }).enrolmentId === r.enrolmentId);
    expect(enr.map((e) => e.payload)).toEqual([{ enrolmentId: r.enrolmentId, userId: w.user.id, courseId: s.course.id, batchId: s.batch.id }]);
    const logged = await systemDb().select().from(auditLog).where(and(eq(auditLog.action, "order.external_record"), eq(auditLog.entityId, r.orderId)));
    expect(logged).toHaveLength(1);
  });

  it("issues a Zinny GST invoice only when asked", async () => {
    const s = await setupCourse({ name: "External Invoice University" });
    const w = await websiteStudent(s, "Invoice Ila");
    const r = await recordExternalOrder(s.admin, paid(w.student.id, s.course.id, { batchId: s.batch.id, issueInvoice: true }));
    expect(r.invoiceNumber).toMatch(/^TU\/\d{2}-\d{2}\/\d{5}$/);
    const [inv] = await systemDb().select().from(invoices).where(eq(invoices.orderId, r.orderId));
    expect(inv).toMatchObject({ number: r.invoiceNumber, basePaise: 1_800_000, totalPaise: 2_124_000, description: "Data Analytics — Weekday morning" });
    const [pay] = (await eventsOfType("payment.confirmed", s.uni.id)).filter((e) => (e.payload as { orderId: string }).orderId === r.orderId);
    expect((pay.payload as { invoiceNumber: string | null }).invoiceNumber).toBe(r.invoiceNumber);
  });

  it("calling it twice with the same website order ID changes nothing and returns the first result", async () => {
    const s = await setupCourse({ name: "External Twice University" });
    const w = await websiteStudent(s, "Twice Tanu");
    const input = paid(w.student.id, s.course.id, { batchId: s.batch.id });
    const first = await recordExternalOrder(s.admin, input);
    const again = await recordExternalOrder(s.admin, input);
    expect(again).toEqual({ ...first, created: false });
    expect(await systemDb().select().from(orders).where(eq(orders.universityId, s.uni.id))).toHaveLength(1);
    expect(await systemDb().select().from(enrolments).where(eq(enrolments.userId, w.user.id))).toHaveLength(1);
    expect((await eventsOfType("payment.confirmed", s.uni.id)).filter((e) => (e.payload as { orderId: string }).orderId === first.orderId)).toHaveLength(1);
    // Two requests at the same moment still make one order.
    const racing = paid(w.student.id, s.course.id, { externalRef: `${input.externalRef}-race` });
    const both = await Promise.all([recordExternalOrder(s.admin, racing), recordExternalOrder(s.admin, racing)]);
    expect(both[0].orderId).toBe(both[1].orderId);
    expect(both.filter((b) => b.created)).toHaveLength(1);
    // The same ID for a different student or amount is a mistake at the website's end, not a retry.
    const other = await websiteStudent(s, "Other Omi");
    await expect(recordExternalOrder(s.admin, { ...input, studentId: other.student.id })).rejects.toMatchObject({ code: "external_ref_reused" });
    await expect(recordExternalOrder(s.admin, { ...input, basePaise: 100, gstPaise: 0, totalPaise: 100 })).rejects.toMatchObject({ code: "external_ref_reused" });
    // Another institute may use the same order ID.
    const t = await setupCourse({ name: "External Twice Other University" });
    const tw = await websiteStudent(t, "Twice Elsewhere");
    await expect(recordExternalOrder(t.admin, paid(tw.student.id, t.course.id, { externalRef: input.externalRef }))).resolves.toMatchObject({ created: true });
  });
});

describe("a paid order from the website that can't be given the seat", () => {
  it("without a batch: records the order against the student and course, with no enrolment yet", async () => {
    const s = await setupCourse({ name: "External Waiting University" });
    const w = await websiteStudent(s, "Waiting Wamika");
    const r = await recordExternalOrder(s.admin, paid(w.student.id, s.course.id));
    expect(r).toMatchObject({ created: true, enrolmentId: null, batchId: null, waiting: { reason: "no_batch" } });
    expect(await orderRow(r.orderId)).toMatchObject({ status: "paid", channel: "website", batchId: null, enrolmentId: null, courseId: s.course.id, userId: w.user.id, waitingReason: "no_batch" });
    expect(await systemDb().select().from(enrolments).where(eq(enrolments.userId, w.user.id))).toEqual([]);
    // The money still counts: the payment event goes out without a batch, and Sales lists the order.
    const [pay] = (await eventsOfType("payment.confirmed", s.uni.id)).filter((e) => (e.payload as { orderId: string }).orderId === r.orderId);
    expect(pay.payload).toMatchObject({ batchId: null, totalPaise: 2_124_000 });
    expect((await listSales(s.admin)).find((o) => o.id === r.orderId)).toMatchObject({ batch: null, course: "Data Analytics", totalPaise: 2_124_000 });
    // The Sales page and the transactions report keep it too, with no batch named.
    const sales = await salesOverview(s.admin, {});
    expect(sales.rows.find((o) => o.id === r.orderId)).toMatchObject({ batch: null, course: "Data Analytics", status: "paid", totalPaise: 2_124_000 });
    expect(sales.totals).toMatchObject({ paidOrders: 1, grossPaise: 2_124_000 });
    const report = await runTransactions(s.admin, {});
    expect(report.rows).toEqual([expect.objectContaining({ student: w.user.name, course: "Data Analytics", batch: null, status: "Paid" })]);
    expect((await runTransactions(s.admin, { courseId: s.course.id })).rows).toHaveLength(1);
    expect((await runTransactions(s.admin, { batchId: s.batch.id })).rows).toHaveLength(0);
  });

  it("a full batch is not an error: the order is recorded without a batch and says why", async () => {
    const s = await setupCourse({ name: "External Full University", seatLimit: 1 });
    await holdSeat(await s.student("Seat Sita"), { batchId: s.batch.id });
    const w = await websiteStudent(s, "Late Lalit");
    const r = await recordExternalOrder(s.admin, paid(w.student.id, s.course.id, { batchId: s.batch.id }));
    expect(r).toMatchObject({ created: true, enrolmentId: null, batchId: null, waiting: { reason: "batch_full", note: "Weekday morning is full." } });
    expect(await orderRow(r.orderId)).toMatchObject({ status: "paid", batchId: null, waitingReason: "batch_full", waitingNote: "Weekday morning is full." });
    expect(await taken(s.batch.id)).toBe(1);
  });

  it("a clash is not an error: the order is recorded without a batch and names the clashing batch", async () => {
    const s = await setupCourse({ name: "External Clash University" });
    const physics = await secondCourse(s, "Physics", "10:00", "12:00");
    const w = await websiteStudent(s, "Clash Chirag");
    await addStudentToBatch(s.admin, { batchId: s.batch.id, email: w.user.email });
    const r = await recordExternalOrder(s.admin, paid(w.student.id, physics.course.id, { batchId: physics.batch.id }));
    expect(r).toMatchObject({ created: true, enrolmentId: null, batchId: null, waiting: { reason: "clash" } });
    expect(r.waiting!.note).toBe("Morning clashes with Data Analytics – Weekday morning on Mon to Fri, 9 am–11 am.");
    expect(await orderRow(r.orderId)).toMatchObject({ status: "paid", courseId: physics.course.id, batchId: null, waitingReason: "clash" });
    expect(await taken(physics.batch.id)).toBe(0);
  });

  it("a student who already studies the course, and a batch that has closed, wait too", async () => {
    const s = await setupCourse({ name: "External Other Reasons University" });
    const w = await websiteStudent(s, "Already Anvi");
    await addStudentToBatch(s.admin, { batchId: s.batch.id, email: w.user.email });
    const dup = await recordExternalOrder(s.admin, paid(w.student.id, s.course.id, { batchId: s.batch.id }));
    expect(dup.waiting).toMatchObject({ reason: "already_enrolled" });
    expect(await systemDb().select().from(enrolments).where(eq(enrolments.userId, w.user.id))).toHaveLength(1);

    const x = await websiteStudent(s, "Closed Chitra");
    await systemDb().update(batches).set({ status: "closed" }).where(eq(batches.id, s.batch.id));
    const closed = await recordExternalOrder(s.admin, paid(x.student.id, s.course.id, { batchId: s.batch.id }));
    expect(closed.waiting).toMatchObject({ reason: "batch_closed" });
  });
});

describe("attaching the batch later", () => {
  it("staff place a waiting order: the same order gets its seat, and the student is told", async () => {
    const s = await setupCourse({ name: "External Place University" });
    const w = await websiteStudent(s, "Place Pari");
    const waiting = await recordExternalOrder(s.admin, paid(w.student.id, s.course.id));
    const placed = await placeExternalOrder(s.hod, { orderId: waiting.orderId, batchId: s.batch.id });
    expect(placed).toMatchObject({ orderId: waiting.orderId, created: false, batchId: s.batch.id, waiting: null });
    expect(await orderRow(waiting.orderId)).toMatchObject({ batchId: s.batch.id, enrolmentId: placed.enrolmentId, waitingReason: null, waitingNote: null, status: "paid" });
    const [seat] = await systemDb().select().from(enrolments).where(eq(enrolments.id, placed.enrolmentId!));
    expect(seat).toMatchObject({ userId: w.user.id, status: "active", batchId: s.batch.id });
    expect((await eventsOfType("enrolment.confirmed", s.uni.id)).filter((e) => (e.payload as { enrolmentId: string }).enrolmentId === placed.enrolmentId)).toHaveLength(1);
    // The payment was announced when the order arrived, not again now.
    expect((await eventsOfType("payment.confirmed", s.uni.id)).filter((e) => (e.payload as { orderId: string }).orderId === waiting.orderId)).toHaveLength(1);
    // Placing it again is refused: it already has its seat.
    await expect(placeExternalOrder(s.hod, { orderId: waiting.orderId, batchId: s.batch.id })).rejects.toMatchObject({ code: "already_placed" });
  });

  it("here a full batch or a clash is refused, so staff pick another batch", async () => {
    const s = await setupCourse({ name: "External Place Firm University", seatLimit: 1 });
    const physics = await secondCourse(s, "Physics", "10:00", "12:00");
    const w = await websiteStudent(s, "Firm Fatima");
    await addStudentToBatch(s.admin, { batchId: s.batch.id, email: w.user.email });
    const clash = await recordExternalOrder(s.admin, paid(w.student.id, physics.course.id));
    await expect(placeExternalOrder(s.admin, { orderId: clash.orderId, batchId: physics.batch.id })).rejects.toMatchObject({
      code: "clash",
      message: expect.stringContaining("Data Analytics – Weekday morning"),
    });
    const late = await websiteStudent(s, "Full Feroz");
    const full = await recordExternalOrder(s.admin, paid(late.student.id, s.course.id));
    await expect(placeExternalOrder(s.admin, { orderId: full.orderId, batchId: s.batch.id })).rejects.toMatchObject({ code: "batch_full" });
    await expect(placeExternalOrder(s.admin, { orderId: full.orderId, batchId: physics.batch.id })).rejects.toThrow(/another course/);
    expect(await orderRow(full.orderId)).toMatchObject({ batchId: null, enrolmentId: null });
  });
});

describe("who may record and place", () => {
  it("recording needs finance.manage: admin and accounts may, a HOD and a student may not", async () => {
    const s = await setupCourse({ name: "External Rights University" });
    const w = await websiteStudent(s, "Rights Rhea");
    const accounts = await (await person("Arun Accounts", "accounts_fees", { universityId: s.uni.id })).actor();
    await expect(recordExternalOrder(s.hod, paid(w.student.id, s.course.id))).rejects.toMatchObject({ code: "forbidden" });
    await expect(recordExternalOrder(await w.actor(), paid(w.student.id, s.course.id))).rejects.toMatchObject({ code: "forbidden" });
    await expect(recordExternalOrder(accounts, paid(w.student.id, s.course.id))).resolves.toMatchObject({ created: true });
    await expect(recordExternalOrder(systemActorFor(s.uni.id), paid(w.student.id, s.course.id))).resolves.toMatchObject({ created: true });
  });

  it("placing needs user.admit for the batch: its HOD may, another department's HOD and faculty may not", async () => {
    const s = await setupCourse({ name: "External Place Rights University" });
    const { makeDepartment } = await import("../fixtures");
    const design = await makeDepartment(s.uni.id, "DES", "Design");
    const designHod = await (await person("Hod Dev", "hod", { universityId: s.uni.id, departmentId: design.id })).actor();
    const { loadActor } = await import("@/server/actor");
    const faculty = await loadActor(s.facultyUserId, s.uni.id);
    const w = await websiteStudent(s, "Place Rights Pia");
    const waiting = await recordExternalOrder(s.admin, paid(w.student.id, s.course.id));
    await expect(placeExternalOrder(designHod, { orderId: waiting.orderId, batchId: s.batch.id })).rejects.toMatchObject({ code: "forbidden" });
    await expect(placeExternalOrder(faculty, { orderId: waiting.orderId, batchId: s.batch.id })).rejects.toMatchObject({ code: "forbidden" });
    await expect(placeExternalOrder(s.hod, { orderId: waiting.orderId, batchId: s.batch.id })).resolves.toMatchObject({ waiting: null });
  });

  it("refuses amounts that don't add up, a missing order ID, and a student or course of another institute", async () => {
    const s = await setupCourse({ name: "External Validation University" });
    const other = await setupCourse({ name: "External Validation Other University" });
    const w = await websiteStudent(s, "Valid Vidya");
    const theirs = await websiteStudent(other, "Theirs Tejas");
    await expect(recordExternalOrder(s.admin, paid(w.student.id, s.course.id, { totalPaise: 1 }))).rejects.toThrow(/add up/);
    await expect(recordExternalOrder(s.admin, paid(w.student.id, s.course.id, { basePaise: -5, gstPaise: 0, totalPaise: -5 }))).rejects.toThrow(/whole number of paise/);
    await expect(recordExternalOrder(s.admin, paid(w.student.id, s.course.id, { externalRef: "  " }))).rejects.toThrow(/order ID/);
    await expect(recordExternalOrder(s.admin, paid(theirs.student.id, s.course.id))).rejects.toMatchObject({ code: "not_found" });
    await expect(recordExternalOrder(s.admin, paid(w.student.id, other.course.id))).rejects.toMatchObject({ code: "not_found" });
    await expect(recordExternalOrder(s.admin, paid(w.student.id, s.course.id, { batchId: other.batch.id }))).rejects.toMatchObject({ code: "not_found" });
    expect(await systemDb().select().from(orders).where(eq(orders.universityId, s.uni.id))).toEqual([]);
  });
});

describe("where existing orders came from", () => {
  it("a marketplace purchase is recorded as marketplace, and the backfill marks older ones", async () => {
    const s = await setupCourse({ name: "Channel University", pricePaise: 150_000 });
    const buyer = await s.student("Buyer Bhanu");
    const held = await buyRecordings(buyer, s.batch.id);
    await confirmPayment(s.uni.id, { orderId: held.order.id, gatewayPaymentId: "pay_ch_1" });
    expect(await orderRow(held.order.id)).toMatchObject({ channel: "marketplace", externalRef: null, status: "paid" });

    // As rows made before the column existed look: everything "portal".
    await systemDb().update(orders).set({ channel: "portal" }).where(eq(orders.id, held.order.id));
    await applyBackfill(process.env.DATABASE_URL_OWNER!);
    expect((await orderRow(held.order.id)).channel).toBe("marketplace");
  });
});
