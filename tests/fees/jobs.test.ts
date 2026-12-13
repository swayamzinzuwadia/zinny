/**
 * The daily fee job (v2 fees, part 4): reminders and late fees follow the rules in force at
 * the institute, and change when the rules change. Also the overdue row in "Needs you" and
 * the fees report.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, notifications } from "@/db/schema";
import { loadActor, systemActorFor } from "@/server/actor";
import { saveInstituteFeeRules, todayIn, type Actor, type LateFees, type Reminders } from "@/server/core";
import { ForbiddenError } from "@/server/errors";
import { overdueFeeRows } from "@/modules/payments/components/fees-attention";
import { DUE_REMINDER_KIND, recordDuePayment, studentFees, waiveLateFee } from "@/modules/payments/fee-dues";
import { nextLateFee, reminderToday, runFeeDuesDaily } from "@/modules/payments/fee-jobs";
import { saveFeePlan } from "@/modules/payments/fee-plans";
import { feeCollection } from "@/modules/payments/fee-report";
import { payFeeDues, payManualInvoices } from "@/modules/payments/schema";
import { addStudentToBatch } from "@/server/services/enrolment";
import { drainEvents } from "../helpers/events";
import { grant, makeUser, person, setupCourse, slotHref } from "../fixtures";

afterAll(() => closeDb());

const addDays = (d: string, days: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + days);
  return x.toISOString().slice(0, 10);
};
const reminders: Reminders = { on: true, daysBefore: [3], onDueDate: true, everyDaysAfter: 7, maxAfter: 2 };
const lateFees: LateFees = { on: true, graceDays: 5, kind: "flat", flatPaise: 50_000, percentBp: 0, repeatDays: 0, capPaise: 120_000 };
let superAdmin: Actor;
let n = 0;

beforeAll(async () => {
  const u = await makeUser("Fee Jobs Super");
  await grant(u.id, "super_admin");
  superAdmin = await loadActor(u.id, null);
});

/** A seated student with one ₹10,000 instalment, falling due `dueOn`, at an institute whose rules Zinny set. */
async function oneDue(name: string, dueOn: string) {
  const shop = await setupCourse({ name, pricePaise: 1_000_000 });
  await saveFeePlan(shop.admin, { courseId: shop.course.id, feePaise: 1_000_000, schedule: "after_seat", instalments: [{ amountPaise: 1_000_000, afterDays: 0 }] });
  // Set by Zinny for this institute, so other files changing what institutes may set don't touch them.
  await saveInstituteFeeRules(superAdmin, shop.uni.id, { reminders, lateFees });
  const student = await person(`Jobs Student ${++n}`, "student", { universityId: shop.uni.id });
  await addStudentToBatch(shop.admin, { batchId: shop.batch.id, email: student.user.email });
  await drainEvents();
  const [due] = await systemDb().select().from(payFeeDues).where(eq(payFeeDues.userId, student.user.id));
  await systemDb().update(payFeeDues).set({ dueOn }).where(eq(payFeeDues.id, due.id));
  return { shop, student, dueId: due.id, sys: systemActorFor(shop.uni.id) };
}

const remindersFor = (userId: string) => systemDb().select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.kind, DUE_REMINDER_KIND)));
const dueRow = async (id: string) => (await systemDb().select().from(payFeeDues).where(eq(payFeeDues.id, id)))[0];

describe("the schedule", () => {
  const due = { dueOn: "2027-01-20", lastRemindedOn: null, remindersAfter: 0 };
  it("reminds on the days before, on the day, then every so many days, at most so many times", () => {
    expect(reminderToday(due, "2027-01-17", reminders)).toBe("before");
    expect(reminderToday(due, "2027-01-18", reminders)).toBeNull();
    expect(reminderToday(due, "2027-01-20", reminders)).toBe("on");
    expect(reminderToday(due, "2027-01-26", reminders)).toBeNull();
    expect(reminderToday(due, "2027-01-27", reminders)).toBe("after");
    // The next one a week after the last one sent after the due date; a missed day catches up.
    expect(reminderToday({ ...due, lastRemindedOn: "2027-01-27", remindersAfter: 1 }, "2027-02-02", reminders)).toBeNull();
    expect(reminderToday({ ...due, lastRemindedOn: "2027-01-27", remindersAfter: 1 }, "2027-02-05", reminders)).toBe("after");
    expect(reminderToday({ ...due, lastRemindedOn: "2027-02-03", remindersAfter: 2 }, "2027-02-20", reminders)).toBeNull();
    // Once a day at most, and nothing when reminders are off.
    expect(reminderToday({ ...due, lastRemindedOn: "2027-01-20" }, "2027-01-20", reminders)).toBeNull();
    expect(reminderToday(due, "2027-01-20", { ...reminders, on: false })).toBeNull();
  });

  it("charges a late fee after the grace days, again only when the days have passed since the last, never above the most", () => {
    const d = { dueOn: "2027-01-01", amountPaise: 1_000_000, concessionPaise: 0, lateFeePaise: 0, lateFeesCharged: 0, lastLateFeeOn: null };
    expect(nextLateFee(d, "2027-01-06", lateFees)).toBe(0);
    expect(nextLateFee(d, "2027-01-07", lateFees)).toBe(50_000);
    // Turned on long after the due date: one charge, not one for every week already past.
    expect(nextLateFee(d, "2027-06-01", { ...lateFees, repeatDays: 7 })).toBe(50_000);
    const once = { ...d, lateFeePaise: 50_000, lateFeesCharged: 1, lastLateFeeOn: "2027-01-07" };
    expect(nextLateFee(once, "2027-03-01", lateFees)).toBe(0);
    const weekly = { ...lateFees, repeatDays: 7 };
    expect(nextLateFee(once, "2027-01-13", weekly)).toBe(0);
    expect(nextLateFee(once, "2027-01-14", weekly)).toBe(50_000);
    // The most: only what is left under it, and nothing once it is reached.
    expect(nextLateFee({ ...once, lateFeePaise: 100_000, lateFeesCharged: 2, lastLateFeeOn: "2027-01-14" }, "2027-01-21", weekly)).toBe(20_000);
    expect(nextLateFee({ ...once, lateFeePaise: 120_000, lateFeesCharged: 3, lastLateFeeOn: "2027-01-21" }, "2027-01-28", weekly)).toBe(0);
    // 2% of what is overdue, after the concession; nothing on an instalment a concession covers.
    expect(nextLateFee({ ...d, concessionPaise: 200_000 }, "2027-01-07", { ...lateFees, kind: "percent", percentBp: 200 })).toBe(16_000);
    expect(nextLateFee({ ...d, concessionPaise: 1_000_000 }, "2027-01-07", lateFees)).toBe(0);
    expect(nextLateFee(d, "2027-03-01", { ...lateFees, on: false })).toBe(0);
  });
});

describe("the daily run", () => {
  it("charges the late fee and reminds, once a day, and follows the rules when they change", async () => {
    const today = todayIn("Asia/Kolkata");
    const s = await oneDue("Jobs Late", addDays(today, -8));
    const first = await runFeeDuesDaily(s.sys);
    expect(first).toMatchObject({ charged: 1, reminded: 1, lateFeePaise: 50_000 });
    expect(await dueRow(s.dueId)).toMatchObject({ lateFeePaise: 50_000, lateFeesCharged: 1, lastLateFeeOn: today, remindersAfter: 1, lastRemindedOn: today });
    const sent = await remindersFor(s.student.user.id);
    expect(sent).toHaveLength(1);
    expect(sent[0].title).toContain("is overdue");
    // ₹10,000 + ₹500 late fee, with 18% GST.
    expect(sent[0].body).toContain("₹12,390");
    const charged = (await systemDb().select().from(auditLog).where(eq(auditLog.action, "fees.late_fee")).orderBy(desc(auditLog.at)).limit(1))[0];
    expect(charged).toMatchObject({ universityId: s.shop.uni.id, entityId: s.dueId, data: expect.objectContaining({ source: "institute" }) });
    // Again the same day: nothing new.
    expect(await runFeeDuesDaily(s.sys)).toEqual({ reminded: 0, charged: 0, lateFeePaise: 0 });
    // Zinny makes the late fee daily and ₹1,000: a run the next day adds one charge at the new rate; the first keeps its amount.
    await saveInstituteFeeRules(superAdmin, s.shop.uni.id, { lateFees: { ...lateFees, flatPaise: 100_000, repeatDays: 1, capPaise: 1_000_000 } });
    expect((await runFeeDuesDaily(s.sys)).charged).toBe(0);
    await systemDb().update(payFeeDues).set({ lastLateFeeOn: addDays(today, -1) }).where(eq(payFeeDues.id, s.dueId));
    expect((await runFeeDuesDaily(s.sys)).charged).toBe(1);
    expect(await dueRow(s.dueId)).toMatchObject({ lateFeePaise: 150_000, lateFeesCharged: 2 });
  });

  it("stops charging once staff waive the late fee, and a payment then bills what is left", async () => {
    const today = todayIn("Asia/Kolkata");
    const s = await oneDue("Jobs Waive", addDays(today, -6));
    await runFeeDuesDaily(s.sys);
    expect((await dueRow(s.dueId)).lateFeePaise).toBe(50_000);
    const board = await (await person("Jobs Board", "board_owner", { universityId: s.shop.uni.id })).actor();
    await expect(waiveLateFee(board, s.dueId, "Bank delay")).rejects.toBeInstanceOf(ForbiddenError);
    await waiveLateFee(s.shop.admin, s.dueId, "Paid on time at the bank");
    await saveInstituteFeeRules(superAdmin, s.shop.uni.id, { lateFees: { ...lateFees, repeatDays: 1 } });
    await systemDb().update(payFeeDues).set({ lastLateFeeOn: addDays(today, -3) }).where(eq(payFeeDues.id, s.dueId));
    expect((await runFeeDuesDaily(s.sys)).charged).toBe(0);
    expect(await dueRow(s.dueId)).toMatchObject({ lateFeePaise: 0, lateFeeWaivedReason: "Paid on time at the bank" });
    const receipt = await recordDuePayment(s.shop.admin, s.dueId, { mode: "cash" });
    expect(receipt.totalPaise).toBe(1_180_000);
  });

  it("settles an instalment a concession covers whole once its late fee is waived", async () => {
    const today = todayIn("Asia/Kolkata");
    const s = await oneDue("Jobs Covered", addDays(today, -6));
    await runFeeDuesDaily(s.sys);
    await systemDb().update(payFeeDues).set({ concessionPaise: 1_000_000 }).where(eq(payFeeDues.id, s.dueId));
    await waiveLateFee(s.shop.admin, s.dueId, "Scholarship covers it");
    expect(await dueRow(s.dueId)).toMatchObject({ status: "waived", waivedReason: "Covered by a concession", lateFeePaise: 0 });
  });

  it("puts a late fee on the receipt as its own line", async () => {
    const today = todayIn("Asia/Kolkata");
    const s = await oneDue("Jobs Receipt", addDays(today, -6));
    await runFeeDuesDaily(s.sys);
    const receipt = await recordDuePayment(s.shop.admin, s.dueId, { mode: "cash" });
    const [inv] = await systemDb().select().from(payManualInvoices).where(eq(payManualInvoices.id, receipt.invoiceId));
    expect(inv).toMatchObject({ taxablePaise: 1_050_000, totalPaise: 1_239_000 });
  });

  it("does nothing when the rules are off, and doesn't remind a student who left", async () => {
    const today = todayIn("Asia/Kolkata");
    const s = await oneDue("Jobs Off", addDays(today, -10));
    await saveInstituteFeeRules(superAdmin, s.shop.uni.id, { reminders: { ...reminders, on: false }, lateFees: { ...lateFees, on: false } });
    expect(await runFeeDuesDaily(s.sys)).toEqual({ reminded: 0, charged: 0, lateFeePaise: 0 });
    const left = await oneDue("Jobs Left", addDays(today, 3));
    await systemDb().execute(`update role_assignments set revoked_at = now() where user_id = '${left.student.user.id}'`);
    expect((await runFeeDuesDaily(left.sys)).reminded).toBe(0);
  });
});

describe("what staff see", () => {
  it("\"Needs you\" counts the overdue, for people who see Finance", async () => {
    const today = todayIn("Asia/Kolkata");
    const s = await oneDue("Jobs Needs", addDays(today, -2));
    const university = { id: s.shop.uni.id, slug: s.shop.uni.slug } as never;
    const rows = await overdueFeeRows({ uni: s.shop.uni.slug, href: slotHref(s.shop.uni.slug), actor: s.shop.admin, university, today });
    expect(rows).toEqual([expect.objectContaining({ key: "fees-overdue", text: "1 fee instalment overdue", tone: "warn", href: `/${s.shop.uni.slug}/admin/finance/fees/dues?when=overdue` })]);
    expect(await overdueFeeRows({ uni: s.shop.uni.slug, href: slotHref(s.shop.uni.slug), actor: s.shop.hod, university, today })).toEqual([]);
  });

  it("the report shows collected and outstanding by batch and month", async () => {
    const today = todayIn("Asia/Kolkata");
    const s = await oneDue("Jobs Report", addDays(today, -1));
    const fees = await studentFees(s.shop.admin, s.student.user.id);
    expect(fees[0].dues).toHaveLength(1);
    let r = await feeCollection(s.shop.admin, {});
    expect(r.rows).toEqual([expect.objectContaining({ course: s.shop.course.title, batch: s.shop.batch.name, instalments: 1, collected: 0, outstanding: 1_180_000, overdue: 1_180_000 })]);
    await recordDuePayment(s.shop.admin, s.dueId, { mode: "cash" });
    r = await feeCollection(s.shop.admin, { batchId: s.shop.batch.id });
    expect(r.rows[0]).toMatchObject({ collected: 1_180_000, outstanding: 0 });
    await expect(feeCollection(s.shop.hod, {})).rejects.toBeInstanceOf(ForbiddenError);
  });
});
