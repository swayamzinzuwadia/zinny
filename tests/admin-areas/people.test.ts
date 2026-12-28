/**
 * People completed (admin redesign part 12a): a staff role changes in one step and never leaves
 * anyone with no role, a role's end date changes, staff are one list, announcements are kept in
 * the new core table `announcements`, Admissions' queues add up to the People badge, and the
 * student page's tabs come from the modules through adminStudentTabs.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { announcements, auditLog, notifications, roleAssignments, universities } from "@/db/schema";
import type { Actor } from "@/server/core";
import { adminStudentTabs, admissionsQueues } from "@/server/registry";
import { addStudentsToBatch, listAnnouncements, sendAnnouncement } from "@/server/services/daily";
import { changeRole, listStaff, removeStaff, revokeRole, roleEndOn, setRoleEnd, staffMember, teachersForDepartment } from "@/server/services/users";
import { startSupport } from "@/modules/zinny-team-panel/services/support";
import { team } from "../zinny-team-panel/helpers";
import { applyBackfill } from "../../scripts/db-push";
import { loadActor } from "@/server/actor";
import { admissionsInReach, areaCtx, areasFor } from "@/server/authz/menu";
import { systemActorFor, universityLite, withTenant } from "@/server/core";
import { isActive } from "@/server/authz/engine";
import { addDays, endOfDayIn, formatDate, instantIn, todayIn } from "@/server/lib/dates";
import { admissionsWaiting, queuesFor } from "@/app/[uni]/admin/users/admissions/queues";
import { assignFaculty, createBatch, facultyExpiryAlerts, getBatchDetail, newBatchOptions, removeFaculty } from "@/server/services/batches";
import { expectTenantIsolated } from "../helpers/isolation";
import { grant, makeDepartment, makeUser, person, setupCourse, slots } from "../fixtures";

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

describe("a role's last day is a day in the institute's own time zone", () => {
  const instituteIn = async (name: string, timezone: string) => {
    const s = await setupCourse({ name });
    await systemDb().update(universities).set({ timezone }).where(eq(universities.id, s.uni.id));
    return s;
  };

  it("works out the end of a day where the institute is, whatever the season", () => {
    expect(endOfDayIn("2031-01-05", "Asia/Kolkata").toISOString()).toBe("2031-01-05T18:29:59.000Z");
    expect(endOfDayIn("2031-01-05", "America/New_York").toISOString()).toBe("2031-01-06T04:59:59.000Z");
    // Daylight saving: New York is four hours behind in July, Auckland twelve ahead.
    expect(endOfDayIn("2031-07-05", "America/New_York").toISOString()).toBe("2031-07-06T03:59:59.000Z");
    expect(endOfDayIn("2031-01-05", "Pacific/Auckland").toISOString()).toBe("2031-01-05T10:59:59.000Z");
    expect(endOfDayIn("2031-07-05", "Pacific/Auckland").toISOString()).toBe("2031-07-05T11:59:59.000Z");
    // The days the clocks change in New York.
    expect(endOfDayIn("2031-03-09", "America/New_York").toISOString()).toBe("2031-03-10T03:59:59.000Z");
    expect(endOfDayIn("2031-11-02", "America/New_York").toISOString()).toBe("2031-11-03T04:59:59.000Z");
    for (const bad of ["", "5 Jan", "2031-02-30", "2031-13-01", "2031-1-5"]) expect(Number.isNaN(endOfDayIn(bad, "Asia/Kolkata").getTime()), bad).toBe(true);
  });

  it("ends access at the end of the chosen day where the institute is, and reads back as that day", async () => {
    for (const [timezone, ends] of [
      ["Asia/Kolkata", "2031-01-05T18:29:59.000Z"],
      ["America/New_York", "2031-01-06T04:59:59.000Z"],
      ["Pacific/Auckland", "2031-01-05T10:59:59.000Z"],
    ] as const) {
      const s = await instituteIn(`Role End ${timezone}`, timezone);
      const end = await roleEndOn(s.admin, "2031-01-05");
      expect(end?.toISOString(), timezone).toBe(ends);
      expect(todayIn(timezone, end!), timezone).toBe("2031-01-05");

      const v = await person("Vik Visiting", "visiting_faculty", { universityId: s.uni.id, departmentId: s.dept.id }, new Date(Date.now() + 86_400_000));
      const [role] = await live(v.user.id, s.uni.id);
      await setRoleEnd(s.hod, role.id, end);
      const held = (await loadActor(v.user.id, s.uni.id)).assignments.find((a) => a.role === "visiting_faculty")!;
      // Still in at 11 pm on 5 Jan there; out a minute into 6 Jan.
      expect(isActive(held, instantIn("2031-01-05", "23:00", timezone)), timezone).toBe(true);
      expect(isActive(held, instantIn("2031-01-06", "00:01", timezone)), timezone).toBe(false);
    }
  });

  it("has no end without a day, and refuses something that isn't a day", async () => {
    expect(await roleEndOn(w.admin, "")).toBeNull();
    expect(await roleEndOn(w.admin, null)).toBeNull();
    await expect(roleEndOn(w.admin, "5 Jan 2031")).rejects.toThrow(/last day of access/);
    await expect(roleEndOn(w.admin, "2031-02-30")).rejects.toThrow(/last day of access/);
  });

  it("shows the chosen day wherever a visiting teacher's last day is read", async () => {
    const timezone = "America/New_York";
    const s = await instituteIn("Role End Readers", timezone);
    const day = addDays(todayIn(timezone), 5);
    const end = endOfDayIn(day, timezone);
    const v = await person("Nia Visiting", "visiting_faculty", { universityId: s.uni.id, departmentId: s.dept.id }, end);
    // The New batch sheet and the Add teacher sheet offer her with her last day.
    expect((await newBatchOptions(s.hod)).departments.flatMap((d) => d.staff).find((t) => t.id === v.user.id)?.endsOn).toBe(day);
    expect((await teachersForDepartment(s.hod, s.dept.id)).find((t) => t.id === v.user.id)?.endsOn).toBe(day);
    // She becomes the batch's only teacher, so the batch is about to have nobody.
    const onBatch = await assignFaculty(s.hod, s.batch.id, { userId: v.user.id, role: "visiting_faculty", endsAt: end });
    expect(todayIn(timezone, onBatch.endsAt!)).toBe(day);
    // The batch's own page lists her "until" that day.
    expect((await getBatchDetail(s.hod, s.batch.id)).faculty.map((f) => [f.name, f.endsOn])).toEqual([["Faculty Farah", null], ["Nia Visiting", day]]);
    await removeFaculty(s.hod, s.batch.id, s.facultyUserId);
    const alerts = await facultyExpiryAlerts(systemActorFor(s.uni.id), 14);
    expect(alerts.map((a) => a.lastAccessEnds.toISOString())).toEqual([end.toISOString()]);
    const [note] = await systemDb().select().from(notifications).where(and(eq(notifications.universityId, s.uni.id), eq(notifications.kind, "batch.faculty_expiring")));
    expect(note.body).toBe(`Visiting faculty access ends on ${formatDate(day)}, before the batch ends on ${formatDate(s.batch.endDate)}.`);
  });
});

describe("the fill-in for last days kept as the end of the day in India", () => {
  it("moves them to the end of the same day where the institute is, once, and leaves India and other times alone", async () => {
    const ends = async (timezone: string, endsAt: Date) => {
      const s = await setupCourse({ name: `Role End Fill-in ${timezone}` });
      await systemDb().update(universities).set({ timezone }).where(eq(universities.id, s.uni.id));
      const v = await person("Old Visiting", "visiting_faculty", { universityId: s.uni.id, departmentId: s.dept.id }, endsAt);
      return async () => (await live(v.user.id, s.uni.id))[0].endsAt!.toISOString();
    };
    // The way they were kept: 5 Jan 2031, to the end of the day in India.
    const old = new Date("2031-01-05T23:59:59+05:30");
    const newYork = await ends("America/New_York", old);
    const auckland = await ends("Pacific/Auckland", old);
    const india = await ends("Asia/Kolkata", old);
    // Already the end of 5 Jan in New York, and a role ended by hand at some other time.
    const already = await ends("America/New_York", endOfDayIn("2031-01-05", "America/New_York"));
    const byHand = await ends("America/New_York", new Date("2031-01-05T09:12:44Z"));

    for (let run = 0; run < 2; run++) {
      await applyBackfill(process.env.DATABASE_URL_OWNER!);
      expect(await newYork()).toBe("2031-01-06T04:59:59.000Z");
      expect(await auckland()).toBe("2031-01-05T10:59:59.000Z");
      expect(await india()).toBe("2031-01-05T18:29:59.000Z");
      expect(await already()).toBe("2031-01-06T04:59:59.000Z");
      expect(await byHand()).toBe("2031-01-05T09:12:44.000Z");
    }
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

  it("lists each person's roles by rank, so a HOD's role comes before their faculty role", async () => {
    const both = await person("Rhea Ranked", "permanent_faculty", { universityId: w.uni.id, departmentId: w.dept.id });
    await grant(both.user.id, "hod", { universityId: w.uni.id, departmentId: w.dept.id });
    await grant(both.user.id, "board_owner", { universityId: w.uni.id });
    const row = (await listStaff(w.admin)).find((p) => p.id === both.user.id)!;
    expect(row.roles.map((r) => r.role)).toEqual(["board_owner", "hod", "permanent_faculty"]);
    expect((await listStaff(w.hod)).find((p) => p.id === both.user.id)!.roles[0].role).toBe("hod");
  });

  it("removes someone from the institute in one step, but never yourself", async () => {
    const leaving = await person("Leo Leaving", "permanent_faculty", { universityId: w.uni.id, departmentId: w.dept.id });
    await expect(removeStaff(w.hod, w.admin.userId)).rejects.toThrow();
    await expect(removeStaff(w.admin, w.admin.userId)).rejects.toThrow(/yourself/);
    expect(await removeStaff(w.admin, leaving.user.id)).toEqual({ removed: 1, kept: [] });
    expect(await live(leaving.user.id, w.uni.id)).toEqual([]);
  });
});

describe("removeStaff by a HOD", () => {
  it("takes back only the faculty roles in their department and says what stays", async () => {
    const both = await person("Bea Both", "permanent_faculty", { universityId: w.uni.id, departmentId: w.dept.id });
    await grant(both.user.id, "board_owner", { universityId: w.uni.id });
    expect(await removeStaff(w.hod, both.user.id)).toEqual({ removed: 1, kept: ["Board or owner"] });
    expect((await live(both.user.id, w.uni.id)).map((r) => r.role)).toEqual(["board_owner"]);
    // Nothing of theirs is the HOD's to take back: refused, nothing changes.
    await expect(removeStaff(w.hod, both.user.id)).rejects.toThrow(/Ask an Institute Admin/);
    await expect(removeStaff(otherDeptHod, w.facultyUserId)).rejects.toThrow();
    expect((await live(both.user.id, w.uni.id)).map((r) => r.role)).toEqual(["board_owner"]);
  });
});

describe("changeRole keeps the scope unless someone picks a wider one", () => {
  it("keeps a batch-scoped role on its batch, and widens it only when asked", async () => {
    const b = await person("Bharti Batch", "permanent_faculty", { universityId: w.uni.id, batchId: w.batch.id });
    const [cur] = await live(b.user.id, w.uni.id);
    const later = new Date(Date.now() + 30 * 86_400_000);
    const kept = await changeRole(w.admin, cur.id, { role: "visiting_faculty", batchId: w.batch.id, endsAt: later });
    expect([kept.scopeType, kept.batchId]).toEqual(["batch", w.batch.id]);
    // The batch's department reaches further than the batch: refused without the flag, nothing changes.
    await expect(changeRole(w.admin, kept.id, { role: "permanent_faculty", departmentId: w.dept.id })).rejects.toThrow(/reach further/);
    expect((await live(b.user.id, w.uni.id)).map((r) => r.id)).toEqual([kept.id]);
    const wide = await changeRole(w.admin, kept.id, { role: "permanent_faculty", departmentId: w.dept.id, widenScope: true });
    expect([wide.scopeType, wide.departmentId]).toEqual(["department", w.dept.id]);
  });

  it("refuses a department role turned into an institute-wide one unless the scope was picked", async () => {
    const h = await person("Hari Hod", "hod", { universityId: w.uni.id, departmentId: w.dept.id });
    const [cur] = await live(h.user.id, w.uni.id);
    await expect(changeRole(w.admin, cur.id, { role: "board_owner" })).rejects.toThrow(/reach further than one department/);
    expect((await live(h.user.id, w.uni.id)).map((r) => r.role)).toEqual(["hod"]);
    expect((await changeRole(w.admin, cur.id, { role: "board_owner", widenScope: true })).role).toBe("board_owner");
  });
});

describe("the last Institute Admin", () => {
  it("is never taken back, changed or given an end, by another admin or Zinny in support mode", async () => {
    const x = await setupCourse({ name: "Last Admin U" });
    const [asha] = await live(x.admin.userId, x.uni.id);
    const ada = await person("Ada Ending", "institute_admin", { universityId: x.uni.id }, new Date(Date.now() + 10 * 86_400_000));
    const adaActor = await ada.actor();
    const later = new Date(Date.now() + 20 * 86_400_000);
    // Asha is the only admin whose access stays open.
    await expect(setRoleEnd(adaActor, asha.id, later)).rejects.toMatchObject({ code: "last_admin" });
    await expect(changeRole(adaActor, asha.id, { role: "board_owner", widenScope: true })).rejects.toMatchObject({ code: "last_admin" });
    await expect(removeStaff(adaActor, x.admin.userId)).rejects.toMatchObject({ code: "last_admin" });
    await expect(revokeRole(adaActor, asha.id)).rejects.toMatchObject({ code: "last_admin" });
    const agent = await team("Sam Support", "support_agent");
    await startSupport(agent, x.uni.id, "Helping them set up");
    const zinny = await loadActor(agent.userId, x.uni.id, { session: null });
    expect(zinny.supportSessionId).toBeTruthy();
    await expect(removeStaff(zinny, x.admin.userId)).rejects.toMatchObject({ code: "last_admin" });
    await expect(setRoleEnd(zinny, asha.id, later)).rejects.toMatchObject({ code: "last_admin" });
    expect(await live(x.admin.userId, x.uni.id)).toEqual([asha]);
    // Ada's own end can move, and with a second open-ended admin Asha may go.
    await setRoleEnd(x.admin, (await live(ada.user.id, x.uni.id))[0].id, later);
    await person("Bo Open", "institute_admin", { universityId: x.uni.id });
    expect(await removeStaff(adaActor, x.admin.userId)).toEqual({ removed: 1, kept: [] });
  });

  it("refuses a learner's role in setRoleEnd", async () => {
    const s = await person("Sid Student", "student", { universityId: w.uni.id });
    const [role] = await live(s.user.id, w.uni.id);
    await expect(setRoleEnd(w.admin, role.id, new Date(Date.now() + 9 * 86_400_000))).rejects.toThrow(/staff role/);
  });

  it("two admins removing each other at once: one goes, the other is refused", async () => {
    const y = await setupCourse({ name: "Two Admins U" });
    const bea = await person("Bea Second", "institute_admin", { universityId: y.uni.id });
    const beaActor = await bea.actor();
    const both = await Promise.allSettled([removeStaff(y.admin, bea.user.id), removeStaff(beaActor, y.admin.userId)]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = both.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(refused.reason).toMatchObject({ code: "last_admin" });
    const admins = await systemDb()
      .select()
      .from(roleAssignments)
      .where(and(eq(roleAssignments.universityId, y.uni.id), eq(roleAssignments.role, "institute_admin"), isNull(roleAssignments.revokedAt)));
    expect(admins).toHaveLength(1);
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

  it("never misses a teacher's own older announcement behind newer ones they can't see", async () => {
    const faculty = await loadActor(w.facultyUserId, w.uni.id);
    await sendAnnouncement(faculty, { batchIds: [w.batch.id], title: "Bring your laptops", body: "Tomorrow's class is hands-on." });
    // Newer announcements to batches outside their reach: once these filled the window read before filtering.
    await systemDb()
      .insert(announcements)
      .values(Array.from({ length: 12 }, (_, i) => ({ universityId: w.uni.id, batchIds: [], title: `Office note ${i}`, body: "", students: 0, sentBy: w.admin.userId, createdAt: new Date(Date.now() + (i + 1) * 60_000) })));
    const seen = (await listAnnouncements(faculty, { limit: 2 })).map((a) => a.title);
    expect(seen).toContain("Bring your laptops");
    expect(seen.some((t) => t.startsWith("Office note"))).toBe(false);
    expect((await listAnnouncements(w.admin, { limit: 2 })).map((a) => a.title)).toEqual(["Office note 11", "Office note 10"]);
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

  it("opens for anyone working in a queue: a website-only role sees Enquiries in the menu, and its badge is that queue", async () => {
    const university = await withTenant(w.admin, (tx) => universityLite(tx));
    const ctx = { uni: university.slug, href: (p: string) => `/${university.slug}${p}`, actor: w.admin, university };
    const editor = await makeUser("Wes Website");
    await grant(editor.id, "custom_institute", { universityId: w.uni.id });
    const base = await loadActor(editor.id, w.uni.id);
    const web = { ...base, assignments: base.assignments.map((a) => ({ ...a, grants: ["website.manage"] as never })) };
    const people = areasFor(web, w.uni.id).find((a) => a.key === "people");
    expect(people?.pages.map((p) => p.key)).toEqual(["admissions"]);
    const queues = await queuesFor({ ...ctx, actor: web });
    expect(queues.map((q) => q.key)).toEqual(["enquiries"]);
    expect(admissionsInReach(areaCtx(web, w.uni.id))).toBe(true);
    expect(await admissionsWaiting({ ...ctx, actor: web })).toBe(queues[0].count);
    // A teacher accepts seat requests on their batch's page: no Admissions, no badge, no queues.
    const faculty = await loadActor(w.facultyUserId, w.uni.id);
    expect(admissionsInReach(areaCtx(faculty, w.uni.id))).toBe(false);
    expect(areasFor(faculty, w.uni.id).find((a) => a.key === "people")).toBeUndefined();
    expect(await admissionsWaiting({ ...ctx, actor: faculty })).toBe(0);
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
