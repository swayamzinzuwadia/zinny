/**
 * The student record and the student ID (v2 first release, step 1, part 1).
 */
import { afterAll, describe, expect, it } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, roleAssignments, studentNoCounters, students, universities, users } from "@/db/schema";
import { loadActor } from "@/server/actor";
import { systemActorFor } from "@/server/actor";
import { withTenant } from "@/server/tenant";
import {
  ensureStudentRecordTx,
  eraseStudentRecordTx,
  formatStudentNo,
  getStudent,
  getStudentByNo,
  getStudentBySourceRef,
  getStudentOfUser,
  listStudents,
  setStudentNoPrefix,
  updateStudent,
} from "@/server/core";
import { addStudentToBatch } from "@/server/services/enrolment";
import { addStudentQuickly } from "@/server/services/daily";
import { ensureStudentRoleTx } from "@/server/services/students";
import { addPerson, graduate, importPeople } from "@/server/services/users";
import { getJoinSettings, joinWithCode, setJoinMode, decideJoinRequest } from "@/modules/identity/joining";
import { applyBackfill } from "../../scripts/db-push";
import { expectTenantIsolated } from "../helpers/isolation";
import { eventsOfType } from "../helpers/events";
import { grant, makeDepartment, makeUniversity, makeUser, person, setupCourse } from "../fixtures";

afterAll(() => closeDb());

const YY = String(new Date().getFullYear()).slice(2);
const recordOf = async (universityId: string, userId: string) =>
  (await systemDb().select().from(students).where(and(eq(students.universityId, universityId), eq(students.userId, userId))))[0];

/** A person holding the student role at `uniId`, with the institute's record made the way services make it. */
async function enrolledStudent(uniId: string, name: string, source: "staff" | "website" | "import" = "staff") {
  const p = await person(name, "student", { universityId: uniId });
  const sys = systemActorFor(uniId);
  const { student } = await withTenant(sys, (tx) => ensureStudentRecordTx(tx, sys, p.user.id, { source }));
  return { user: p.user, actor: p.actor, student };
}

describe("tenant isolation", () => {
  it("students is isolated", () =>
    expectTenantIsolated(students, async (uni) => {
      const u = await makeUser("Isolated Ira");
      return { universityId: uni.id, userId: u.id, studentNo: `TU/${YY}/${Math.floor(Math.random() * 1e9)}`, displayName: "Isolated Ira", source: "staff" as const };
    }));

  it("student_no_counters is isolated", () =>
    expectTenantIsolated(studentNoCounters, (uni) => ({ universityId: uni.id, year: String(10 + Math.floor(Math.random() * 89)), lastSeq: 3 })));
});

describe("the student ID", () => {
  it("is prefix, two-digit year and a running number of four digits or more", () => {
    expect(formatStudentNo("SCC", "26", 42)).toBe("SCC/26/0042");
    expect(formatStudentNo("SCC", "26", 12345)).toBe("SCC/26/12345");
  });

  it("starts from the invoice prefix, runs without gaps, and is given once per person", async () => {
    const uni = await makeUniversity("ID University");
    const sys = systemActorFor(uni.id);
    const a = await person("Anu First", "student", { universityId: uni.id });
    const b = await person("Bala Second", "student", { universityId: uni.id });
    const first = await withTenant(sys, (tx) => ensureStudentRecordTx(tx, sys, a.user.id, { source: "staff" }));
    const again = await withTenant(sys, (tx) => ensureStudentRecordTx(tx, sys, a.user.id, { source: "website" }));
    const second = await withTenant(sys, (tx) => ensureStudentRecordTx(tx, sys, b.user.id, { source: "import" }));
    expect(first.created).toBe(true);
    expect(first.student.studentNo).toBe(`TU/${YY}/0001`);
    expect(again.created).toBe(false);
    expect(again.student).toMatchObject({ id: first.student.id, studentNo: `TU/${YY}/0001`, source: "staff" });
    expect(second.student.studentNo).toBe(`TU/${YY}/0002`);
    // The name and contact start as a copy of the login's.
    expect(first.student).toMatchObject({ displayName: a.user.name, contactEmail: a.user.email, status: "active", extra: {} });
  });

  it("two requests for the same new student give one record and waste no number", async () => {
    const uni = await makeUniversity("Race University");
    const sys = systemActorFor(uni.id);
    const a = await person("Race Rani", "student", { universityId: uni.id });
    const b = await person("Next Nikhil", "student", { universityId: uni.id });
    const both = await Promise.all([1, 2, 3].map(() => withTenant(sys, (tx) => ensureStudentRecordTx(tx, sys, a.user.id, { source: "staff" }))));
    expect(both.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(both.map((r) => r.student.id)).size).toBe(1);
    const next = await withTenant(sys, (tx) => ensureStudentRecordTx(tx, sys, b.user.id, { source: "staff" }));
    expect(next.student.studentNo).toBe(`TU/${YY}/0002`);
  });

  it("an admin sets the prefix for IDs given from now on; a HOD can't, and a bad prefix is refused", async () => {
    const { uni, admin, hod } = await setupCourse({ name: "Prefix University" });
    const before = await enrolledStudent(uni.id, "Before Bina");
    await expect(setStudentNoPrefix(hod, "SCC")).rejects.toMatchObject({ code: "forbidden" });
    await expect(setStudentNoPrefix(admin, "TOOLONG7")).rejects.toThrow(/1 to 6 letters or digits/);
    await expect(setStudentNoPrefix(admin, "S-C")).rejects.toThrow(/1 to 6 letters or digits/);
    expect(await setStudentNoPrefix(admin, " scc ")).toEqual({ prefix: "SCC", changed: true });
    expect(await setStudentNoPrefix(admin, "SCC")).toEqual({ prefix: "SCC", changed: false });
    const after = await enrolledStudent(uni.id, "After Arun");
    expect(before.student.studentNo).toBe(`TU/${YY}/0001`);
    expect(after.student.studentNo).toBe(`SCC/${YY}/0002`);
    // Nobody is renumbered, and the invoice prefix is untouched.
    expect((await recordOf(uni.id, before.user.id)).studentNo).toBe(`TU/${YY}/0001`);
    const [u] = await systemDb().select().from(universities).where(eq(universities.id, uni.id));
    expect(u).toMatchObject({ invoicePrefix: "TU", studentNoPrefix: "SCC" });
    const logged = await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, uni.id), eq(auditLog.action, "settings.student_no_prefix")));
    expect(logged).toHaveLength(1);
  });
});

describe("a record is made wherever a person becomes a student", () => {
  it("staff adding a student under Users: source staff, with a student.created event and an audit entry", async () => {
    const { uni, admin } = await setupCourse({ name: "Staff Add University" });
    const userId = await addPerson(admin, { name: "Staff Sana", email: `sana.${Date.now()}@test.zinny`, role: "student" });
    const rec = await recordOf(uni.id, userId);
    expect(rec).toMatchObject({ source: "staff", status: "active", displayName: "Staff Sana", studentNo: `TU/${YY}/0001` });
    const events = (await eventsOfType("student.created", uni.id)).filter((e) => (e.payload as { userId: string }).userId === userId);
    expect(events).toHaveLength(1);
    expect(events[0].payload).toEqual({ studentId: rec.id, userId, studentNo: rec.studentNo, source: "staff" });
    const logged = await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, uni.id), eq(auditLog.action, "student.create"), eq(auditLog.entityId, rec.id)));
    expect(logged).toHaveLength(1);
  });

  it("a teacher added under Users gets no student record", async () => {
    const { uni, admin, dept } = await setupCourse({ name: "No Record University" });
    const userId = await addPerson(admin, { name: "Teacher Tanvi", email: `tanvi.${Date.now()}@test.zinny`, role: "permanent_faculty", departmentId: dept.id });
    expect(await recordOf(uni.id, userId)).toBeUndefined();
  });

  it("a CSV import: source import, in file order", async () => {
    const { uni, admin } = await setupCourse({ name: "Import University" });
    const t = Date.now();
    const res = await importPeople(admin, `name,email,role\nIma One,ima.${t}@test.zinny,student\nIvan Two,ivan.${t}@test.zinny,student\nBoard Bo,bo.${t}@test.zinny,board_owner`, { commit: true });
    expect(res.saved).toBe(3);
    const rows = await systemDb().select().from(students).where(eq(students.universityId, uni.id)).orderBy(asc(students.studentNo));
    expect(rows.map((r) => [r.displayName, r.source, r.studentNo])).toEqual([
      ["Ima One", "import", `TU/${YY}/0001`],
      ["Ivan Two", "import", `TU/${YY}/0002`],
    ]);
  });

  it("the dashboard's quick add: source staff, and adding the same person again makes no second record", async () => {
    const { uni, admin, batch } = await setupCourse({ name: "Quick Add University" });
    const email = `quick.${Date.now()}@test.zinny`;
    const first = await addStudentQuickly(admin, { name: "Quick Qadir", email, batchId: batch.id });
    if (first.status !== "added") throw new Error("expected the student to be added");
    expect(await recordOf(uni.id, first.userId)).toMatchObject({ source: "staff", studentNo: `TU/${YY}/0001` });
    await expect(addStudentQuickly(admin, { name: "Quick Qadir", email, batchId: batch.id })).resolves.toBeDefined();
    expect(await systemDb().select().from(students).where(eq(students.universityId, uni.id))).toHaveLength(1);
  });

  it("joining with the institute's code: source joining_code, at once or when the request is accepted", async () => {
    const { uni, admin, dept } = await setupCourse({ name: "Code University" });
    const { code } = await getJoinSettings(admin);
    const asked = await makeUser("Asked Asha");
    const r = await joinWithCode(asked.id, { code, departmentId: dept.id });
    if (r.status !== "requested") throw new Error("expected a request");
    expect(await recordOf(uni.id, asked.id)).toBeUndefined();
    await decideJoinRequest(admin, r.requestId, { accept: true, departmentIds: [dept.id] });
    expect(await recordOf(uni.id, asked.id)).toMatchObject({ source: "joining_code", studentNo: `TU/${YY}/0001` });

    await setJoinMode(admin, "instant");
    const instant = await makeUser("Instant Inaya");
    await joinWithCode(instant.id, { code, departmentId: dept.id });
    expect(await recordOf(uni.id, instant.id)).toMatchObject({ source: "joining_code", studentNo: `TU/${YY}/0002` });
  });

  it("a person who is already a student keeps their record and source when added again another way", async () => {
    const { uni, admin } = await setupCourse({ name: "Keep Source University" });
    const s = await enrolledStudent(uni.id, "Website Wasim", "website");
    await withTenant(admin, (tx) => ensureStudentRoleTx(tx, admin, s.user.id));
    expect(await recordOf(uni.id, s.user.id)).toMatchObject({ id: s.student.id, source: "website" });
  });

  it("graduation marks the record as alumni", async () => {
    const { uni, admin } = await setupCourse({ name: "Graduate University" });
    const s = await enrolledStudent(uni.id, "Grad Gita");
    await graduate(admin, s.user.id);
    expect(await recordOf(uni.id, s.user.id)).toMatchObject({ status: "alumni", studentNo: s.student.studentNo });
  });
});

describe("the institute's own copy of the details", () => {
  it("changing the record never writes the person's login, and says what changed", async () => {
    const { uni, admin } = await setupCourse({ name: "Own Copy University" });
    const s = await enrolledStudent(uni.id, "Login Leela");
    const [loginBefore] = await systemDb().select().from(users).where(eq(users.id, s.user.id));
    const after = await updateStudent(admin, s.student.id, {
      displayName: "  Leela  R.  Menon ",
      contactEmail: "Parent.Menon@Example.com",
      contactPhone: "98200 00000",
      guardianName: "R. Menon",
      guardianPhone: "9820011111",
      school: "St. Mary's",
      city: "Pune",
      extra: { board: "CBSE", referredBy: "Website form" },
      sourceRef: "wp-1042",
    });
    expect(after).toMatchObject({
      displayName: "Leela R. Menon",
      contactEmail: "parent.menon@example.com",
      contactPhone: "98200 00000",
      guardianName: "R. Menon",
      school: "St. Mary's",
      city: "Pune",
      extra: { board: "CBSE", referredBy: "Website form" },
      sourceRef: "wp-1042",
      studentNo: s.student.studentNo,
    });
    const [loginAfter] = await systemDb().select().from(users).where(eq(users.id, s.user.id));
    expect(loginAfter).toEqual(loginBefore);

    const [event] = (await eventsOfType("student.updated", uni.id)).filter((e) => (e.payload as { studentId: string }).studentId === s.student.id);
    expect((event.payload as { changed: string[] }).changed.sort()).toEqual(["city", "contactEmail", "contactPhone", "displayName", "extra", "guardianName", "guardianPhone", "school", "sourceRef"]);
    // The audit entry names the fields, never their values.
    const [entry] = await systemDb().select().from(auditLog).where(and(eq(auditLog.action, "student.update"), eq(auditLog.entityId, s.student.id)));
    expect(JSON.stringify(entry.data)).not.toMatch(/Menon|98200|example\.com/);

    // Saving the same details again changes nothing and emits nothing.
    await updateStudent(admin, s.student.id, { city: "Pune" });
    expect((await eventsOfType("student.updated", uni.id)).filter((e) => (e.payload as { studentId: string }).studentId === s.student.id)).toHaveLength(1);
  });

  it("a record made from the website keeps the details sent, and still leaves the login alone", async () => {
    const uni = await makeUniversity("Website University");
    const sys = systemActorFor(uni.id);
    const p = await person("Account Name", "student", { universityId: uni.id });
    const { student } = await withTenant(sys, (tx) =>
      ensureStudentRecordTx(tx, sys, p.user.id, {
        source: "website",
        sourceRef: "cust_77",
        details: { displayName: "Name On The Form", contactEmail: "form@example.com", contactPhone: "9000000001", city: "Nashik", extra: { utm: "summer" } },
      }),
    );
    expect(student).toMatchObject({ source: "website", sourceRef: "cust_77", displayName: "Name On The Form", contactEmail: "form@example.com", city: "Nashik", extra: { utm: "summer" } });
    const [login] = await systemDb().select().from(users).where(eq(users.id, p.user.id));
    expect(login).toMatchObject({ name: "Account Name", email: p.user.email, phone: null });
  });

  it("refuses a bad name or email, and a website ID another student already has", async () => {
    const { uni, admin } = await setupCourse({ name: "Validation University" });
    const a = await enrolledStudent(uni.id, "Valid Vani");
    const b = await enrolledStudent(uni.id, "Valid Vir");
    await expect(updateStudent(admin, a.student.id, { displayName: " " })).rejects.toThrow(/full name/);
    await expect(updateStudent(admin, a.student.id, { contactEmail: "not-an-email" })).rejects.toThrow(/valid email/);
    await updateStudent(admin, a.student.id, { sourceRef: "site-1" });
    await expect(updateStudent(admin, b.student.id, { sourceRef: "site-1" })).rejects.toMatchObject({ code: "source_ref_taken" });
    const sys = systemActorFor(uni.id);
    const c = await person("Valid Varun", "student", { universityId: uni.id });
    await expect(withTenant(sys, (tx) => ensureStudentRecordTx(tx, sys, c.user.id, { source: "website", sourceRef: "site-1" }))).rejects.toMatchObject({ code: "source_ref_taken" });
    // The same website ID is free at another institute.
    const other = await makeUniversity("Other Website University");
    const d = await person("Other Omar", "student", { universityId: other.id });
    const osys = systemActorFor(other.id);
    await expect(withTenant(osys, (tx) => ensureStudentRecordTx(tx, osys, d.user.id, { source: "website", sourceRef: "site-1" }))).resolves.toMatchObject({ created: true });
  });

  it("an admin changes any student; a HOD only their own department's; faculty and students nobody's", async () => {
    const { uni, admin, hod, dept, batch, facultyUserId } = await setupCourse({ name: "Edit Rights University" });
    const design = await makeDepartment(uni.id, "DES", "Design");
    const designHod = await (await person("Hod Dev", "hod", { universityId: uni.id, departmentId: design.id })).actor();
    // In Computer Science only: made before Design existed, then taken out of it.
    const s = await enrolledStudent(uni.id, "Rights Ritu");
    const { setStudentDepartments } = await import("@/server/services/students");
    await setStudentDepartments(admin, s.user.id, [dept.id]);
    await addStudentToBatch(admin, { batchId: batch.id, email: s.user.email });
    const faculty = await loadActor(facultyUserId, uni.id);

    await expect(updateStudent(admin, s.student.id, { city: "Mumbai" })).resolves.toMatchObject({ city: "Mumbai" });
    await expect(updateStudent(hod, s.student.id, { city: "Thane" })).resolves.toMatchObject({ city: "Thane" });
    await expect(updateStudent(designHod, s.student.id, { city: "Goa" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(updateStudent(faculty, s.student.id, { city: "Goa" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(updateStudent(await s.actor(), s.student.id, { city: "Goa" })).rejects.toMatchObject({ code: "forbidden" });
    expect((await recordOf(uni.id, s.user.id)).city).toBe("Thane");
  });

  it("erasure removes everything personal and keeps the student ID", async () => {
    const { uni, admin } = await setupCourse({ name: "Erase University" });
    const s = await enrolledStudent(uni.id, "Erase Esha");
    await updateStudent(admin, s.student.id, { guardianName: "Mr Shah", contactPhone: "9000000002", city: "Surat", extra: { note: "x" }, sourceRef: "wp-9" });
    await withTenant(admin, (tx) => eraseStudentRecordTx(tx, admin, s.user.id, "Erased user"));
    expect(await recordOf(uni.id, s.user.id)).toMatchObject({
      studentNo: s.student.studentNo,
      displayName: "Erased user",
      contactEmail: null,
      contactPhone: null,
      guardianName: null,
      city: null,
      extra: {},
      sourceRef: null,
      status: "left",
    });
  });
});

describe("reading student records", () => {
  it("finds one student by id, by student ID and by the website's ID", async () => {
    const { uni, admin } = await setupCourse({ name: "Lookup University" });
    const s = await enrolledStudent(uni.id, "Lookup Lata", "website");
    await updateStudent(admin, s.student.id, { sourceRef: "wp-55" });
    expect((await getStudent(admin, s.student.id)).userId).toBe(s.user.id);
    expect((await getStudentByNo(admin, s.student.studentNo.toLowerCase())).id).toBe(s.student.id);
    expect((await getStudentBySourceRef(admin, "wp-55")).id).toBe(s.student.id);
    expect((await getStudentOfUser(admin, s.user.id))?.id).toBe(s.student.id);
    await expect(getStudentByNo(admin, "TU/00/9999")).rejects.toMatchObject({ code: "not_found" });
    await expect(getStudentBySourceRef(admin, "nope")).rejects.toMatchObject({ code: "not_found" });
    // Another institute's admin can't read it, by any key.
    const other = await setupCourse({ name: "Lookup Other University" });
    await expect(getStudent(other.admin, s.student.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(getStudentByNo(other.admin, s.student.studentNo)).rejects.toMatchObject({ code: "not_found" });
    await expect(getStudentBySourceRef(other.admin, "wp-55")).rejects.toMatchObject({ code: "not_found" });
  });

  it("the list and single reads follow reach: admin all, HOD their department, faculty their batch, a student only themself", async () => {
    const { uni, admin, hod, dept, batch, facultyUserId } = await setupCourse({ name: "Reach University" });
    const design = await makeDepartment(uni.id, "DES", "Design");
    const designHod = await (await person("Hod Dev", "hod", { universityId: uni.id, departmentId: design.id })).actor();
    const { setStudentDepartments } = await import("@/server/services/students");
    const inBatch = await enrolledStudent(uni.id, "Batch Bhavna");
    const inCs = await enrolledStudent(uni.id, "Cs Chetan");
    const inDesign = await enrolledStudent(uni.id, "Design Dolly");
    await setStudentDepartments(admin, inBatch.user.id, [dept.id]);
    await setStudentDepartments(admin, inCs.user.id, [dept.id]);
    await setStudentDepartments(admin, inDesign.user.id, [design.id]);
    await addStudentToBatch(admin, { batchId: batch.id, email: inBatch.user.email });
    const faculty = await loadActor(facultyUserId, uni.id);
    const names = async (actor: Parameters<typeof listStudents>[0]) => (await listStudents(actor)).map((s) => s.displayName);

    expect(await names(admin)).toEqual(["Batch Bhavna", "Cs Chetan", "Design Dolly"]);
    expect(await names(hod)).toEqual(["Batch Bhavna", "Cs Chetan"]);
    expect(await names(designHod)).toEqual(["Design Dolly"]);
    expect(await names(faculty)).toEqual(["Batch Bhavna"]);
    expect(await names(await inCs.actor())).toEqual([]);

    await expect(getStudent(hod, inDesign.student.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(getStudent(faculty, inCs.student.id)).rejects.toMatchObject({ code: "not_found" });
    expect((await getStudent(faculty, inBatch.student.id)).id).toBe(inBatch.student.id);
    // A student reads their own record and nobody else's.
    expect((await getStudent(await inCs.actor(), inCs.student.id)).id).toBe(inCs.student.id);
    await expect(getStudent(await inCs.actor(), inBatch.student.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(getStudentByNo(await inCs.actor(), inBatch.student.studentNo)).rejects.toMatchObject({ code: "not_found" });
  });

  it("filters by status and source, and searches name, mobile, student ID and website ID", async () => {
    const { uni, admin } = await setupCourse({ name: "Search University" });
    const a = await enrolledStudent(uni.id, "Asha Kulkarni", "website");
    const b = await enrolledStudent(uni.id, "Bharat Kulkarni", "import");
    await updateStudent(admin, a.student.id, { contactPhone: "9811122233", sourceRef: "wp-700" });
    await graduate(admin, b.user.id);
    const names = async (f: Parameters<typeof listStudents>[1]) => (await listStudents(admin, f)).map((s) => s.displayName);
    expect(await names({ search: "kulkarni" })).toEqual(["Asha Kulkarni", "Bharat Kulkarni"]);
    expect(await names({ search: "98111" })).toEqual(["Asha Kulkarni"]);
    expect(await names({ search: "wp-700" })).toEqual(["Asha Kulkarni"]);
    expect(await names({ search: b.student.studentNo })).toEqual(["Bharat Kulkarni"]);
    expect(await names({ source: "website" })).toEqual(["Asha Kulkarni"]);
    expect(await names({ status: "alumni" })).toEqual(["Bharat Kulkarni"]);
    expect(await names({ search: "100%" })).toEqual([]);
    expect(await names({ limit: 1, offset: 1 })).toEqual(["Bharat Kulkarni"]);
  });
});

describe("the backfill for students from before records existed", () => {
  it("gives every existing student a record and an ID in the order they joined, and running it again changes nothing", async () => {
    const uni = await makeUniversity("Backfill University");
    await systemDb().update(universities).set({ invoicePrefix: "BF" }).where(eq(universities.id, uni.id));
    const joined = async (name: string, role: "student" | "alumni" | "individual_learner" | "board_owner", at: string) => {
      const u = await makeUser(name);
      await grant(u.id, role, { universityId: uni.id });
      await systemDb().update(roleAssignments).set({ createdAt: new Date(at) }).where(eq(roleAssignments.userId, u.id));
      return u;
    };
    // Made out of order on purpose: the IDs follow the joining dates, not the order of creation.
    const third = await joined("Third Tara", "student", "2025-06-10T10:00:00+05:30");
    const first = await joined("First Farid", "alumni", "2024-07-01T10:00:00+05:30");
    const second = await joined("Second Sia", "student", "2025-01-02T00:30:00+05:30");
    const buyer = await joined("Buyer Bela", "individual_learner", "2025-08-01T10:00:00+05:30");
    const staff = await joined("Board Bina", "board_owner", "2024-01-01T10:00:00+05:30");
    const gone = await joined("Gone Gopal", "student", "2024-02-01T10:00:00+05:30");
    await systemDb().update(roleAssignments).set({ revokedAt: new Date() }).where(eq(roleAssignments.userId, gone.id));
    // Someone who joined with the code, by the audit trail the join left.
    await systemDb().insert(auditLog).values({ universityId: uni.id, actorUserId: second.id, action: "user.join_code", entity: "user", entityId: second.id });

    await applyBackfill(process.env.DATABASE_URL_OWNER!);
    const rows = async () => systemDb().select().from(students).where(eq(students.universityId, uni.id)).orderBy(asc(students.studentNo));
    const made = await rows();
    expect(made.map((r) => [r.studentNo, r.displayName, r.source, r.status])).toEqual([
      ["BF/24/0001", "First Farid", "staff", "alumni"],
      ["BF/25/0001", "Second Sia", "joining_code", "active"],
      ["BF/25/0002", "Third Tara", "staff", "active"],
      ["BF/25/0003", "Buyer Bela", "marketplace", "active"],
    ]);
    expect(made.find((r) => r.userId === third.id)).toMatchObject({ contactEmail: third.email });
    expect(made.some((r) => r.userId === staff.id || r.userId === gone.id)).toBe(false);
    expect(buyer.id && first.id).toBeTruthy();

    await applyBackfill(process.env.DATABASE_URL_OWNER!);
    expect(await rows()).toEqual(made);
    // The next student added the usual way carries on from the backfilled numbers.
    const next = await enrolledStudent(uni.id, "Next Naina");
    expect(next.student.studentNo).toBe(YY === "25" ? "BF/25/0004" : `BF/${YY}/0001`);
  });
});
