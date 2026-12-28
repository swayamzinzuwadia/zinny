/**
 * Loading earlier students (v2 first release, step 2, part 4): the CSV import's optional
 * columns for the website's student ID and for one order paid on the website.
 */
import { afterAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { enrolments, orders, students, universities, users } from "@/db/schema";
import { createBatch, updateBatch } from "@/server/services/batches";
import { todayIn } from "@/server/lib/dates";
import { importPeople } from "@/server/services/users";
import { listArrivals } from "@/modules/connect/arrivals";
import { sendStudent } from "@/modules/connect/students";
import { makeUser, person, setupCourse, slots } from "../fixtures";

afterAll(() => closeDb());

type Shop = Awaited<ReturnType<typeof setupCourse>>;
let n = 0;
const uniq = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++n}`;
const HEAD = "name,email,role,department,website_id,order_course,order_amount,order_paid_on,order_id";

const recordOf = async (s: Shop, email: string) =>
  (await systemDb().select({ student: students }).from(students).innerJoin(users, eq(users.id, students.userId)).where(and(eq(students.universityId, s.uni.id), eq(users.email, email))))[0]?.student;
const orderOf = async (s: Shop, ref: string) => (await systemDb().select().from(orders).where(and(eq(orders.universityId, s.uni.id), eq(orders.externalRef, ref))))[0];

describe("CSV import: students from before the website was connected", () => {
  it("keeps the website's ID, records the order, and gives the seat when the batch is of that course", async () => {
    const s = await setupCourse({ name: "Import One", pricePaise: 1_800_000 });
    const [a, b, c] = [`${uniq("a")}@example.test`, `${uniq("b")}@example.test`, `${uniq("c")}@example.test`];
    const [o1, o2] = [uniq("OLD"), uniq("OLD")];
    const csv = [HEAD, `Riya Shah,${a},student,CS,wp-${o1},Data Analytics,"18,000",2026-06-15,${o1}`, `Arjun Mehta,${b},student,CS,wp-${o2},data analytics,18000.50,2026-06-16,${o2}`, `Kabir Jain,${c},student,CS,,,,,`].join("\n");

    const check = await importPeople(s.admin, csv, { commit: false, batchId: s.batch.id });
    expect(check).toMatchObject({ total: 3, errors: 0, saved: 0, orders: null });
    expect(await orderOf(s, o1)).toBeUndefined();

    const done = await importPeople(s.admin, csv, { commit: true, batchId: s.batch.id });
    expect(done).toMatchObject({ saved: 3, errors: 0, orders: { recorded: 2, placed: 2, waiting: 0 } });
    const riya = await recordOf(s, a);
    // A login the import made is one the website's link may open; they still have a first visit to do.
    expect(riya).toMatchObject({ sourceRef: `wp-${o1}`, source: "import", websiteSignIn: true, welcomedAt: null });
    expect(await recordOf(s, c)).toMatchObject({ sourceRef: null, websiteSignIn: false });
    const order = await orderOf(s, o1);
    expect(order).toMatchObject({ channel: "website", status: "paid", courseId: s.course.id, batchId: s.batch.id, totalPaise: 1_800_000, gstPaise: 0 });
    expect(order.paidAt?.toISOString()).toBe("2026-06-15T06:30:00.000Z");
    expect(order.enrolmentId).toBeTruthy();
    expect((await orderOf(s, o2)).totalPaise).toBe(1_800_050);
    // Everyone in the file is in the batch once: the order's seat is the batch's seat.
    expect(await systemDb().select().from(enrolments).where(and(eq(enrolments.batchId, s.batch.id), eq(enrolments.status, "active")))).toHaveLength(3);
    expect(done.placed).toMatchObject({ added: 1, already: 2 });
    expect(await listArrivals(s.admin)).toEqual([]);
  });

  it("keeps order_paid_on as that day in the institute's own time zone", async () => {
    // Noon in India is still the evening before in Los Angeles, and noon there is past midnight in India.
    const paid = async (timezone: string) => {
      const s = await setupCourse({ name: `Import Paid ${timezone}`, pricePaise: 1_800_000 });
      await systemDb().update(universities).set({ timezone }).where(eq(universities.id, s.uni.id));
      const ref = uniq("OLD");
      const done = await importPeople(s.admin, [HEAD, `Riya Shah,${uniq("z")}@example.test,student,CS,,Data Analytics,18000,2026-06-15,${ref}`].join("\n"), { commit: true });
      expect(done.orders).toMatchObject({ recorded: 1 });
      const { paidAt } = await orderOf(s, ref);
      expect(todayIn(timezone, paidAt!), timezone).toBe("2026-06-15");
      return paidAt!.toISOString();
    };
    expect(await paid("Asia/Kolkata")).toBe("2026-06-15T06:30:00.000Z");
    expect(await paid("America/Los_Angeles")).toBe("2026-06-15T19:00:00.000Z");
    expect(await paid("Pacific/Auckland")).toBe("2026-06-15T00:00:00.000Z");
  });

  it("without a batch, or with a batch of another course, the order waits in Arrivals", async () => {
    const s = await setupCourse({ name: "Import Two", pricePaise: 1_800_000 });
    const email = `${uniq("w")}@example.test`;
    const ref = uniq("OLD");
    const done = await importPeople(s.admin, [HEAD, `Fatima Khan,${email},student,CS,wp-${ref},Data Analytics,9500,2026-07-01,${ref}`].join("\n"), { commit: true });
    expect(done.orders).toEqual({ recorded: 1, placed: 0, waiting: 1 });
    expect(await orderOf(s, ref)).toMatchObject({ batchId: null, enrolmentId: null, waitingReason: "no_batch", totalPaise: 950_000 });
    const [arrival] = await listArrivals(s.admin);
    // One open batch in the course, so it is suggested; the amount isn't the fee, so a person looks.
    expect(arrival).toMatchObject({ student: { name: "Fatima Khan" }, bought: "Data Analytics", suggestion: { id: s.batch.id }, reason: { kind: "amount_differs" } });
  });

  it("gives the seat in a batch that is closed to new sign-ups, as staff placing a student may", async () => {
    const s = await setupCourse({ name: "Import Closed", pricePaise: 1_800_000 });
    await updateBatch(s.hod, s.batch.id, { status: "closed" });
    const email = `${uniq("c")}@example.test`;
    const ref = uniq("OLD");
    const done = await importPeople(s.admin, [HEAD, `Earlier Student,${email},student,CS,wp-${ref},Data Analytics,18000,2026-05-01,${ref}`].join("\n"), { commit: true, batchId: s.batch.id });
    expect(done.orders).toEqual({ recorded: 1, placed: 1, waiting: 0 });
    // The order has its seat: it isn't left waiting beside a seat given another way.
    const order = await orderOf(s, ref);
    expect(order).toMatchObject({ batchId: s.batch.id, waitingReason: null });
    expect(order.enrolmentId).toBeTruthy();
    expect(await listArrivals(s.admin)).toEqual([]);
  });

  it("checks every row first: nothing is saved unless all are right", async () => {
    const s = await setupCourse({ name: "Import Three", pricePaise: 1_800_000 });
    const taken = uniq("wp");
    await sendStudent(s.admin, taken, { name: "Already Here", email: `${uniq("t")}@example.test` });
    const used = uniq("OLD");
    const first = `${uniq("f")}@example.test`;
    await importPeople(s.admin, [HEAD, `First Time,${first},student,CS,,Data Analytics,18000,2026-06-15,${used}`].join("\n"), { commit: true });

    const e = () => `${uniq("x")}@example.test`;
    const ok = e();
    const res = await importPeople(
      s.admin,
      [
        HEAD,
        `Good Row,${ok},student,CS,${uniq("wp")},Data Analytics,18000,2026-06-15,${uniq("OLD")}`,
        `Id Taken,${e()},student,CS,${taken},,,,`,
        `Half Order,${e()},student,CS,,Data Analytics,18000,,`,
        `No Course,${e()},student,CS,,Astrology,18000,2026-06-15,${uniq("OLD")}`,
        `Bad Amount,${e()},student,CS,,Data Analytics,lots,2026-06-15,${uniq("OLD")}`,
        `Bad Date,${e()},student,CS,,Data Analytics,18000,15/06/2026,${uniq("OLD")}`,
        `Used Order,${e()},student,CS,,Data Analytics,18000,2026-06-15,${used}`,
        `Staff Order,${e()},hod,CS,,Data Analytics,18000,2026-06-15,${uniq("OLD")}`,
        `Staff Id,${e()},hod,CS,wp-staff,,,,`,
        `Spaced Id,${e()},student,CS,has space,,,,`,
      ].join("\n"),
      { commit: true },
    );
    expect(res.saved).toBe(0);
    expect(res.rows.map((r) => r.error ?? "ok")).toEqual([
      "ok",
      `Another student already has the website ID ${taken}.`,
      "This order is incomplete. Fill in order_paid_on, order_id, or empty all four.",
      'There is no course called "Astrology". Use the course\'s title exactly as it is in Zinny.',
      "order_amount must be the rupees paid, like 18000 or 18000.50.",
      "order_paid_on must look like 2026-06-15.",
      `The order ${used} is already in Zinny. Remove this order from the file.`,
      "Only a student row can carry an order. Leave the order columns empty for staff.",
      "website_id is for students only. Leave it empty for staff.",
      "website_id must be 1 to 100 letters, digits or . _ : @ - with no spaces.",
    ]);
    expect(await recordOf(s, ok)).toBeUndefined();

    // The same ID or order twice in one file.
    const twice = uniq("wp");
    const dup = await importPeople(s.admin, [HEAD, `One,${e()},student,CS,${twice},,,,`, `Two,${e()},student,CS,${twice},,,,`].join("\n"), { commit: false });
    expect(dup.rows[1].error).toBe(`The website ID ${twice} appears twice in the file.`);
    // An order needs all four columns in the file.
    await expect(importPeople(s.admin, `name,email,role,order_course\nA B,${e()},student,Data Analytics`, { commit: false })).rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("order_amount, order_paid_on, order_id") });
    // A student who already has a website ID keeps it: a different one in the file is a mistake to fix, not a swap.
    const mine = uniq("wp");
    expect((await importPeople(s.admin, [HEAD, `First Time,${first},student,CS,${mine},,,,`].join("\n"), { commit: true })).saved).toBe(1);
    const swap = await importPeople(s.admin, [HEAD, `First Time,${first},student,CS,${uniq("wp")},,,,`].join("\n"), { commit: true });
    expect(swap.rows[0].error).toBe(`This student already has the website ID ${mine}. Use that one, or leave website_id empty.`);
    expect((await recordOf(s, first)).sourceRef).toBe(mine);
    // The same file again is fine.
    expect((await importPeople(s.admin, [HEAD, `First Time,${first},student,CS,${mine},,,,`].join("\n"), { commit: true })).errors).toBe(0);
  });

  it("never lets the website's link open a login that existed before the import", async () => {
    const s = await setupCourse({ name: "Import Four" });
    const existing = await makeUser("Private Person");
    await importPeople(s.admin, [HEAD, `Private Person,${existing.email},student,CS,${uniq("wp")},,,,`].join("\n"), { commit: true });
    expect(await recordOf(s, existing.email)).toMatchObject({ websiteSignIn: false });
  });

  it("orders need someone who manages fees; people without the order columns import as before", async () => {
    const s = await setupCourse({ name: "Import Five" });
    await createBatch(s.hod, { courseId: s.course.id, name: "Evening", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 5, slots: slots([1], "18:00", "20:00"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });
    // A custom arrangement: someone who may import people but not touch fees.
    const importer = await (await person("Import Only", "institute_admin", { universityId: s.uni.id })).actor();
    const noFees = { ...importer, assignments: importer.assignments.map((a) => ({ ...a, grants: ["user.import", "user.view", "user.manage_roles", "user.admit"] as never })) };
    const email = `${uniq("p")}@example.test`;
    await expect(importPeople(noFees, [HEAD, `No Fees,${email},student,CS,,Data Analytics,18000,2026-06-15,${uniq("OLD")}`].join("\n"), { commit: true })).rejects.toMatchObject({ code: "forbidden" });
    expect(await recordOf(s, email)).toBeUndefined();
    await expect(importPeople(noFees, `name,email,role,department,website_id\nNo Fees,${email},student,CS,${uniq("wp")}`, { commit: true })).resolves.toMatchObject({ saved: 1, orders: null });
    await expect(importPeople(s.hod, `name,email,role\nA B,${uniq("h")}@example.test,student`, { commit: true })).rejects.toMatchObject({ code: "forbidden" });
  });
});
