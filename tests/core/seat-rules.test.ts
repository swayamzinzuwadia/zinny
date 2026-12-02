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
import { enrolments, orders, users } from "@/db/schema";
import { createBatch } from "@/server/services/batches";
import { createCourse, updateCourse } from "@/server/services/courses";
import { addStudentToBatch, holdMarketplaceSeat, holdSeat } from "@/server/services/enrolment";
import { weeklyClashes } from "@/server/services/schedule";
import { importPeople } from "@/server/services/users";
import { person, setupCourse, slots, WEEKDAYS } from "../fixtures";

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
