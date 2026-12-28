/**
 * Users section (PRD pages 2, 3 and 7): people lists by group, adding people,
 * giving and removing roles, CSV import, graduation to alumni, parent links.
 */
import Papa from "papaparse";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { auditLog, batches, courses, customRoles, departments, enrolments, orders, parentLinks, roleAssignments, students, universities, users, type RoleName, type StudentSource, studentDepartments } from "@/db/schema";
import { CUSTOM_ROLES } from "../authz/abilities";
import { assertCan, can, reach, type Actor } from "../authz/engine";
import { ALLOWED_SCOPES, ROLE_LABELS, USER_GROUPS } from "../authz/roles";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { emit } from "../events";
import { endOfDayIn, noonIn, todayIn } from "../lib/dates";
import { audit, withTenant } from "../tenant";
import { addStudentDepartmentsTx } from "./students";
import { allowWebsiteSignInTx, ensureStudentRecordTx, setStudentStatusTx, updateStudentTx } from "./student-records";
import { liveCustomRole } from "./roles";
import { teacherLeavesBatchTx } from "./batches";

/** Roles a CSV can name. Custom roles need picking by hand, because each institute's differ. */
const UNIVERSITY_ROLES = (Object.keys(ALLOWED_SCOPES) as RoleName[]).filter((r) => !CUSTOM_ROLES.has(r));
const FACULTY_ROLES: RoleName[] = ["permanent_faculty", "visiting_faculty"];
const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function uni(actor: Actor) {
  return actor.universityId!;
}

/** The institute's time zone: the days people pick and read here are days in it. */
async function timezoneTx(tx: Tx, universityId: string): Promise<string> {
  const [u] = await tx.select({ timezone: universities.timezone }).from(universities).where(eq(universities.id, universityId));
  return u?.timezone ?? "Asia/Kolkata";
}

export type PersonRole = {
  assignmentId: string;
  role: RoleName;
  label: string;
  scope: string;
  endsAt: Date | null;
  scopeType: "university" | "department" | "batch";
  /** The role's department, or for a batch-scoped role the batch's department. */
  departmentId: string | null;
  batchId: string | null;
  customRoleId: string | null;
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
        customRoleId: roleAssignments.customRoleId,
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
      p.roles.push({
        assignmentId: x.assignmentId,
        role: x.role,
        label: x.customName ?? ROLE_LABELS[x.role],
        scope,
        endsAt: x.endsAt,
        scopeType: x.scopeType as PersonRole["scopeType"],
        departmentId: x.departmentId ?? x.batchDeptId ?? null,
        batchId: x.batchId,
        customRoleId: x.customRoleId,
      });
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
 * A HOD can only give faculty roles inside their own department. The import and the parent
 * link give students and parents by their own rights (OwnRightRole, below).
 */
async function assignRoleTx(tx: Tx, actor: Actor, input: RoleInput) {
  return (await assignRoleTxFlagged(tx, actor, input)).assignment;
}

/**
 * The learner roles a right of its own may give, without `user.manage_roles`: bulk import
 * (`user.import`) gives students and parents, and the parent link (`user.link_parent`) gives
 * parents. Only those two callers pass it, after checking their right. It never reaches a
 * staff role, a custom role, or a role in a department or a batch.
 */
type OwnRightRole = "student" | "parent";
const IMPORT_GIVES: readonly OwnRightRole[] = ["student", "parent"];
const PARENT_LINK_GIVES: readonly OwnRightRole[] = ["parent"];

/**
 * A person given the student or alumni role also gets the institute's record of them, with a
 * student ID. `source` says how they came in (staff by default, "import" from a CSV).
 * `ownRight`: see OwnRightRole.
 */
async function assignRoleTxFlagged(tx: Tx, actor: Actor, given: RoleInput, opts: { source?: StudentSource; ownRight?: readonly OwnRightRole[] } = {}) {
  const res = await assignRoleOnlyTx(tx, actor, given, opts.ownRight);
  if (res.assignment.role === "student" || res.assignment.role === "alumni") {
    await ensureStudentRecordTx(tx, actor, given.userId, { source: opts.source ?? "staff", status: res.assignment.role === "alumni" ? "alumni" : "active" });
  }
  return res;
}

async function assignRoleOnlyTx(tx: Tx, actor: Actor, given: RoleInput, ownRight: readonly OwnRightRole[] = []) {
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
  // The import and the parent link have rights of their own, which their caller has checked.
  // They give exactly the plain student or parent role for the whole institute, nothing else.
  const byOwnRight = !custom && scopeType === "university" && (ownRight as readonly RoleName[]).includes(input.role);
  if (!isAdmin && !byOwnRight) {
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

/** The roles that make someone a student of an institute; holding none of them, a person with a student record has left. */
const LEARNER_RECORD_ROLES = ["student", "alumni", "individual_learner"] as const;

export async function revokeRole(actor: Actor, assignmentId: string) {
  return withTenant(actor, async (tx) => {
    const before = await lockAdminsTx(tx, uni(actor));
    await revokeRoleTx(tx, actor, assignmentId);
    await assertAdminLeftTx(tx, uni(actor), before);
  });
}

/* ── The last Institute Admin ──
 * An institute always keeps an Institute Admin whose access stays open: nobody (an admin, a HOD,
 * Zinny in support mode) can take back, change or put an end on the last one. Every change that
 * could touch an admin role first locks the institute's live admin rows `for update`, so two
 * admins removing each other at once are taken one after the other, and the second is refused. */

/** How long admin access lasts here: Infinity with an open-ended admin, else the latest end, -Infinity for none. */
function adminHorizon(rows: { endsAt: Date | null }[]): number {
  const now = Date.now();
  let h = -Infinity;
  for (const r of rows) {
    if (!r.endsAt) return Infinity;
    if (r.endsAt.getTime() > now) h = Math.max(h, r.endsAt.getTime());
  }
  return h;
}

const liveAdmins = (universityId: string) =>
  and(eq(roleAssignments.universityId, universityId), eq(roleAssignments.role, "institute_admin"), isNull(roleAssignments.revokedAt), isNull(roleAssignments.customRoleId));

/** Locks the institute's live Institute Admin roles until the transaction ends, and says how long admin access lasts now. */
async function lockAdminsTx(tx: Tx, universityId: string): Promise<number> {
  const rows = await tx.select({ endsAt: roleAssignments.endsAt }).from(roleAssignments).where(liveAdmins(universityId)).for("update");
  return adminHorizon(rows);
}

/**
 * Refuses (`ConflictError`, code "last_admin") a change that leaves no open-ended Institute Admin,
 * unless admin access already had an end and the change doesn't bring it closer.
 */
async function assertAdminLeftTx(tx: Tx, universityId: string, before: number) {
  const rows = await tx.select({ endsAt: roleAssignments.endsAt }).from(roleAssignments).where(liveAdmins(universityId));
  const after = adminHorizon(rows);
  if (after !== Infinity && after < before) {
    throw new ConflictError(
      "That would leave the institute without an Institute Admin whose access stays open, so nothing was changed. Make someone else Institute Admin first.",
      "last_admin",
    );
  }
}

type RoleRow = typeof roleAssignments.$inferSelect;

/** May this actor change or take back this role: an admin any, a HOD a faculty role in their department. */
async function mayManageRoleTx(tx: Tx, actor: Actor, a: RoleRow) {
  if (can(actor, "user.manage_roles", { universityId: uni(actor) })) return true;
  if (!FACULTY_ROLES.includes(a.role)) return false;
  let departmentId = a.departmentId;
  if (a.batchId) {
    const [b] = await tx.select().from(batches).where(eq(batches.id, a.batchId));
    departmentId = b?.departmentId ?? null;
  }
  return !!departmentId && can(actor, "user.manage_roles", { universityId: uni(actor), departmentIds: [departmentId] });
}

/** Loads a live role here and checks the actor may change it: an admin any, a HOD a faculty role in their department. */
async function manageableRoleTx(tx: Tx, actor: Actor, assignmentId: string) {
  const [a] = await tx.select().from(roleAssignments).where(eq(roleAssignments.id, assignmentId));
  if (!a) throw new NotFoundError("Role");
  if (!(await mayManageRoleTx(tx, actor, a))) throw new ForbiddenError();
  return a;
}

async function revokeRoleTx(tx: Tx, actor: Actor, assignmentId: string) {
  const a = await manageableRoleTx(tx, actor, assignmentId);
  if (a.userId === actor.userId && a.role === "institute_admin") {
    throw new ValidationError("You can't remove your own admin role.");
  }
  // A batch keeps at least one teacher, whichever page takes one off (admin redesign 4.4, part 8).
  if (a.batchId && FACULTY_ROLES.includes(a.role)) await teacherLeavesBatchTx(tx, a.batchId, a.userId);
  await tx.update(roleAssignments).set({ revokedAt: new Date() }).where(eq(roleAssignments.id, assignmentId));
  await audit(tx, actor, "role.revoke", "role_assignment", assignmentId, { userId: a.userId, role: a.role });
  // Someone who is no longer a student here in any way has left: their record says so (v2 step 3).
  if (a.universityId && (LEARNER_RECORD_ROLES as readonly string[]).includes(a.role)) {
    const still = await tx
      .select({ id: roleAssignments.id })
      .from(roleAssignments)
      .where(and(eq(roleAssignments.userId, a.userId), eq(roleAssignments.universityId, a.universityId), inArray(roleAssignments.role, [...LEARNER_RECORD_ROLES]), isNull(roleAssignments.revokedAt)))
      .limit(1);
    if (still.length === 0) await setStudentStatusTx(tx, actor, a.userId, "left");
  }
}

/* ─────────────────────────── Staff (admin redesign 4.5, part 12a) ─────────────────────────── */

/** The roles a staff member's role can be changed into on the staff page: staff roles only, never a learner's. */
export const STAFF_ROLES: readonly RoleName[] = ["institute_admin", "board_owner", "accounts_fees", "custom_institute", "hod", "permanent_faculty", "visiting_faculty", "custom_department"];

export type RoleChange = Omit<RoleInput, "userId"> & {
  /**
   * The person changing the role picked a different scope themselves. Without it a change that
   * reaches further than the old role (a batch to a department, a department to the whole
   * institute) is refused, so a form's default can never widen someone's reach.
   */
  widenScope?: boolean;
};

/** Staff roles from the widest to the narrowest; within a role, institute before department before batch. */
const ROLE_ORDER: readonly RoleName[] = ["institute_admin", "board_owner", "accounts_fees", "custom_institute", "hod", "custom_department", "permanent_faculty", "visiting_faculty"];
const STAFF_RANK = (r: PersonRole) => {
  const i = ROLE_ORDER.indexOf(r.role);
  return (i < 0 ? ROLE_ORDER.length : i) * 10 + ({ university: 0, department: 1, batch: 2 } as Record<string, number>)[r.scopeType];
};

const SCOPE_RANK: Record<string, number> = { batch: 0, department: 1, university: 2, platform: 3 };

/**
 * Changes one of a staff member's roles in one step (admin redesign 4.5): the new role is given
 * and the old one taken back in the same transaction, so nobody is ever left with no role, and
 * a refusal of either half leaves both as they were. The actor must be allowed to take the old
 * role back (an admin, or a HOD for faculty in their department) and to give the new one (the
 * same rules as giving a role). Your own Institute Admin role can't be changed, the last
 * open-ended Institute Admin can't be changed away ("last_admin"), and a scope wider than the
 * old one needs `widenScope`. Logged as `role.change`, with the revoke and the assign logged as usual.
 */
export async function changeRole(actor: Actor, assignmentId: string, to: RoleChange) {
  const { widenScope, ...change } = to;
  return withTenant(actor, async (tx) => {
    const adminsBefore = await lockAdminsTx(tx, uni(actor));
    const old = await manageableRoleTx(tx, actor, assignmentId);
    if (old.revokedAt) throw new NotFoundError("Role");
    if (old.userId === actor.userId && old.role === "institute_admin") throw new ValidationError("You can't change your own admin role. Ask another Institute Admin.");
    if (!STAFF_ROLES.includes(old.role)) throw new ValidationError("Only staff roles are changed here. A student's place is changed on their page.");
    const kind = change.customRoleId ? null : change.role;
    if (kind && !STAFF_ROLES.includes(kind)) throw new ValidationError("Pick a staff role.");
    const { assignment, created } = await assignRoleTxFlagged(tx, actor, { ...change, userId: old.userId });
    if (assignment.id === old.id) throw new ValidationError("That is the role they already have. Pick another role or scope.");
    if (!STAFF_ROLES.includes(assignment.role)) throw new ValidationError("Pick a staff role.");
    if (SCOPE_RANK[assignment.scopeType] > SCOPE_RANK[old.scopeType] && !widenScope) {
      const now = old.scopeType === "batch" ? "one batch" : "one department";
      throw new ValidationError(`The new role would reach further than ${now}. Pick where it applies under "Where" to confirm, then change the role.`);
    }
    await revokeRoleTx(tx, actor, old.id);
    // The new role exists before the old one goes, so they always hold at least one here.
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(roleAssignments)
      .where(and(eq(roleAssignments.userId, old.userId), eq(roleAssignments.universityId, uni(actor)), isNull(roleAssignments.revokedAt)));
    if (n === 0) throw new ConflictError("That would leave them with no role here, so nothing was changed.", "no_role_left");
    await assertAdminLeftTx(tx, uni(actor), adminsBefore);
    if (created) await inviteIfNoPassword(tx, actor, old.userId, assignment.role);
    await audit(tx, actor, "role.change", "role_assignment", assignment.id, {
      userId: old.userId,
      from: { assignmentId: old.id, role: old.role, scopeType: old.scopeType, departmentId: old.departmentId, batchId: old.batchId },
      to: { assignmentId: assignment.id, role: assignment.role, scopeType: assignment.scopeType, departmentId: assignment.departmentId, batchId: assignment.batchId },
    });
    return assignment;
  });
}

/**
 * When a role whose last day of access is `day` ("2027-01-05") ends: at the end of that day
 * in the institute's own time zone, so access lasts through the whole day there and every
 * screen reads the same day back (`todayIn(timezone, endsAt)`). No day gives null: no end.
 */
export async function roleEndOn(actor: Actor, day: string | null | undefined): Promise<Date | null> {
  if (!day) return null;
  const timezone = await withTenant(actor, (tx) => timezoneTx(tx, uni(actor)));
  const end = endOfDayIn(day.trim(), timezone);
  if (Number.isNaN(end.getTime())) throw new ValidationError("Pick the last day of access.");
  return end;
}

/**
 * Sets or changes when a staff role ends (a visiting teacher's last day of access, say). Null
 * keeps it open, which a visiting teacher's role can't be. Staff roles only: a learner's access
 * follows their batches. The same people who may take the role back may change its end, and the
 * last open-ended Institute Admin can't be given one ("last_admin"). Logged as `role.set_end`.
 */
export async function setRoleEnd(actor: Actor, assignmentId: string, endsAt: Date | null) {
  if (endsAt && Number.isNaN(endsAt.getTime())) throw new ValidationError("Pick the last day of access.");
  return withTenant(actor, async (tx) => {
    const adminsBefore = await lockAdminsTx(tx, uni(actor));
    const a = await manageableRoleTx(tx, actor, assignmentId);
    if (a.revokedAt) throw new NotFoundError("Role");
    if (!STAFF_ROLES.includes(a.role)) throw new ValidationError("Only a staff role has an end date here. A student's access follows their batches.");
    if (!endsAt && a.role === "visiting_faculty") throw new ValidationError("Visiting faculty need an access end date.");
    if (a.userId === actor.userId && a.role === "institute_admin") throw new ValidationError("You can't put an end date on your own admin role.");
    if (endsAt && endsAt.getTime() < Date.now() - 24 * 60 * 60 * 1000) throw new ValidationError("Pick today or a later day. To end their access now, remove the role.");
    const [after] = await tx.update(roleAssignments).set({ endsAt }).where(eq(roleAssignments.id, assignmentId)).returning();
    await assertAdminLeftTx(tx, uni(actor), adminsBefore);
    await audit(tx, actor, "role.set_end", "role_assignment", assignmentId, { userId: a.userId, role: a.role, from: a.endsAt?.toISOString() ?? null, to: endsAt?.toISOString() ?? null });
    return after;
  });
}

/**
 * Removes someone from the institute's staff: every staff role this actor may take back, in one
 * transaction (each logged as `role.revoke`). An admin takes back every staff role; a HOD only the
 * faculty roles in their department, and the rest stay: `kept` lists them (by their labels), so
 * the page can say what was left. Refused when the actor may take back none of them, and for the
 * last open-ended Institute Admin ("last_admin"). Their account stays; anything they have as a
 * learner here stays too. You can't remove yourself this way.
 */
export async function removeStaff(actor: Actor, userId: string): Promise<{ removed: number; kept: string[] }> {
  if (userId === actor.userId) throw new ValidationError("You can't remove yourself. Ask another Institute Admin.");
  return withTenant(actor, async (tx) => {
    const adminsBefore = await lockAdminsTx(tx, uni(actor));
    const roles = await tx
      .select({ row: roleAssignments, customName: customRoles.name })
      .from(roleAssignments)
      .leftJoin(customRoles, eq(customRoles.id, roleAssignments.customRoleId))
      .where(and(eq(roleAssignments.userId, userId), eq(roleAssignments.universityId, uni(actor)), isNull(roleAssignments.revokedAt), inArray(roleAssignments.role, [...STAFF_ROLES])));
    if (roles.length === 0) throw new NotFoundError("Staff member");
    const mine: RoleRow[] = [];
    const kept: string[] = [];
    for (const r of roles) {
      if (await mayManageRoleTx(tx, actor, r.row)) mine.push(r.row);
      else kept.push(r.customName ?? ROLE_LABELS[r.row.role]);
    }
    if (mine.length === 0) throw new ForbiddenError("You can't take back any of their roles. Ask an Institute Admin.");
    for (const r of mine) await revokeRoleTx(tx, actor, r.id);
    await assertAdminLeftTx(tx, uni(actor), adminsBefore);
    await audit(tx, actor, "user.remove_staff", "user", userId, { roles: mine.length, kept: kept.length });
    return { removed: mine.length, kept: [...new Set(kept)] };
  });
}

export type StaffRow = Person & {
  /** No password yet: they were invited and haven't set one. */
  invited: boolean;
  /** Batches they teach here (as a batch's own faculty). */
  batches: number;
  /** Their last change in this institute's activity log. */
  lastActive: Date | null;
  /** A visiting teacher whose access ends within 30 days (or has ended). */
  endingSoon: boolean;
  /** Admins and office (the administration roles), teaching, or both. */
  groups: ("admin" | "teaching")[];
};

/**
 * People › Staff (admin redesign 4.5): one list instead of Administration and Teaching. Each
 * person once, with every staff role and its scope, the batches they teach, when they last did
 * something here, and whether they are still only invited. Needs `user.view`: everyone across
 * the institute, a HOD the teaching staff of their department.
 */
export async function listStaff(actor: Actor): Promise<StaffRow[]> {
  const [admin, teaching] = await Promise.all([listPeople(actor, "administration"), listPeople(actor, "teaching")]);
  const people = new Map<string, Person & { groups: ("admin" | "teaching")[] }>();
  for (const [group, list] of [["admin", admin], ["teaching", teaching]] as const) {
    for (const p of list) {
      const cur = people.get(p.id);
      if (cur) {
        cur.roles.push(...p.roles);
        cur.groups.push(group);
      } else people.set(p.id, { ...p, roles: [...p.roles], groups: [group] });
    }
  }
  if (people.size === 0) return [];
  // Each person's roles by rank, so the top one (an admin before a HOD before faculty) comes first.
  for (const p of people.values()) p.roles.sort((a, b) => STAFF_RANK(a) - STAFF_RANK(b) || a.scope.localeCompare(b.scope));
  const ids = [...people.keys()];
  return withTenant(actor, async (tx) => {
    const facts = await tx
      .select({
        id: users.id,
        invited: sql<boolean>`${users.passwordHash} is null`,
        batches: sql<number>`(select count(distinct ra.batch_id)::int from role_assignments ra where ra.user_id = users.id and ra.university_id = ${uni(actor)} and ra.scope_type = 'batch' and ra.revoked_at is null)`,
        lastActive: sql<Date | null>`(select max(al.at) from audit_log al where al.actor_user_id = users.id and al.university_id = ${uni(actor)})`,
      })
      .from(users)
      .where(inArray(users.id, ids));
    const byId = new Map(facts.map((f) => [f.id, f]));
    const soon = Date.now() + 30 * 24 * 60 * 60 * 1000;
    return [...people.values()].map((p) => {
      const f = byId.get(p.id);
      return {
        ...p,
        invited: !!f?.invited,
        batches: f?.batches ?? 0,
        lastActive: f?.lastActive ? new Date(f.lastActive) : null,
        endingSoon: p.roles.some((r) => r.role === "visiting_faculty" && !!r.endsAt && r.endsAt.getTime() <= soon),
      };
    });
  });
}

export type StaffMember = {
  person: StaffRow;
  /** The batches they teach here, with their course. */
  batches: { batchId: string; name: string; course: string; departmentId: string }[];
  /** Their latest changes here, for people who may read the activity log (`audit.view`). */
  activity: { id: string; at: Date; action: string; entity: string }[] | null;
};

/** One staff member's page: their roles, the batches they teach, and their recent activity. Not found when they aren't staff in this person's reach. */
export async function staffMember(actor: Actor, userId: string): Promise<StaffMember> {
  const person = (await listStaff(actor)).find((p) => p.id === userId);
  if (!person) throw new NotFoundError("Staff member");
  const seesLog = can(actor, "audit.view", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const taught = await tx
      .selectDistinct({ batchId: batches.id, name: batches.name, course: courses.title, departmentId: batches.departmentId })
      .from(roleAssignments)
      .innerJoin(batches, eq(batches.id, roleAssignments.batchId))
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .where(and(eq(roleAssignments.userId, userId), eq(roleAssignments.scopeType, "batch"), isNull(roleAssignments.revokedAt)))
      .orderBy(courses.title, batches.name);
    const activity = seesLog
      ? await tx
          .select({ id: auditLog.id, at: auditLog.at, action: auditLog.action, entity: auditLog.entity })
          .from(auditLog)
          .where(and(eq(auditLog.actorUserId, userId), eq(auditLog.universityId, uni(actor))))
          .orderBy(desc(auditLog.at))
          .limit(10)
      : null;
    return { person, batches: taught, activity };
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

/** The four order columns. A row has all of them or none. */
const ORDER_COLUMNS = ["order_course", "order_amount", "order_paid_on", "order_id"] as const;

/** An ID from the institute's website (a student's or an order's): letters, digits and . _ : @ - with no spaces. */
const WEBSITE_ID_RE = /^[A-Za-z0-9._:@-]{1,100}$/;

type ImportOrder = { courseId: string; courseTitle: string; paise: number; paidAt: Date; ref: string };

/**
 * Bulk import of students and staff (PRD page 7).
 * Columns: name, email, phone, role, department, access_ends
 * Everything is checked first. Nothing is saved unless every row is valid.
 *
 *  - Who may import what: the import right (`user.import`) gives the student and parent roles,
 *    so a custom role that holds it can finish the job. A row with any other role is refused
 *    unless the person importing may give roles themselves (`user.manage_roles`).
 *
 * For loading students who signed up on the institute's website before it was connected
 * (v2 step 2), a student row may also carry:
 *  - `website_id`: the website's own ID for the student, kept on their student record;
 *  - `order_course`, `order_amount`, `order_paid_on`, `order_id`: one order they paid there.
 *    `order_course` is the Zinny course's title, the amount is in rupees with tax included,
 *    and the order is recorded as a paid website order (`recordExternalOrderTx`). With a batch
 *    of that course chosen for the file, the student gets their seat with it; otherwise, or
 *    when the batch is full or clashes, the order waits in Arrivals. Importing orders needs
 *    `finance.manage` as well.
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

  const fields = parsed.meta.fields ?? [];
  const hasOrders = ORDER_COLUMNS.some((c) => fields.includes(c));
  if (hasOrders) {
    const missing = ORDER_COLUMNS.filter((c) => !fields.includes(c));
    if (missing.length) throw new ValidationError(`To import orders the file needs all four order columns. Missing: ${missing.join(", ")}.`);
    if (!can(actor, "finance.manage", { universityId: uni(actor) })) throw new ForbiddenError("Importing orders needs someone who manages fees. Remove the order columns, or ask an Institute Admin.");
  }

  return withTenant(actor, async (tx) => {
    const depts = await tx.select().from(departments);
    const byCode = new Map(depts.map((d) => [d.code.toUpperCase(), d]));
    // The days in the file (access_ends, order_paid_on) are days where the institute is.
    const timezone = await timezoneTx(tx, uni(actor));
    const seen = new Set<string>();
    const seenWebsiteIds = new Set<string>();
    const seenOrderIds = new Set<string>();
    // What the website columns are checked against: courses by title, and the IDs already in use.
    const courseByTitle = new Map<string, { id: string; title: string }[]>();
    if (hasOrders) {
      for (const c of await tx.select({ id: courses.id, title: courses.title, status: courses.status }).from(courses).where(eq(courses.universityId, uni(actor)))) {
        if (c.status === "archived") continue;
        const key = c.title.trim().toLowerCase();
        courseByTitle.set(key, [...(courseByTitle.get(key) ?? []), c]);
      }
    }
    const websiteIds = fields.includes("website_id") ? parsed.data.map((r) => (r.website_id ?? "").trim()).filter(Boolean) : [];
    const takenWebsiteIds = new Map(
      websiteIds.length
        ? (
            await tx
              .select({ ref: students.sourceRef, email: users.email })
              .from(students)
              .innerJoin(users, eq(users.id, students.userId))
              .where(and(eq(students.universityId, uni(actor)), inArray(students.sourceRef, websiteIds)))
          ).map((r) => [r.ref!, r.email.toLowerCase()])
        : [],
    );
    // The website ID each person in the file already has here, so a different one is never silently swapped in.
    const fileEmails = websiteIds.length ? parsed.data.map((r) => (r.email ?? "").trim().toLowerCase()).filter(Boolean) : [];
    const ownWebsiteId = new Map(
      fileEmails.length
        ? (
            await tx
              .select({ ref: students.sourceRef, email: users.email })
              .from(students)
              .innerJoin(users, eq(users.id, students.userId))
              .where(and(eq(students.universityId, uni(actor)), inArray(sql`lower(${users.email})`, fileEmails), sql`${students.sourceRef} is not null`))
          ).map((r) => [r.email.toLowerCase(), r.ref!])
        : [],
    );
    const orderIds = hasOrders ? parsed.data.map((r) => (r.order_id ?? "").trim()).filter(Boolean) : [];
    const takenOrderIds = new Set(
      orderIds.length ? (await tx.select({ ref: orders.externalRef }).from(orders).where(and(eq(orders.universityId, uni(actor)), inArray(orders.externalRef, orderIds)))).map((r) => r.ref!) : [],
    );
    const givesAnyRole = can(actor, "user.manage_roles", { universityId: uni(actor) });
    const rows: (ImportRow & { input?: NewPerson & { studentDepartmentId?: string | null; websiteId?: string | null; order?: ImportOrder | null } })[] = parsed.data.map((raw, i) => {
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
      // The import right gives students and parents. Any other role needs someone who may give
      // roles (an Institute Admin; a HOD for teachers in their own department), as on the Staff page.
      if (!givesAnyRole && !(IMPORT_GIVES as readonly RoleName[]).includes(role)) {
        const ownTeacher = FACULTY_ROLES.includes(role) && !!dept && can(actor, "user.manage_roles", { universityId: uni(actor), departmentIds: [dept.id] });
        if (!ownTeacher) return fail(`Your role can import students and parents only. Remove this ${ROLE_LABELS[role]} row, or ask an Institute Admin to import it.`);
      }
      // Students may name their department too: they then see its courses.
      if (role === "student" && department && !dept) return fail(`No department with code ${department}.`);
      let endsAt: Date | null = null;
      if (raw.access_ends?.trim()) {
        // Access lasts through that whole day where the institute is.
        endsAt = endOfDayIn(raw.access_ends.trim(), timezone);
        if (Number.isNaN(endsAt.getTime())) return fail("access_ends must look like 2027-03-31.");
      }
      if (role === "visiting_faculty" && !endsAt) return fail("Visiting faculty need an access_ends date.");

      // The website's ID for the student.
      const websiteId = (raw.website_id ?? "").trim() || null;
      if (websiteId) {
        if (role !== "student") return fail("website_id is for students only. Leave it empty for staff.");
        if (!WEBSITE_ID_RE.test(websiteId)) return fail("website_id must be 1 to 100 letters, digits or . _ : @ - with no spaces.");
        if (seenWebsiteIds.has(websiteId)) return fail(`The website ID ${websiteId} appears twice in the file.`);
        seenWebsiteIds.add(websiteId);
        const holder = takenWebsiteIds.get(websiteId);
        if (holder && holder !== email) return fail(`Another student already has the website ID ${websiteId}.`);
        const mine = ownWebsiteId.get(email);
        if (mine && mine !== websiteId) return fail(`This student already has the website ID ${mine}. Use that one, or leave website_id empty.`);
      }

      // One order they paid on the website.
      let order: ImportOrder | null = null;
      const given = ORDER_COLUMNS.filter((c) => (raw[c] ?? "").trim());
      if (given.length > 0) {
        if (role !== "student") return fail("Only a student row can carry an order. Leave the order columns empty for staff.");
        if (given.length < ORDER_COLUMNS.length) return fail(`This order is incomplete. Fill in ${ORDER_COLUMNS.filter((c) => !given.includes(c)).join(", ")}, or empty all four.`);
        const matches = courseByTitle.get(raw.order_course.trim().toLowerCase()) ?? [];
        if (matches.length === 0) return fail(`There is no course called "${raw.order_course.trim()}". Use the course's title exactly as it is in Zinny.`);
        if (matches.length > 1) return fail(`Two courses are called "${raw.order_course.trim()}". Rename one, then import again.`);
        const amount = raw.order_amount.replace(/[,₹\s]/g, "");
        if (!/^\d{1,9}(\.\d{1,2})?$/.test(amount)) return fail("order_amount must be the rupees paid, like 18000 or 18000.50.");
        const paidOn = raw.order_paid_on.trim();
        // The file gives a day, not a time: noon of it where the institute is, so it reads as that day there.
        const paidAt = noonIn(paidOn, timezone);
        if (Number.isNaN(paidAt.getTime())) return fail("order_paid_on must look like 2026-06-15.");
        if (paidAt.getTime() > Date.now() + 86_400_000) return fail("order_paid_on is in the future.");
        const ref = raw.order_id.trim();
        if (!WEBSITE_ID_RE.test(ref)) return fail("order_id must be 1 to 100 letters, digits or . _ : @ - with no spaces.");
        if (seenOrderIds.has(ref)) return fail(`The order ID ${ref} appears twice in the file.`);
        seenOrderIds.add(ref);
        if (takenOrderIds.has(ref)) return fail(`The order ${ref} is already in Zinny. Remove this order from the file.`);
        order = { courseId: matches[0].id, courseTitle: matches[0].title, paise: Math.round(Number(amount) * 100), paidAt, ref };
      }
      return {
        ...base,
        ok: true,
        input: { name, email, phone: raw.phone?.trim(), role, departmentId: needsDept ? dept!.id : null, studentDepartmentId: role === "student" ? (dept?.id ?? null) : null, endsAt, websiteId, order },
      };
    });

    const errors = rows.filter((r) => !r.ok).length;
    let saved = 0;
    /** `leftOut`: students not put in the batch because it clashes with one they are already in, with that batch named. */
    let placed: { added: number; already: number; elsewhere: number; clashes: number; leftOut: { name: string; clashesWith: string }[]; batchName: string } | null = null;
    /** Orders recorded from the file: how many got their seat with it, and how many wait in Arrivals. */
    let importedOrders: { recorded: number; placed: number; waiting: number } | null = null;
    if (opts.batchId && errors === 0 && !rows.some((r) => r.input?.role === "student")) {
      throw new ValidationError("The file has no students to put in the batch. Add student rows, or pick no batch.");
    }
    if (opts.commit && errors === 0) {
      const studentIds: string[] = [];
      const [chosen] = opts.batchId && hasOrders ? await tx.select({ id: batches.id, courseId: batches.courseId }).from(batches).where(eq(batches.id, opts.batchId)) : [];
      for (const r of rows) {
        const userId = await upsertPerson(tx, r.input!.email, r.input!.name, r.input!.phone);
        const { created } = await assignRoleTxFlagged(
          tx,
          actor,
          { userId, role: r.input!.role, departmentId: r.input!.departmentId, endsAt: r.input!.endsAt },
          { source: "import", ownRight: IMPORT_GIVES },
        );
        if (created) await inviteIfNoPassword(tx, actor, userId, r.input!.role);
        if (r.input!.studentDepartmentId) await addStudentDepartmentsTx(tx, actor, userId, [r.input!.studentDepartmentId]);
        if (r.input!.role === "student") studentIds.push(userId);
        if (r.input!.websiteId || r.input!.order) {
          const { placeExternalOrderTx, recordExternalOrderTx } = await import("./external-orders");
          const [record] = await tx.select().from(students).where(and(eq(students.universityId, uni(actor)), eq(students.userId, userId)));
          if (r.input!.websiteId && record.sourceRef !== r.input!.websiteId) {
            await updateStudentTx(tx, actor, record.id, { sourceRef: r.input!.websiteId });
            // A login this import has just made has no owner but this student, so the website's
            // "Go to my classes" link may open it. One that existed before is its owner's.
            const [login] = await tx.select({ madeNow: sql<boolean>`${users.createdAt} = now()` }).from(users).where(eq(users.id, userId));
            if (login?.madeNow) await allowWebsiteSignInTx(tx, actor, record.id);
          }
          if (r.input!.order) {
            const o = r.input!.order;
            const recorded = await recordExternalOrderTx(tx, actor, {
              studentId: record.id,
              courseId: o.courseId,
              batchId: null,
              basePaise: o.paise,
              gstPaise: 0,
              totalPaise: o.paise,
              externalRef: o.ref,
              paidAt: o.paidAt,
            });
            // The seat comes with the order when the batch chosen for the file is of the order's
            // course. Staff are choosing here, so it follows the rule for staff placing a student
            // (a batch closed to new sign-ups still takes them). A batch that is full or clashes
            // refuses, and then the order simply waits in Arrivals.
            let result = recorded;
            if (chosen?.courseId === o.courseId && !recorded.enrolmentId) {
              try {
                result = await placeExternalOrderTx(tx, actor, { orderId: recorded.orderId, batchId: chosen.id });
              } catch (e) {
                if (!(e instanceof ConflictError)) throw e;
              }
            }
            importedOrders ??= { recorded: 0, placed: 0, waiting: 0 };
            importedOrders.recorded++;
            if (result.enrolmentId) importedOrders.placed++;
            else importedOrders.waiting++;
          }
        }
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
      orders: importedOrders as { recorded: number; placed: number; waiting: number } | null,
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
    const { created } = await assignRoleTxFlagged(tx, actor, { userId: parentId, role: "parent" }, { ownRight: PARENT_LINK_GIVES });
    if (created) await inviteIfNoPassword(tx, actor, parentId, "parent");
    await tx
      .insert(parentLinks)
      .values({ universityId: uni(actor), parentUserId: parentId, studentUserId: input.studentUserId })
      .onConflictDoNothing();
    await audit(tx, actor, "user.link_parent", "user", input.studentUserId, { parentId });
    return parentId;
  });
}

/**
 * Faculty who can be put on a batch in a department: anyone with a faculty or HOD role there.
 * `endsOn` is the last day of a role that ends, in the institute's time zone.
 */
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
    const timezone = await timezoneTx(tx, uni(actor));
    return rows.filter((r) => !r.endsAt || r.endsAt > now).map((r) => ({ ...r, endsOn: r.endsAt ? todayIn(timezone, r.endsAt) : null }));
  });
}

export { UNIVERSITY_ROLES };
