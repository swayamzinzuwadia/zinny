/**
 * The student page's Results and XP tabs read through their modules' services (rules 1 and 2):
 * permission first, filtered and added up in SQL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, systemDb } from "@/db/client";
import { gamXpLedger, gamXpRules } from "@/modules/gamification/schema";
import { studentXp } from "@/modules/gamification/student-xp";
import { studentResults } from "@/modules/assessments/results";
import type { Actor } from "@/server/core";
import { ForbiddenError } from "@/server/errors";
import { makeDepartment, person, setupCourse } from "../fixtures";

afterAll(closeDb);

let w: Awaited<ReturnType<typeof setupCourse>>;
let studentId: string;
let accounts: Actor;

beforeAll(async () => {
  w = await setupCourse({ name: "Student Tabs U" });
  studentId = (await w.student("Xavi Points")).userId;
  accounts = await (await person("Acc Fees", "accounts_fees", { universityId: w.uni.id })).actor();
  const other = await makeDepartment(w.uni.id, "AR", "Arts");
  const [rule] = await systemDb().insert(gamXpRules).values({ universityId: w.uni.id, name: "Lesson", eventType: "lesson.completed", points: 1 }).returning();
  const row = (i: number, departmentId: string, points: number) => ({
    universityId: w.uni.id,
    userId: studentId,
    ruleId: rule.id,
    sourceEventId: crypto.randomUUID(),
    eventType: "lesson.completed",
    dedupeKey: `lesson:${departmentId}:${i}`,
    points,
    reason: `Lesson ${i}`,
    departmentId,
    awardDate: "2026-11-01",
    occurredAt: new Date(Date.UTC(2026, 10, 1) + i * 60_000),
  });
  // More than the 200 rows the tab once read: the total must count all of them.
  await systemDb().insert(gamXpLedger).values(Array.from({ length: 250 }, (_, i) => row(i, w.dept.id, 2)));
  await systemDb().insert(gamXpLedger).values(Array.from({ length: 3 }, (_, i) => row(i, other.id, 100)));
});

describe("studentXp", () => {
  it("adds up every entry in SQL, and lists the latest 12", async () => {
    const xp = await studentXp(w.admin, studentId);
    expect(xp.total).toBe(250 * 2 + 3 * 100);
    expect(xp.latest).toHaveLength(12);
  });

  it("gives a HOD only their department's XP", async () => {
    expect((await studentXp(w.hod, studentId)).total).toBe(500);
  });

  it("is refused to someone who doesn't see the leaderboard", async () => {
    await expect(studentXp(accounts, studentId)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("studentResults", () => {
  it("reads for people who see results, and is refused to others", async () => {
    await expect(studentResults(w.admin, studentId)).resolves.toEqual([]);
    await expect(studentResults(w.hod, studentId)).resolves.toEqual([]);
    await expect(studentResults(accounts, studentId)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
