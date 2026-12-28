/**
 * The seat rules are firm (v2 first release, step 1, part 5; docs/v2/first-release.md, 2a):
 * no student in two batches whose weekly classes overlap. The other ways in are covered
 * next to their own tests (tests/enrolment.test.ts, tests/calendar/joining.test.ts,
 * tests/dailyflows, tests/core/external-orders.test.ts); this file has the rest, and the
 * two rules that did not change.
 */
import { afterAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { batches, enrolments, notifications, orders, users } from "@/db/schema";
import { createBatch, studentsInTwoClasses, updateBatch } from "@/server/services/batches";
import { createCourse, updateCourse } from "@/server/services/courses";
import { addStudentToBatch, confirmPayment, holdMarketplaceSeat, holdSeat } from "@/server/services/enrolment";
import { weeklyClashes } from "@/server/services/schedule";
import { importPeople } from "@/server/services/users";
import { buyRecordings, person, setupCourse, slots, WEEKDAYS } from "../fixtures";

afterAll(() => closeDb());

type Shop = Awaited<ReturnType<typeof setupCourse>>;

/** Another published course in the same department, with one batch at the given time. */
async function course(s: Shop, title: string, name: string, start: string, end: string, over: { approvalRequired?: boolean; seatLimit?: number } = {}) {
  const c = await createCourse(s.hod, { departmentId: s.dept.id, title, pricePaise: 0 });
  const b = await createBatch(s.hod, {
    courseId: c.id,
    name,
    startDate: "2030-11-04",
    endDate: "2031-01-31",
    seatLimit: over.seatLimit ?? 20,
    slots: slots(WEEKDAYS, start, end),
    faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    approvalRequired: over.approvalRequired,
  });
  await updateCourse(s.hod, c.id, { status: "published" });
  return { course: c, batch: b };
}

describe("a CSV import into a batch", () => {
  it("imports everyone as people, leaves the students who would clash out of the batch, and lists them with the batch they clash with", async () => {
    const s = await setupCourse({ name: "Import Clash University" });
    const physics = await course(s, "Physics", "Morning", "10:00", "12:00");
    const t = Date.now();
    const busy = `busy.${t}@test.zinny`;
    const free = `free.${t}@test.zinny`;
    // Busy Bina is already a student here, in Data Analytics (9 to 11), which Physics (10 to 12) overlaps.
    const first = await importPeople(s.admin, `name,email,role\nBusy Bina,${busy},student`, { commit: true, batchId: s.batch.id });
    expect(first.placed).toMatchObject({ added: 1, clashes: 0, leftOut: [] });

    const r = await importPeople(s.admin, `name,email,role\nBusy Bina,${busy},student\nFree Farid,${free},student`, { commit: true, batchId: physics.batch.id });
    expect(r).toMatchObject({ errors: 0, saved: 2 });
    expect(r.placed).toEqual({
      added: 1,
      already: 0,
      elsewhere: 0,
      clashes: 1,
      leftOut: [{ name: "Busy Bina", clashesWith: "Data Analytics – Weekday morning" }],
      batchName: "Physics, Morning",
    });
    const inPhysics = await systemDb()
      .select({ email: users.email })
      .from(enrolments)
      .innerJoin(users, eq(users.id, enrolments.userId))
      .where(and(eq(enrolments.batchId, physics.batch.id), eq(enrolments.status, "active")));
    expect(inPhysics.map((x) => x.email)).toEqual([free]);
  });
});

describe("a marketplace seat in a live batch", () => {
  it("is refused when it clashes with a batch the buyer is already in at that institute, and holds nothing", async () => {
    const s = await setupCourse({ name: "Seat Clash University" });
    const physics = await course(s, "Physics", "Morning", "10:00", "12:00");
    const buyer = await s.student("Buyer Bhavin");
    await holdSeat(buyer, { batchId: s.batch.id });
    await expect(holdMarketplaceSeat(buyer, { batchId: physics.batch.id, pricePaise: 500_000, lateJoin: true })).rejects.toMatchObject({
      code: "clash",
      message: "Morning clashes with Data Analytics – Weekday morning on Mon to Fri, 9 am–11 am. You can't be in two classes at once, so this seat can't be bought.",
    });
    expect(await systemDb().select().from(orders).where(eq(orders.userId, buyer.userId))).toEqual([]);
    expect(await systemDb().select().from(enrolments).where(and(eq(enrolments.userId, buyer.userId), eq(enrolments.batchId, physics.batch.id)))).toEqual([]);
    // A seat at another time can be held as before.
    const evening = await course(s, "Chemistry", "Evening", "18:00", "20:00");
    await expect(holdMarketplaceSeat(buyer, { batchId: evening.batch.id, pricePaise: 500_000, lateJoin: true })).resolves.toMatchObject({ status: "held" });
  });

  it("a seat being paid for counts: a second seat at the same time is refused while the first is held", async () => {
    const s = await setupCourse({ name: "Seat Held University" });
    const physics = await course(s, "Physics", "Morning", "10:00", "12:00");
    const maths = await course(s, "Maths", "Late morning", "11:00", "13:00");
    const buyer = await s.student("Buyer Beena");
    await holdMarketplaceSeat(buyer, { batchId: physics.batch.id, pricePaise: 100_000, lateJoin: true });
    await expect(holdMarketplaceSeat(buyer, { batchId: maths.batch.id, pricePaise: 100_000, lateJoin: true })).rejects.toMatchObject({ code: "clash" });
  });
});

describe("two requests at the same moment", () => {
  it("a student joining two clashing batches in two tabs gets one seat, and the other is refused as a clash", async () => {
    const s = await setupCourse({ name: "Two Tabs University" });
    const physics = await course(s, "Physics", "Morning", "10:00", "12:00");
    for (let round = 0; round < 4; round++) {
      const twin = await s.student(`Twin Tabs ${round}`);
      const results = await Promise.allSettled([holdSeat(twin, { batchId: s.batch.id }), holdSeat(twin, { batchId: physics.batch.id })]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(refused.reason).toMatchObject({ code: "clash" });
      const seats = await systemDb().select().from(enrolments).where(and(eq(enrolments.userId, twin.userId), eq(enrolments.status, "active")));
      expect(seats).toHaveLength(1);
    }
  });

  it("staff adding a student to one batch while the student joins a clashing one: only one of the two goes through", async () => {
    const s = await setupCourse({ name: "Desk And Tab University" });
    const physics = await course(s, "Physics", "Morning", "10:00", "12:00");
    for (let round = 0; round < 3; round++) {
      const p = await person(`Racing Rina ${round}`, "student", { universityId: s.uni.id });
      const rina = await p.actor();
      const results = await Promise.allSettled([holdSeat(rina, { batchId: s.batch.id }), addStudentToBatch(s.admin, { batchId: physics.batch.id, email: p.user.email })]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "clash" });
    }
  });
});

describe("a payment that lands after its seat hold ran out", () => {
  it("is refunded, not turned into a seat, when the student has since joined a batch at the same time", async () => {
    const s = await setupCourse({ name: "Late Payment University" });
    const physics = await course(s, "Physics", "Morning", "10:00", "12:00");
    const late = await s.student("Late Lata");
    const held = await holdMarketplaceSeat(late, { batchId: physics.batch.id, pricePaise: 500_000, lateJoin: true });
    if (held.status !== "held") throw new Error("expected a held seat");
    // The hold runs out, so the seat no longer counts, and the student joins Data Analytics (9 to 11).
    await systemDb().update(enrolments).set({ holdExpiresAt: new Date(Date.now() - 1000) }).where(eq(enrolments.id, held.enrolmentId));
    await holdSeat(late, { batchId: s.batch.id });
    // Then the payment for Physics (10 to 12) arrives.
    expect((await confirmPayment(s.uni.id, { orderId: held.orderId, gatewayPaymentId: "pay_late" })).status).toBe("refund_due");
    const mine = await systemDb().select().from(enrolments).where(and(eq(enrolments.userId, late.userId), eq(enrolments.status, "active")));
    expect(mine.map((e) => e.batchId)).toEqual([s.batch.id]);
    const [order] = await systemDb().select().from(orders).where(eq(orders.id, held.orderId));
    expect(order.status).toBe("refund_due");
    const [n] = await systemDb()
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, late.userId), eq(notifications.kind, "payment.refund_due")));
    expect(n.title).toBe("Morning now clashes with another of your classes");
    expect(n.body).toMatch(/Data Analytics – Weekday morning/);
    expect(n.body).toMatch(/refunded in full/);
  });

  it("is refunded, not left unsettled, when the student has since asked to join another batch of the same course", async () => {
    const s = await setupCourse({ name: "Late Request University" });
    const evening = await createBatch(s.hod, {
      courseId: s.course.id,
      name: "Evening",
      startDate: "2030-11-04",
      endDate: "2031-01-31",
      seatLimit: 20,
      slots: slots(WEEKDAYS, "18:00", "20:00"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
      approvalRequired: true,
    });
    const late = await s.student("Late Rekha");
    const held = await holdMarketplaceSeat(late, { batchId: s.batch.id, pricePaise: 500_000, lateJoin: true });
    if (held.status !== "held") throw new Error("expected a held seat");
    // The hold runs out, and the student asks to join the evening batch instead (it needs approval).
    await systemDb().update(enrolments).set({ holdExpiresAt: new Date(Date.now() - 1000) }).where(eq(enrolments.id, held.enrolmentId));
    expect((await holdSeat(late, { batchId: evening.id })).status).toBe("requested");
    // Then the payment for the morning batch arrives. It used to fail on the one-seat-per-course rule and settle nothing.
    expect((await confirmPayment(s.uni.id, { orderId: held.orderId, gatewayPaymentId: "pay_late_request" })).status).toBe("refund_due");
    const [order] = await systemDb().select().from(orders).where(eq(orders.id, held.orderId));
    expect(order).toMatchObject({ status: "refund_due", gatewayPaymentId: "pay_late_request" });
    // The request stands; nothing became a seat.
    const mine = await systemDb().select().from(enrolments).where(eq(enrolments.userId, late.userId));
    expect(mine.map((e) => e.status).sort()).toEqual(["expired", "requested"]);
    const [n] = await systemDb()
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, late.userId), eq(notifications.kind, "payment.refund_due")));
    expect(n.title).toBe("You have asked to join another batch of Data Analytics");
    expect(n.body).toMatch(/refunded in full/);
    expect(n.body).toMatch(/request stays/);
  });

  it("buying the recordings while a request to join is waiting says so, not that they own it", async () => {
    const s = await setupCourse({ name: "Recordings Request University" });
    const evening = await createBatch(s.hod, {
      courseId: s.course.id,
      name: "Evening",
      startDate: "2030-11-04",
      endDate: "2031-01-31",
      seatLimit: 20,
      slots: slots(WEEKDAYS, "18:00", "20:00"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
      approvalRequired: true,
    });
    const asker = await s.student("Asking Asif");
    expect((await holdSeat(asker, { batchId: evening.id })).status).toBe("requested");
    await expect(buyRecordings(asker, s.batch.id)).rejects.toThrow(/already asked to join Data Analytics/);
  });
});

describe("an overlap that is already over", () => {
  it("doesn't block: a student still marked active in a batch whose classes with the new one overlapped only in the past can join", async () => {
    const s = await setupCourse({ name: "Past Overlap University" });
    const physics = await course(s, "Physics", "Morning", "10:00", "12:00");
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    // Data Analytics ran from 200 days ago and ended 3 days ago; Physics began 30 days ago and runs on.
    await systemDb().update(batches).set({ startDate: day(-200), endDate: day(-3) }).where(eq(batches.id, s.batch.id));
    await systemDb().update(batches).set({ startDate: day(-30), endDate: day(120) }).where(eq(batches.id, physics.batch.id));
    const p = await person("Old Timer Omi", "student", { universityId: s.uni.id });
    await systemDb().insert(enrolments).values({ universityId: s.uni.id, userId: p.user.id, courseId: s.course.id, batchId: s.batch.id, status: "active", enrolledAt: new Date() });
    await expect(addStudentToBatch(s.admin, { batchId: physics.batch.id, email: p.user.email })).resolves.toMatchObject({ status: "enrolled" });
    // And the batch page doesn't list them as being in two classes.
    expect(await studentsInTwoClasses(s.hod, physics.batch.id)).toEqual([]);
  });

  it("still blocks while any of the overlap is to come", async () => {
    const s = await setupCourse({ name: "Ending Soon University" });
    const physics = await course(s, "Physics", "Morning", "10:00", "12:00");
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    // Data Analytics has two more weeks to run.
    await systemDb().update(batches).set({ startDate: day(-200), endDate: day(14) }).where(eq(batches.id, s.batch.id));
    await systemDb().update(batches).set({ startDate: day(-30), endDate: day(120) }).where(eq(batches.id, physics.batch.id));
    const p = await person("Nearly Done Nia", "student", { universityId: s.uni.id });
    await systemDb().insert(enrolments).values({ universityId: s.uni.id, userId: p.user.id, courseId: s.course.id, batchId: s.batch.id, status: "active", enrolledAt: new Date() });
    await expect(addStudentToBatch(s.admin, { batchId: physics.batch.id, email: p.user.email })).rejects.toMatchObject({ code: "clash" });
  });
});

describe("changing a batch that already has a double-booked student", () => {
  it("refuses new timings that add another day of overlap with the same batch, and allows ones that don't", async () => {
    const s = await setupCourse({ name: "More Overlap University" });
    // Yoga meets Mondays 9 to 11: it overlaps Data Analytics (Mon to Fri, 9 to 11) on Mondays only.
    const c = await createCourse(s.hod, { departmentId: s.dept.id, title: "Yoga", pricePaise: 0 });
    const yoga = await createBatch(s.hod, {
      courseId: c.id,
      name: "Mondays",
      startDate: "2030-11-04",
      endDate: "2031-01-31",
      seatLimit: 20,
      slots: slots([1], "09:00", "11:00"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    });
    await updateCourse(s.hod, c.id, { status: "published" });
    const old = await s.student("Before Bela");
    await holdSeat(old, { batchId: s.batch.id });
    // In both from before the rule.
    await systemDb().insert(enrolments).values({ universityId: s.uni.id, userId: old.userId, courseId: c.id, batchId: yoga.id, status: "active", enrolledAt: new Date() });
    await expect(updateBatch(s.hod, yoga.id, { slots: slots([1, 3], "09:00", "11:00") })).rejects.toMatchObject({ code: "clash" });
    // The same overlap at a slightly different time, and a new day that is free, are fine.
    await updateBatch(s.hod, yoga.id, { slots: [...slots([1], "09:30", "11:30"), ...slots([6], "09:00", "11:00")] });
  });
});

describe("the two rules that did not change", () => {
  it("one seat per course: a student in one batch of a course is refused another, by themselves or by staff", async () => {
    const s = await setupCourse({ name: "One Seat University" });
    const evening = await createBatch(s.hod, {
      courseId: s.course.id,
      name: "Weekday evening",
      startDate: "2030-11-04",
      endDate: "2031-01-31",
      seatLimit: 20,
      slots: slots(WEEKDAYS, "18:00", "20:00"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    });
    const p = await person("Single Sara", "student", { universityId: s.uni.id });
    const sara = await p.actor();
    await holdSeat(sara, { batchId: s.batch.id });
    await expect(holdSeat(sara, { batchId: evening.id })).rejects.toMatchObject({ code: "already_enrolled" });
    await expect(addStudentToBatch(s.admin, { batchId: evening.id, email: p.user.email })).rejects.toMatchObject({ code: "already_enrolled" });
  });

  it("never over the seat limit: a full batch takes nobody else, and says full rather than clash", async () => {
    const s = await setupCourse({ name: "Full University", seatLimit: 1 });
    await holdSeat(await s.student("First Farah"), { batchId: s.batch.id });
    const second = await person("Second Sana", "student", { universityId: s.uni.id });
    await expect(holdSeat(await second.actor(), { batchId: s.batch.id })).rejects.toMatchObject({ code: "batch_full" });
    await expect(addStudentToBatch(s.admin, { batchId: s.batch.id, email: second.user.email })).rejects.toMatchObject({ code: "batch_full" });
  });
});

describe("which overlaps count", () => {
  it("weekly timings do; a class moved or added on one date does not", () => {
    const base = { batchId: "b", batchName: "Morning", courseTitle: "Physics", weekday: 1 };
    const weekly = { ...base, when: "Mon 9 am–11 am" };
    const oneOff = { ...base, when: "Sat, 9 Nov, 10 am–11 am", date: "2030-11-09" };
    expect(weeklyClashes([weekly, oneOff])).toEqual([weekly]);
    expect(weeklyClashes([oneOff])).toEqual([]);
  });
});
