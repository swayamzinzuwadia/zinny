/**
 * Courses › Polls (admin redesign 4.6, part 12d): polls across courses, for the people who run
 * them. An admin sees every poll, a Head of Department their department's, a teacher the polls
 * that reach a batch they teach; Board or owner and students hold no poll.manage and see none.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import type { Actor } from "@/server/authz/engine";
import { createBatch } from "@/server/services/batches";
import { createCourse } from "@/server/services/courses";
import { createPoll, listStaffPolls, vote, type PollInput } from "@/modules/assignments-polls/service/polls";
import { makeDepartment, person, setupCourse, slots, WEEKDAYS } from "../fixtures";
import { twoBatches, type Two } from "./setup";

afterAll(closeDb);

let c: Two;
let board: Actor;
let otherHod: Actor;
let ids: { courseWide: string; batchA: string; batchB: string; later: string; marketing: string };

// 10 Nov 2030 09:00 to 12 Nov 2030 18:00 IST
const BEFORE = new Date("2030-11-09T05:00:00Z");
const OPEN = new Date("2030-11-10T05:00:00Z");
const AFTER = new Date("2030-11-13T05:00:00Z");

const input = (over: Partial<PollInput> = {}): PollInput => ({
  courseId: c.course.id,
  batchId: null,
  question: "Which day suits the extra class?",
  options: ["Saturday", "Sunday"],
  anonymous: false,
  resultsToStudents: true,
  opensDate: "2030-11-10",
  opensTime: "09:00",
  closesDate: "2030-11-12",
  closesTime: "18:00",
  ...over,
});

beforeAll(async () => {
  c = await twoBatches("Polls List U");
  board = await (await person("Bo Board", "board_owner", { universityId: c.uni.id })).actor();
  // A second department with its own course, batch and poll.
  const mkt = await makeDepartment(c.uni.id, "MKT", "Marketing");
  const mehul = await person("Mehul Marketing", "hod", { universityId: c.uni.id, departmentId: mkt.id });
  otherHod = await mehul.actor();
  const teacher = await person("Tara Teacher", "permanent_faculty", { universityId: c.uni.id, departmentId: mkt.id });
  const course = await createCourse(otherHod, { departmentId: mkt.id, title: "Brand basics", pricePaise: 0 });
  await createBatch(otherHod, { courseId: course.id, name: "Mornings", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 10, slots: slots(WEEKDAYS, "07:00", "08:00"), faculty: [{ userId: teacher.user.id, role: "permanent_faculty" }] });

  ids = {
    courseWide: (await createPoll(c.hod, input(), { now: BEFORE })).id,
    batchA: (await createPoll(c.farah, input({ batchId: c.batch.id, question: "Batch A: revise SQL or Excel?" }), { now: BEFORE })).id,
    batchB: (await createPoll(c.omar, input({ batchId: c.batchB.id, question: "Batch B: quiz on Friday?", anonymous: true }), { now: BEFORE })).id,
    later: (await createPoll(c.hod, input({ question: "Opens next month?", opensDate: "2030-12-10", closesDate: "2030-12-12" }), { now: BEFORE })).id,
    marketing: (await createPoll(otherHod, input({ courseId: course.id, question: "Logo: blue or green?", closesDate: "2030-11-11" }), { now: BEFORE })).id,
  };
  await vote(c.riya, ids.courseWide, (await listStaffPolls(c.admin, { now: OPEN })).find((p) => p.id === ids.courseWide)!.options[0].id, { now: OPEN });
});

describe("listStaffPolls", () => {
  it("gives an Institute Admin every poll across courses, open ones first, with its course, reach and votes", async () => {
    const list = await listStaffPolls(c.admin, { now: OPEN });
    expect(list.map((p) => p.id).sort()).toEqual(Object.values(ids).sort());
    // Open polls first (soonest to close on top), then the one that opens later.
    expect(list[0].id).toBe(ids.marketing);
    expect(list[list.length - 1]).toMatchObject({ id: ids.later, state: "upcoming" });
    const wide = list.find((p) => p.id === ids.courseWide)!;
    expect(wide).toMatchObject({ courseTitle: "Data Analytics", batchName: null, state: "open", totalVotes: 1, eligible: 3, canManage: true });
    expect(list.find((p) => p.id === ids.batchB)).toMatchObject({ batchName: "Weekday evening", anonymous: true, eligible: 1 });
    expect(list.find((p) => p.id === ids.marketing)).toMatchObject({ courseTitle: "Brand basics" });
    // A list holds totals, never who voted for what.
    expect(list.flatMap((p) => p.options.flatMap((o) => o.voters))).toEqual([]);
  });

  it("gives a Head of Department their own department's polls only", async () => {
    expect((await listStaffPolls(c.hod, { now: OPEN })).map((p) => p.id).sort()).toEqual([ids.courseWide, ids.batchA, ids.batchB, ids.later].sort());
    expect((await listStaffPolls(otherHod, { now: OPEN })).map((p) => p.id)).toEqual([ids.marketing]);
  });

  it("gives a teacher the polls that reach a batch they teach, and says which they may change", async () => {
    const farah = await listStaffPolls(c.farah, { now: OPEN });
    // Her own batch's poll and the course-wide ones; never the other batch's.
    expect(farah.map((p) => p.id).sort()).toEqual([ids.courseWide, ids.batchA, ids.later].sort());
    expect(farah.find((p) => p.id === ids.batchA)!.canManage).toBe(true);
    // A course-wide poll is changed only by someone who teaches every batch.
    expect(farah.find((p) => p.id === ids.courseWide)!.canManage).toBe(false);
  });

  it("puts closed polls last, the newest first", async () => {
    const list = await listStaffPolls(c.admin, { now: AFTER });
    expect(list.map((p) => p.state)).toEqual(["upcoming", "closed", "closed", "closed", "closed"]);
    // The marketing poll closed a day before the others.
    expect(list[list.length - 1].id).toBe(ids.marketing);
  });

  it("gives nothing to people who don't run polls, or to another institute", async () => {
    expect(await listStaffPolls(board, { now: OPEN })).toEqual([]);
    expect(await listStaffPolls(c.riya, { now: OPEN })).toEqual([]);
    const other = await setupCourse({ name: "Polls Elsewhere" });
    expect(await listStaffPolls(other.admin, { now: OPEN })).toEqual([]);
    expect(await listStaffPolls(other.hod, { now: OPEN })).toEqual([]);
  });
});
