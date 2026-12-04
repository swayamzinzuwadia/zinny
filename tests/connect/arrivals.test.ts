/**
 * Arrivals (v2 first release, step 2, part 3): everyone who paid on the website and has no
 * seat, the batch suggested for each, the one reason a person is needed, and placing one
 * student or all of them without ever breaking a seat rule.
 */
import { afterAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { enrolments, orders, students } from "@/db/schema";
import { recordExternalOrder, seatsTaken } from "@/server/core";
import { createBatch } from "@/server/services/batches";
import { createCourse, updateCourse } from "@/server/services/courses";
import { addStudentToBatch } from "@/server/services/enrolment";
import { countArrivals, listArrivals, placeAllSuggested, placeArrival, placedByPlaceAll } from "@/modules/connect/arrivals";
import { chooseForCourse } from "@/modules/connect/courses";
import { sendOrder } from "@/modules/connect/orders";
import { connCourses, connOrders } from "@/modules/connect/schema";
import { sendStudent } from "@/modules/connect/students";
import { makeDepartment, person, setupCourse, slots, WEEKDAYS } from "../fixtures";

afterAll(() => closeDb());

type Shop = Awaited<ReturnType<typeof setupCourse>>;
const FEE = 1_800_000;

let n = 0;
const uniq = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++n}`;

async function signUp(s: Shop, name: string) {
  const ref = uniq("wp");
  await sendStudent(s.admin, ref, { name, email: `${ref}@example.test`, mobile: "9820011001" });
  const [student] = await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.sourceRef, ref)));
  return { ref, student };
}

/** A student who paid for a website course, as the website would send them. */
async function buy(s: Shop, name: string, course: { id: string; name: string }, amountPaise = FEE) {
  const who = await signUp(s, name);
  const orderRef = uniq("WC");
  const answer = await sendOrder(s.admin, orderRef, { studentRef: who.ref, courseId: course.id, courseName: course.name, amountPaise, paidAt: new Date(Date.now() - (1000 - n) * 60_000) });
  return { ...who, orderRef, answer };
}

const siteCourse = (name = "JEE Main 2027 (Morning)") => ({ id: uniq("prod"), name });
const rowOf = async (s: Shop, course: { id: string }) => (await systemDb().select().from(connCourses).where(and(eq(connCourses.universityId, s.uni.id), eq(connCourses.externalId, course.id))))[0];
const heldOf = async (s: Shop, ref: string) => (await systemDb().select().from(connOrders).where(and(eq(connOrders.universityId, s.uni.id), eq(connOrders.externalRef, ref))))[0];
const orderOf = async (s: Shop, ref: string) => (await systemDb().select().from(orders).where(and(eq(orders.universityId, s.uni.id), eq(orders.externalRef, ref))))[0];
const seat = async (userId: string, batchId: string) => (await systemDb().select().from(enrolments).where(and(eq(enrolments.userId, userId), eq(enrolments.batchId, batchId), eq(enrolments.status, "active"))))[0];
const taken = (batchId: string) => systemDb().transaction((tx) => seatsTaken(tx, batchId));

async function batchOf(s: Shop, courseId: string, name: string, start: string, end: string, seatLimit = 20, days = WEEKDAYS) {
  return createBatch(s.hod, { courseId, name, startDate: "2030-11-04", endDate: "2031-01-31", seatLimit, slots: slots(days, start, end), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });
}

describe("who is waiting, and what is suggested", () => {
  it("shows a student whose course isn't matched, with the reason and nothing to place in yet", async () => {
    const s = await setupCourse({ name: "Arrivals One", pricePaise: FEE });
    const course = siteCourse("Foundation, Class 10");
    const a = await buy(s, "Fatima Khan", course, 950_000);
    const list = await listArrivals(s.admin);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      key: `h:${(await heldOf(s, a.orderRef)).id}`,
      student: { id: a.student.id, name: "Fatima Khan", studentNo: a.student.studentNo },
      paidPaise: 950_000,
      bought: "Foundation, Class 10",
      reason: { kind: "not_matched", text: "Foundation, Class 10 isn't matched to a batch yet." },
      suggestion: null,
      courseId: null,
    });
    expect(await countArrivals(s.admin)).toBe(1);
    // A held order may go into any running batch.
    expect(list[0].choices).toEqual([{ id: s.batch.id, label: "Data Analytics, Weekday morning", timings: "Mon to Fri, 9 am to 11 am", seatsLeft: 20, blocked: null }]);
  });

  it("suggests the matched batch once the course is matched, with the seat map's numbers", async () => {
    const s = await setupCourse({ name: "Arrivals Two", pricePaise: FEE });
    const course = siteCourse();
    await buy(s, "Riya Shah", course);
    await chooseForCourse(s.admin, (await rowOf(s, course)).id, { batchId: s.batch.id });
    const [a] = await listArrivals(s.admin);
    expect(a.reason).toBeNull();
    expect(a.suggestion).toEqual({ id: s.batch.id, name: "Weekday morning", course: "Data Analytics", timings: "Mon to Fri, 9 am to 11 am", seatLimit: 20, taken: 0 });
  });

  it("says when the amount differs from the fee, and still suggests the batch", async () => {
    const s = await setupCourse({ name: "Arrivals Three", pricePaise: FEE });
    const course = siteCourse();
    await buy(s, "First Buyer", course);
    await chooseForCourse(s.admin, (await rowOf(s, course)).id, { batchId: s.batch.id });
    const b = await buy(s, "Arjun Mehta", course, 2_000_000);
    expect(b.answer.waiting?.reason).toBe("amount_differs");
    const mine = (await listArrivals(s.admin)).find((x) => x.student.id === b.student.id)!;
    expect(mine).toMatchObject({ key: `o:${(await orderOf(s, b.orderRef)).id}`, reason: { kind: "amount_differs", text: "Paid ₹20,000. The fee is ₹18,000." }, suggestion: { id: s.batch.id }, courseId: s.course.id });
    // A recorded order stays in its own course.
    await createBatch(s.hod, { courseId: (await createCourse(s.hod, { departmentId: s.dept.id, title: "Physics", pricePaise: 0 })).id, name: "Elsewhere", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 5, slots: slots([6], "09:00", "11:00"), faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }] });
    expect((await listArrivals(s.admin)).find((x) => x.student.id === b.student.id)!.choices.map((x) => x.id)).toEqual([s.batch.id]);
  });

  it("suggests another batch of the course when the matched one is full, and says so", async () => {
    const s = await setupCourse({ name: "Arrivals Four", pricePaise: FEE, seatLimit: 1 });
    const evening = await batchOf(s, s.course.id, "Evening", "18:00", "20:00", 10);
    const course = siteCourse("NEET Crash Course (Weekend)");
    await buy(s, "First Buyer", course);
    await chooseForCourse(s.admin, (await rowOf(s, course)).id, { batchId: s.batch.id });
    expect((await buy(s, "Seat Taker", course)).answer.status).toBe("placed");
    const late = await buy(s, "Late Comer", course);
    expect(late.answer.waiting?.reason).toBe("batch_full");
    const mine = (await listArrivals(s.admin)).find((x) => x.student.id === late.student.id)!;
    expect(mine.reason).toEqual({ kind: "batch_full", text: "Weekday morning is full. Evening has 10 seats free." });
    expect(mine.suggestion).toMatchObject({ id: evening.id, name: "Evening", seatLimit: 10, taken: 0 });
    // The full batch is listed and can't be chosen.
    expect(mine.choices.map((c) => [c.label, c.blocked])).toEqual([["Data Analytics, Evening", null], ["Data Analytics, Weekday morning", "Full"]]);
  });

  it("names the batch a student would clash with, and suggests one that doesn't", async () => {
    const s = await setupCourse({ name: "Arrivals Five", pricePaise: FEE });
    const physics = await createCourse(s.hod, { departmentId: s.dept.id, title: "Physics", pricePaise: 0 });
    const sameTime = await batchOf(s, physics.id, "Same time", "10:00", "12:00");
    await updateCourse(s.hod, physics.id, { status: "published" });
    const evening = await batchOf(s, s.course.id, "Evening", "18:00", "20:00");
    const course = siteCourse();
    await buy(s, "First Buyer", course);
    await chooseForCourse(s.admin, (await rowOf(s, course)).id, { batchId: s.batch.id });
    const who = await signUp(s, "Double Booked");
    await addStudentToBatch(s.admin, { batchId: sameTime.id, email: who.student.contactEmail! });
    await sendOrder(s.admin, uniq("WC"), { studentRef: who.ref, courseId: course.id, courseName: course.name, amountPaise: FEE, paidAt: new Date() });
    const mine = (await listArrivals(s.admin)).find((x) => x.student.id === who.student.id)!;
    expect(mine.reason?.kind).toBe("clash");
    expect(mine.reason?.text).toContain("Physics – Same time");
    expect(mine.reason?.text).toContain("Evening has 20 seats free.");
    expect(mine.suggestion?.id).toBe(evening.id);
    expect(mine.choices.find((c) => c.id === s.batch.id)?.blocked).toBe("Clashes with Physics, Same time");
    expect(mine.choices.find((c) => c.id === evening.id)?.blocked).toBeNull();
  });

  it("shows a website order recorded without the connection (loaded by CSV), in its own course", async () => {
    const s = await setupCourse({ name: "Arrivals Six", pricePaise: FEE });
    const who = await signUp(s, "Loaded Earlier");
    await recordExternalOrder(s.admin, { studentId: who.student.id, courseId: s.course.id, basePaise: FEE, gstPaise: 0, totalPaise: FEE, externalRef: uniq("OLD"), paidAt: new Date("2026-06-01T10:00:00+05:30") });
    const [a] = await listArrivals(s.admin);
    // One open batch in the course: that is the suggestion, and nothing needs a person.
    expect(a).toMatchObject({ bought: "Data Analytics", reason: null, suggestion: { id: s.batch.id }, courseId: s.course.id });
    await batchOf(s, s.course.id, "Evening", "18:00", "20:00");
    const [again] = await listArrivals(s.admin);
    expect(again).toMatchObject({ reason: { kind: "not_matched", text: "No batch was chosen for this order." }, suggestion: null });
  });
});

describe("placing", () => {
  it("places a held order: it becomes a Zinny order with its seat, and the batch is remembered", async () => {
    const s = await setupCourse({ name: "Placing One", pricePaise: FEE });
    const course = siteCourse("Foundation, Class 10");
    const a = await buy(s, "Fatima Khan", course, 950_000);
    const [arrival] = await listArrivals(s.admin);
    await expect(placeArrival(s.admin, arrival.key, s.batch.id)).resolves.toEqual({ student: "Fatima Khan", batch: "Weekday morning", course: "Data Analytics" });

    expect(await seat(a.student.userId, s.batch.id)).toBeTruthy();
    const order = await orderOf(s, a.orderRef);
    expect(order).toMatchObject({ channel: "website", status: "paid", courseId: s.course.id, batchId: s.batch.id, totalPaise: 950_000, waitingReason: null });
    expect(await heldOf(s, a.orderRef)).toMatchObject({ orderId: order.id });
    expect(await listArrivals(s.admin)).toEqual([]);
    expect(await countArrivals(s.admin)).toBe(0);

    // "Ask me each time" stays the choice, but the next student of this course gets the same suggestion.
    expect(await rowOf(s, course)).toMatchObject({ batchId: null, lastBatchId: s.batch.id });
    const b = await buy(s, "Next One", course, 950_000);
    const next = (await listArrivals(s.admin)).find((x) => x.student.id === b.student.id)!;
    expect(next.suggestion?.id).toBe(s.batch.id);
    // Placing the same arrival twice is refused.
    await placeArrival(s.admin, next.key, s.batch.id);
    await expect(placeArrival(s.admin, next.key, s.batch.id)).rejects.toMatchObject({ code: "already_placed" });
  });

  it("never places into a full batch: the order stays as it was", async () => {
    const s = await setupCourse({ name: "Placing Two", pricePaise: FEE, seatLimit: 1 });
    const course = siteCourse();
    const a = await buy(s, "Takes The Seat", course);
    const b = await buy(s, "No Room", course);
    const list = await listArrivals(s.admin);
    await placeArrival(s.admin, list.find((x) => x.student.id === a.student.id)!.key, s.batch.id);
    await expect(placeArrival(s.admin, list.find((x) => x.student.id === b.student.id)!.key, s.batch.id)).rejects.toMatchObject({ code: "batch_full" });
    expect(await taken(s.batch.id)).toBe(1);
    // Still held: the refusal rolled back the order it would have recorded.
    expect(await heldOf(s, b.orderRef)).toMatchObject({ orderId: null });
    expect(await orderOf(s, b.orderRef)).toBeUndefined();
    expect((await listArrivals(s.admin)).map((x) => x.student.id)).toEqual([b.student.id]);
  });

  it("never places into a batch that clashes with one the student is in", async () => {
    const s = await setupCourse({ name: "Placing Three", pricePaise: FEE });
    const physics = await createCourse(s.hod, { departmentId: s.dept.id, title: "Physics", pricePaise: 0 });
    const sameTime = await batchOf(s, physics.id, "Same time", "10:00", "12:00");
    await updateCourse(s.hod, physics.id, { status: "published" });
    const a = await buy(s, "Double Booked", siteCourse());
    await addStudentToBatch(s.admin, { batchId: sameTime.id, email: a.student.contactEmail! });
    const [arrival] = await listArrivals(s.admin);
    const refusal = await placeArrival(s.admin, arrival.key, s.batch.id).catch((e) => e);
    expect(refusal).toMatchObject({ code: "clash" });
    expect(refusal.message).toContain("Physics – Same time");
    expect(await seat(a.student.userId, s.batch.id)).toBeUndefined();
    expect(await heldOf(s, a.orderRef)).toMatchObject({ orderId: null });
  });

  it("keeps a recorded order in its own course", async () => {
    const s = await setupCourse({ name: "Placing Four", pricePaise: FEE });
    const physics = await createCourse(s.hod, { departmentId: s.dept.id, title: "Physics", pricePaise: 0 });
    const other = await batchOf(s, physics.id, "Afternoon", "14:00", "16:00");
    const course = siteCourse();
    await buy(s, "First Buyer", course);
    await chooseForCourse(s.admin, (await rowOf(s, course)).id, { batchId: s.batch.id });
    const b = await buy(s, "Paid Too Much", course, 2_000_000);
    const key = `o:${(await orderOf(s, b.orderRef)).id}`;
    await expect(placeArrival(s.admin, key, other.id)).rejects.toMatchObject({ code: "other_course" });
    await expect(placeArrival(s.admin, key, s.batch.id)).resolves.toMatchObject({ batch: "Weekday morning" });
    expect(await seat(b.student.userId, s.batch.id)).toBeTruthy();
    // An order that isn't a website order is never an arrival.
    await expect(placeArrival(s.admin, "o:00000000-0000-4000-8000-000000000000", s.batch.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(placeArrival(s.admin, "x:nonsense", s.batch.id)).rejects.toMatchObject({ code: "not_found" });
  });

  it("places all where suggested, and leaves out whoever no longer fits", async () => {
    const s = await setupCourse({ name: "Placing Five", pricePaise: FEE, seatLimit: 3 });
    const course = siteCourse();
    const first = await buy(s, "First Buyer", course);
    await chooseForCourse(s.admin, (await rowOf(s, course)).id, "ask");
    await placeArrival(s.admin, (await listArrivals(s.admin))[0].key, s.batch.id);
    // Three more wait, each suggested the batch that has two seats left; a fourth has no suggestion.
    const a = await buy(s, "Arjun Mehta", course);
    const b = await buy(s, "Bela Rao", course, 2_000_000);
    const c = await buy(s, "Chirag Shah", course);
    const d = await buy(s, "Unmatched Dev", siteCourse("Something New"));
    const e = await buy(s, "Esha Iyer", course);
    expect((await listArrivals(s.admin)).map((x) => x.suggestion?.id ?? null)).toEqual([s.batch.id, s.batch.id, s.batch.id, null, s.batch.id]);

    // The button counts only who Place all really takes: Bela's amount is left to a person.
    const before = await listArrivals(s.admin);
    expect(before.filter(placedByPlaceAll).map((x) => x.student.name)).toEqual(["Arjun Mehta", "Chirag Shah", "Esha Iyer"]);

    const result = await placeAllSuggested(s.admin);
    // Bela paid an amount that isn't the fee: a person decides, so Place all leaves her (release security review, finding 2).
    expect(result.placed.map((p) => p.student)).toEqual(["Arjun Mehta", "Chirag Shah"]);
    expect(result.left).toEqual([
      { student: "Bela Rao", why: "Paid ₹20,000. The fee is ₹18,000." },
      { student: "Esha Iyer", why: "Weekday morning is full. Add seats to the batch first, or pick another batch." },
    ]);
    expect(await taken(s.batch.id)).toBe(3);
    expect(await seat(first.student.userId, s.batch.id)).toBeTruthy();
    expect(await seat(a.student.userId, s.batch.id)).toBeTruthy();
    expect(await seat(b.student.userId, s.batch.id)).toBeUndefined();
    expect(await seat(c.student.userId, s.batch.id)).toBeTruthy();
    expect(await seat(e.student.userId, s.batch.id)).toBeUndefined();
    expect((await listArrivals(s.admin)).map((x) => x.student.id).sort()).toEqual([b.student.id, d.student.id, e.student.id].sort());
  });
});

describe("who may see and place", () => {
  it("a HOD sees and places their own department's arrivals, without the money; others are refused", async () => {
    const s = await setupCourse({ name: "Reach One", pricePaise: FEE });
    const course = siteCourse();
    await buy(s, "First Buyer", course);
    await chooseForCourse(s.admin, (await rowOf(s, course)).id, { batchId: s.batch.id });
    const mine = await buy(s, "In My Department", course, 2_000_000);
    const unmatched = await buy(s, "Nobody Knows Yet", siteCourse("Brand New"));

    // The HOD sees the two whose batch is in their department, not the one with no course yet.
    const seen = await listArrivals(s.hod);
    expect(seen.map((x) => x.student.name).sort()).toEqual(["First Buyer", "In My Department"]);
    expect(seen.every((x) => x.paidPaise === null)).toBe(true);
    // Not in the reason either: they are told the amount differs, not what it is.
    expect(seen.find((x) => x.student.id === mine.student.id)?.reason).toEqual({ kind: "amount_differs", text: "Paid an amount that isn't the fee. Ask whoever looks after fees before placing." });
    expect(JSON.stringify(seen)).not.toMatch(/₹|20,000|2000000/);
    expect(await countArrivals(s.hod)).toBe(2);
    expect(await countArrivals(s.admin)).toBe(3);
    expect((await listArrivals(s.admin)).every((x) => typeof x.paidPaise === "number")).toBe(true);

    // A payment that isn't the fee is placed only by someone who looks after fees (release security review, finding 2).
    const myKey = seen.find((x) => x.student.id === mine.student.id)!.key;
    await expect(placeArrival(s.hod, myKey, s.batch.id)).rejects.toMatchObject({ code: "forbidden", message: expect.stringContaining("isn't the fee") });
    await expect(placeArrival(s.admin, myKey, s.batch.id)).resolves.toMatchObject({ student: "In My Department" });

    // A HOD of another department sees nothing here and can't place into this department's batch.
    const otherDept = await makeDepartment(s.uni.id, "MKT", "Marketing");
    const otherHod = await (await person("Hod Other", "hod", { universityId: s.uni.id, departmentId: otherDept.id })).actor();
    expect(await listArrivals(otherHod)).toEqual([]);
    expect(await countArrivals(otherHod)).toBe(0);
    const heldKey = `h:${(await heldOf(s, unmatched.orderRef)).id}`;
    await expect(placeArrival(otherHod, heldKey, s.batch.id)).rejects.toMatchObject({ code: "forbidden" });
    // A HOD is offered only their own department's batches.
    expect(seen.every((x) => x.choices.every((c) => c.id === s.batch.id))).toBe(true);

    // Faculty and students have no Arrivals.
    const faculty = await (await person("Faculty Two", "permanent_faculty", { universityId: s.uni.id, batchId: s.batch.id })).actor();
    const student = await s.student("Plain Student");
    for (const actor of [faculty, student]) {
      await expect(listArrivals(actor)).rejects.toMatchObject({ code: "forbidden" });
      await expect(placeAllSuggested(actor)).rejects.toMatchObject({ code: "forbidden" });
      await expect(placeArrival(actor, heldKey, s.batch.id)).rejects.toMatchObject({ code: "forbidden" });
      expect(await countArrivals(actor)).toBe(0);
    }
    // Another institute's admin can't reach this arrival at all.
    const elsewhere = await setupCourse({ name: "Reach Elsewhere" });
    await expect(placeArrival(elsewhere.admin, heldKey, elsewhere.batch.id)).rejects.toMatchObject({ code: "not_found" });
  });
});
