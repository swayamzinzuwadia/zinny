import { setStudentDepartments } from "@/server/services/students";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, customRoles as customRolesTable, parentLinks, roleAssignments, students, universities, users } from "@/db/schema";
import { todayIn } from "@/server/lib/dates";
import { loadActor } from "@/server/actor";
import { can, type Actor } from "@/server/authz/engine";
import { saveRole } from "@/server/services/roles";
import { createDepartment, listDepartments, setHod } from "@/server/services/departments";
import { createCourse, updateCourse } from "@/server/services/courses";
import { createBatch } from "@/server/services/batches";
import { holdSeat, myLearning } from "@/server/services/enrolment";
import { studentTimetable } from "@/server/services/timetable";
import { addPerson, assignRole, graduate, importPeople, linkParent, listPeople } from "@/server/services/users";
import { createProgram } from "@/server/services/departments";
import { makeUniversity, makeUser, person, slots, uniqueCode } from "./fixtures";

let uniId: string;
let admin: Actor;

beforeAll(async () => {
  uniId = (await makeUniversity("Import University")).id;
  admin = await (await person("Asha Admin", "institute_admin", { universityId: uniId })).actor();
  await createDepartment(admin, { code: "CS", name: "Computer Science" });
  await createDepartment(admin, { code: "MKT", name: "Marketing" });
});
afterAll(closeDb);

const CSV = `name,email,phone,role,department,access_ends
Ravi Kumar,ravi@import.test,9800000001,student,,
Neha Shah,neha@import.test,,permanent_faculty,CS,
Dev Rao,dev@import.test,,visiting_faculty,CS,2031-03-31
Meera Iyer,meera@import.test,,hod,MKT,`;

describe("PRD page 7: bulk import by CSV", () => {
  it("checks every row first and saves nothing if one is wrong", async () => {
    const bad = `${CSV}\nNo Email,,,student,,\nX Y,x@import.test,,wizard,,\nZ Z,z@import.test,,hod,LAW,`;
    const res = await importPeople(admin, bad, { commit: true });
    expect(res.saved).toBe(0);
    expect(res.errors).toBe(3);
    expect(res.rows.filter((r) => !r.ok).map((r) => r.line)).toEqual([6, 7, 8]);
    expect(await listPeople(admin, "students")).toHaveLength(0);
  });

  it("imports a clean file into the right groups", async () => {
    const preview = await importPeople(admin, CSV, { commit: false });
    expect(preview).toMatchObject({ total: 4, errors: 0, saved: 0 });
    const res = await importPeople(admin, CSV, { commit: true });
    expect(res.saved).toBe(4);
    expect((await listPeople(admin, "students")).map((p) => p.name)).toEqual(["Ravi Kumar"]);
    const teaching = await listPeople(admin, "teaching");
    expect(teaching.map((p) => `${p.name}:${p.roles[0].label}:${p.roles[0].scope}`)).toEqual([
      "Dev Rao:Visiting Faculty:Computer Science",
      "Meera Iyer:Head of Department:Marketing",
      "Neha Shah:Permanent Faculty:Computer Science",
    ]);
  });

  it("re-importing the same file doesn't duplicate anyone", async () => {
    await importPeople(admin, CSV, { commit: true });
    expect(await listPeople(admin, "teaching")).toHaveLength(3);
  });

  it("departments show their HOD", async () => {
    const depts = await listDepartments(admin);
    expect(depts.find((d) => d.code === "MKT")?.hods).toEqual(["Meera Iyer"]);
    expect(depts.find((d) => d.code === "CS")).toMatchObject({ facultyCount: 2, hods: [] });
  });

  it("ends access at the end of access_ends in the institute's own time zone", async () => {
    const endOf = async (timezone: string) => {
      const u = await makeUniversity(`Import ${timezone}`);
      await systemDb().update(universities).set({ timezone }).where(eq(universities.id, u.id));
      const boss = await (await person("Zone Admin", "institute_admin", { universityId: u.id })).actor();
      await createDepartment(boss, { code: "CS", name: "Computer Science" });
      const email = `zed.${u.slug}@import.test`;
      // 31 Mar 2031 is in daylight saving time in New York and in Auckland.
      const res = await importPeople(boss, `name,email,phone,role,department,access_ends\nZed Rao,${email},,visiting_faculty,CS,2031-03-31`, { commit: true });
      expect(res).toMatchObject({ saved: 1, errors: 0 });
      const [role] = await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.universityId, u.id), eq(roleAssignments.role, "visiting_faculty")));
      expect(todayIn(timezone, role.endsAt!), timezone).toBe("2031-03-31");
      return role.endsAt!.toISOString();
    };
    expect(await endOf("Asia/Kolkata")).toBe("2031-03-31T18:29:59.000Z");
    expect(await endOf("America/New_York")).toBe("2031-04-01T03:59:59.000Z");
    expect(await endOf("Pacific/Auckland")).toBe("2031-03-31T10:59:59.000Z");
  });

  it("refuses an access_ends that isn't a day", async () => {
    const res = await importPeople(admin, `name,email,phone,role,department,access_ends\nBad Day,bad.day@import.test,,visiting_faculty,CS,31/03/2031\nNo Day,no.day@import.test,,visiting_faculty,CS,2031-02-30`, { commit: false });
    expect(res.rows.map((r) => r.error)).toEqual(["access_ends must look like 2027-03-31.", "access_ends must look like 2027-03-31."]);
  });

  it("only admins can bulk import", async () => {
    const mkt = (await listDepartments(admin)).find((d) => d.code === "MKT")!;
    const hod = await (await person("Some HOD", "hod", { universityId: uniId, departmentId: mkt.id })).actor();
    await expect(importPeople(hod, CSV, { commit: false })).rejects.toThrow(/access/);
  });
});

describe("PRD page 7: alumni and parents", () => {
  it("graduation keeps standalone courses but removes program courses", async () => {
    const cs = (await listDepartments(admin)).find((d) => d.code === "CS")!;
    const neha = (await listPeople(admin, "teaching")).find((p) => p.name === "Neha Shah")!;
    await setHod(admin, cs.id, neha.id);
    const program = await createProgram(admin, { departmentId: cs.id, name: "BTech AI" });
    const mk = async (title: string, programId: string | null) => {
      const c = await createCourse(admin, { departmentId: cs.id, title, pricePaise: 0, programId });
      const b = await createBatch(admin, {
        courseId: c.id,
        name: "Main",
        startDate: "2030-11-04",
        endDate: "2031-03-31",
        seatLimit: 50,
        slots: slots([1], title === "Semester 1" ? "09:00" : "14:00", title === "Semester 1" ? "11:00" : "16:00"),
        faculty: [{ userId: neha.id, role: "permanent_faculty" }],
      });
      await updateCourse(admin, c.id, { status: "published" });
      return b.id;
    };
    const sem1 = await mk("Semester 1", program.id);
    const elective = await mk("Photography elective", null);

    const ravi = (await listPeople(admin, "students")).find((p) => p.name === "Ravi Kumar")!;
    // Students see (and enrol in) only their departments' courses.
    await setStudentDepartments(admin, ravi.id, [cs.id]);
    const raviActor = await loadActor(ravi.id, uniId);
    await holdSeat(raviActor, { batchId: sem1 });
    await holdSeat(raviActor, { batchId: elective });
    expect(await myLearning(raviActor)).toHaveLength(2);

    expect(await graduate(admin, ravi.id)).toEqual({ endedEnrolments: 1 });
    const after = await loadActor(ravi.id, uniId);
    expect(after.assignments.map((a) => a.role)).toEqual(["alumni"]);
    expect((await myLearning(after)).map((l) => l.course.title)).toEqual(["Photography elective"]);
  });

  it("a linked parent sees their child's timetable and nobody else's", async () => {
    const student = await (await person("Kid Kiran", "student", { universityId: uniId })).actor();
    const other = await (await person("Other Kid", "student", { universityId: uniId })).actor();
    const parentId = await linkParent(admin, { studentUserId: student.userId, parentEmail: "parent@import.test", parentName: "Pallavi Parent" });
    const parent = await loadActor(parentId, uniId);
    await expect(studentTimetable(parent, undefined, student.userId)).resolves.toHaveProperty("sessions");
    await expect(studentTimetable(parent, undefined, other.userId)).rejects.toThrow(/not found/);
  });
});

/**
 * C3: a custom role that holds "Import people in bulk" or "Link parents to students" could
 * never finish the job, because giving any role needed `user.manage_roles`, which a custom
 * role can never hold. The two rights now give the student role (import) and the parent role
 * (import, parent link) and nothing else.
 */
describe("C3: custom roles with the import or the parent-link right", () => {
  let n = 0;
  const mail = (who: string) => `${who}.${uniqueCode().toLowerCase()}.${++n}@c3.test`;

  /** Someone whose only role here is a custom one with exactly these rights. */
  async function withRights(name: string, abilities: string[]) {
    const roleName = `${name} ${uniqueCode()}`;
    await saveRole(admin, uniId, { name: roleName, kind: "custom_institute", abilities });
    const [role] = await systemDb().select().from(customRolesTable).where(and(eq(customRolesTable.universityId, uniId), eq(customRolesTable.name, roleName)));
    const u = await makeUser(name);
    await assignRole(admin, { userId: u.id, role: "custom_institute", customRoleId: role.id });
    const actor = await loadActor(u.id, uniId);
    // The premise of the defect: a custom role never holds the right to give roles.
    expect(can(actor, "user.manage_roles", { universityId: uniId })).toBe(false);
    return actor;
  }

  const rolesOf = async (email: string) =>
    (
      await systemDb()
        .select({ role: roleAssignments.role, scopeType: roleAssignments.scopeType, customRoleId: roleAssignments.customRoleId })
        .from(roleAssignments)
        .innerJoin(users, eq(users.id, roleAssignments.userId))
        .where(and(eq(users.email, email), eq(roleAssignments.universityId, uniId), isNull(roleAssignments.revokedAt)))
    ).map((r) => r);

  it("a custom role with the import right imports students and parents", async () => {
    const importer = await withRights("Import Clerk", ["people.view", "people.import"]);
    const [kid, mum] = [mail("kid"), mail("mum")];
    const csv = `name,email,phone,role,department\nKavya Kid,${kid},9800000011,student,CS\nMeena Mum,${mum},,parent,`;
    const preview = await importPeople(importer, csv, { commit: false });
    expect(preview).toMatchObject({ total: 2, errors: 0, saved: 0 });
    const res = await importPeople(importer, csv, { commit: true });
    expect(res).toMatchObject({ total: 2, errors: 0, saved: 2 });
    expect(await rolesOf(kid)).toEqual([{ role: "student", scopeType: "university", customRoleId: null }]);
    expect(await rolesOf(mum)).toEqual([{ role: "parent", scopeType: "university", customRoleId: null }]);
    // A student always has a student record (rule 11), marked as imported.
    const [record] = await systemDb().select().from(students).innerJoin(users, eq(users.id, students.userId)).where(and(eq(users.email, kid), eq(students.universityId, uniId)));
    expect(record.students).toMatchObject({ source: "import", status: "active", displayName: "Kavya Kid" });
    expect(record.students.studentNo).toBeTruthy();
    // Both roles are in the audit log under the importer's own name.
    const given = await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, uniId), eq(auditLog.action, "role.assign"), eq(auditLog.actorUserId, importer.userId)));
    expect(given.map((g) => (g.data as { role: string }).role).sort()).toEqual(["parent", "student"]);
    // Importing the same file again gives nobody a second role.
    await importPeople(importer, csv, { commit: true });
    expect(await rolesOf(kid)).toHaveLength(1);
  });

  it("the same role is refused every staff role in a file, by row, and then nothing is saved", async () => {
    const importer = await withRights("Import Clerk Two", ["people.view", "people.import"]);
    for (const [role, dept, ends] of [
      ["institute_admin", "", ""],
      ["board_owner", "", ""],
      ["accounts_fees", "", ""],
      ["hod", "CS", ""],
      ["permanent_faculty", "CS", ""],
      ["visiting_faculty", "CS", "2031-03-31"],
      ["alumni", "", ""],
    ]) {
      const [kid, staff] = [mail("kid"), mail(role)];
      const csv = `name,email,role,department,access_ends\nFine Student,${kid},student,,\nSneaky Staff,${staff},${role},${dept},${ends}`;
      for (const commit of [false, true]) {
        const res = await importPeople(importer, csv, { commit });
        expect([role, res.errors, res.saved]).toEqual([role, 1, 0]);
        expect(res.rows[0]).toMatchObject({ line: 2, ok: true });
        expect(res.rows[1]).toMatchObject({ line: 3, ok: false, error: expect.stringMatching(/^Your role can import students and parents only\. /) });
      }
      // One wrong row saves nothing: not the staff role, and not the student beside it.
      expect(await rolesOf(staff)).toEqual([]);
      expect(await rolesOf(kid)).toEqual([]);
    }
  });

  it("a custom role with the parent-link right links a parent", async () => {
    const linker = await withRights("Parent Desk", ["people.view", "people.parents"]);
    const student = await person("Linked Lata", "student", { universityId: uniId });
    const email = mail("papa");
    const parentId = await linkParent(linker, { studentUserId: student.user.id, parentEmail: email, parentName: "Prakash Papa" });
    expect(await rolesOf(email)).toEqual([{ role: "parent", scopeType: "university", customRoleId: null }]);
    expect(await systemDb().select().from(parentLinks).where(and(eq(parentLinks.parentUserId, parentId), eq(parentLinks.studentUserId, student.user.id)))).toHaveLength(1);
    const parent = await loadActor(parentId, uniId);
    await expect(studentTimetable(parent, undefined, student.user.id)).resolves.toHaveProperty("sessions");
    // Linking the same parent to a second child reuses their role.
    const sibling = await person("Linked Lalit", "student", { universityId: uniId });
    await expect(linkParent(linker, { studentUserId: sibling.user.id, parentEmail: email, parentName: "Prakash Papa" })).resolves.toBe(parentId);
    expect(await rolesOf(email)).toHaveLength(1);
  });

  it("each right opens its own job only, and neither gives roles any other way", async () => {
    const importer = await withRights("Import Only", ["people.view", "people.import"]);
    const linker = await withRights("Link Only", ["people.view", "people.parents"]);
    const student = await person("Guarded Gita", "student", { universityId: uniId });
    const csv = `name,email,role\nNew Student,${mail("s")},student`;
    await expect(linkParent(importer, { studentUserId: student.user.id, parentEmail: mail("p"), parentName: "Some Parent" })).rejects.toThrow(/access/);
    await expect(importPeople(linker, csv, { commit: true })).rejects.toThrow(/access/);
    // Outside the import and the parent link, giving a role is as closed as before: even the two learner roles.
    const stranger = await makeUser("Stranger Sam");
    for (const actor of [importer, linker]) {
      for (const role of ["student", "parent", "institute_admin", "accounts_fees"] as const) {
        await expect(assignRole(actor, { userId: stranger.id, role })).rejects.toThrow("You can only add faculty to your own department.");
        await expect(addPerson(actor, { name: "Added Person", email: mail("add"), role })).rejects.toThrow();
      }
    }
    expect(await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, stranger.id), isNull(roleAssignments.revokedAt)))).toEqual([]);
  });

  it("a custom role with neither right is refused both jobs", async () => {
    const viewer = await withRights("People Viewer", ["people.view"]);
    const student = await person("Plain Pia", "student", { universityId: uniId });
    const email = mail("nobody");
    await expect(importPeople(viewer, `name,email,role\nNo One,${email},student`, { commit: true })).rejects.toThrow(/access/);
    await expect(importPeople(viewer, `name,email,role\nNo One,${email},student`, { commit: false })).rejects.toThrow(/access/);
    await expect(linkParent(viewer, { studentUserId: student.user.id, parentEmail: email, parentName: "No One" })).rejects.toThrow(/access/);
    expect(await rolesOf(email)).toEqual([]);
  });

  it("an Institute Admin still imports every role and links parents, as before", async () => {
    const [kid, mum, teacher, clerk, head] = [mail("kid"), mail("mum"), mail("teacher"), mail("clerk"), mail("head")];
    const csv = `name,email,role,department\nAdmin Kid,${kid},student,\nAdmin Mum,${mum},parent,\nAdmin Teacher,${teacher},permanent_faculty,CS\nAdmin Clerk,${clerk},accounts_fees,\nAdmin Head,${head},institute_admin,`;
    expect(await importPeople(admin, csv, { commit: true })).toMatchObject({ total: 5, errors: 0, saved: 5 });
    const given = await systemDb()
      .select({ email: users.email, role: roleAssignments.role })
      .from(roleAssignments)
      .innerJoin(users, eq(users.id, roleAssignments.userId))
      .where(and(inArray(users.email, [kid, mum, teacher, clerk, head]), eq(roleAssignments.universityId, uniId)));
    expect(given.map((g) => g.role).sort()).toEqual(["accounts_fees", "institute_admin", "parent", "permanent_faculty", "student"]);
    const student = await person("Admin Linked", "student", { universityId: uniId });
    await expect(linkParent(admin, { studentUserId: student.user.id, parentEmail: mail("guardian"), parentName: "Gauri Guardian" })).resolves.toEqual(expect.any(String));
  });
});
