/**
 * Users section (PRD pages 2, 3 and 7): people lists by group, adding people,
 * giving and removing roles, CSV import, graduation to alumni, parent links.
 */
import Papa from "papaparse";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { batches, courses, customRoles, departments, enrolments, parentLinks, roleAssignments, users, type RoleName, type StudentSource, studentDepartments } from "@/db/schema";
import { CUSTOM_ROLES } from "../authz/abilities";
import { assertCan, can, reach, type Actor } from "../authz/engine";
import { ALLOWED_SCOPES, ROLE_LABELS, USER_GROUPS } from "../authz/roles";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { emit } from "../events";
import { audit, withTenant } from "../tenant";
import { addStudentDepartmentsTx } from "./students";
import { ensureStudentRecordTx, setStudentStatusTx } from "./student-records";
import { liveCustomRole } from "./roles";

/** Roles a CSV can name. Custom roles need picking by hand, because each institute's differ. */
const UNIVERSITY_ROLES = (Object.keys(ALLOWED_SCOPES) as RoleName[]).filter((r) => !CUSTOM_ROLES.has(r));
const FACULTY_ROLES: RoleName[] = ["permanent_faculty", "visiting_faculty"];
const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function uni(actor: Actor) {
  return actor.universityId!;
}

export type PersonRole = {
  assignmentId: string;
  role: RoleName;
  label: string;
  scope: string;
  endsAt: Date | null;
};
export type Person = { id: string; name: string; email: string; phone: string | null; roles: PersonRole[] };

/* ─────────────────────────── Lists ─────────────────────────── */

export async function listPeople(actor: Actor, group: keyof typeof USER_GROUPS): Promise<Person[]> {
  const r = reach(actor, "user.view", uni(actor));
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0) return [];
  const groupRoles = USER_GROUPS[group] as readonly RoleName[];

  return withTenant(actor, async (tx) => {
    const rows = await tx
      .select({
        assignmentId: roleAssignments.id,
        userId: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        role: roleAssignments.role,
        customName: customRoles.name,
        scopeType: roleAssignments.scopeType,
        startsAt: roleAssignments.startsAt,
        endsAt: roleAssignments.endsAt,
        departmentId: roleAssignments.departmentId,
        batchId: roleAssignments.batchId,
        deptName: departments.name,
        batchName: batches.name,
        batchDeptId: batches.departmentId,
        batchCourse: courses.title,
      })
      .from(roleAssignments)
      .innerJoin(users, eq(users.id, roleAssignments.userId))
      .leftJoin(departments, eq(departments.id, roleAssignments.departmentId))
      .leftJoin(batches, eq(batches.id, roleAssignments.batchId))
      .leftJoin(courses, eq(courses.id, batches.courseId))
      .leftJoin(customRoles, eq(customRoles.id, roleAssignments.customRoleId))
      .where(and(isNull(roleAssignments.revokedAt), inArray(roleAssignments.role, [...groupRoles])))
      .orderBy(users.name);

    // Expired visiting faculty stay in the list (shown as ended) until their role is removed.
    let visible = rows;

    if (!r.all) {
      // Scoped viewers: HOD sees their department, faculty see their students.
      const allowedUsers = new Set<string>();
      if (group === "teaching" && r.departmentIds.size > 0) {
        for (const x of rows) {
          const dept = x.departmentId ?? x.batchDeptId;
          if (dept && r.departmentIds.has(dept)) allowedUsers.add(x.userId);
        }
      }
      if (group === "students") {
        const scoped = await tx
          .selectDistinct({ userId: enrolments.userId })
          .from(enrolments)
          .innerJoin(batches, eq(batches.id, enrolments.batchId))
          .where(
            and(
              inArray(enrolments.status, ["held", "active", "completed"]),
              sql`(${r.departmentIds.size > 0 ? inArray(batches.departmentId, [...r.departmentIds]) : sql`false`}
                or ${r.batchIds.size > 0 ? inArray(batches.id, [...r.batchIds]) : sql`false`})`,
            ),
          );
        scoped.forEach((s) => allowedUsers.add(s.userId));
        // Students placed in the viewer's departments, even before they enrol in anything.
        if (r.departmentIds.size > 0) {
          const placed = await tx
            .select({ userId: studentDepartments.userId })
            .from(studentDepartments)
            .where(inArray(studentDepartments.departmentId, [...r.departmentIds]));
          placed.forEach((s) => allowedUsers.add(s.userId));
        }
      }
      visible = visible.filter((x) => allowedUsers.has(x.userId));
    }

    const people = new Map<string, Person>();
    for (const x of visible) {
      const p = people.get(x.userId) ?? { id: x.userId, name: x.name, email: x.email, phone: x.phone, roles: [] };
      const scope =
        x.scopeType === "department"
          ? (x.deptName ?? "Department")
          : x.scopeType === "batch"
            ? `${x.batchCourse ?? "Course"} · ${x.batchName ?? "Batch"}`
            : "Whole institute";
      p.roles.push({ assignmentId: x.assignmentId, role: x.role, label: x.customName ?? ROLE_LABELS[x.role], scope, endsAt: x.endsAt });
      people.set(x.userId, p);
    }
    return [...people.values()];
  });
}

/* ─────────────────────────── Roles ─────────────────────────── */

export type RoleInput = {
  userId: string;
  role: RoleName;
  customRoleId?: string | null;
  departmentId?: string | null;
  batchId?: string | null;
  endsAt?: Date | null;
};

/**
 * Gives someone a role in a scope. Institute Admin can give any university role.
 * A HOD can only give faculty roles inside their own department.
 */
async function assignRoleTx(tx: Tx, actor: Actor, input: RoleInput) {
  return (await assignRoleTxFlagged(tx, actor, input)).assignment;
}

/**
 * A person given the student or alumni role also gets the institute's record of them, with a
 * student ID. `source` says how they came in (staff by default, "import" from a CSV).
 */
async function assignRoleTxFlagged(tx: Tx, actor: Actor, given: RoleInput, opts: { source?: StudentSource } = {}) {
  const res = await assignRoleOnlyTx(tx, actor, given);
  if (res.assignment.role === "student" || res.assignment.role === "alumni") {
    await ensureStudentRecordTx(tx, actor, given.userId, { source: opts.source ?? "staff", status: res.assignment.role === "alumni" ? "alumni" : "active" });
  }
  return res;
}

async function assignRoleOnlyTx(tx: Tx, actor: Actor, given: RoleInput) {
  // Support mode is Institute Admin for two hours. Giving yourself a role from inside it would
  // keep that access after the session ends, so a Zinny team member can't (PRD page 9).
  if (actor.supportSessionId && given.userId === actor.userId) {
    throw new ForbiddenError("In support mode you can't give yourself a role here. Your access ends with the support session.");
  }
  // A custom role is named by id. Its kind comes from the role, never from the form.
  if (!given.customRoleId && CUSTOM_ROLES.has(given.role)) throw new ValidationError("Pick which custom role to give.");
  const custom = given.customRoleId ? await liveCustomRole(tx, uni(actor), given.customRoleId) : null;
  const input = custom ? { ...given, role: custom.kind } : given;
  const allowed = ALLOWED_SCOPES[input.role];
  if (!allowed) throw new ValidationError("That role can't be given inside an institute.");

  let departmentId: string | null = null;
  let scopeType: "university" | "department" | "batch";
  if (input.batchId) {
    scopeType = "batch";
    const [b] = await tx.select().from(batches).where(eq(batches.id, input.batchId));
    if (!b) throw new NotFoundError("Batch");
    departmentId = b.departmentId;
  } else if (input.departmentId) {
    scopeType = "department";
    departmentId = input.departmentId;
  } else {
    scopeType = "university";
  }
  if (!allowed.includes(scopeType)) {
    throw new ValidationError(`${ROLE_LABELS[input.role]} is given at ${allowed.join(" or ")} level.`);
  }
  if (input.role === "visiting_faculty" && !input.endsAt) {
    throw new ValidationError("Visiting faculty need an access end date.");
  }

  const target = { universityId: uni(actor), departmentIds: departmentId ? [departmentId] : [] };
  const isAdmin = can(actor, "user.manage_roles", { universityId: uni(actor) });
  if (!isAdmin) {
    // HOD path: faculty roles in their own department only.
    if (!FACULTY_ROLES.includes(input.role) || !departmentId || !can(actor, "user.manage_roles", target)) {
      throw new ForbiddenError("You can only add faculty to your own department.");
    }
  }

  const [dup] = await tx
    .select()
    .from(roleAssignments)
    .where(
      and(
        eq(roleAssignments.userId, input.userId),
        eq(roleAssignments.role, input.role),
        custom ? eq(roleAssignments.customRoleId, custom.id) : isNull(roleAssignments.customRoleId),
        isNull(roleAssignments.revokedAt),
        input.batchId ? eq(roleAssignments.batchId, input.batchId) : isNull(roleAssignments.batchId),
        scopeType === "department" ? eq(roleAssignments.departmentId, departmentId!) : isNull(roleAssignments.departmentId),
      ),
    );
  if (dup) return { assignment: dup, created: false };

  const [a] = await tx
    .insert(roleAssignments)
    .values({
      userId: input.userId,
      role: input.role,
      customRoleId: custom?.id ?? null,
      scopeType,
      universityId: uni(actor),
      departmentId: scopeType === "department" ? departmentId : null,
      batchId: scopeType === "batch" ? input.batchId! : null,
      endsAt: input.endsAt ?? null,
      createdBy: actor.userId,
    })
    .returning();
  await audit(tx, actor, "role.assign", "role_assignment", a.id, {
    userId: input.userId,
    role: input.role,
    customRoleId: custom?.id ?? null,
    scopeType,
    departmentId,
    batchId: input.batchId ?? null,
  });
  return { assignment: a, created: true };
}

/**
 * Emits user.invited when someone was just given a role and can't sign in yet
 * (no password). Identity turns it into an invitation email.
 */
export async function inviteIfNoPassword(tx: Tx, actor: Actor, userId: string, role: RoleName) {
  const [u] = await tx
    .select({ id: users.id, email: users.email, name: users.name, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId));
  if (u && !u.passwordHash) await emit(tx, actor, "user.invited", { userId: u.id, email: u.email, name: u.name, role });
}

export async function assignRole(actor: Actor, input: RoleInput) {
  return withTenant(actor, (tx) => assignRoleTx(tx, actor, input));
}

export async function revokeRole(actor: Actor, assignmentId: string) {
  return withTenant(actor, async (tx) => {
    const [a] = await tx.select().from(roleAssignments).where(eq(roleAssignments.id, assignmentId));
    if (!a) throw new NotFoundError("Role");
    let departmentId = a.departmentId;
    if (a.batchId) {
      const [b] = await tx.select().from(batches).where(eq(batches.id, a.batchId));
      departmentId = b?.departmentId ?? null;
    }
    const isAdmin = can(actor, "user.manage_roles", { universityId: uni(actor) });
    const hodOk =
      FACULTY_ROLES.includes(a.role) &&
      !!departmentId &&
      can(actor, "user.manage_roles", { universityId: uni(actor), departmentIds: [departmentId] });
    if (!isAdmin && !hodOk) throw new ForbiddenError();
    if (a.userId === actor.userId && a.role === "institute_admin") {
      throw new ValidationError("You can't remove your own admin role.");
    }
    await tx.update(roleAssignments).set({ revokedAt: new Date() }).where(eq(roleAssignments.id, assignmentId));
    await audit(tx, actor, "role.revoke", "role_assignment", assignmentId, { userId: a.userId, role: a.role });
  });
}

/* ─────────────────────────── Adding people ─────────────────────────── */

export async function upsertPerson(tx: Tx, email: string, name: string, phone?: string | null): Promise<string> {
  const res = await tx.execute<{ id: string }>(sql`select zinny_upsert_user(${email}, ${name}, ${phone ?? ""}) as id`);
  return res[0].id;
}

export type NewPerson = {
  name: string;
  email: string;
  phone?: string;
  role: RoleName;
  customRoleId?: string | null;
  departmentId?: string | null;
  endsAt?: Date | null;
};

export async function addPerson(actor: Actor, input: NewPerson) {
  checkNewPerson(input);
  return withTenant(actor, (tx) => addPersonTx(tx, actor, input));
}

function checkNewPerson(input: Pick<NewPerson, "name" | "email">) {
  if (!emailRe.test(input.email.trim())) throw new ValidationError("Enter a valid email.");
  if (input.name.trim().length < 2) throw new ValidationError("Enter the person's name.");
}

/**
 * addPerson inside a transaction the caller already holds (the quick course flow adds a
 * teacher with it). The role check is the same: admins give any role, a HOD only faculty
 * roles in their own department.
 */
export async function addPersonTx(tx: Tx, actor: Actor, input: NewPerson) {
  checkNewPerson(input);
  const userId = await upsertPerson(tx, input.email.trim(), input.name.trim(), input.phone);
  const { created, assignment } = await assignRoleTxFlagged(tx, actor, {
    userId,
    role: input.role,
    customRoleId: input.customRoleId ?? null,
    departmentId: input.departmentId ?? null,
    endsAt: input.endsAt ?? null,
  });
  await audit(tx, actor, "user.add", "user", userId, { email: input.email.trim().toLowerCase(), role: assignment.role });
  if (created) await inviteIfNoPassword(tx, actor, userId, assignment.role);
  return userId;
}

/**
 * Makes the actor themselves teaching staff of a department, so they can teach a batch there
 * (an institute owner who teaches). Nothing changes if they already teach there.
 */
export async function teachMyselfTx(tx: Tx, actor: Actor, departmentId: string) {
  const now = new Date();
  const [already] = (
    await tx
      .select()
      .from(roleAssignments)
      .where(
        and(
          eq(roleAssignments.userId, actor.userId),
          eq(roleAssignments.departmentId, departmentId),
          inArray(roleAssignments.role, ["hod", "permanent_faculty", "visiting_faculty"]),
          isNull(roleAssignments.revokedAt),
        ),
      )
  ).filter((a) => !a.endsAt || a.endsAt > now);
  if (already) return already;
  return assignRoleTx(tx, actor, { userId: actor.userId, role: "permanent_faculty", departmentId });
}

/** Can this person put themselves (or a new teacher) on the teaching staff of this department? */
export function canAddTeachers(actor: Actor, departmentId: string | null) {
  const universityId = uni(actor);
  if (can(actor, "user.manage_roles", { universityId })) return true;
  return !!departmentId && can(actor, "user.manage_roles", { universityId, departmentIds: [departmentId] });
}

/* ─────────────────────────── CSV import ─────────────────────────── */

export type ImportRow = {
  line: number;
  name: string;
  email: string;
  role: string;
  department: string;
  ok: boolean;
  error?: string;
};

/**
 * Bulk import of students and staff (PRD page 7).
 * Columns: name, email, phone, role, department, access_ends
 * Everything is checked first. Nothing is saved unless every row is valid.
 */
export async function importPeople(actor: Actor, csv: string, opts: { commit: boolean; batchId?: string | null }) {
  assertCan(actor, "user.import", { universityId: uni(actor) });
  const parsed = Papa.parse<Record<string, string>>(csv.trim(), {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim().toLowerCase().replace(/\s+/g, "_"),
  });
  if (!parsed.meta.fields?.includes("email") || !parsed.meta.fields?.includes("name") || !parsed.meta.fields?.includes("role")) {
    throw new ValidationError("The file needs at least these columns: name, email, role.");
  }

  return withTenant(actor, async (tx) => {
    const depts = await tx.select().from(departments);
    const byCode = new Map(depts.map((d) => [d.code.toUpperCase(), d]));
    const seen = new Set<string>();
    const rows: (ImportRow & { input?: NewPerson & { studentDepartmentId?: string | null } })[] = parsed.data.map((raw, i) => {
      const line = i + 2; // header is line 1
      const name = (raw.name ?? "").trim();
      const email = (raw.email ?? "").trim().toLowerCase();
      const role = (raw.role ?? "").trim().toLowerCase().replace(/[\s/&]+/g, "_") as RoleName;
      const department = (raw.department ?? "").trim().toUpperCase();
      const base = { line, name, email, role, department };
      const fail = (error: string) => ({ ...base, ok: false, error });

      if (name.length < 2) return fail("Name is missing.");
      if (!emailRe.test(email)) return fail("Email is not valid.");
      if (seen.has(email)) return fail("This email appears twice in the file.");
      seen.add(email);
      const scopes = ALLOWED_SCOPES[role];
      if (!scopes) return fail(`Unknown role "${raw.role}". Use student, permanent_faculty, visiting_faculty, hod, accounts_fees, board_owner or institute_admin.`);
      const needsDept = !scopes.includes("university");
      const dept = department ? byCode.get(department) : undefined;
      if (needsDept && !dept) return fail(department ? `No department with code ${department}.` : "This role needs a department code.");
      // Students may name their department too: they then see its courses.
      if (role === "student" && department && !dept) return fail(`No department with code ${department}.`);
      let endsAt: Date | null = null;
      if (raw.access_ends?.trim()) {
        endsAt = new Date(`${raw.access_ends.trim()}T23:59:59+05:30`);
        if (Number.isNaN(endsAt.getTime())) return fail("access_ends must look like 2027-03-31.");
      }
      if (role === "visiting_faculty" && !endsAt) return fail("Visiting faculty need an access_ends date.");
      return {
        ...base,
        ok: true,
        input: { name, email, phone: raw.phone?.trim(), role, departmentId: needsDept ? dept!.id : null, studentDepartmentId: role === "student" ? (dept?.id ?? null) : null, endsAt },
      };
    });

    const errors = rows.filter((r) => !r.ok).length;
    let saved = 0;
    /** `leftOut`: students not put in the batch because it clashes with one they are already in, with that batch named. */
    let placed: { added: number; already: number; elsewhere: number; clashes: number; leftOut: { name: string; clashesWith: string }[]; batchName: string } | null = null;
    if (opts.batchId && errors === 0 && !rows.some((r) => r.input?.role === "student")) {
      throw new ValidationError("The file has no students to put in the batch. Add student rows, or pick no batch.");
    }
    if (opts.commit && errors === 0) {
      const studentIds: string[] = [];
      for (const r of rows) {
        const userId = await upsertPerson(tx, r.input!.email, r.input!.name, r.input!.phone);
        const { created } = await assignRoleTxFlagged(
          tx,
          actor,
          { userId, role: r.input!.role, departmentId: r.input!.departmentId, endsAt: r.input!.endsAt },
          { source: "import" },
        );
        if (created) await inviteIfNoPassword(tx, actor, userId, r.input!.role);
        if (r.input!.studentDepartmentId) await addStudentDepartmentsTx(tx, actor, userId, [r.input!.studentDepartmentId]);
        if (r.input!.role === "student") studentIds.push(userId);
        saved++;
      }
      // Every student in the file into one batch, in the same transaction: a full batch saves nothing.
      // Students already in a batch at the same time are still imported as people, but left
      // out of the batch and listed, because nobody can be in two classes at once.
      if (opts.batchId) {
        const { placeStudentsTx } = await import("./daily");
        const p = await placeStudentsTx(tx, actor, opts.batchId, studentIds);
        placed = {
          added: p.added.length,
          already: p.already.length,
          elsewhere: p.elsewhere.length,
          clashes: p.clashes.length,
          leftOut: p.clashes.map((c) => ({ name: c.name, clashesWith: c.clashesWith })),
          batchName: `${p.courseTitle}, ${p.batchName}`,
        };
      }
      await audit(tx, actor, "user.import", "user", null, { rows: saved });
    }
    return {
      rows: rows.map((r) => ({ line: r.line, name: r.name, email: r.email, role: r.role, department: r.department, ok: r.ok, error: r.error })),
      total: rows.length,
      errors,
      saved,
      placed,
    };
  });
}

/* ─────────────────────────── Graduation and parents ─────────────────────────── */

/** Student → alumni: keeps certificates, loses courses that belong to a program (PRD page 7). */
export async function graduate(actor: Actor, userId: string) {
  assertCan(actor, "user.graduate", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const [student] = await tx
      .select()
      .from(roleAssignments)
      .where(and(eq(roleAssignments.userId, userId), eq(roleAssignments.role, "student"), isNull(roleAssignments.revokedAt)));
    if (!student) throw new ConflictError("This person is not a current student.");
    await tx.update(roleAssignments).set({ revokedAt: new Date() }).where(eq(roleAssignments.id, student.id));
    await tx.insert(roleAssignments).values({
      userId,
      role: "alumni",
      scopeType: "university",
      universityId: uni(actor),
      createdBy: actor.userId,
    });
    const programCourses = tx
      .select({ id: courses.id })
      .from(courses)
      .where(sql`${courses.programId} is not null`);
    const toEnd = await tx
      .select({ id: enrolments.id, status: enrolments.status, courseId: enrolments.courseId })
      .from(enrolments)
      .where(
        and(
          eq(enrolments.userId, userId),
          inArray(enrolments.status, ["held", "active"]),
          inArray(enrolments.courseId, programCourses),
        ),
      )
      .for("update");
    const ended = toEnd.length
      ? await tx
          .update(enrolments)
          .set({ status: "ended" })
          .where(inArray(enrolments.id, toEnd.map((e) => e.id)))
          .returning({ id: enrolments.id })
      : [];
    await setStudentStatusTx(tx, actor, userId, "alumni");
    await audit(tx, actor, "user.graduate", "user", userId, { endedEnrolments: ended.length });
    // A seat that was only held (never paid) isn't an enrolment that ended.
    for (const e of toEnd.filter((x) => x.status === "active")) {
      await emit(tx, actor, "enrolment.ended", { enrolmentId: e.id, userId, courseId: e.courseId, reason: "graduated" });
    }
    return { endedEnrolments: ended.length };
  });
}

/** Links a parent to a student for a read-only view. Creates the parent's account if needed. */
export async function linkParent(actor: Actor, input: { studentUserId: string; parentEmail: string; parentName: string; phone?: string }) {
  assertCan(actor, "user.link_parent", { universityId: uni(actor) });
  if (!emailRe.test(input.parentEmail)) throw new ValidationError("Enter a valid email.");
  return withTenant(actor, async (tx) => {
    const [student] = await tx
      .select()
      .from(roleAssignments)
      .where(and(eq(roleAssignments.userId, input.studentUserId), inArray(roleAssignments.role, ["student", "alumni"]), isNull(roleAssignments.revokedAt)));
    if (!student) throw new NotFoundError("Student");
    const parentId = await upsertPerson(tx, input.parentEmail, input.parentName, input.phone);
    const { created } = await assignRoleTxFlagged(tx, actor, { userId: parentId, role: "parent" });
    if (created) await inviteIfNoPassword(tx, actor, parentId, "parent");
    await tx
      .insert(parentLinks)
      .values({ universityId: uni(actor), parentUserId: parentId, studentUserId: input.studentUserId })
      .onConflictDoNothing();
    await audit(tx, actor, "user.link_parent", "user", input.studentUserId, { parentId });
    return parentId;
  });
}

/** Faculty who can be put on a batch in a department: anyone with a faculty or HOD role there. */
export async function teachersForDepartment(actor: Actor, departmentId: string) {
  assertCan(actor, "batch.assign_faculty", { universityId: uni(actor), departmentIds: [departmentId] });
  return withTenant(actor, async (tx) => {
    const rows = await tx
      .selectDistinct({ id: users.id, name: users.name, email: users.email, role: roleAssignments.role, endsAt: roleAssignments.endsAt })
      .from(roleAssignments)
      .innerJoin(users, eq(users.id, roleAssignments.userId))
      .where(
        and(
          isNull(roleAssignments.revokedAt),
          eq(roleAssignments.scopeType, "department"),
          inArray(roleAssignments.role, ["hod", "permanent_faculty", "visiting_faculty"]),
          eq(roleAssignments.departmentId, departmentId),
        ),
      )
      .orderBy(users.name);
    const now = new Date();
    return rows.filter((r) => !r.endsAt || r.endsAt > now);
  });
}

export { UNIVERSITY_ROLES };
