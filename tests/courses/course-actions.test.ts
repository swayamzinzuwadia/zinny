/**
 * The course page's More actions (admin redesign 4.6, part 12d): Duplicate, Change department,
 * Archive and Delete. Each rule with someone it lets through and everyone it refuses: the Head
 * of the course's own department may, the Head of another department, Board or owner (read
 * only), a teacher and another institute's admin may not.
 *
 * Done when: Delete is refused while the course has enrolments or orders. Archive hides the
 * course from lists but keeps it in reports.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, batches, courses, enrolments, orders, programs } from "@/db/schema";
import type { ZinnyModule } from "@/contracts/module";
import { loadActor, systemActorFor } from "@/server/actor";
import type { Actor } from "@/server/authz/engine";
import { ensureRecordedBatch, withTenant } from "@/server/core";
import { ConflictError } from "@/server/errors";
import { setTestModules } from "@/server/registry";
import { createBatch } from "@/server/services/batches";
import { changeCourseDepartment, courseFacts, createCourse, deleteCourse, duplicateCourse, getCourse, listCourses, updateCourse } from "@/server/services/courses";
import { browseCatalog, holdSeat } from "@/server/services/enrolment";
import { adminSearch } from "@/server/services/search";
import { runEnrolments } from "@/modules/reports-board/reports";
import { grant, makeDepartment, makeUser, person, setupCourse, slots, WEEKDAYS } from "../fixtures";

afterAll(closeDb);
afterEach(() => setTestModules([]));

type World = Awaited<ReturnType<typeof setupCourse>>;
let w: World;
let mkt: Awaited<ReturnType<typeof makeDepartment>>;
let otherHod: Actor;
let bothHod: Actor;
let board: Actor;
let faculty: Actor;
let outsider: Actor;
let other: World;

/** A course of the department with no batch, as its Head makes it. */
const bare = (title: string, extra: Partial<Parameters<typeof createCourse>[1]> = {}) => createCourse(w.hod, { departmentId: w.dept.id, title, pricePaise: 0, ...extra });
const row = async (id: string) => (await systemDb().select().from(courses).where(eq(courses.id, id)))[0];
const logged = (action: string, id: string) =>
  systemDb()
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.universityId, w.uni.id), eq(auditLog.action, action), eq(auditLog.entityId, id)));

beforeAll(async () => {
  w = await setupCourse({ name: "Course Actions U", pricePaise: 250_000 });
  mkt = await makeDepartment(w.uni.id, "MKT", "Marketing");
  otherHod = await (await person("Mehul Marketing", "hod", { universityId: w.uni.id, departmentId: mkt.id })).actor();
  const both = await makeUser("Bina Both");
  await grant(both.id, "hod", { universityId: w.uni.id, departmentId: w.dept.id });
  await grant(both.id, "hod", { universityId: w.uni.id, departmentId: mkt.id });
  bothHod = await loadActor(both.id, w.uni.id);
  board = await (await person("Bo Board", "board_owner", { universityId: w.uni.id })).actor();
  faculty = await loadActor(w.facultyUserId, w.uni.id);
  other = await setupCourse({ name: "Another Institute" });
  outsider = other.admin;
});

describe("duplicateCourse", () => {
  it("lets the Head of the course's department make a draft copy in the same department, named with (copy)", async () => {
    const [program] = await systemDb().insert(programs).values({ universityId: w.uni.id, departmentId: w.dept.id, name: "BSc Data" }).returning();
    await updateCourse(w.hod, w.course.id, { description: "Numbers that mean something.", gstRateBp: 1200, certificateEnabled: false, programId: program.id });
    const copy = await duplicateCourse(w.hod, w.course.id);
    expect(copy).toMatchObject({
      title: "Data Analytics (copy)",
      status: "draft",
      departmentId: w.dept.id,
      description: "Numbers that mean something.",
      pricePaise: 250_000,
      gstRateBp: 1200,
      certificateEnabled: false,
      programId: program.id,
      createdBy: w.hod.userId,
    });
    expect(copy.id).not.toBe(w.course.id);
    // Only the course's own fields: no batch, seat or order comes along.
    expect(await systemDb().select().from(batches).where(eq(batches.courseId, copy.id))).toHaveLength(0);
    expect(await systemDb().select().from(enrolments).where(eq(enrolments.courseId, copy.id))).toHaveLength(0);
    expect(await systemDb().select().from(orders).where(eq(orders.courseId, copy.id))).toHaveLength(0);
    const [log] = await logged("course.duplicate", copy.id);
    expect(log.data).toMatchObject({ from: w.course.id, title: "Data Analytics (copy)" });
    // The source is left as it was.
    expect(await row(w.course.id)).toMatchObject({ title: "Data Analytics", status: "published" });
  });

  it("numbers a second copy, so two copies never share a name", async () => {
    const again = await duplicateCourse(w.admin, w.course.id);
    expect(again.title).toBe("Data Analytics (copy 2)");
  });

  it("refuses everyone who can't create a course in that department, and makes nothing", async () => {
    const before = (await systemDb().select().from(courses).where(eq(courses.universityId, w.uni.id))).length;
    for (const who of [otherHod, board, faculty]) await expect(duplicateCourse(who, w.course.id)).rejects.toThrow(/access/);
    await expect(duplicateCourse(outsider, w.course.id)).rejects.toThrow(/not found/);
    expect((await systemDb().select().from(courses).where(eq(courses.universityId, w.uni.id))).length).toBe(before);
    expect((await systemDb().select().from(courses).where(eq(courses.universityId, other.uni.id))).length).toBe(1);
  });
});

describe("changeCourseDepartment", () => {
  it("lets someone with the right in both departments move a course that has no batches, and logs from and to", async () => {
    const [program] = await systemDb().insert(programs).values({ universityId: w.uni.id, departmentId: w.dept.id, name: "BSc Stats" }).returning();
    const c = await bare("Statistics for managers", { programId: program.id });
    const moved = await changeCourseDepartment(bothHod, c.id, mkt.id);
    // A programme belongs to one department, so the course leaves it.
    expect(moved).toMatchObject({ id: c.id, departmentId: mkt.id, programId: null });
    const [log] = await logged("course.move", c.id);
    expect(log.data).toMatchObject({ from: w.dept.id, to: mkt.id });
    // It is the new department's course now: its Head opens it, the old Head no longer does.
    await expect(getCourse(otherHod, c.id)).resolves.toMatchObject({ department: { id: mkt.id } });
    await expect(getCourse(w.hod, c.id)).rejects.toThrow(/access/);
    // And an Institute Admin moves it back.
    await expect(changeCourseDepartment(w.admin, c.id, w.dept.id)).resolves.toMatchObject({ departmentId: w.dept.id });
  });

  it("needs the right in the old department and in the new one", async () => {
    const c = await bare("Pricing basics");
    // The Head of the old department alone can't put a course into someone else's department.
    await expect(changeCourseDepartment(w.hod, c.id, mkt.id)).rejects.toThrow(/access/);
    // The Head of the new department alone can't take one out of another's.
    await expect(changeCourseDepartment(otherHod, c.id, mkt.id)).rejects.toThrow(/access/);
    for (const who of [board, faculty]) await expect(changeCourseDepartment(who, c.id, mkt.id)).rejects.toThrow(/access/);
    await expect(changeCourseDepartment(outsider, c.id, other.dept.id)).rejects.toThrow(/not found/);
    // A department of another institute is not a department here.
    await expect(changeCourseDepartment(w.admin, c.id, other.dept.id)).rejects.toThrow(/not found/);
    expect((await row(c.id)).departmentId).toBe(w.dept.id);
    expect(await logged("course.move", c.id)).toHaveLength(0);
  });

  it("says so when the course is already in that department", async () => {
    const c = await bare("Already here");
    await expect(changeCourseDepartment(w.admin, c.id, w.dept.id)).rejects.toThrow(/already in Computer Science/);
  });

  it("refuses a course with batches: their teachers and students belong to the old department", async () => {
    const err = await changeCourseDepartment(w.admin, w.course.id, mkt.id).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.code).toBe("has_batches");
    expect(err.message).toMatch(/has a batch/);
    expect(err.message).toMatch(/Duplicate/);
    const [b] = await systemDb().select().from(batches).where(eq(batches.id, w.batch.id));
    expect([(await row(w.course.id)).departmentId, b.departmentId]).toEqual([w.dept.id, w.dept.id]);
  });

  it("refuses a course whose recordings marketplace buyers hold, without calling that a batch", async () => {
    const c = await bare("Recorded only");
    const sys = systemActorFor(w.uni.id);
    await withTenant(sys, (tx) => ensureRecordedBatch(tx, sys, c));
    const err = await changeCourseDepartment(w.admin, c.id, mkt.id).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.code).toBe("has_batches");
    expect(err.message).toBe("This course's recordings are set up for marketplace buyers under Computer Science, so the course stays there. Duplicate it and move the copy to Marketing instead.");
    expect(await courseFacts(w.admin, c.id)).toMatchObject({ batches: 0, allBatches: 1 });
  });

  it("refuses a course with orders, whose invoices and reports name the old department", async () => {
    const c = await bare("Paid before a seat");
    const buyer = await w.student("Omi Order");
    await systemDb().insert(orders).values({ universityId: w.uni.id, userId: buyer.userId, courseId: c.id, basePaise: 1000, gstPaise: 180, totalPaise: 1180, status: "paid", channel: "website" });
    const err = await changeCourseDepartment(w.admin, c.id, mkt.id).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.code).toBe("has_orders");
    expect((await row(c.id)).departmentId).toBe(w.dept.id);
  });

  it("asks every module first: a module's record kept under the old department refuses the move", async () => {
    const c = await bare("With a module record");
    const seen: { id: string; departmentId: string }[] = [];
    const fake: ZinnyModule = {
      id: "assessments",
      courseMoveBlockers: [
        { key: "tests", reason: async (_tx, course) => (seen.push(course), course.id === c.id ? "2 tests are kept under its department" : null) },
        { key: "nothing", reason: async () => null },
      ],
    };
    setTestModules([fake], { only: true });
    const err = await changeCourseDepartment(w.admin, c.id, mkt.id).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.code).toBe("in_use");
    expect(err.message).toBe("This course can't change department: 2 tests are kept under its department. Duplicate it and move the copy instead.");
    expect(seen[0]).toEqual({ id: c.id, departmentId: w.dept.id });
    expect((await row(c.id)).departmentId).toBe(w.dept.id);
    // With nothing of a module's on it, the same course moves.
    setTestModules([{ ...fake, courseMoveBlockers: [{ key: "nothing", reason: async () => null }] }], { only: true });
    await expect(changeCourseDepartment(w.admin, c.id, mkt.id)).resolves.toMatchObject({ departmentId: mkt.id });
  });
});

describe("deleteCourse", () => {
  it("is refused while the course has an enrolment", async () => {
    const riya = await w.student("Riya Enrolled");
    const seat = await holdSeat(riya, { batchId: w.batch.id });
    expect(seat.status).toBe("enrolled");
    const err = await deleteCourse(w.admin, w.course.id).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.code).toBe("has_students");
    expect(err.message).toMatch(/Archive it instead/);
    expect(await row(w.course.id)).toBeTruthy();
  });

  it("is refused while the course has an order, even with no enrolment", async () => {
    const c = await bare("Ordered, no seat yet");
    const buyer = await w.student("Ola Order");
    await systemDb().insert(orders).values({ universityId: w.uni.id, userId: buyer.userId, courseId: c.id, basePaise: 1000, gstPaise: 180, totalPaise: 1180, status: "refunded", channel: "website" });
    const err = await deleteCourse(w.admin, c.id).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.code).toBe("has_orders");
    expect(err.message).toMatch(/order/);
    expect(err.message).toMatch(/Archive it instead/);
    expect(await row(c.id)).toBeTruthy();
    expect(await systemDb().select().from(orders).where(eq(orders.courseId, c.id))).toHaveLength(1);
  });

  it("deletes a course nobody enrolled in or ordered, with its empty batches, and logs it", async () => {
    const c = await bare("Never started");
    const b = await createBatch(w.hod, { courseId: c.id, name: "Empty batch", startDate: "2031-03-03", endDate: "2031-05-30", seatLimit: 10, slots: slots(WEEKDAYS, "14:00", "15:00"), faculty: [{ userId: w.facultyUserId, role: "permanent_faculty" }] });
    await expect(deleteCourse(w.hod, c.id)).resolves.toMatchObject({ title: "Never started" });
    expect(await row(c.id)).toBeUndefined();
    expect(await systemDb().select().from(batches).where(eq(batches.id, b.id))).toHaveLength(0);
    const [log] = await logged("course.delete", c.id);
    expect(log.data).toMatchObject({ title: "Never started" });
  });

  it("refuses everyone without course.delete on the course", async () => {
    const c = await bare("Not yours to delete");
    for (const who of [otherHod, board, faculty]) await expect(deleteCourse(who, c.id)).rejects.toThrow(/access/);
    await expect(deleteCourse(outsider, c.id)).rejects.toThrow(/not found/);
    expect(await row(c.id)).toBeTruthy();
  });
});

describe("archiving a course", () => {
  let archived: Awaited<ReturnType<typeof bare>>;
  let kabir: Actor;

  it("is for people who can change the course", async () => {
    archived = await bare("Excel for analysts");
    const batch = await createBatch(w.hod, { courseId: archived.id, name: "Evening", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 10, slots: slots(WEEKDAYS, "18:00", "19:00"), faculty: [{ userId: w.facultyUserId, role: "permanent_faculty" }] });
    await updateCourse(w.hod, archived.id, { status: "published" });
    kabir = await w.student("Kabir Kept");
    expect((await holdSeat(kabir, { batchId: batch.id })).status).toBe("enrolled");
    for (const who of [otherHod, board, faculty]) await expect(updateCourse(who, archived.id, { status: "archived" })).rejects.toThrow(/access/);
    await expect(updateCourse(outsider, archived.id, { status: "archived" })).rejects.toThrow(/not found/);
    expect((await row(archived.id)).status).toBe("published");
    await expect(updateCourse(w.hod, archived.id, { status: "archived" })).resolves.toMatchObject({ status: "archived" });
  });

  it("hides the course from the Courses list and the catalogue", async () => {
    for (const who of [w.admin, w.hod, board, faculty]) expect((await listCourses(who)).map((c) => c.id)).not.toContain(archived.id);
    // The archived ones have their own list, where a course is restored from.
    expect((await listCourses(w.admin, { status: "archived" })).map((c) => c.id)).toEqual([archived.id]);
    expect((await listCourses(w.admin, { status: "all" })).map((c) => c.id)).toEqual(expect.arrayContaining([archived.id, w.course.id]));
    const viewer = await w.student("Vani Viewer");
    expect((await browseCatalog(viewer)).map((c) => c.id)).not.toContain(archived.id);
  });

  it("keeps it in reports, on its own page and in search", async () => {
    const report = await runEnrolments(w.admin, {});
    expect(report.rows).toContainEqual(expect.objectContaining({ course: "Excel for analysts", batch: "Evening", student: "Kabir Kept", status: "Active" }));
    expect((await runEnrolments(w.admin, { courseId: archived.id })).rows).toHaveLength(1);
    await expect(getCourse(w.hod, archived.id)).resolves.toMatchObject({ course: { status: "archived" } });
    expect(await courseFacts(w.hod, archived.id)).toMatchObject({ batches: 1, students: 1, enrolments: 1, orders: 0 });
    const hits = await adminSearch(w.admin, "Excel for analysts");
    expect(hits.flatMap((g) => g.hits).find((h) => h.id === archived.id)).toMatchObject({ tag: "Archived" });
  });

  it("restores as a draft, back in the list", async () => {
    await updateCourse(w.hod, archived.id, { status: "draft" });
    expect((await listCourses(w.hod)).map((c) => c.id)).toContain(archived.id);
    expect((await listCourses(w.admin, { status: "archived" })).map((c) => c.id)).not.toContain(archived.id);
  });
});
