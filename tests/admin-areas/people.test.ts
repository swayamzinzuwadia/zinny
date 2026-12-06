/**
 * People completed (admin redesign part 12a): a staff role changes in one step and never leaves
 * anyone with no role, a role's end date changes, staff are one list, announcements are kept in
 * the new core table `announcements`, Admissions' queues add up to the People badge, and the
 * student page's tabs come from the modules through adminStudentTabs.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { announcements, auditLog, roleAssignments } from "@/db/schema";
import type { Actor } from "@/server/core";
import { adminStudentTabs, admissionsQueues } from "@/server/registry";
import { addStudentsToBatch, listAnnouncements, sendAnnouncement } from "@/server/services/daily";
import { changeRole, listStaff, removeStaff, setRoleEnd, staffMember } from "@/server/services/users";
import { loadActor } from "@/server/actor";
import { universityLite, withTenant } from "@/server/core";
import { admissionsWaiting, queuesFor } from "@/app/[uni]/admin/users/admissions/queues";
import { createBatch } from "@/server/services/batches";
import { expectTenantIsolated } from "../helpers/isolation";
import { makeDepartment, makeUser, person, setupCourse, slots } from "../fixtures";

afterAll(closeDb);

type World = Awaited<ReturnType<typeof setupCourse>>;
let w: World;
let teacherId: string;
let otherDeptHod: Actor;
let boardId: string;

const live = (userId: string, universityId: string) =>
  systemDb()
    .select({ id: roleAssignments.id, role: roleAssignments.role, departmentId: roleAssignments.departmentId, endsAt: roleAssignments.endsAt })
    .from(roleAssignments)
    .where(and(eq(roleAssignments.userId, userId), eq(roleAssignments.universityId, universityId), isNull(roleAssignments.revokedAt)));

beforeAll(async () => {
  w = await setupCourse({ name: "People Areas U" });
  const t = await person("Tara Teacher", "permanent_faculty", { universityId: w.uni.id, departmentId: w.dept.id });
  teacherId = t.user.id;
  const other = await makeDepartment(w.uni.id, "ME", "Mechanical");
  otherDeptHod = await (await person("Other Hod", "hod", { universityId: w.uni.id, departmentId: other.id })).actor();
  boardId = (await person("Bina Board", "board_owner", { universityId: w.uni.id })).user.id;
});

describe("changeRole", () => {
  it("gives the new role and takes the old one back together, so they keep exactly one", async () => {
    const [old] = await live(teacherId, w.uni.id);
    const endsAt = new Date(Date.now() + 40 * 86_400_000);
    const a = await changeRole(w.admin, old.id, { role: "visiting_faculty", departmentId: w.dept.id, endsAt });
    const now = await live(teacherId, w.uni.id);
    expect(now.map((r) => r.role)).toEqual(["visiting_faculty"]);
    expect(now[0].id).toBe(a.id);
    const [log] = await systemDb().select().from(auditLog).where(and(eq(auditLog.action, "role.change"), eq(auditLog.entityId, a.id)));
    expect(log.data).toMatchObject({ userId: teacherId, from: { role: "permanent_faculty" }, to: { role: "visiting_faculty" } });
  });

  it("changes nothing when the new role is refused, so nobody is ever left with no role", async () => {
    const before = await live(teacherId, w.uni.id);
    // A visiting teacher needs an end date: the new half fails, the old half must not happen either.
    await expect(changeRole(w.admin, before[0].id, { role: "visiting_faculty", departmentId: w.dept.id, endsAt: null })).rejects.toThrow(/end date/);
    // An admin role is given across the institute, not in a department.
    await expect(changeRole(w.admin, before[0].id, { role: "institute_admin", departmentId: w.dept.id })).rejects.toThrow();
    expect(await live(teacherId, w.uni.id)).toEqual(before);
  });

  it("lets a HOD change faculty in their own department only, and only into faculty roles", async () => {
    const [cur] = await live(teacherId, w.uni.id);
    await expect(changeRole(otherDeptHod, cur.id, { role: "permanent_faculty", departmentId: w.dept.id })).rejects.toThrow(/access|own department/i);
    await expect(changeRole(w.hod, cur.id, { role: "board_owner" })).rejects.toThrow(/own department|faculty/i);
    await changeRole(w.hod, cur.id, { role: "permanent_faculty", departmentId: w.dept.id });
    expect((await live(teacherId, w.uni.id)).map((r) => r.role)).toEqual(["permanent_faculty"]);
    // Not an Institute Admin's or the Board's role.
    const [board] = await live(boardId, w.uni.id);
    await expect(changeRole(w.hod, board.id, { role: "permanent_faculty", departmentId: w.dept.id })).rejects.toThrow();
  });

  it("never changes your own Institute Admin role", async () => {
    const [mine] = await live(w.admin.userId, w.uni.id);
    await expect(changeRole(w.admin, mine.id, { role: "board_owner" })).rejects.toThrow(/your own admin role/);
    expect((await live(w.admin.userId, w.uni.id)).map((r) => r.role)).toEqual(["institute_admin"]);
  });
});

describe("setRoleEnd", () => {
  it("sets a visiting teacher's last day; a HOD of another department, and a missing date, are refused", async () => {
    const v = await person("Vera Visiting", "visiting_faculty", { universityId: w.uni.id, departmentId: w.dept.id }, new Date(Date.now() + 5 * 86_400_000));
    const [role] = await live(v.user.id, w.uni.id);
    const later = new Date(Date.now() + 60 * 86_400_000);
    await setRoleEnd(w.hod, role.id, later);
    expect((await live(v.user.id, w.uni.id))[0].endsAt?.getTime()).toBe(later.getTime());
    await expect(setRoleEnd(otherDeptHod, role.id, later)).rejects.toThrow();
    await expect(setRoleEnd(w.admin, role.id, null)).rejects.toThrow(/end date/);
    const logged = await systemDb().select().from(auditLog).where(and(eq(auditLog.action, "role.set_end"), eq(auditLog.entityId, role.id)));
    expect(logged).toHaveLength(1);
  });
});

describe("Staff", () => {
  it("lists each person once with every staff role; a HOD sees their department's teaching staff only", async () => {
    const all = await listStaff(w.admin);
    const names = all.map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(["Admin Asha", "Hod Hema", "Faculty Farah", "Tara Teacher", "Bina Board"]));
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    expect(all.find((p) => p.name === "Bina Board")!.groups).toEqual(["admin"]);
    // Counted per person (a correlated count that once read its own id by mistake).
    expect(all.find((p) => p.name === "Faculty Farah")!.batches).toBe(1);
    expect(all.find((p) => p.name === "Bina Board")!.batches).toBe(0);
    const hodView = (await listStaff(w.hod)).map((p) => p.name);
    expect(hodView).toEqual(expect.arrayContaining(["Hod Hema", "Faculty Farah"]));
    expect(hodView).not.toContain("Bina Board");
    expect(hodView).not.toContain("Other Hod");
    await expect(staffMember(w.hod, boardId)).rejects.toThrow(/not found/i);
    expect((await staffMember(w.admin, w.facultyUserId)).batches.map((b) => b.name)).toEqual(["Weekday morning"]);
  });

  it("removes someone from the institute in one step, but never yourself", async () => {
    const leaving = await person("Leo Leaving", "permanent_faculty", { universityId: w.uni.id, departmentId: w.dept.id });
    await expect(removeStaff(w.hod, w.admin.userId)).rejects.toThrow();
    await expect(removeStaff(w.admin, w.admin.userId)).rejects.toThrow(/yourself/);
    expect(await removeStaff(w.admin, leaving.user.id)).toEqual({ removed: 1 });
    expect(await live(leaving.user.id, w.uni.id)).toEqual([]);
  });
});

describe("Announcements", () => {
  it("are kept when sent, with who sent them and how many they reached, for the people who teach those batches", async () => {
    const student = await w.student("Annie Student");
    await addStudentsToBatch(w.admin, w.batch.id, [student.userId]);
    const sent = await sendAnnouncement(w.hod, { batchIds: [w.batch.id], title: "No class on Friday", body: "We make it up on Saturday." });
    expect(sent.students).toBe(1);
    const [row] = await systemDb().select().from(announcements).where(eq(announcements.universityId, w.uni.id));
    expect(row).toMatchObject({ title: "No class on Friday", students: 1, batchIds: [w.batch.id], sentBy: w.hod.userId });
    const seen = await listAnnouncements(w.admin);
    expect(seen.map((a) => [a.title, a.sentBy, a.students, a.audience.map((x) => x.label)])).toEqual([["No class on Friday", "Hod Hema", 1, ["Data Analytics · Weekday morning"]]]);
    const faculty = await loadActor(w.facultyUserId, w.uni.id);
    expect((await listAnnouncements(faculty)).map((a) => a.title)).toEqual(["No class on Friday"]);
    // A teacher of another batch, and someone who teaches nothing, see none of it.
    const otherTeacher = await person("Owen Other", "permanent_faculty", { universityId: w.uni.id, departmentId: w.dept.id });
    await createBatch(w.hod, { courseId: w.course.id, name: "Evening", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 10, slots: slots([6], "18:00", "19:00"), faculty: [{ userId: otherTeacher.user.id, role: "permanent_faculty" }] });
    expect(await listAnnouncements(await otherTeacher.actor())).toEqual([]);
    const accounts = await (await person("Ana Accounts", "accounts_fees", { universityId: w.uni.id })).actor();
    expect(await listAnnouncements(accounts)).toEqual([]);
  });

  it("isolate each institute's announcements", async () => {
    await expectTenantIsolated(announcements, async (uni) => ({ universityId: uni.id, batchIds: [], title: "Holiday", body: "", students: 0, sentBy: (await makeUser("Iso Sender")).id }));
  });
});

describe("Admissions", () => {
  it("shows the five queues in their order, and the People badge is the sum of their counts", async () => {
    const university = await withTenant(w.admin, (tx) => universityLite(tx));
    const ctx = { uni: university.slug, href: (p: string) => `/${university.slug}${p}`, actor: w.admin, university };
    const queues = await queuesFor(ctx);
    expect(queues.map((q) => q.key)).toEqual(["paid", "join", "seat", "switch", "enquiries"]);
    expect(queues.map((q) => q.label)).toEqual(["Paid, no seat yet", "Asked to join", "Asked for a seat", "Asked to switch batch", "Enquiries"]);
    expect(await admissionsWaiting(ctx)).toBe(queues.reduce((n, q) => n + q.count, 0));
    // A HOD works in their department's queues; the website's enquiries are for website managers.
    expect(admissionsQueues(w.hod, w.uni.id).map((q) => q.key)).toEqual(["paid", "join"]);
    expect((await queuesFor({ ...ctx, actor: w.hod })).map((q) => q.key)).toEqual(["paid", "join", "seat", "switch"]);
  });
});

describe("the student page's tabs", () => {
  it("come from the modules, each shown to whoever may see it for this student", () => {
    const target = { universityId: w.uni.id, departmentIds: [w.dept.id], batchIds: [w.batch.id] };
    expect(adminStudentTabs(w.admin, target).map((t) => t.key)).toEqual(["attendance", "results", "assignments", "progress", "fees", "certificates", "xp"]);
    expect(adminStudentTabs(w.admin, target).map((t) => t.label)).toEqual(["Attendance", "Results", "Assignments", "Progress", "Fees and invoices", "Certificates", "XP and badges"]);
  });

  it("leave out what the viewer can't see: no fees for a HOD, nothing of another department's student", async () => {
    const target = { universityId: w.uni.id, departmentIds: [w.dept.id], batchIds: [w.batch.id] };
    const keys = adminStudentTabs(w.hod, target).map((t) => t.key);
    expect(keys).toContain("attendance");
    expect(keys).not.toContain("fees");
    expect(adminStudentTabs(otherDeptHod, target).map((t) => t.key)).not.toContain("attendance");
  });
});

describe("Parents", () => {
  it("lists parents with the students they follow, for people who see every student; a HOD gets none", async () => {
    const { linkParent } = await import("@/server/services/users");
    const { listParentsWithChildren } = await import("@/server/services/students");
    const kid = await w.student("Kiran Kid");
    await linkParent(w.admin, { studentUserId: kid.userId, parentEmail: `parent.${Date.now()}@test.zinny`, parentName: "Priya Parent" });
    const rows = await listParentsWithChildren(w.admin);
    const priya = rows.find((r) => r.name === "Priya Parent")!;
    expect(priya.children.map((c) => c.name)).toEqual(["Kiran Kid"]);
    expect(await listParentsWithChildren(w.hod)).toEqual([]);
  });
});
