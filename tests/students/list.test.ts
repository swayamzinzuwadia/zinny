/**
 * The students list (v2 first release, step 3, part 1): search by name, mobile or student ID,
 * the filters with their counts, and who sees whom.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { students } from "@/db/schema";
import { ensureStudentRecordTx, getStudentPage, listParents, listStudentRows, recordExternalOrder, systemActorFor, withTenant, type Actor } from "@/server/core";
import { createBatch } from "@/server/services/batches";
import { createCourse } from "@/server/services/courses";
import { addStudentToBatch } from "@/server/services/enrolment";
import { studentWaiting, waitingStudentIds } from "@/modules/connect/arrivals";
import { sendOrder } from "@/modules/connect/orders";
import { sendStudent } from "@/modules/connect/students";
import { recentClasses } from "@/modules/live-classes/students";
import { markAttendance } from "@/modules/live-classes/staff";
import { studentFeeStates } from "@/modules/payments/fees";
import { payManualInvoices } from "@/modules/payments/schema";
import { todayIn } from "@/server/lib/dates";
import { addDays } from "@/modules/live-classes/time";
import { makeDepartment, person, setupCourse, slots } from "../fixtures";

afterAll(() => closeDb());

type Shop = Awaited<ReturnType<typeof setupCourse>>;
let s: Shop;
let n = 0;
const uniq = (p: string) => `${p}-${Date.now().toString(36)}-${++n}`;

type Made = { userId: string; email: string; record: typeof students.$inferSelect; actor: () => Promise<Actor> };

/** A student of the shop with a record, as each way in leaves them. */
async function student(shop: Shop, name: string, source: "website" | "staff" | "import" | "joining_code" | "marketplace", details: { contactPhone?: string } = {}): Promise<Made> {
  const p = await person(name, "student", { universityId: shop.uni.id });
  const sys = systemActorFor(shop.uni.id);
  const { student: record } = await withTenant(sys, (tx) => ensureStudentRecordTx(tx, sys, p.user.id, { source, details }));
  return { userId: p.user.id, email: p.user.email, record, actor: p.actor };
}

let riya: Made, arjun: Made, ishaan: Made, tara: Made;

beforeAll(async () => {
  s = await setupCourse({ name: "List Institute", pricePaise: 1_800_000 });
  riya = await student(s, "Riya Shah", "website", { contactPhone: "+919820041127" });
  arjun = await student(s, "Arjun Mehta", "website");
  ishaan = await student(s, "Ishaan Gupta", "staff");
  tara = await student(s, "Tara Iyer", "import");
  await student(s, "Rohan Das", "marketplace");
  await student(s, "Zoya Khan", "joining_code");
  await addStudentToBatch(s.admin, { batchId: s.batch.id, email: riya.email });
  await addStudentToBatch(s.admin, { batchId: s.batch.id, email: ishaan.email });
});

const names = (rows: { record: { displayName: string } }[]) => rows.map((r) => r.record.displayName);

describe("the students list", () => {
  it("lists everyone by name, with the batch they are in", async () => {
    const list = await listStudentRows(s.admin);
    expect(names(list.rows)).toEqual(["Arjun Mehta", "Ishaan Gupta", "Riya Shah", "Rohan Das", "Tara Iyer", "Zoya Khan"]);
    expect(list.total).toBe(6);
    const row = list.rows.find((r) => r.record.id === riya.record.id)!;
    expect(row.seats).toEqual([{ enrolmentId: expect.any(String), batchId: s.batch.id, batchName: "Weekday morning", courseTitle: "Data Analytics" }]);
    expect(row.waiting).toBe(false);
    expect(list.rows.find((r) => r.record.id === arjun.record.id)!.seats).toEqual([]);
  });

  it("finds a student by name, by mobile however it is typed, and by student ID", async () => {
    expect(names((await listStudentRows(s.admin, { search: "riya" })).rows)).toEqual(["Riya Shah"]);
    expect(names((await listStudentRows(s.admin, { search: "98200 41127" })).rows)).toEqual(["Riya Shah"]);
    expect(names((await listStudentRows(s.admin, { search: "41127" })).rows)).toEqual(["Riya Shah"]);
    expect(names((await listStudentRows(s.admin, { search: riya.record.studentNo.toLowerCase() })).rows)).toEqual(["Riya Shah"]);
    expect((await listStudentRows(s.admin, { search: "nobody at all" })).rows).toEqual([]);
    // A wildcard typed into the box is just a character.
    expect((await listStudentRows(s.admin, { search: "%" })).rows).toEqual([]);
  });

  it("counts each filter and lists only its students", async () => {
    const waiting = [arjun.record.id];
    const due = [ishaan.userId, tara.userId];
    const all = await listStudentRows(s.admin, { waitingStudentIds: waiting, feesDueUserIds: due });
    expect(all.counts).toEqual({ everyone: 6, website: 2, staff: 2, marketplace: 1, waiting: 1, fees_due: 2 });
    const view = async (v: Parameters<typeof listStudentRows>[1] extends infer I ? (I extends { view?: infer V } ? V : never) : never) =>
      names((await listStudentRows(s.admin, { view: v, waitingStudentIds: waiting, feesDueUserIds: due })).rows);
    expect(await view("website")).toEqual(["Arjun Mehta", "Riya Shah"]);
    expect(await view("staff")).toEqual(["Ishaan Gupta", "Tara Iyer"]);
    expect(await view("marketplace")).toEqual(["Rohan Das"]);
    expect(await view("waiting")).toEqual(["Arjun Mehta"]);
    expect(await view("fees_due")).toEqual(["Ishaan Gupta", "Tara Iyer"]);
    expect((await listStudentRows(s.admin, { view: "waiting", waitingStudentIds: waiting })).rows[0].waiting).toBe(true);
    // The counts follow the search.
    expect((await listStudentRows(s.admin, { search: "a", view: "website", waitingStudentIds: waiting })).counts).toMatchObject({ website: 2, waiting: 1 });
    expect((await listStudentRows(s.admin, { search: "riya", waitingStudentIds: waiting })).counts).toMatchObject({ everyone: 1, website: 1, waiting: 0 });
    // Nonsense in the lists is ignored, never run as SQL.
    expect((await listStudentRows(s.admin, { view: "waiting", waitingStudentIds: ["x'); drop table students; --"] })).rows).toEqual([]);
    // Pages.
    const page = await listStudentRows(s.admin, { limit: 2, offset: 2 });
    expect(names(page.rows)).toEqual(["Riya Shah", "Rohan Das"]);
    expect(page.total).toBe(6);
  });

  it("shows a viewer only the students in their reach", async () => {
    // A HOD sees students of their department: every test student is placed in it.
    expect((await listStudentRows(s.hod)).total).toBe(6);
    // A HOD of another department, with none of them, sees nobody.
    const other = await makeDepartment(s.uni.id, "MKT", "Marketing");
    const outsider = await (await person("Hod Other", "hod", { universityId: s.uni.id, departmentId: other.id })).actor();
    await systemDb().execute(`delete from student_departments where department_id = '${other.id}'`);
    expect(await listStudentRows(outsider, { waitingStudentIds: [arjun.record.id] })).toEqual({ rows: [], counts: { everyone: 0, website: 0, staff: 0, marketplace: 0, waiting: 0, fees_due: 0 }, total: 0 });
    // Faculty see the students of their own batches.
    const faculty = await (await person("Faculty Two", "permanent_faculty", { universityId: s.uni.id, batchId: s.batch.id })).actor();
    expect(names((await listStudentRows(faculty)).rows)).toEqual(["Ishaan Gupta", "Riya Shah"]);
    // A viewer is told only the batches in their own reach: a seat in another department's batch is not theirs to see.
    const mkt = await makeDepartment(s.uni.id, "MK2", "Marketing two");
    const mktHod = await (await person("Hod Mkt", "hod", { universityId: s.uni.id, departmentId: mkt.id })).actor();
    const mktFaculty = await person("Faculty Mkt", "permanent_faculty", { universityId: s.uni.id, departmentId: mkt.id });
    const mktCourse = await createCourse(mktHod, { departmentId: mkt.id, title: "Brand Basics", pricePaise: 0 });
    const mktBatch = await createBatch(mktHod, { courseId: mktCourse.id, name: "Evening", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 10, slots: slots([1, 3], "18:00", "19:00"), faculty: [{ userId: mktFaculty.user.id, role: "permanent_faculty" }] });
    await addStudentToBatch(s.admin, { batchId: mktBatch.id, email: riya.email });
    const seatsOf = async (viewer: Actor) => (await listStudentRows(viewer, { search: "Riya Shah" })).rows[0].seats.map((x) => x.batchName).sort();
    expect(await seatsOf(s.admin)).toEqual(["Evening", "Weekday morning"]);
    expect(await seatsOf(faculty)).toEqual(["Weekday morning"]);
    expect((await getStudentPage(faculty, riya.record.id)).seats.map((x) => x.batchName)).toEqual(["Weekday morning"]);
    // A HOD also sees a student who paid on the website for one of their courses and has no seat yet.
    await systemDb().execute(`delete from student_departments where department_id = '${mkt.id}'`);
    const paidUp = await student(s, "Paid For Brand", "website");
    await systemDb().execute(`delete from student_departments where user_id = '${paidUp.userId}'`);
    expect(names((await listStudentRows(mktHod)).rows)).toEqual(["Riya Shah"]);
    await recordExternalOrder(s.admin, { studentId: paidUp.record.id, courseId: mktCourse.id, basePaise: 100, gstPaise: 0, totalPaise: 100, externalRef: uniq("BR"), paidAt: new Date() });
    expect(names((await listStudentRows(mktHod)).rows)).toEqual(["Paid For Brand", "Riya Shah"]);
    expect(names((await listStudentRows(s.hod, { search: "Paid For Brand" })).rows)).toEqual([]);
    // A page number that is no number at all is the first page, not an error.
    expect((await listStudentRows(s.admin, { offset: Infinity, limit: NaN })).rows.length).toBeGreaterThan(0);
    // A student sees no list, and neither does another institute's admin see this one's.
    expect((await listStudentRows(await riya.actor())).rows).toEqual([]);
    const elsewhere = await setupCourse({ name: "Elsewhere" });
    expect((await listStudentRows(elsewhere.admin)).rows).toEqual([]);
  });
});

describe("the parents under the list", () => {
  it("lists parents for people who see everyone, and for nobody else", async () => {
    const shop = await setupCourse({ name: "Parents Institute" });
    const parent = await person("Meena Shah", "parent", { universityId: shop.uni.id });
    expect(await listParents(shop.admin)).toEqual([{ userId: parent.user.id, name: "Meena Shah", email: parent.user.email, assignmentId: expect.any(String) }]);
    expect(await listParents(shop.hod)).toEqual([]);
    expect(await listParents(await shop.student("Some Student"))).toEqual([]);
  });
});

describe("who is waiting for a seat", () => {
  it("gives the record ids of students who paid on the website and have no seat", async () => {
    const shop = await setupCourse({ name: "Waiting Institute", pricePaise: 1_800_000 });
    const ref = uniq("wp");
    await sendStudent(shop.admin, ref, { name: "Paid No Seat", email: `${ref}@example.test` });
    await sendOrder(shop.admin, uniq("WC"), { studentRef: ref, courseId: uniq("prod"), courseName: "Unmatched", amountPaise: 1_800_000, paidAt: new Date() });
    const [record] = await systemDb().select().from(students).where(eq(students.sourceRef, ref));
    expect(await waitingStudentIds(shop.admin)).toEqual([record.id]);
    expect(await waitingStudentIds(shop.hod)).toEqual([record.id]);
    expect(await waitingStudentIds(await shop.student("Plain Student"))).toEqual([]);
    // The same for one student, with what they paid for: the amount only for people who may see money.
    expect(await studentWaiting(shop.admin, record.id)).toEqual([{ courseName: "Unmatched", paidAt: expect.any(Date), totalPaise: 1_800_000, recorded: false, heldId: expect.any(String) }]);
    // Core tells the held payment among what has happened, once the page names it.
    const [wait] = await studentWaiting(shop.admin, record.id);
    const told = await getStudentPage(shop.admin, record.id, { also: [{ entity: "conn_order", ids: [wait.heldId!] }] });
    expect(told.happened[0].text).toBe("Paid ₹18,000 on your website for a course that matches nothing in Zinny yet.");
    expect((await getStudentPage(shop.admin, record.id)).happened.map((h) => h.action)).not.toContain("connect.order");
    // A HOD is told nothing of a payment that matches no course yet: it is no department's until it does.
    expect(await studentWaiting(shop.hod, record.id)).toEqual([]);
    // Once it is an order for a course of theirs they are told, without the amount.
    const paid = await student(shop, "Paid For Course", "website");
    await recordExternalOrder(shop.admin, { studentId: paid.record.id, courseId: shop.course.id, basePaise: 500_000, gstPaise: 0, totalPaise: 500_000, externalRef: uniq("HW"), paidAt: new Date() });
    expect(await studentWaiting(shop.hod, paid.record.id)).toEqual([{ courseName: "Data Analytics", paidAt: expect.any(Date), totalPaise: null, recorded: true, heldId: null }]);
    expect(await studentWaiting(shop.admin, paid.record.id)).toEqual([expect.objectContaining({ totalPaise: 500_000 })]);
    expect(await studentWaiting(await shop.student("Other Student"), record.id)).toEqual([]);
    const list = await listStudentRows(shop.admin, { view: "waiting", waitingStudentIds: await waitingStudentIds(shop.admin) });
    expect(names(list.rows)).toEqual(["Paid For Course", "Paid No Seat"]);
  });
});

describe("fees on the list", () => {
  it("says what is due and what is paid, to people who may see money", async () => {
    await systemDb().insert(payManualInvoices).values({
      universityId: s.uni.id,
      number: uniq("TU/MI"),
      financialYear: "26-27",
      userId: ishaan.userId,
      buyerName: "Ishaan Gupta",
      placeOfSupply: "27",
      sellerName: "List Institute Trust",
      sellerStateCode: "27",
      gstApplied: false,
      subtotalPaise: 600_000,
      taxablePaise: 600_000,
      totalPaise: 600_000,
      issueDate: "2026-12-01",
      dueDate: "2026-12-10",
      createdBy: s.admin.userId,
    } as typeof payManualInvoices.$inferInsert);
    const due = await studentFeeStates(s.admin);
    expect([...due.keys()]).toEqual([ishaan.userId]);
    expect(due.get(ishaan.userId)).toEqual({ userId: ishaan.userId, duePaise: 600_000, dueDate: "2026-12-10", paidPaise: 0, upcomingPaise: 0, nextDueDate: null });
    expect((await studentFeeStates(s.admin, [ishaan.userId, riya.userId])).get(ishaan.userId)).toMatchObject({ duePaise: 600_000 });
    // A HOD has no Finance: they are told nothing about fees.
    expect((await studentFeeStates(s.hod)).size).toBe(0);
    expect((await studentFeeStates(s.hod, [ishaan.userId])).size).toBe(0);
  });
});

describe("the last classes as dots", () => {
  it("shows a student's recent classes to people who may see attendance", async () => {
    const shop = await setupCourse({ name: "Dots Institute" });
    const today = todayIn(shop.uni.timezone);
    const batch = await createBatch(shop.hod, { courseId: shop.course.id, name: "Running now", startDate: addDays(today, -10), endDate: addDays(today, 60), seatLimit: 10, slots: slots([1, 2, 3, 4, 5, 6, 7], "07:00", "08:00"), faculty: [{ userId: shop.facultyUserId, role: "permanent_faculty" }] });
    const a = await student(shop, "Dotty Student", "staff");
    await addStudentToBatch(shop.admin, { batchId: batch.id, email: a.email });
    await systemDb().execute(`update enrolments set enrolled_at = now() - interval '9 days', created_at = now() - interval '9 days' where user_id = '${a.userId}' and batch_id = '${batch.id}'`);
    await markAttendance(shop.admin, { batchId: batch.id, date: addDays(today, -2) }, [{ userId: a.userId, status: "late" }]);
    await markAttendance(shop.admin, { batchId: batch.id, date: addDays(today, -1) }, [{ userId: a.userId, status: "present" }]);

    const dots = (await recentClasses(shop.admin, [a.userId])).get(a.userId)!;
    expect(dots.map((d) => [d.date, d.status])).toEqual([
      [addDays(today, -2), "late"],
      [addDays(today, -1), "present"],
    ]);
    expect(dots[0]).toMatchObject({ batchName: "Running now", courseTitle: "Data Analytics" });
    expect((await recentClasses(shop.admin, [a.userId], 1)).get(a.userId)).toHaveLength(1);
    // A student may not read anyone's attendance this way, and an empty ask is an empty answer.
    expect((await recentClasses(await a.actor(), [a.userId])).size).toBe(0);
    expect((await recentClasses(shop.admin, [])).size).toBe(0);
  });
});
