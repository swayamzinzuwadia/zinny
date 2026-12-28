/**
 * What keeps a course from changing department (admin redesign, part 12d): the modules that copy
 * a course's department onto their own records say so through `courseMoveBlockers`, and core's
 * `changeCourseDepartment` refuses with their reasons. A test, an assignment, a poll or a
 * challenge left under the old department could still be changed by its Head, and the new
 * department's Head could not see it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { courses } from "@/db/schema";
import { ConflictError } from "@/server/errors";
import { courseMoveBlockers } from "@/server/registry";
import { changeCourseDepartment, createCourse } from "@/server/services/courses";
import { assessTests } from "@/modules/assessments/schema";
import { asgnAssignments, pollPolls } from "@/modules/assignments-polls/schema";
import { createPoll } from "@/modules/assignments-polls/service/polls";
import { gamChallenges } from "@/modules/gamification/schema";
import { makeDepartment, setupCourse } from "../fixtures";

afterAll(closeDb);

type World = Awaited<ReturnType<typeof setupCourse>>;
let w: World;
let mkt: Awaited<ReturnType<typeof makeDepartment>>;

const bare = (title: string) => createCourse(w.hod, { departmentId: w.dept.id, title, pricePaise: 0 });
const refusal = async (courseId: string) => {
  const err = await changeCourseDepartment(w.admin, courseId, mkt.id).catch((e) => e);
  expect(err).toBeInstanceOf(ConflictError);
  expect(err.code).toBe("in_use");
  const [c] = await systemDb().select().from(courses).where(eq(courses.id, courseId));
  expect(c.departmentId).toBe(w.dept.id);
  return err.message as string;
};

beforeAll(async () => {
  w = await setupCourse({ name: "Move Blockers U" });
  mkt = await makeDepartment(w.uni.id, "MKT", "Marketing");
});

describe("courseMoveBlockers", () => {
  it("is registered by every module that copies a course's department", () => {
    expect(courseMoveBlockers().map((b) => `${b.module}.${b.key}`)).toEqual(["assessments.tests", "assignments-polls.assignments", "assignments-polls.polls", "gamification.challenges"]);
  });

  it("a poll of the course keeps it in its department", async () => {
    const c = await bare("Polled course");
    await createPoll(w.hod, { courseId: c.id, batchId: null, question: "Which evening suits you?", options: ["Monday", "Thursday"], anonymous: false, resultsToStudents: true, opensDate: "2031-01-06", opensTime: "09:00", closesDate: "2031-01-10", closesTime: "18:00" });
    expect(await refusal(c.id)).toBe("This course can't change department: a poll is kept under its department. Duplicate it and move the copy instead.");
    // Once the poll is gone, nothing of a module's is on the course, and it moves.
    await systemDb().delete(pollPolls).where(eq(pollPolls.courseId, c.id));
    await expect(changeCourseDepartment(w.admin, c.id, mkt.id)).resolves.toMatchObject({ departmentId: mkt.id });
  });

  it("an assignment, a test and a challenge each keep it, and the refusal names them all", async () => {
    const c = await bare("Busy course");
    const base = { universityId: w.uni.id, courseId: c.id, departmentId: w.dept.id };
    await systemDb().insert(asgnAssignments).values([
      { ...base, title: "Essay one", dueAt: new Date("2031-02-01T10:00:00Z"), points: 10, allBatches: true },
      { ...base, title: "Essay two", dueAt: new Date("2031-03-01T10:00:00Z"), points: 10, allBatches: true },
    ]);
    expect(await refusal(c.id)).toContain("2 assignments are kept under its department");
    await systemDb().insert(assessTests).values({ ...base, kind: "quiz", title: "Week 1 quiz" });
    await systemDb().insert(gamChallenges).values({ ...base, scope: "course", title: "Finish five lessons", metric: "lessons_completed", target: 5, startDate: "2031-01-01", endDate: "2031-01-31" });
    expect(await refusal(c.id)).toBe(
      "This course can't change department: a test is kept under its department, 2 assignments are kept under its department and a challenge is kept under its department. Duplicate it and move the copy instead.",
    );
  });

  it("another course's records don't hold this one back", async () => {
    const c = await bare("Quiet course");
    await expect(changeCourseDepartment(w.admin, c.id, mkt.id)).resolves.toMatchObject({ departmentId: mkt.id });
  });
});
