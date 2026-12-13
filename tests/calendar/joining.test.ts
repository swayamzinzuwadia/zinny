/**
 * Joining a batch, by every path, puts it on both calendars at once: the student's timetable
 * (studentTimetable, which the learner home and timetable pages read) and the batch's roster
 * and seat count. Also the firm seat rule, by every path: no two batches at the same time
 * (catalogue, approval, staff adding a student, switching, changing a batch's timings, the
 * marketplace across institutes), and single overlapping classes marked on the timetable.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { batches, enrolments, orders, universities } from "@/db/schema";
import { loadActor } from "@/server/actor";
import type { Actor } from "@/server/authz/engine";
import { menuFor } from "@/server/authz/menu";
import { addSessionOverride, batchRoster, createBatch, getBatchDetail, studentsInTwoClasses, updateBatch } from "@/server/services/batches";
import { createCourse, updateCourse } from "@/server/services/courses";
import {
  addStudentToBatch,
  batchOptions,
  confirmPayment,
  decideEnrolment,
  decideSwitch,
  holdSeat,
  listEnrolmentRequests,
  requestSwitch,
  studentsToAdd,
} from "@/server/services/enrolment";
import { facultyTimetable, studentTimetable } from "@/server/services/timetable";
import { signUpMarketplaceLearner } from "@/modules/identity/auth";
import { createBatchListing } from "@/modules/marketplace/listings";
import { addToCart, cartView, checkoutCart, removeFromCart } from "@/modules/marketplace/cart";
import { mktCartItems } from "@/modules/marketplace/schema";
import { liveClashes, startPurchase } from "@/modules/marketplace/service";
// Every institute here sells on the marketplace: Zinny approved it (admin redesign, part 1).
import { WEEKDAYS, person, setupSellingCourse as setupCourse, slots, uniqueCode } from "../fixtures";

afterAll(() => closeDb());

// setupCourse's batch: Mon–Fri 9–11 am from Mon 4 Nov 2030 to 31 Jan 2031.
const WEEK = { from: "2030-11-04", to: "2030-11-10" };

type Shop = Awaited<ReturnType<typeof setupCourse>>;
let s: Shop;
let ml: { courseId: string; batchId: string };
let python: { courseId: string; morning: string; evening: string };

async function addCourse(shop: Shop, title: string, batchList: { name: string; days: number[]; start: string; end: string; approval?: boolean }[]) {
  const course = await createCourse(shop.hod, { departmentId: shop.dept.id, title, pricePaise: 0 });
  const ids: string[] = [];
  for (const b of batchList) {
    const created = await createBatch(shop.hod, {
      courseId: course.id,
      name: b.name,
      startDate: "2030-11-04",
      endDate: "2031-01-31",
      seatLimit: 10,
      slots: slots(b.days, b.start, b.end),
      faculty: [{ userId: shop.facultyUserId, role: "permanent_faculty" }],
    });
    if (b.approval) await updateBatch(shop.hod, created.id, { approvalRequired: true });
    ids.push(created.id);
  }
  await updateCourse(shop.hod, course.id, { status: "published" });
  return { courseId: course.id, ids };
}

const sessionsOf = async (a: Actor, batchId: string) => (await studentTimetable(a, WEEK)).sessions.filter((x) => x.batchId === batchId);
const rosterIds = async (batchId: string) => (await batchRoster(s.admin, batchId)).filter((r) => r.status === "active").map((r) => r.userId);
const seats = async (batchId: string) => (await getBatchDetail(s.admin, batchId)).seatsTaken;

beforeAll(async () => {
  s = await setupCourse({ name: `Calendar ${uniqueCode()}` });
  // Machine Learning meets Mon–Fri 10 am–12 pm: it overlaps Data Analytics' 9–11 am.
  const m = await addCourse(s, "Machine Learning", [{ name: "Morning", days: WEEKDAYS, start: "10:00", end: "12:00" }]);
  ml = { courseId: m.courseId, batchId: m.ids[0] };
  const p = await addCourse(s, "Python Basics", [
    { name: "Python morning", days: WEEKDAYS, start: "10:30", end: "11:30" },
    { name: "Python evening", days: WEEKDAYS, start: "17:00", end: "19:00", approval: true },
  ]);
  python = { courseId: p.courseId, morning: p.ids[0], evening: p.ids[1] };
});

describe("every way of joining shows on both calendars at once", () => {
  it("self-enrolling from the catalogue", async () => {
    const riya = await s.student("Riya Catalogue");
    const before = await seats(s.batch.id);
    expect(await holdSeat(riya, { batchId: s.batch.id })).toMatchObject({ status: "enrolled" });
    expect(await sessionsOf(riya, s.batch.id)).toHaveLength(5);
    expect(await rosterIds(s.batch.id)).toContain(riya.userId);
    expect(await seats(s.batch.id)).toBe(before + 1);
  });

  it("asking to join, then being accepted", async () => {
    const kabir = await s.student("Kabir Request");
    const r = await holdSeat(kabir, { batchId: python.evening });
    expect(r.status).toBe("requested");
    // Waiting: not on the timetable or the roster yet.
    expect(await sessionsOf(kabir, python.evening)).toHaveLength(0);
    expect(await rosterIds(python.evening)).not.toContain(kabir.userId);
    await decideEnrolment(s.hod, (r as { enrolmentId: string }).enrolmentId, true);
    expect(await sessionsOf(kabir, python.evening)).toHaveLength(5);
    expect(await rosterIds(python.evening)).toContain(kabir.userId);
  });

  it("staff adding a student", async () => {
    const aditi = await s.student("Aditi Added");
    const me = await loadActor(aditi.userId, s.uni.id);
    const email = (await studentsToAdd(s.admin, s.batch.id)).find((x) => x.id === aditi.userId)!.email;
    const before = await seats(s.batch.id);
    const r = await addStudentToBatch(s.admin, { batchId: s.batch.id, email: email.toUpperCase() });
    expect(r).toMatchObject({ status: "enrolled", clashes: [] });
    expect(await sessionsOf(me, s.batch.id)).toHaveLength(5);
    expect(await rosterIds(s.batch.id)).toContain(aditi.userId);
    expect(await seats(s.batch.id)).toBe(before + 1);
    // Once in, they aren't offered again, and adding twice says so.
    expect((await studentsToAdd(s.admin, s.batch.id)).map((x) => x.id)).not.toContain(aditi.userId);
    await expect(addStudentToBatch(s.admin, { batchId: s.batch.id, email })).rejects.toThrow(/already in Weekday morning/);
  });

  it("buying a seat in a live batch on the marketplace", async () => {
    const listing = await createBatchListing(s.hod, { batchId: s.batch.id, description: "Live.", pricePaise: 300_000 });
    const buyer = await marketplaceLearner();
    const { orderId } = await startPurchase(buyer, listing.id);
    const [order] = await systemDb().select().from(orders).where(eq(orders.id, orderId));
    expect((await confirmPayment(order.universityId, { orderId, gatewayPaymentId: `pay_${orderId.slice(0, 8)}` })).status).toBe("enrolled");
    expect(await sessionsOf(await loadActor(buyer, s.uni.id), s.batch.id)).toHaveLength(5);
    expect(await rosterIds(s.batch.id)).toContain(buyer);
  });

  it("switching batch: the new batch appears and the old one disappears", async () => {
    const zoya = await s.student("Zoya Switch");
    const r = await holdSeat(zoya, { batchId: python.morning });
    const enrolmentId = (r as { enrolmentId: string }).enrolmentId;
    expect(await sessionsOf(zoya, python.morning)).toHaveLength(5);
    const req = await requestSwitch(zoya, { enrolmentId, toBatchId: python.evening });
    expect(req.status).toBe("requested");
    await decideSwitch(s.hod, (req as { requestId: string }).requestId, { approve: true });
    expect(await sessionsOf(zoya, python.morning)).toHaveLength(0);
    expect(await sessionsOf(zoya, python.evening)).toHaveLength(5);
    expect(await rosterIds(python.morning)).not.toContain(zoya.userId);
    expect(await rosterIds(python.evening)).toContain(zoya.userId);
  });
});

describe("no two batches at the same time", () => {
  it("the catalogue picker marks a clashing batch as not choosable, and joining it is refused with the batch named", async () => {
    const neha = await s.student("Neha Clash");
    await holdSeat(neha, { batchId: s.batch.id });
    const opts = await batchOptions(neha, ml.courseId);
    expect(opts.options[0].clashes[0]).toMatchObject({ batchName: "Weekday morning", courseTitle: "Data Analytics", when: "Mon 9 am–11 am" });
    expect(opts.options[0].blockedBy).toHaveLength(5);
    await expect(holdSeat(neha, { batchId: ml.batchId })).rejects.toMatchObject({
      code: "clash",
      message: "Morning clashes with Data Analytics – Weekday morning on Mon to Fri, 9 am–11 am. You can't be in two classes at once. Pick a batch at another time.",
    });
    expect(await sessionsOf(neha, ml.batchId)).toHaveLength(0);
    expect(await rosterIds(ml.batchId)).not.toContain(neha.userId);
    // Nothing on their timetable is in two places.
    expect((await studentTimetable(neha, WEEK)).sessions.filter((x) => x.clashesWith)).toEqual([]);
  });

  it("a single extra class that overlaps is not a reason to refuse: the student joins, and the timetable marks that one class", async () => {
    const om = await s.student("Om Extra");
    await holdSeat(om, { batchId: s.batch.id });
    // A Saturday-only course, and Data Analytics adds an extra Saturday class at the same time.
    const sat = await addCourse(s, `Saturday Studio ${uniqueCode()}`, [{ name: "Saturday", days: [6], start: "09:00", end: "12:00" }]);
    await addSessionOverride(s.hod, s.batch.id, { date: "2030-11-09", kind: "extra", startTime: "10:00", endTime: "11:00", note: "Catch-up" });
    const [option] = (await batchOptions(om, sat.courseId)).options;
    expect(option.clashes).toEqual([expect.objectContaining({ date: "2030-11-09", when: "Sat, 9 Nov, 10 am–11 am" })]);
    expect(option.blockedBy).toEqual([]);
    expect(await holdSeat(om, { batchId: sat.ids[0] })).toMatchObject({ status: "enrolled" });
    const marked = (await studentTimetable(om, WEEK)).sessions.filter((x) => x.clashesWith);
    expect(marked.map((x) => x.date)).toEqual(["2030-11-09", "2030-11-09"]);
  });

  it("staff adding a student who clashes are refused, with the other batch named; there is no way to add them anyway", async () => {
    const dev = await s.student("Dev Admin Clash");
    await holdSeat(dev, { batchId: s.batch.id });
    const email = (await studentsToAdd(s.admin, ml.batchId)).find((x) => x.id === dev.userId)!.email;
    const refused = {
      code: "clash",
      message:
        "Dev Admin Clash's place in Morning clashes with Data Analytics – Weekday morning on Mon to Fri, 9 am–11 am. A student can't be in two classes at once. Pick a batch at another time.",
    };
    await expect(addStudentToBatch(s.admin, { batchId: ml.batchId, email })).rejects.toMatchObject(refused);
    await expect(addStudentToBatch(s.admin, { batchId: ml.batchId, email, acknowledgeClash: true } as never)).rejects.toMatchObject(refused);
    expect(await rosterIds(ml.batchId)).not.toContain(dev.userId);
    expect((await studentTimetable(await loadActor(dev.userId, s.uni.id), WEEK)).sessions.some((x) => x.batchId === ml.batchId)).toBe(false);
  });

  it("asking to join a clashing batch is refused; a request that came to clash later can't be accepted", async () => {
    const isha = await s.student("Isha Request Clash");
    // Python evening is 5–7 pm and its faculty accept each student; a 6 pm class elsewhere clashes with it.
    const evening = await addCourse(s, `Evening Lab ${uniqueCode()}`, [{ name: "Lab", days: [1], start: "18:00", end: "19:30" }]);
    const asked = await holdSeat(isha, { batchId: python.evening });
    expect(asked.status).toBe("requested");
    // A request holds no seat and isn't on the timetable, so joining the lab meanwhile is fine.
    expect((await holdSeat(isha, { batchId: evening.ids[0] })).status).toBe("enrolled");
    const req = (await listEnrolmentRequests(s.hod, { batchId: python.evening })).find((x) => x.student.id === isha.userId)!;
    expect(req.clashWarning).toMatch(/^Python evening clashes with Evening Lab .* – Lab on Mon, 6 pm–7:30 pm\.$/);
    // The list tells staff before they press Accept that this one can't be accepted.
    expect(req.clashBlocks).toBe(true);
    await expect(decideEnrolment(s.hod, req.enrolmentId, true)).rejects.toMatchObject({
      code: "clash",
      message: expect.stringMatching(/^Python evening clashes with Evening Lab .* – Lab on Mon, 6 pm–7:30 pm\. A student can't be in two classes at once, so this request can't be accepted\. Decline it, and ask them to pick a batch at another time\.$/),
    });
    expect(await rosterIds(python.evening)).not.toContain(isha.userId);
    await expect(decideEnrolment(s.hod, req.enrolmentId, false)).resolves.toMatchObject({ status: "declined" });

    // Someone already in the lab can't even ask.
    const ira = await s.student("Ira Asks");
    await holdSeat(ira, { batchId: evening.ids[0] });
    await expect(holdSeat(ira, { batchId: python.evening })).rejects.toMatchObject({ code: "clash" });
    expect((await listEnrolmentRequests(s.hod, { batchId: python.evening })).some((x) => x.student.id === ira.userId)).toBe(false);
  });

  it("a switch to a clashing batch is refused when asked, and when it came to clash before the HOD decided", async () => {
    const jai = await s.student("Jai Switch Clash");
    const e = await holdSeat(jai, { batchId: python.evening });
    const enrolmentId = (e as { enrolmentId: string }).enrolmentId;
    await decideEnrolment(s.hod, enrolmentId, true);
    await holdSeat(jai, { batchId: s.batch.id });
    // Python morning (10:30 to 11:30) overlaps Data Analytics (9 to 11), which Jai is in.
    await expect(requestSwitch(jai, { enrolmentId, toBatchId: python.morning })).rejects.toMatchObject({
      code: "clash",
      message: expect.stringContaining("Python morning clashes with Data Analytics – Weekday morning"),
    });

    // Kai asks while nothing clashes, then joins Data Analytics before the HOD decides.
    const kai = await s.student("Kai Switch Later");
    const k = await holdSeat(kai, { batchId: python.evening });
    const kaiEnrolment = (k as { enrolmentId: string }).enrolmentId;
    await decideEnrolment(s.hod, kaiEnrolment, true);
    const req = await requestSwitch(kai, { enrolmentId: kaiEnrolment, toBatchId: python.morning });
    expect(req.status).toBe("requested");
    await holdSeat(kai, { batchId: s.batch.id });
    expect(await decideSwitch(s.hod, req.requestId, { approve: true })).toEqual({ status: "rejected", reason: "clash" });
    expect(await sessionsOf(kai, python.evening)).toHaveLength(5);
    expect(await sessionsOf(kai, python.morning)).toHaveLength(0);
  });
});

describe("changing a batch's timings", () => {
  it("is refused when it would put a student in two classes at once, naming them; a single moved class is still allowed", async () => {
    const shop = await setupCourse({ name: `Timings ${uniqueCode()}` });
    const art = await addCourse(shop, "Art", [{ name: "Afternoon", days: WEEKDAYS, start: "14:00", end: "16:00" }]);
    const both = await shop.student("Both Bela");
    const artOnly = await shop.student("Art Only Anu");
    await holdSeat(both, { batchId: shop.batch.id });
    await holdSeat(both, { batchId: art.ids[0] });
    await holdSeat(artOnly, { batchId: art.ids[0] });
    const before = (await getBatchDetail(shop.admin, art.ids[0])).schedule.slots;

    await expect(updateBatch(shop.hod, art.ids[0], { slots: slots(WEEKDAYS, "10:00", "12:00") })).rejects.toMatchObject({
      code: "clash",
      message:
        "These timings would put 1 student in two classes at once: Both Bela (Data Analytics – Weekday morning on Mon to Fri, 9 am–11 am). Pick another time, or ask them to switch batch first.",
      details: { students: [{ userId: both.userId, name: "Both Bela", clashesWith: "Data Analytics – Weekday morning" }] },
    });
    // Nothing changed, and nobody was told about new timings.
    expect((await getBatchDetail(shop.admin, art.ids[0])).schedule.slots).toEqual(before);
    // A time that suits everyone goes through, and so does everything else on the form.
    await updateBatch(shop.hod, art.ids[0], { name: "Late afternoon", slots: slots(WEEKDAYS, "16:00", "18:00"), seatLimit: 12 });
    expect((await getBatchDetail(shop.admin, art.ids[0])).batch).toMatchObject({ name: "Late afternoon", seatLimit: 12 });

    // Moving one class onto another batch's time is allowed; the timetable marks it.
    await addSessionOverride(shop.hod, art.ids[0], { date: "2030-11-05", kind: "rescheduled", newDate: "2030-11-06", startTime: "09:30", endTime: "10:30" });
    const marked = (await studentTimetable(both, WEEK)).sessions.filter((x) => x.clashesWith);
    expect(marked.map((x) => x.date)).toEqual(["2030-11-06", "2030-11-06"]);
  });

  it("changing the dates is refused the same way, and only for clashes the change would create", async () => {
    const shop = await setupCourse({ name: `Dates ${uniqueCode()}` });
    // Meets at the same time as Data Analytics, but only starts after it has ended.
    const course = await createCourse(shop.hod, { departmentId: shop.dept.id, title: "Spring Term", pricePaise: 0 });
    const spring = await createBatch(shop.hod, {
      courseId: course.id,
      name: "Spring",
      startDate: "2031-02-03",
      endDate: "2031-04-30",
      seatLimit: 10,
      slots: slots(WEEKDAYS, "09:00", "11:00"),
      faculty: [{ userId: shop.facultyUserId, role: "permanent_faculty" }],
    });
    await updateCourse(shop.hod, course.id, { status: "published" });
    const sam = await shop.student("Sam Seasons");
    await holdSeat(sam, { batchId: shop.batch.id });
    await holdSeat(sam, { batchId: spring.id });
    await expect(updateBatch(shop.hod, spring.id, { startDate: "2031-01-06" })).rejects.toMatchObject({
      code: "clash",
      message: expect.stringMatching(/^These dates would put 1 student in two classes at once: Sam Seasons \(Data Analytics – Weekday morning/),
    });
    await updateBatch(shop.hod, spring.id, { endDate: "2031-05-31" });

    // A student who was already in two clashing batches before the rule doesn't stop an edit that leaves that as it was.
    const old = await shop.student("Old Omar");
    const ml2 = await addCourse(shop, "Machine Learning", [{ name: "Morning", days: WEEKDAYS, start: "10:00", end: "12:00" }]);
    await holdSeat(old, { batchId: shop.batch.id });
    await systemDb().insert(enrolments).values({ universityId: shop.uni.id, userId: old.userId, courseId: ml2.courseId, batchId: ml2.ids[0], status: "active", enrolledAt: new Date() });
    await updateBatch(shop.hod, ml2.ids[0], { name: "ML morning", endDate: "2031-02-28" });
    await updateBatch(shop.hod, ml2.ids[0], { slots: slots(WEEKDAYS, "10:30", "12:30") });
    // And both batch pages list them, for staff who can edit the batch.
    expect(await studentsInTwoClasses(shop.hod, ml2.ids[0])).toEqual([
      expect.objectContaining({ userId: old.userId, name: "Old Omar", otherBatchId: shop.batch.id, otherBatchName: "Weekday morning", otherCourseTitle: "Data Analytics" }),
    ]);
    expect((await studentsInTwoClasses(shop.admin, shop.batch.id)).map((d) => [d.name, d.otherBatchName])).toEqual([["Old Omar", "ML morning"]]);
    const faculty = await loadActor(shop.facultyUserId, shop.uni.id);
    await expect(studentsInTwoClasses(faculty, ml2.ids[0])).rejects.toMatchObject({ code: "forbidden" });
    await expect(studentsInTwoClasses(sam, shop.batch.id)).rejects.toMatchObject({ code: "forbidden" });
    // A batch nobody is double-booked in has nothing to show.
    expect(await studentsInTwoClasses(shop.hod, spring.id)).toEqual([]);
  });
});

describe("who may add students", () => {
  it("staff who edit the batch may; faculty, students and another institute's admin may not", async () => {
    const target = await s.student("Tara Target");
    const email = (await studentsToAdd(s.admin, ml.batchId)).find((x) => x.id === target.userId)!.email;
    const faculty = await loadActor(s.facultyUserId, s.uni.id);
    const other = await setupCourse({ name: `Elsewhere ${uniqueCode()}` });
    for (const who of [faculty, target, other.admin]) {
      await expect(addStudentToBatch(who, { batchId: ml.batchId, email })).rejects.toMatchObject({ status: expect.any(Number) });
      await expect(studentsToAdd(who, ml.batchId)).rejects.toMatchObject({ status: expect.any(Number) });
    }
    expect(await rosterIds(ml.batchId)).not.toContain(target.userId);
    // The HOD of the batch's department may.
    expect((await addStudentToBatch(s.hod, { batchId: ml.batchId, email })).status).toBe("enrolled");
  });

  it("only the institute's students can be added, and a full batch says how to make room", async () => {
    const stranger = await person("Not A Student", "permanent_faculty", { universityId: s.uni.id, departmentId: s.dept.id });
    await expect(addStudentToBatch(s.admin, { batchId: ml.batchId, email: stranger.user.email })).rejects.toThrow(/No student with the email/);
    const tiny = await addCourse(s, `Tiny ${uniqueCode()}`, [{ name: "One seat", days: [7], start: "08:00", end: "09:00" }]);
    await systemDb().update(batches).set({ seatLimit: 1 }).where(eq(batches.id, tiny.ids[0]));
    const a = await s.student("Seat One");
    const b = await s.student("Seat Two");
    const emails = new Map((await studentsToAdd(s.admin, tiny.ids[0])).map((x) => [x.id, x.email]));
    expect((await addStudentToBatch(s.admin, { batchId: tiny.ids[0], email: emails.get(a.userId)! })).status).toBe("enrolled");
    await expect(addStudentToBatch(s.admin, { batchId: tiny.ids[0], email: emails.get(b.userId)! })).rejects.toThrow(/is full\. Add seats/);
  });

  it("a student who asked for a seat gets the place staff give them instead", async () => {
    const ravi = await s.student("Ravi Asked");
    const asked = await holdSeat(ravi, { batchId: python.evening });
    expect(asked.status).toBe("requested");
    const email = (await studentsToAdd(s.admin, python.morning)).find((x) => x.id === ravi.userId)!.email;
    expect((await addStudentToBatch(s.admin, { batchId: python.morning, email })).status).toBe("enrolled");
    expect(await listEnrolmentRequests(s.hod, { batchId: python.evening })).not.toContainEqual(expect.objectContaining({ enrolmentId: (asked as { enrolmentId: string }).enrolmentId }));
    expect(await sessionsOf(ravi, python.morning)).toHaveLength(5);
  });
});

async function marketplaceLearner() {
  const r = await signUpMarketplaceLearner({
    name: "Calendar Buyer",
    email: `cal.${uniqueCode("").toLowerCase()}@market.test`,
    password: "a quiet green field",
    confirm: "a quiet green field",
    ip: `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
  });
  if (r.status !== "created") throw new Error("Sign-up was limited.");
  return r.userId;
}

describe("marketplace clashes across institutes", () => {
  it("names the batch the buyer already has at another institute, and skips other time zones", async () => {
    const a = await setupCourse({ name: `Shop A ${uniqueCode()}` });
    const b = await setupCourse({ name: `Shop B ${uniqueCode()}` });
    const listingA = await createBatchListing(a.hod, { batchId: a.batch.id, description: "", pricePaise: 100_000 });
    const listingB = await createBatchListing(b.hod, { batchId: b.batch.id, description: "", pricePaise: 100_000 });
    const buyer = await marketplaceLearner();
    expect((await liveClashes(buyer, [b.batch.id])).size).toBe(0);
    expect((await liveClashes(null, [b.batch.id])).size).toBe(0);

    const { orderId } = await startPurchase(buyer, listingA.id);
    const [order] = await systemDb().select().from(orders).where(eq(orders.id, orderId));
    await confirmPayment(order.universityId, { orderId, gatewayPaymentId: `pay_${orderId.slice(0, 8)}` });

    const clashes = (await liveClashes(buyer, [b.batch.id])).get(b.batch.id)!;
    expect(clashes[0]).toMatchObject({ batchId: a.batch.id, courseTitle: "Data Analytics", batchName: `Weekday morning, ${a.uni.name}`, when: "Mon 9 am–11 am" });
    // Their own batch never clashes with itself.
    expect((await liveClashes(buyer, [a.batch.id])).size).toBe(0);
    expect(listingB.id).toBeTruthy();

    await systemDb().update(universities).set({ timezone: "Europe/London" }).where(eq(universities.id, b.uni.id));
    expect((await liveClashes(buyer, [b.batch.id])).size).toBe(0);
  });

  it("a live seat that clashes can't go in the cart or be bought, wherever the buyer's other batch is", async () => {
    const a = await setupCourse({ name: `Buy A ${uniqueCode()}` });
    const b = await setupCourse({ name: `Buy B ${uniqueCode()}` });
    const listingA = await createBatchListing(a.hod, { batchId: a.batch.id, description: "", pricePaise: 100_000 });
    const listingB = await createBatchListing(b.hod, { batchId: b.batch.id, description: "", pricePaise: 100_000 });
    const buyer = await marketplaceLearner();
    const { orderId } = await startPurchase(buyer, listingA.id);
    const [order] = await systemDb().select().from(orders).where(eq(orders.id, orderId));
    await confirmPayment(order.universityId, { orderId, gatewayPaymentId: `pay_${orderId.slice(0, 8)}` });

    const refused = {
      code: "clash",
      message: `Weekday morning clashes with Data Analytics – Weekday morning, ${a.uni.name} on Mon to Fri, 9 am–11 am. You can't be in two classes at once, so this seat can't be bought.`,
    };
    await expect(addToCart(buyer, listingB.id)).rejects.toMatchObject(refused);
    await expect(startPurchase(buyer, listingB.id)).rejects.toMatchObject(refused);
    expect((await cartView(buyer)).lines).toEqual([]);
    // Nothing was left behind at the second institute: no order, no seat, no role.
    expect(await systemDb().select().from(orders).where(eq(orders.universityId, b.uni.id))).toEqual([]);
    expect((await loadActor(buyer, b.uni.id, { session: null })).assignments).toEqual([]);
  });

  it("two live seats that meet together can't share a cart, and a cart that came to clash can't be checked out", async () => {
    const a = await setupCourse({ name: `Pair A ${uniqueCode()}` });
    const b = await setupCourse({ name: `Pair B ${uniqueCode()}` });
    const listingA = await createBatchListing(a.hod, { batchId: a.batch.id, description: "", pricePaise: 100_000 });
    const listingB = await createBatchListing(b.hod, { batchId: b.batch.id, description: "", pricePaise: 100_000 });
    const buyer = await marketplaceLearner();
    await addToCart(buyer, listingA.id);
    await expect(addToCart(buyer, listingB.id)).rejects.toMatchObject({ code: "clash", message: expect.stringContaining(`Weekday morning, ${a.uni.name}`) });
    expect((await cartView(buyer)).lines.map((l) => l.id)).toEqual([listingA.id]);

    // A cart filled before the rule (or before a batch's timings moved): checkout stops before any seat is held.
    await systemDb().insert(mktCartItems).values({ userId: buyer, listingId: listingB.id });
    await expect(checkoutCart(buyer)).rejects.toMatchObject({ code: "clash", message: expect.stringMatching(/Take it out of your cart to check out\.$/) });
    expect(await systemDb().select().from(orders).where(eq(orders.userId, buyer))).toEqual([]);
    await removeFromCart(buyer, listingB.id);
    expect((await checkoutCart(buyer)).orderIds).toHaveLength(1);
  });

  it("in a cart, two seats that meet together warn about each other", async () => {
    const a = await setupCourse({ name: `Cart A ${uniqueCode()}` });
    const b = await setupCourse({ name: `Cart B ${uniqueCode()}` });
    const buyer = await marketplaceLearner();
    const cart = await liveClashes(buyer, [a.batch.id, b.batch.id], { together: true });
    expect(cart.get(a.batch.id)![0].batchId).toBe(b.batch.id);
    expect(cart.get(b.batch.id)![0].batchId).toBe(a.batch.id);
    expect((await liveClashes(buyer, [a.batch.id, b.batch.id])).size).toBe(0);
  });
});

describe("the faculty timetable", () => {
  it("shows the batches a faculty member teaches, and nothing to someone who teaches none", async () => {
    const faculty = await loadActor(s.facultyUserId, s.uni.id);
    const t = await facultyTimetable(faculty, WEEK);
    for (const id of [s.batch.id, ml.batchId, python.morning, python.evening]) expect(t.sessions.some((x) => x.batchId === id)).toBe(true);
    const student = await s.student("No Teaching");
    expect((await facultyTimetable(student, WEEK)).sessions).toEqual([]);
    expect((await facultyTimetable(s.admin, WEEK)).sessions).toEqual([]);
  });

  it("is in the menu only for people who teach batches", async () => {
    const hrefs = (a: Actor) => menuFor(a, s.uni.id).find((x) => x.key === "products")?.items.map((i) => i.href) ?? [];
    expect(hrefs(await loadActor(s.facultyUserId, s.uni.id))).toContain("/products/timetable");
    expect(hrefs(s.admin)).not.toContain("/products/timetable");
  });
});
