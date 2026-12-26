/** Products → Courses (PRD pages 5 and 7). HOD creates courses inside their own department. */
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { batches, courses, departments, enrolments, orders } from "@/db/schema";
import { assertCan, reach, type Actor, type Target } from "../authz/engine";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { courseMoveBlockers } from "../registry";
import { audit, withTenant } from "../tenant";

function uni(actor: Actor) {
  return actor.universityId!;
}

/** The course and its permission target: its department and every one of its batches. */
export async function loadCourse(tx: Tx, universityId: string, courseId: string, opts: { lock?: boolean } = {}): Promise<{ course: typeof courses.$inferSelect; target: Target }> {
  const q = tx.select().from(courses).where(eq(courses.id, courseId));
  // Locked while it is deleted or moved, so a batch or an order can't arrive in between.
  const [course] = opts.lock ? await q.for("update") : await q;
  if (!course) throw new NotFoundError("Course");
  const bs = await tx.select({ id: batches.id }).from(batches).where(eq(batches.courseId, courseId));
  return { course, target: { universityId, departmentIds: [course.departmentId], batchIds: bs.map((b) => b.id) } };
}

/** Core API: the permission target of a course (its department and every batch). */
export async function courseTarget(tx: Tx, universityId: string, courseId: string): Promise<Target> {
  return (await loadCourse(tx, universityId, courseId)).target;
}

/**
 * Which courses a list holds: the ones in use (draft and published, the default), the archived
 * ones, or all of them. An archived course leaves the lists and the catalogue; it keeps its own
 * page, its batches and students, and its place in reports (admin redesign 4.6).
 */
export type CourseListOptions = { status?: "current" | "archived" | "all" };

export async function listCourses(actor: Actor, opts: CourseListOptions = {}) {
  const status = opts.status ?? "current";
  const r = reach(actor, "course.view", uni(actor));
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0) return [];
  return withTenant(actor, async (tx) => {
    let courseIds: string[] | null = null;
    if (!r.all) {
      const fromBatches = r.batchIds.size
        ? (await tx.select({ id: batches.courseId }).from(batches).where(inArray(batches.id, [...r.batchIds]))).map((b) => b.id)
        : [];
      const fromDepts = r.departmentIds.size
        ? (await tx.select({ id: courses.id }).from(courses).where(inArray(courses.departmentId, [...r.departmentIds]))).map((c) => c.id)
        : [];
      courseIds = [...new Set([...fromBatches, ...fromDepts])];
      if (courseIds.length === 0) return [];
    }
    const rows = await tx
      .select({
        id: courses.id,
        title: courses.title,
        status: courses.status,
        pricePaise: courses.pricePaise,
        departmentId: courses.departmentId,
        departmentName: departments.name,
        batchCount: sql<number>`(select count(*)::int from batches b where b.course_id = ${courses.id} and not b.recorded)`,
        studentCount: sql<number>`(select count(*)::int from enrolments e where e.course_id = ${courses.id} and e.status = 'active')`,
      })
      .from(courses)
      .innerJoin(departments, eq(departments.id, courses.departmentId))
      .where(
        and(
          courseIds ? inArray(courses.id, courseIds) : undefined,
          status === "current" ? ne(courses.status, "archived") : status === "archived" ? eq(courses.status, "archived") : undefined,
        ),
      )
      .orderBy(courses.title);
    return rows;
  });
}

export type CourseInput = {
  departmentId: string;
  title: string;
  description?: string;
  pricePaise: number;
  gstRateBp?: number;
  certificateEnabled?: boolean;
  programId?: string | null;
};

function validateCourse(input: Partial<CourseInput>) {
  if (input.title !== undefined && input.title.trim().length < 3) throw new ValidationError("Give the course a title.");
  if (input.pricePaise !== undefined && (!Number.isInteger(input.pricePaise) || input.pricePaise < 0))
    throw new ValidationError("Price must be zero or more.");
  if (input.gstRateBp !== undefined && ![0, 500, 1200, 1800, 2800].includes(input.gstRateBp))
    throw new ValidationError("GST rate must be 0, 5, 12, 18 or 28%.");
}

export async function createCourse(actor: Actor, input: CourseInput) {
  assertCan(actor, "course.create", { universityId: uni(actor), departmentIds: [input.departmentId] });
  validateCourse(input);
  return withTenant(actor, (tx) => createCourseTx(tx, actor, input));
}

/** createCourse inside a transaction the caller already holds (the quick course flow). */
export async function createCourseTx(tx: Tx, actor: Actor, input: CourseInput) {
  assertCan(actor, "course.create", { universityId: uni(actor), departmentIds: [input.departmentId] });
  validateCourse(input);
  const [dept] = await tx.select().from(departments).where(eq(departments.id, input.departmentId));
  if (!dept) throw new NotFoundError("Department");
  const [course] = await tx
    .insert(courses)
    .values({
      universityId: uni(actor),
      departmentId: input.departmentId,
      title: input.title.trim(),
      description: input.description?.trim() ?? "",
      pricePaise: input.pricePaise,
      gstRateBp: input.gstRateBp ?? 1800,
      certificateEnabled: input.certificateEnabled ?? true,
      programId: input.programId ?? null,
      createdBy: actor.userId,
    })
    .returning();
  await audit(tx, actor, "course.create", "course", course.id, { title: course.title, departmentId: dept.id });
  return course;
}

/**
 * The course behind one lecture sold on the marketplace. Archived, so the institute's own
 * students never see it in the catalogue. The caller has checked permission on `source`.
 */
export async function createLectureCourse(tx: Tx, actor: Actor, source: typeof courses.$inferSelect, title: string) {
  const [course] = await tx
    .insert(courses)
    .values({
      universityId: uni(actor),
      departmentId: source.departmentId,
      title,
      gstRateBp: source.gstRateBp,
      certificateEnabled: false,
      status: "archived",
      createdBy: actor.userId,
    })
    .returning();
  await audit(tx, actor, "course.create", "course", course.id, { title, lectureOf: source.id });
  return course;
}

export type CoursePatch = Partial<Omit<CourseInput, "departmentId">> & { status?: "draft" | "published" | "archived" };

export async function updateCourse(actor: Actor, courseId: string, patch: CoursePatch) {
  validateCourse(patch);
  return withTenant(actor, (tx) => updateCourseTx(tx, actor, courseId, patch));
}

/** updateCourse inside a transaction the caller already holds (the quick course flow publishes with it). */
export async function updateCourseTx(tx: Tx, actor: Actor, courseId: string, patch: CoursePatch) {
  validateCourse(patch);
  const { target } = await loadCourse(tx, uni(actor), courseId);
  assertCan(actor, "course.update", target);
  if (patch.status === "published") {
    const open = await tx.select({ id: batches.id }).from(batches).where(and(eq(batches.courseId, courseId), eq(batches.status, "open")));
    if (open.length === 0) throw new ValidationError("Add at least one open batch before publishing.");
  }
  const [course] = await tx
    .update(courses)
    .set({
      ...(patch.title !== undefined && { title: patch.title.trim() }),
      ...(patch.description !== undefined && { description: patch.description.trim() }),
      ...(patch.pricePaise !== undefined && { pricePaise: patch.pricePaise }),
      ...(patch.gstRateBp !== undefined && { gstRateBp: patch.gstRateBp }),
      ...(patch.certificateEnabled !== undefined && { certificateEnabled: patch.certificateEnabled }),
      ...(patch.programId !== undefined && { programId: patch.programId }),
      ...(patch.status !== undefined && { status: patch.status }),
    })
    .where(eq(courses.id, courseId))
    .returning();
  await audit(tx, actor, "course.update", "course", courseId, patch as Record<string, unknown>);
  return course;
}

/**
 * Deletes a course nobody ever enrolled in or ordered. Its batches (all empty, then), lessons,
 * tests and whatever else was set up for it go with it. A course a student has had a seat in,
 * or that an order was placed for, is archived instead, so attendance, marks and invoices keep
 * their course. Needs `course.delete` on the course.
 */
export async function deleteCourse(actor: Actor, courseId: string): Promise<{ title: string }> {
  return withTenant(actor, async (tx) => {
    const { course, target } = await loadCourse(tx, uni(actor), courseId, { lock: true });
    assertCan(actor, "course.delete", target);
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(enrolments).where(eq(enrolments.courseId, courseId));
    if (n > 0)
      throw new ConflictError(
        `${n === 1 ? "A student has" : `${n} students have`} had a seat in this course, so it can't be deleted: their attendance, marks and records point to it. Archive it instead.`,
        "has_students",
      );
    const [{ paid }] = await tx.select({ paid: sql<number>`count(*)::int` }).from(orders).where(eq(orders.courseId, courseId));
    if (paid > 0)
      throw new ConflictError(
        `${paid === 1 ? "An order has" : `${paid} orders have`} been placed for this course, so it can't be deleted: invoices and reports point to it. Archive it instead.`,
        "has_orders",
      );
    await tx.delete(courses).where(eq(courses.id, courseId));
    await audit(tx, actor, "course.delete", "course", courseId, { title: course.title, departmentId: course.departmentId });
    return { title: course.title };
  });
}

/**
 * A draft copy of a course in the same department, named "<title> (copy)" ("(copy 2)" when that
 * name is taken). It copies the course's own fields: description, price, GST rate, whether it
 * issues a certificate, and its programme. Nothing else comes along: no batches, students,
 * orders, lessons, tests, assignments, polls, fee plans or marketplace listings. Needs
 * `course.create` in the course's department, and `course.view` on the course.
 */
export async function duplicateCourse(actor: Actor, courseId: string) {
  return withTenant(actor, async (tx) => {
    const { course, target } = await loadCourse(tx, uni(actor), courseId);
    assertCan(actor, "course.create", { universityId: uni(actor), departmentIds: [course.departmentId] });
    assertCan(actor, "course.view", target);
    const base = `${course.title} (copy`;
    const taken = new Set((await tx.select({ title: courses.title }).from(courses).where(sql`left(${courses.title}, ${base.length}) = ${base}`)).map((c) => c.title));
    let title = `${base})`;
    for (let i = 2; taken.has(title); i++) title = `${base} ${i})`;
    const [copy] = await tx
      .insert(courses)
      .values({
        universityId: uni(actor),
        departmentId: course.departmentId,
        programId: course.programId,
        title,
        description: course.description,
        pricePaise: course.pricePaise,
        gstRateBp: course.gstRateBp,
        certificateEnabled: course.certificateEnabled,
        status: "draft",
        createdBy: actor.userId,
      })
      .returning();
    await audit(tx, actor, "course.duplicate", "course", copy.id, { from: course.id, title, departmentId: course.departmentId });
    return copy;
  });
}

/**
 * Moves a course to another department. Needs the right to change courses in the department it
 * leaves (`course.update`) and to make them in the one it joins (`course.create`), so neither
 * Head can hand over or take a course alone.
 *
 * Only a course that hasn't been run yet can move:
 * - with a batch it stays: a batch's teachers must teach in its department, and its students
 *   and their records are kept under that department;
 * - with an order it stays: invoices and reports name the department it was sold from;
 * - with a module's record that copies the department (a test, an assignment, a poll, a
 *   challenge) it stays: every module is asked through `courseMoveBlockers`, so nothing is left
 *   where the old Head could still change it and the new one could not see it.
 * The way round is always the same: duplicate the course and move the copy. A programme belongs
 * to one department, so a moved course leaves its programme.
 */
export async function changeCourseDepartment(actor: Actor, courseId: string, departmentId: string) {
  return withTenant(actor, async (tx) => {
    const { course } = await loadCourse(tx, uni(actor), courseId, { lock: true });
    assertCan(actor, "course.update", { universityId: uni(actor), departmentIds: [course.departmentId] });
    assertCan(actor, "course.create", { universityId: uni(actor), departmentIds: [departmentId] });
    const [to] = await tx.select().from(departments).where(eq(departments.id, departmentId));
    if (!to) throw new NotFoundError("Department");
    const [from] = await tx.select().from(departments).where(eq(departments.id, course.departmentId));
    if (to.id === course.departmentId) throw new ValidationError(`This course is already in ${to.name}. Pick another department.`);

    // The recorded batch marketplace buyers hold is counted apart: nobody calls it a batch.
    const [{ n, recorded }] = await tx
      .select({ n: sql<number>`count(*) filter (where not ${batches.recorded})::int`, recorded: sql<number>`count(*) filter (where ${batches.recorded})::int` })
      .from(batches)
      .where(eq(batches.courseId, courseId));
    if (n > 0)
      throw new ConflictError(
        `${n === 1 ? "This course has a batch" : `This course has ${n} batches`}. Their teachers teach in ${from.name}, and their students and records are kept under it, so the course stays there. Duplicate it and move the copy to ${to.name} instead.`,
        "has_batches",
      );
    if (recorded > 0)
      throw new ConflictError(
        `This course's recordings are set up for marketplace buyers under ${from.name}, so the course stays there. Duplicate it and move the copy to ${to.name} instead.`,
        "has_batches",
      );
    const [{ paid }] = await tx.select({ paid: sql<number>`count(*)::int` }).from(orders).where(eq(orders.courseId, courseId));
    if (paid > 0)
      throw new ConflictError(
        `${paid === 1 ? "An order has" : `${paid} orders have`} been placed for this course, and invoices and reports name ${from.name}. Duplicate it and move the copy to ${to.name} instead.`,
        "has_orders",
      );
    // Modules' records that copy the course's department would be left under the old one: each
    // module says why the course can't move, and core never reads their tables.
    const reasons: string[] = [];
    for (const b of courseMoveBlockers()) {
      const why = await b.reason(tx, { id: courseId, departmentId: course.departmentId });
      if (why) reasons.push(why);
    }
    if (reasons.length > 0) throw new ConflictError(`This course can't change department: ${listAnd(reasons)}. Duplicate it and move the copy instead.`, "in_use");

    const [moved] = await tx.update(courses).set({ departmentId: to.id, programId: null }).where(eq(courses.id, courseId)).returning();
    await audit(tx, actor, "course.move", "course", courseId, { title: course.title, from: course.departmentId, to: to.id, ...(course.programId && { leftProgramId: course.programId }) });
    return moved;
  });
}

function listAnd(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * The figures on a course's header and Overview, and what its More menu may offer: its batches
 * (the recorded one marketplace buyers hold is not counted), students with a seat now, and
 * whether anyone ever enrolled or ordered (then it can be archived, not deleted).
 */
export async function courseFacts(actor: Actor, courseId: string) {
  return withTenant(actor, async (tx) => {
    const { target } = await loadCourse(tx, uni(actor), courseId);
    assertCan(actor, "course.view", target);
    // By value, not by column: in a select from one table the column would be written bare, and "id" inside a subquery is the batch's own.
    const id = sql`${courseId}::uuid`;
    const [facts] = await tx
      .select({
        batches: sql<number>`(select count(*)::int from batches b where b.course_id = ${id} and not b.recorded)`,
        openBatches: sql<number>`(select count(*)::int from batches b where b.course_id = ${id} and not b.recorded and b.status = 'open')`,
        allBatches: sql<number>`(select count(*)::int from batches b where b.course_id = ${id})`,
        students: sql<number>`(select count(*)::int from enrolments e where e.course_id = ${id} and e.status = 'active')`,
        enrolments: sql<number>`(select count(*)::int from enrolments e where e.course_id = ${id})`,
        orders: sql<number>`(select count(*)::int from orders o where o.course_id = ${id})`,
      })
      .from(courses)
      .where(eq(courses.id, courseId));
    return facts;
  });
}

export async function getCourse(actor: Actor, courseId: string) {
  return withTenant(actor, async (tx) => {
    const { course, target } = await loadCourse(tx, uni(actor), courseId);
    assertCan(actor, "course.view", target);
    const [dept] = await tx.select().from(departments).where(eq(departments.id, course.departmentId));
    return { course, department: dept, target };
  });
}
