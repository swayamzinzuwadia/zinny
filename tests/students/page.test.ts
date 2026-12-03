/**
 * The student page (v2 first release, step 3, part 2): one student's record, seats, payments
 * and what has happened to them, for the staff who may see them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, systemDb } from "@/db/client";
import { payManualInvoices } from "@/modules/payments/schema";
import { studentInvoices } from "@/modules/payments/fees";
import { ensureStudentRecordTx, getStudentPage, recordExternalOrder, studentJourney, systemActorFor, updateStudent, withTenant, type Actor, type StudentPage } from "@/server/core";
import { loadActor } from "@/server/actor";
import { createBatch } from "@/server/services/batches";
import { createCourse } from "@/server/services/courses";
import { addStudentToBatch } from "@/server/services/enrolment";
import { NotFoundError } from "@/server/errors";
import { makeDepartment, person, setupCourse, slots } from "../fixtures";

afterAll(() => closeDb());

type Shop = Awaited<ReturnType<typeof setupCourse>>;
let s: Shop;
let n = 0;
const uniq = (p: string) => `${p}-${Date.now().toString(36)}-${++n}`;
const FEE = 1_800_000;

async function student(shop: Shop, name: string, source: "website" | "staff") {
  const p = await person(name, "student", { universityId: shop.uni.id });
  const sys = systemActorFor(shop.uni.id);
  // A website's student is made by the website's key, which is nobody; a staff one by the admin.
  const by = source === "website" ? sys : shop.admin;
  const { student: record } = await withTenant(by, (tx) => ensureStudentRecordTx(tx, by, p.user.id, { source, details: { city: "Ahmedabad", extra: { heard_from: "Instagram" } } }));
  return { userId: p.user.id, email: p.user.email, record, actor: p.actor };
}

let riya: Awaited<ReturnType<typeof student>>;
let ishaan: Awaited<ReturnType<typeof student>>;

beforeAll(async () => {
  s = await setupCourse({ name: "Page Institute", pricePaise: FEE });
  riya = await student(s, "Riya Shah", "website");
  ishaan = await student(s, "Ishaan Gupta", "staff");
  await recordExternalOrder(s.admin, { studentId: riya.record.id, courseId: s.course.id, batchId: s.batch.id, basePaise: FEE, gstPaise: 0, totalPaise: FEE, externalRef: uniq("WEB"), paidAt: new Date("2026-11-28T10:00:00+05:30"), issueInvoice: true });
  await addStudentToBatch(s.admin, { batchId: s.batch.id, email: ishaan.email });
});

const texts = (p: StudentPage) => p.happened.map((h) => h.text);

describe("the student page", () => {
  it("gives the record, the departments, the seat with its first class, the payment and its invoice", async () => {
    const page = await getStudentPage(s.admin, riya.record.id);
    expect(page.record).toMatchObject({ id: riya.record.id, displayName: "Riya Shah", source: "website", city: "Ahmedabad", extra: { heard_from: "Instagram" } });
    expect(page.departments).toEqual([{ id: s.dept.id, name: "Computer Science" }]);
    expect(page.seats).toEqual([
      expect.objectContaining({
        batchId: s.batch.id,
        batchName: "Weekday morning",
        courseTitle: "Data Analytics",
        status: "active",
        // The batch starts on Monday 4 November 2030, 9 to 11.
        firstClass: { date: "2030-11-04", startTime: "09:00", endTime: "11:00" },
      }),
    ]);
    expect(page.seesMoney).toBe(true);
    expect(page.orders).toEqual([
      expect.objectContaining({ courseTitle: "Data Analytics", batchName: "Weekday morning", channel: "website", status: "paid", totalPaise: FEE, invoiceNumber: expect.stringMatching(/\d/) }),
    ]);
    expect(page.orders[0].paidAt?.toISOString()).toBe("2026-11-28T04:30:00.000Z");
  });

  it("tells what has happened in plain sentences, newest first", async () => {
    await updateStudent(s.admin, riya.record.id, { city: "Surat", guardianName: "Meena Shah" });
    const page = await getStudentPage(s.admin, riya.record.id);
    expect(texts(page)).toEqual([
      "Admin Asha changed Riya's guardian and city.",
      "Paid ₹18,000 on your website and got a seat in Data Analytics, Weekday morning.",
      `Signed up on your website. Student ID ${riya.record.studentNo} given.`,
    ]);
    expect(page.happened.every((h) => h.at instanceof Date)).toBe(true);

    expect(texts(await getStudentPage(s.admin, ishaan.record.id))).toEqual([
      "Admin Asha added Ishaan to Data Analytics, Weekday morning.",
      `Admin Asha added Ishaan. Student ID ${ishaan.record.studentNo} given.`,
    ]);
  });

  it("keeps amounts and invoices from a viewer who may not see money", async () => {
    const page = await getStudentPage(s.hod, riya.record.id);
    expect(page.seesMoney).toBe(false);
    expect(page.orders).toEqual([expect.objectContaining({ status: "paid", totalPaise: null, invoiceNumber: null })]);
    expect(texts(page)).toContain("Paid on your website and got a seat in Data Analytics, Weekday morning.");
    expect(JSON.stringify(page)).not.toContain("18,000");
    expect(JSON.stringify(page)).not.toContain(String(FEE));
  });

  it("is only for staff whose reach includes the student", async () => {
    // Allowed: the admin, the student's HOD, and faculty of their batch.
    await expect(getStudentPage(s.hod, riya.record.id)).resolves.toBeTruthy();
    const faculty = await (await person("Faculty Two", "permanent_faculty", { universityId: s.uni.id, batchId: s.batch.id })).actor();
    await expect(getStudentPage(faculty, riya.record.id)).resolves.toBeTruthy();
    // Refused as "not found": a HOD of another department, the student themself, another student, another institute.
    const other = await makeDepartment(s.uni.id, "MKT", "Marketing");
    const outsider = await (await person("Hod Other", "hod", { universityId: s.uni.id, departmentId: other.id })).actor();
    // The fixture puts every test student in a new department; these are in Computer Science only.
    await systemDb().execute(`delete from student_departments where department_id = '${other.id}'`);
    const elsewhere = await setupCourse({ name: "Elsewhere Page" });
    const refused: Actor[] = [outsider, await riya.actor(), await ishaan.actor(), elsewhere.admin];
    for (const [i, actor] of refused.entries()) await expect(getStudentPage(actor, riya.record.id), `viewer ${i}`).rejects.toBeInstanceOf(NotFoundError);
    await expect(getStudentPage(s.admin, "not-an-id")).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("what a viewer with a narrower reach is told", () => {
  it("leaves out a payment, a seat and their sentences in another department", async () => {
    const mkt = await makeDepartment(s.uni.id, "MK3", "Marketing three");
    await systemDb().execute(`delete from student_departments where department_id = '${mkt.id}'`);
    const mktHod = await (await person("Hod Brand", "hod", { universityId: s.uni.id, departmentId: mkt.id })).actor();
    const mktFaculty = await person("Faculty Brand", "permanent_faculty", { universityId: s.uni.id, departmentId: mkt.id });
    const brand = await createCourse(mktHod, { departmentId: mkt.id, title: "Brand Basics", pricePaise: 0 });
    const evening = await createBatch(mktHod, { courseId: brand.id, name: "Evening", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 10, slots: slots([1, 3], "18:00", "19:00"), faculty: [{ userId: mktFaculty.user.id, role: "permanent_faculty" }] });
    const both = await student(s, "Both Departments", "website");
    await recordExternalOrder(s.admin, { studentId: both.record.id, courseId: s.course.id, batchId: s.batch.id, basePaise: FEE, gstPaise: 0, totalPaise: FEE, externalRef: uniq("CS"), paidAt: new Date() });
    await recordExternalOrder(s.admin, { studentId: both.record.id, courseId: brand.id, batchId: evening.id, basePaise: 700_000, gstPaise: 0, totalPaise: 700_000, externalRef: uniq("MK"), paidAt: new Date() });

    const all = await getStudentPage(s.admin, both.record.id);
    expect(all.orders.map((o) => o.courseTitle).sort()).toEqual(["Brand Basics", "Data Analytics"]);
    for (const viewer of [s.hod, await loadActor(s.facultyUserId, s.uni.id)]) {
      const page = await getStudentPage(viewer, both.record.id);
      expect(page.orders.map((o) => o.courseTitle)).toEqual(["Data Analytics"]);
      expect(page.seats.map((x) => x.courseTitle)).toEqual(["Data Analytics"]);
      expect(JSON.stringify(page)).not.toContain("Brand Basics");
      // The departments a student belongs to are shown to whoever may see the student, as the people page always did; what happened in them is not.
      expect(JSON.stringify(page.happened)).not.toContain("Marketing three");
    }
    const theirs = await getStudentPage(mktHod, both.record.id);
    expect(theirs.orders.map((o) => o.courseTitle)).toEqual(["Brand Basics"]);
    expect(JSON.stringify(theirs)).not.toContain("Data Analytics");

    // The page may ask for a module's records to be told, never for core's: another student's order stays theirs.
    const [otherOrder] = (await getStudentPage(s.admin, riya.record.id)).orders;
    const asked = await getStudentPage(s.admin, ishaan.record.id, { also: [{ entity: "order", ids: [otherOrder.id] }] });
    expect(asked.happened.map((h) => h.text).join(" ")).not.toContain("Paid");
  });
});

describe("the journey line", () => {
  it("marks nothing in gold for someone who has left or is alumni, and counts a seat that has ended", async () => {
    const page = await getStudentPage(s.admin, riya.record.id);
    const at = { date: "2026-12-03", time: "12:00", certificateOn: null };
    for (const status of ["left", "alumni"] as const) {
      expect(studentJourney({ ...page, record: { ...page.record, status } }, at).map((x) => x.state)).not.toContain("now");
    }
    const ended = { ...page, seats: page.seats.map((x) => ({ ...x, status: "ended" as const })) };
    expect(studentJourney(ended, at).find((x) => x.key === "placed")?.state).toBe("done");
    // Recordings have no class to go to: the step is passed over and the certificate is next.
    const recorded = { ...page, seats: page.seats.map((x) => ({ ...x, recorded: true, firstClass: null })) };
    expect(studentJourney(recorded, at).map((x) => x.state)).toEqual(["done", "done", "done", "skipped", "now"]);
  });

  const today = { date: "2026-12-03", time: "12:00" };

  it("marks in gold the step the student is on: the one after the last they finished", async () => {
    const page = await getStudentPage(s.admin, riya.record.id);
    const steps = studentJourney(page, { ...today, certificateOn: null });
    expect(steps.map((x) => [x.key, x.state])).toEqual([
      ["signed_up", "done"],
      ["paid", "done"],
      ["placed", "done"],
      ["first_class", "now"],
      ["certificate", "ahead"],
    ]);
    expect(steps[1]).toMatchObject({ paise: FEE, on: "2026-11-28" });
    expect(steps[3]).toMatchObject({ on: "2030-11-04", time: "09:00" });
    // Once the first class is behind them, they are working towards the certificate; with it, nothing is gold.
    const later = { date: "2030-11-05", time: "08:00" };
    expect(studentJourney(page, { ...later, certificateOn: null }).map((x) => x.state)).toEqual(["done", "done", "done", "done", "now"]);
    expect(studentJourney(page, { ...later, certificateOn: "2031-02-01" }).map((x) => x.state)).toEqual(["done", "done", "done", "done", "done"]);
  });

  it("leaves a step open when it never happened: a student staff added has paid nothing here", async () => {
    const page = await getStudentPage(s.admin, ishaan.record.id);
    expect(studentJourney(page, { ...today, certificateOn: null }).map((x) => [x.key, x.state])).toEqual([
      ["signed_up", "done"],
      ["paid", "skipped"],
      ["placed", "done"],
      ["first_class", "now"],
      ["certificate", "ahead"],
    ]);
  });

  it("stops at Placed for a student who paid and waits for a seat", async () => {
    const tara = await student(s, "Tara Iyer", "website");
    await recordExternalOrder(s.admin, { studentId: tara.record.id, courseId: s.course.id, basePaise: FEE, gstPaise: 0, totalPaise: FEE, externalRef: uniq("WEB"), paidAt: new Date() });
    const page = await getStudentPage(s.admin, tara.record.id);
    expect(studentJourney(page, { ...today, certificateOn: null }).map((x) => x.state)).toEqual(["done", "done", "now", "ahead", "ahead"]);
    expect(texts(page)[0]).toBe("Paid ₹18,000 on your website. Waiting for a seat.");
    // A class the register already has them in counts, whatever the timetable says.
    expect(studentJourney(await getStudentPage(s.admin, riya.record.id), { ...today, certificateOn: null, attendedOn: "2026-12-01" })[3]).toMatchObject({ state: "done", on: "2026-12-01" });
    // A payment the website holds for a course that matches nothing yet is still a payment.
    const dev = await student(s, "Dev Patel", "website");
    const held = studentJourney(await getStudentPage(s.admin, dev.record.id), { ...today, certificateOn: null, alsoPaid: { at: new Date("2026-12-02T10:00:00+05:30"), paise: 900_000 } });
    expect(held.map((x) => x.state)).toEqual(["done", "done", "now", "ahead", "ahead"]);
    expect(held[1]).toMatchObject({ on: "2026-12-02", paise: 900_000 });
    // Without Finance the paid step has a date and no amount.
    const hodView = studentJourney(await getStudentPage(s.hod, tara.record.id), { ...today, certificateOn: null });
    expect(hodView[1]).toMatchObject({ state: "done", paise: null });
  });
});

describe("a student's raised invoices", () => {
  it("lists them for people who may see money, and for nobody else", async () => {
    const number = uniq("PG/MI");
    await systemDb().insert(payManualInvoices).values({
      universityId: s.uni.id,
      number,
      financialYear: "26-27",
      userId: ishaan.userId,
      buyerName: "Ishaan Gupta",
      placeOfSupply: "27",
      sellerName: "Page Institute Trust",
      sellerStateCode: "27",
      gstApplied: false,
      subtotalPaise: 600_000,
      taxablePaise: 600_000,
      totalPaise: 600_000,
      issueDate: "2026-12-01",
      dueDate: "2026-12-10",
      createdBy: s.admin.userId,
    } as typeof payManualInvoices.$inferInsert);
    expect(await studentInvoices(s.admin, ishaan.userId)).toEqual([{ id: expect.any(String), number, totalPaise: 600_000, status: "unpaid", issuedOn: "2026-12-01", dueDate: "2026-12-10", paidOn: null }]);
    expect(await studentInvoices(s.admin, riya.userId)).toEqual([]);
    expect(await studentInvoices(s.hod, ishaan.userId)).toEqual([]);
    expect(await studentInvoices(await ishaan.actor(), ishaan.userId)).toEqual([]);
  });
});
