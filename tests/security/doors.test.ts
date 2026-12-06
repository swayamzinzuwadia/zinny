/**
 * Admin redesign, part 9: doors and safety (docs/v2/admin-redesign.md 3.3, 3.5 and Part 9).
 *
 * Every strong tool the Zinny team has is guarded, logged in the institute's own log, and
 * reversible where it can be. Each guard here has an allow test and a deny test, and each
 * deny test fails if its guard is taken out:
 *  - the Data console refuses the tables whose rules live in a service, with a pointer to the
 *    right tool, and writes every change in the institute's own log too;
 *  - "Sign in as" is refused for anyone who holds a Zinny team role;
 *  - support mode: quick reasons, Add 60 minutes once (Super Admin), "Changes made in this
 *    session" with the roles given first, and "Open in institute" landing on the exact page;
 *  - Look inside: a sealed 30-minute cookie bound to the person and the institute, a read-only
 *    actor that renders the admin panel, refuses writes in the service layer and rolls back
 *    page writes, and its start and stop in the institute's log.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, batchSlots, batches, courses, customRoles, departments, enrolments, roleAssignments, sessions, supportSessions, universities, users } from "@/db/schema";
import { loadActor } from "@/server/actor";
import { can, canPlatform } from "@/server/authz/engine";
import { createSession, resolveSession, sessionCookieName } from "@/server/auth/session";
import { beginImpersonation } from "@/server/auth/impersonation";
import { inspectCookieName } from "@/server/auth/inspect";
import { openCookie, sealCookie } from "@/server/auth/view-as";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { withPlatformRead } from "@/server/platform-read";
import { INSPECT_GRANTS, INSPECT_PANEL_GRANTS, inspectActorFor, startInspect, stopInspect } from "@/server/services/inspect";
import { areasFor } from "@/server/authz/menu";
import type { Actor } from "@/server/authz/engine";
import { enterSupportMode } from "@/server/services/support";
import { createApiKey } from "@/server/services/api-keys";
import { createCourse, updateCourse } from "@/server/services/courses";
import { createDepartment } from "@/server/services/departments";
import { addPerson, assignRole } from "@/server/services/users";
import { withTenant } from "@/server/tenant";
import { DELETE_ALONE_MAX, GUARDED_TABLES, deleteRows, describeTable, insertRow, updateRow } from "@/modules/zinny-team-panel/data-console";
import { startImpersonation } from "@/modules/zinny-team-panel/services/accounts";
import { extendSupport, leaveSupport, sessionChanges, startSupport } from "@/modules/zinny-team-panel/services/support";
import { OWN_REASON, SUPPORT_REASONS, adminLanding, openInInstituteHref, reasonFrom, safeAdminPath } from "@/modules/zinny-team-panel/lib/support-links";
import { grant, makeDepartment, makeUniversity, makeUser, person, setupCourse, uniqueCode } from "../fixtures";
import { cookieJar } from "../identity/helpers";
import { team } from "../zinny-team-panel/helpers";

const browser = vi.hoisted(() => ({
  jar: null as null | { get(name: string): { value: string } | undefined },
  headers: null as null | Record<string, string>,
}));
vi.mock("next/headers", () => ({
  cookies: async () => browser.jar ?? { get: () => undefined },
  headers: async () => new Headers(browser.headers ?? {}),
}));

const { spaceContext } = await import("@/server/context");
const { default: AdminLayout } = await import("@/app/[uni]/admin/layout");
const { AppShell } = await import("@/components/app-shell/shell");
const { LookInsideBar } = await import("@/modules/zinny-team-panel/components/look-inside-bar");

const client = { ip: "10.9.0.9", userAgent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0" };

beforeEach(() => {
  browser.jar = null;
  browser.headers = null;
});
afterAll(closeDb);

/** Entries in one institute's own log. */
const instituteLog = (universityId: string, action: string) =>
  systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, universityId), eq(auditLog.action, action)));

/* ───────────────────────────── The Data console ───────────────────────────── */

describe("the Data console's guards (3.5)", () => {
  it("refuses any change to enrolments, pointing to the batch or student page in support mode, and changes nothing", async () => {
    const sa = await team("Dee Data", "super_admin");
    const { uni, course, batch, student } = await setupCourse({ name: "Seat Guard U" });
    const s = await student("Sia Seat");
    const [row] = await systemDb()
      .insert(enrolments)
      .values({ universityId: uni.id, userId: s.userId, courseId: course.id, batchId: batch.id, status: "active", enrolledAt: new Date() })
      .returning();
    const pointer = /clash check and the seat count.*batch or the student's page.*support mode/;
    await expect(updateRow(sa, "enrolments", [row.id], { status: "cancelled" })).rejects.toThrow(pointer);
    await expect(insertRow(sa, "enrolments", { university_id: uni.id, user_id: s.userId, course_id: course.id, batch_id: batch.id, status: "active" })).rejects.toThrow(pointer);
    await expect(deleteRows(sa, "enrolments", [[row.id]], "delete")).rejects.toThrow(pointer);
    const [still] = await systemDb().select().from(enrolments).where(eq(enrolments.id, row.id));
    expect(still.status).toBe("active");
    expect((await describeTable(sa, "enrolments")).guard).toMatch(pointer);
  });

  it("refuses roles, sessions, API keys, support sessions and seller access, each with its own tool", async () => {
    const sa = await team("Dee Data", "super_admin");
    const tools: Record<string, RegExp> = {
      role_assignments: /People › Staff.*support mode.*Team/,
      sessions: /Set password.*Sign them out everywhere/,
      api_keys: /Website › Connection/,
      support_sessions: /Institutes › Support sessions/,
      seller_access: /Marketplace › Sellers/,
    };
    expect(Object.keys(GUARDED_TABLES).sort()).toEqual(["api_keys", "enrolments", "role_assignments", "seller_access", "sessions", "support_sessions"]);
    for (const [table, tool] of Object.entries(tools)) {
      await expect(updateRow(sa, table, ["00000000-0000-4000-8000-000000000000"], {}), table).rejects.toThrow(tool);
      await expect(insertRow(sa, table, {}), table).rejects.toThrow(tool);
      await expect(deleteRows(sa, table, [["00000000-0000-4000-8000-000000000000"]], "delete"), table).rejects.toThrow(tool);
    }
  });

  it("refuses an institute's status and mode, but still changes its name, logged in its own log", async () => {
    const sa = await team("Dee Data", "super_admin");
    const u = await makeUniversity("Status Guard U");
    await expect(updateRow(sa, "universities", [u.id], { status: "suspended" })).rejects.toThrow(/Suspend or reactivate it from its page in Institutes/);
    await expect(updateRow(sa, "universities", [u.id], { mode: "white_label" })).rejects.toThrow(/fixed when the institute is made/);
    // Sending the column unchanged (as the row form does) is fine.
    expect(await updateRow(sa, "universities", [u.id], { name: "Renamed Guard U", status: "active" })).toEqual(["name"]);
    const [after] = await systemDb().select().from(universities).where(eq(universities.id, u.id));
    expect(after).toMatchObject({ name: "Renamed Guard U", status: "active", mode: u.mode });
    const meta = await describeTable(sa, "universities");
    expect(meta.columns.find((c) => c.name === "status")?.guard).toBeTruthy();
    expect(meta.columns.find((c) => c.name === "name")?.guard).toBeNull();
    expect(await instituteLog(u.id, "plat.data.update")).toHaveLength(1);
  });

  it("refuses deleting an institute's row, and more than 50 rows at once; 50 or fewer still go", async () => {
    const sa = await team("Dee Data", "super_admin");
    const u = await makeUniversity("Delete Guard U");
    await expect(deleteRows(sa, "universities", [[u.id]], "delete")).rejects.toThrow(/second Super Admin/);
    expect(await systemDb().select().from(universities).where(eq(universities.id, u.id))).toHaveLength(1);
    const many = Array.from({ length: DELETE_ALONE_MAX + 1 }, () => ["00000000-0000-4000-8000-000000000000"]);
    const tooMany = deleteRows(sa, "departments", many, "delete");
    await expect(tooMany).rejects.toThrow("Deleting more than 50 rows needs a second Super Admin, which arrives with two-person approval. Until then, ask the engineering team.");
    await expect(deleteRows(sa, "departments", many, "delete")).rejects.not.toThrow(/batch|at a time|or fewer/);
    const rows = await systemDb()
      .insert(departments)
      .values(["One", "Two"].map((name) => ({ universityId: u.id, code: uniqueCode(), name })))
      .returning();
    expect(await deleteRows(sa, "departments", rows.map((r) => [r.id]), "delete")).toBe(2);
  });

  it("refuses a delete that cascades into seats or roles, says what would go with it, and changes nothing (S1)", async () => {
    const sa = await team("Dee Data", "super_admin");
    const { uni, course, batch, student } = await setupCourse({ name: "Cascade Guard U" });
    const s = await student("Sia Cascade");
    await systemDb()
      .insert(enrolments)
      .values({ universityId: uni.id, userId: s.userId, courseId: course.id, batchId: batch.id, status: "active", enrolledAt: new Date() });
    const seatsBefore = await systemDb().select().from(enrolments).where(eq(enrolments.courseId, course.id));
    const rolesBefore = await systemDb().select().from(roleAssignments).where(eq(roleAssignments.batchId, batch.id));
    expect(seatsBefore.length).toBeGreaterThan(0);
    expect(rolesBefore.length).toBeGreaterThan(0);

    const refused = deleteRows(sa, "courses", [[course.id]], "delete");
    await expect(refused).rejects.toThrow(/^Can't delete: Deleting this row would also delete .*rows? in enrolments.*batches.*clash check and the seat count/);
    await expect(deleteRows(sa, "batches", [[batch.id]], "delete")).rejects.toThrow(/role_assignments|enrolments/);
    expect(await systemDb().select().from(courses).where(eq(courses.id, course.id))).toHaveLength(1);
    expect(await systemDb().select().from(batches).where(eq(batches.id, batch.id))).toHaveLength(1);
    expect(await systemDb().select().from(enrolments).where(eq(enrolments.courseId, course.id))).toHaveLength(seatsBefore.length);
    expect(await systemDb().select().from(roleAssignments).where(eq(roleAssignments.batchId, batch.id))).toHaveLength(rolesBefore.length);
    expect(await instituteLog(uni.id, "plat.data.delete")).toHaveLength(0);

    // A person with a sign-in can't be deleted either: their sessions would go with them.
    const u = await makeUser("Signed In Sam");
    await createSession(u.id, "password", client);
    await expect(deleteRows(sa, "users", [[u.id]], "delete")).rejects.toThrow(/would also delete .*1 row in sessions.*Sign-ins can't be changed here/);
    expect(await systemDb().select().from(sessions).where(eq(sessions.userId, u.id))).toHaveLength(1);

    // A leaf row, with nothing that cascades from it, still deletes.
    const [slot] = await systemDb().select().from(batchSlots).where(eq(batchSlots.batchId, batch.id)).limit(1);
    expect(await deleteRows(sa, "batch_slots", [[slot.id]], "delete")).toBe(1);
    expect(await systemDb().select().from(batchSlots).where(eq(batchSlots.id, slot.id))).toHaveLength(0);
  });

  it("counts the rows a cascade takes toward the 50 (S1)", async () => {
    const sa = await team("Dee Data", "super_admin");
    const uni = await makeUniversity("Cascade Count U");
    const dept = await makeDepartment(uni.id, "CC", "Cascade Count");
    const [course] = await systemDb().insert(courses).values({ universityId: uni.id, departmentId: dept.id, title: "Many slots" }).returning();
    const [b] = await systemDb()
      .insert(batches)
      .values({ universityId: uni.id, courseId: course.id, departmentId: dept.id, name: "Slots", startDate: "2031-01-01", endDate: "2031-02-01", seatLimit: 5 })
      .returning();
    const slotRows = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ universityId: uni.id, batchId: b.id, weekday: (i % 7) + 1, startTime: "09:00", endTime: "10:00" }));
    await systemDb().insert(batchSlots).values(slotRows(DELETE_ALONE_MAX));
    // The batch and its 50 slots are 51 rows: refused, and nothing goes.
    await expect(deleteRows(sa, "batches", [[b.id]], "delete")).rejects.toThrow(/would also delete 50 rows in batch_slots\. That is 51 rows in all\. Deleting more than 50 rows needs a second Super Admin/);
    expect(await systemDb().select().from(batchSlots).where(eq(batchSlots.batchId, b.id))).toHaveLength(DELETE_ALONE_MAX);
    // With one slot fewer it is 50, and goes, slots and all.
    const [one] = await systemDb().select().from(batchSlots).where(eq(batchSlots.batchId, b.id)).limit(1);
    await systemDb().delete(batchSlots).where(eq(batchSlots.id, one.id));
    expect(await deleteRows(sa, "batches", [[b.id]], "delete")).toBe(1);
    expect(await systemDb().select().from(batchSlots).where(eq(batchSlots.batchId, b.id))).toHaveLength(0);
  });

  it("writes every plat.data change in the institute's own log, as well as the platform's view", async () => {
    const sa = await team("Dee Data", "super_admin");
    const u = await makeUniversity("Own Log U");
    const key = await insertRow(sa, "departments", { university_id: u.id, code: uniqueCode(), name: "Logged" });
    await updateRow(sa, "departments", key, { name: "Logged again" });
    await deleteRows(sa, "departments", [key], "delete");
    for (const action of ["plat.data.insert", "plat.data.update", "plat.data.delete"]) {
      const [entry] = await instituteLog(u.id, action);
      expect(entry, action).toMatchObject({ actorUserId: sa.userId, entity: "departments", entityId: key[0], supportSessionId: null });
      expect(entry.data).toMatchObject({ universityId: u.id, table: "departments" });
    }
  });

  it("is still for Super Admins only", async () => {
    const agent = await team("Sid Support", "support_agent");
    await expect(updateRow(agent, "departments", ["00000000-0000-4000-8000-000000000000"], { name: "x" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

/* ───────────────────────────── Sign in as ───────────────────────────── */

describe("sign in as is refused for anyone who holds a Zinny team role", () => {
  async function bossBrowser() {
    const boss = await team("Zara Super", "super_admin");
    const own = await createSession(boss.userId, "password", client);
    return { boss, jar: cookieJar({ [sessionCookieName()]: own.token }) };
  }

  it("refuses a Support Agent, an Account Manager and another Super Admin, in the panel and in the session layer", async () => {
    const { boss, jar } = await bossBrowser();
    for (const role of ["support_agent", "account_manager", "super_admin"] as const) {
      const member = await makeUser(`Team ${role}`);
      await grant(member.id, role);
      await expect(startImpersonation(boss, member.id, { jar, client }), role).rejects.toThrow(/Zinny team members can't be signed in as/);
      await expect(beginImpersonation(member.id, { jar, client }), role).rejects.toBeInstanceOf(ForbiddenError);
      expect(await systemDb().select().from(sessions).where(eq(sessions.userId, member.id))).toHaveLength(0);
    }
    expect(jar.values.get(sessionCookieName())).toBeTruthy();
  });

  it("refuses a team member who also works at an institute", async () => {
    const { boss, jar } = await bossBrowser();
    const uni = await makeUniversity("Both Hats U");
    const both = await person("Two Hats", "institute_admin", { universityId: uni.id });
    await grant(both.user.id, "content_qa");
    await expect(startImpersonation(boss, both.user.id, { jar, client, universityId: uni.id })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("ends a sign in as session the moment the person is given a team role, and never carries Zinny powers (S2)", async () => {
    const { boss, jar } = await bossBrowser();
    const uni = await makeUniversity("Late Role U");
    const later = await person("Later Agent", "institute_admin", { universityId: uni.id });
    await startImpersonation(boss, later.user.id, { jar, client, universityId: uni.id });
    const token = jar.values.get(sessionCookieName())!;
    const live = await resolveSession(token);
    expect(live).toMatchObject({ userId: later.user.id, impersonatorUserId: boss.userId });

    // While it lasts, the actor holds no platform assignment even if the database has one.
    await grant(later.user.id, "super_admin");
    const carried = await loadActor(later.user.id, uni.id, { session: { userId: later.user.id, impersonatorUserId: boss.userId } });
    expect(carried.impersonatedBy?.userId).toBe(boss.userId);
    expect(carried.assignments.some((a) => a.scopeType === "platform")).toBe(false);
    expect(canPlatform(carried, "platform.manage_universities")).toBe(false);

    // The next resolve ends the session: the team role is never handed over.
    expect(await resolveSession(token)).toBeNull();
    expect(await systemDb().select().from(sessions).where(eq(sessions.id, live!.sessionId))).toHaveLength(0);
  });

  it("still signs in as an institute's person, and as a former team member whose role ended", async () => {
    const { boss, jar } = await bossBrowser();
    const uni = await makeUniversity("Sign In As U");
    const asha = await person("Asha Admin", "institute_admin", { universityId: uni.id });
    const started = await startImpersonation(boss, asha.user.id, { jar, client, universityId: uni.id });
    expect(started.landing).toBe(`/${uni.slug}/admin`);

    const { boss: boss2, jar: jar2 } = await bossBrowser();
    const former = await person("Former Agent", "student", { universityId: uni.id });
    await grant(former.user.id, "support_agent", {}, new Date(Date.now() - 60_000));
    await expect(startImpersonation(boss2, former.user.id, { jar: jar2, client })).resolves.toMatchObject({ targetUserId: former.user.id });
  });
});

/* ───────────────────────────── Support mode ───────────────────────────── */

describe("support mode", () => {
  it("takes a quick reason, or the person's own words of 5 or more characters", async () => {
    expect(reasonFrom(SUPPORT_REASONS[1], "")).toBe("Fixing a problem they reported");
    expect(reasonFrom(OWN_REASON, "  Ticket 4512  ")).toBe("Ticket 4512");
    const agent = await team("Sid Support", "support_agent");
    const uni = await makeUniversity("Quick Reason U");
    const started = await startSupport(agent, uni.id, reasonFrom(SUPPORT_REASONS[0], ""));
    const [s] = await systemDb().select().from(supportSessions).where(eq(supportSessions.id, started.sessionId));
    expect(s.reason).toBe("Helping them set up");
    await expect(startSupport(agent, uni.id, reasonFrom(OWN_REASON, "hi"))).rejects.toThrow(/5 or more characters/);
  });

  it("lets a Super Admin add 60 minutes to their own open session, once", async () => {
    const boss = await team("Zara Super", "super_admin");
    const uni = await makeUniversity("Extend U");
    const { sessionId } = await startSupport(boss, uni.id, "Helping them set up");
    const [before] = await systemDb().select().from(supportSessions).where(eq(supportSessions.id, sessionId));
    const { expiresAt } = await extendSupport(boss, sessionId);
    expect(expiresAt.getTime() - before.expiresAt.getTime()).toBe(60 * 60_000);
    await expect(extendSupport(boss, sessionId)).rejects.toBeInstanceOf(ConflictError);
    const [after] = await systemDb().select().from(supportSessions).where(eq(supportSessions.id, sessionId));
    expect(after.expiresAt.getTime()).toBe(expiresAt.getTime());
    expect(await instituteLog(uni.id, "support.extend")).toHaveLength(1);
    // Two clicks at once still add one hour: the row is locked while the hour is added.
    const { sessionId: second } = await startSupport(boss, uni.id, "Checking data they asked about");
    const both = await Promise.allSettled([extendSupport(boss, second), extendSupport(boss, second)]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("refuses adding time for a Support Agent, to someone else's session, and to an ended one", async () => {
    const agent = await team("Sid Support", "support_agent");
    const boss = await team("Zara Super", "super_admin");
    const uni = await makeUniversity("No Extend U");
    const { sessionId } = await startSupport(agent, uni.id, "Fixing a problem they reported");
    await expect(extendSupport(agent, sessionId)).rejects.toThrow(/Only a Super Admin/);
    await expect(extendSupport(boss, sessionId)).rejects.toBeInstanceOf(NotFoundError);
    const { sessionId: mine } = await startSupport(boss, uni.id, "Helping them set up");
    await leaveSupport(boss, mine);
    await expect(extendSupport(boss, mine)).rejects.toBeInstanceOf(ConflictError);
    expect(await instituteLog(uni.id, "support.extend")).toHaveLength(0);
  });

  it("is never entered by someone signed in as someone, or a limited or viewing actor", async () => {
    const agent = await team("Sid Support", "support_agent");
    const uni = await makeUniversity("Indirect U");
    for (const indirect of [
      { ...agent, impersonatedBy: { userId: "x", name: "Zara" } },
      { ...agent, limitedSession: "phone" as const },
      { ...agent, viewedBy: { userId: "x", name: "Zara" } },
    ]) {
      await expect(enterSupportMode(indirect, uni.id, "Helping them set up")).rejects.toBeInstanceOf(ForbiddenError);
    }
    await expect(enterSupportMode(agent, uni.id, "Helping them set up")).resolves.toBeTruthy();
  });

  it("on leaving, lists every change made in the session with the roles given first", async () => {
    const boss = await team("Zara Super", "super_admin");
    const uni = await makeUniversity("Summary U");
    const { sessionId } = await startSupport(boss, uni.id, "Helping them set up");
    const inside = await loadActor(boss.userId, uni.id, { session: null });
    expect(inside.supportSessionId).toBe(sessionId);
    // A change that isn't a role first, then a role, then another change.
    await createDepartment(inside, { code: uniqueCode(), name: "Physics" });
    const ravi = await makeUser("Ravi Kumar");
    await assignRole(inside, { userId: ravi.id, role: "accounts_fees" });
    await createDepartment(inside, { code: uniqueCode(), name: "Chemistry" });
    await leaveSupport(boss, sessionId);

    const summary = await sessionChanges(boss, sessionId);
    expect(summary.rolesGiven.map((c) => c.what)).toEqual(["Gave Ravi Kumar the Accounts & Fees role"]);
    expect(summary.others.length).toBeGreaterThanOrEqual(2);
    expect(summary.others.every((c) => c.action !== "role.assign" && !c.action.startsWith("support."))).toBe(true);
    // Any support holder may read it; nobody else.
    await expect(sessionChanges(await team("Sid Support", "support_agent"), sessionId)).resolves.toBeTruthy();
    await expect(sessionChanges(await team("Cara Content", "content_qa"), sessionId)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("names a custom role by its own name, and a person's role by its label, in the leaving summary", async () => {
    const boss = await team("Zara Super", "super_admin");
    const uni = await makeUniversity("Summary Names U");
    const { sessionId } = await startSupport(boss, uni.id, "Helping them set up");
    const inside = await loadActor(boss.userId, uni.id, { session: null });
    const [examCell] = await systemDb()
      .insert(customRoles)
      .values({ universityId: uni.id, kind: "custom_institute", name: "Exam Cell", actions: ["university.view"] })
      .returning();
    const ravi = await makeUser("Ravi Custom");
    await assignRole(inside, { userId: ravi.id, role: "custom_institute", customRoleId: examCell.id });
    await addPerson(inside, { name: "Nisha Accounts", email: `nisha.${uniqueCode()}@test.zinny`, role: "accounts_fees" });
    await leaveSupport(boss, sessionId);

    const summary = await sessionChanges(boss, sessionId);
    expect(summary.rolesGiven.map((c) => c.what)).toContain("Gave Ravi Custom the Exam Cell role");
    expect(summary.rolesGiven.some((c) => /Custom role role/.test(c.what))).toBe(false);
    const added = summary.others.find((c) => c.action === "user.add");
    expect(added?.what).toBe("Added a person");
    expect(added?.detail).toContain("Role: Accounts & Fees");
  });

  it("\"Open in institute\" lands on the exact admin page, and never outside the institute's panel", async () => {
    const agent = await team("Sid Support", "support_agent");
    const { uni, course } = await setupCourse({ name: "Landing U" });
    const to = `/products/courses/${course.id}`;
    expect(openInInstituteHref(uni.id, to)).toBe(`/platform/support?university=${uni.id}&to=${encodeURIComponent(to)}`);
    expect((await startSupport(agent, uni.id, "Checking data they asked about", { to })).landing).toBe(`/${uni.slug}/admin${to}`);
    expect(adminLanding(uni.slug, "/users/students?q=asha%40demo.edu")).toBe(`/${uni.slug}/admin/users/students?q=asha%40demo.edu`);
    for (const bad of ["//evil.example/x", "https://evil.example", "/../../platform/data", "/./x", "\\evil", "/x?next=//evil", "javascript:alert(1)", "/a b"]) {
      expect(safeAdminPath(bad), bad).toBeNull();
      expect(adminLanding(uni.slug, bad), bad).toBe(`/${uni.slug}/admin`);
    }
    expect((await startSupport(agent, uni.id, "Helping them set up", { to: "//evil.example" })).landing).toBe(`/${uni.slug}/admin`);
  });
});

/* ───────────────────────────── Look inside ───────────────────────────── */

/** A browser signed in as `userId`, holding a look inside at `universityId` (or the cookie given). */
async function browserOf(userId: string, inspect?: { universityId: string; staffUserId?: string; expiresAt?: Date } | string) {
  const s = await createSession(userId, "password", client);
  const cookies: Record<string, string> = { [sessionCookieName()]: s.token };
  if (typeof inspect === "string") cookies[inspectCookieName()] = inspect;
  else if (inspect) cookies[inspectCookieName()] = sealCookie("inspect", [inspect.universityId, inspect.staffUserId ?? userId], inspect.expiresAt ?? new Date(Date.now() + 30 * 60_000));
  browser.jar = cookieJar(cookies);
  // A page load: the proxy passes the method on while a look-inside cookie is present.
  if (inspect) browser.headers = { "x-site-method": "GET" };
  return s;
}

describe("look inside: who may", () => {
  it("is open to every role holding platform.inspect, and to nobody else", async () => {
    const uni = await makeUniversity("Who Inspects U");
    for (const role of ["super_admin", "support_agent", "account_manager"] as const) {
      const a = await team(`Team ${role}`, role);
      expect(inspectActorFor(a, uni.id).universityId).toBe(uni.id);
    }
    for (const role of ["content_qa", "finance_admin", "partnerships"] as const) {
      const a = await team(`Team ${role}`, role);
      expect(() => inspectActorFor(a, uni.id), role).toThrow(ForbiddenError);
    }
    const instituteAdmin = await (await person("Inst Admin", "institute_admin", { universityId: uni.id })).actor();
    expect(() => inspectActorFor(instituteAdmin, uni.id)).toThrow(ForbiddenError);
  });

  it("is refused to someone signed in as someone, a limited session, a viewer and an API key", async () => {
    const agent = await team("Sid Support", "support_agent");
    const uni = await makeUniversity("No Indirect Inspect U");
    for (const indirect of [
      { ...agent, impersonatedBy: { userId: "x", name: "Zara" } },
      { ...agent, limitedSession: "website" as const },
      { ...agent, viewedBy: { userId: "x", name: "Zara" } },
      { ...agent, apiKey: { id: "k", name: "Website" } },
    ]) {
      expect(() => inspectActorFor(indirect, uni.id)).toThrow(ForbiddenError);
      await expect(startInspect(indirect, uni.id)).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect(await instituteLog(uni.id, "plat.inspect.start")).toHaveLength(0);
  });
});

describe("look inside: the read-only actor", () => {
  it("can read the institute, holds no Zinny role inside it, and counts as viewing and limited", async () => {
    const agent = await team("Sid Support", "support_agent");
    const { uni } = await setupCourse({ name: "Read Only Inside U" });
    const inspect = inspectActorFor(agent, uni.id);
    for (const a of ["course.view", "batch.view", "user.view", "finance.view", "attendance.view", "marketplace.view", "audit.view", "insights.view"] as const) {
      expect(can(inspect, a, { universityId: uni.id }), a).toBe(true);
    }
    expect(INSPECT_GRANTS.every((a) => /\.view($|_)/.test(a))).toBe(true);
    expect(canPlatform(inspect, "platform.support_mode")).toBe(false);
    expect(canPlatform(inspect, "platform.inspect")).toBe(false);
    expect(inspect.viewedBy).toEqual({ userId: agent.userId, name: agent.name });
    expect(inspect.limitedSession).toBeTruthy();
    expect(inspect.supportSessionId).toBeNull();
    // withPlatformRead refuses it, as it refuses viewing and limited actors.
    await expect(withPlatformRead(inspect, "platform.inspect", { universityId: uni.id }, async () => 1)).rejects.toBeInstanceOf(ForbiddenError);
    // Another institute is not in reach.
    const other = await makeUniversity("Elsewhere U");
    expect(can(inspect, "course.view", { universityId: other.id })).toBe(false);
  });

  it("refuses five representative changes in the service layer", async () => {
    const agent = await team("Sid Support", "support_agent");
    const { uni, dept, course } = await setupCourse({ name: "Refuses Writes U" });
    const inspect = inspectActorFor(agent, uni.id);
    const tries: [string, () => Promise<unknown>][] = [
      ["add a person", () => addPerson(inspect, { name: "Sneaky Admin", email: `sneaky.${uniqueCode()}@test.zinny`, role: "institute_admin" })],
      ["give itself a role", () => assignRole(inspect, { userId: agent.userId, role: "institute_admin" })],
      ["make a department", () => createDepartment(inspect, { code: uniqueCode(), name: "Sneaky" })],
      ["make a course", () => createCourse(inspect, { departmentId: dept.id, title: "Sneaky course", pricePaise: 0 })],
      ["change a course", () => updateCourse(inspect, course.id, { title: "Renamed from inside" })],
      ["make an API key", () => createApiKey(inspect, { name: "Sneaky key", mode: "live" })],
    ];
    for (const [what, run] of tries) await expect(run(), what).rejects.toBeInstanceOf(ForbiddenError);
    expect(await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, agent.userId), eq(roleAssignments.universityId, uni.id)))).toHaveLength(0);
    // The same calls as the institute's own admin go through (so the refusals above are the look inside's).
    const admin = await (await person("Real Admin", "institute_admin", { universityId: uni.id })).actor();
    await expect(createDepartment(admin, { code: uniqueCode(), name: "Real" })).resolves.toBeTruthy();
  });

  it("rolls back anything a page writes while looking inside, and still answers", async () => {
    const agent = await team("Sid Support", "support_agent");
    const uni = await makeUniversity("Rollback Inside U");
    const dept = await makeDepartment(uni.id, uniqueCode(), "Untouched");
    const inspect = inspectActorFor(agent, uni.id);
    const out = await withTenant(inspect, async (tx) => {
      await tx.update(departments).set({ name: "Written by a page" }).where(eq(departments.id, dept.id));
      return "answered";
    });
    expect(out).toBe("answered");
    const [after] = await systemDb().select().from(departments).where(eq(departments.id, dept.id));
    expect(after.name).toBe("Untouched");
  });
});

describe("look inside: the admin panel's actor (the Institute Admin's grants, nothing written)", () => {
  it("holds the Institute Admin's grants, so the rail matches the institute admin's", async () => {
    const agent = await team("Sid Support", "support_agent");
    const { uni } = await setupCourse({ name: "Same Rail U" });
    await browserOf(agent.userId, { universityId: uni.id });
    const ctx = await spaceContext(uni.slug);
    expect(ctx.actor.assignments.map((a) => a.grants)).toEqual([INSPECT_PANEL_GRANTS]);
    expect(INSPECT_PANEL_GRANTS.some((a) => a.startsWith("platform.") || a.startsWith("self."))).toBe(false);
    const admin = await (await person("Rail Admin", "institute_admin", { universityId: uni.id })).actor();
    const rail = (a: Actor) => areasFor(a, uni.id).map((area) => [area.key, area.pages.map((p) => p.href)]);
    expect(rail(ctx.actor)).toEqual(rail(admin));
    const pages = rail(ctx.actor).flatMap(([, hrefs]) => hrefs as string[]);
    for (const href of ["/website/profile", "/settings", "/arrivals", "/users/requests", "/users/invites", "/products/tests/pool", "/users/import"]) expect(pages, href).toContain(href);
  });

  it("writes nothing through any service, even with the Institute Admin's grants", async () => {
    const agent = await team("Sid Support", "support_agent");
    const { uni, dept, course } = await setupCourse({ name: "Panel Writes U" });
    const panel = inspectActorFor(agent, uni.id, undefined, { panel: true });
    expect(panel.viewedBy?.userId).toBe(agent.userId);
    expect(panel.limitedSession).toBeTruthy();
    expect(canPlatform(panel, "platform.inspect")).toBe(false);
    const email = `sneaky.${uniqueCode()}@test.zinny`;
    const deptCode = uniqueCode();
    const tries: [string, () => Promise<unknown>][] = [
      ["add a person", () => addPerson(panel, { name: "Sneaky Admin", email, role: "institute_admin" })],
      ["give itself a role", () => assignRole(panel, { userId: agent.userId, role: "institute_admin" })],
      ["make a department", () => createDepartment(panel, { code: deptCode, name: "Sneaky" })],
      ["make a course", () => createCourse(panel, { departmentId: dept.id, title: "Sneaky course", pricePaise: 0 })],
      ["change a course", () => updateCourse(panel, course.id, { title: "Renamed from inside" })],
    ];
    for (const [, run] of tries) await run().catch(() => undefined);
    // An API key touches the whole account: refused outright.
    await expect(createApiKey(panel, { name: "Sneaky key", mode: "live" })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, agent.userId), eq(roleAssignments.universityId, uni.id)))).toHaveLength(0);
    expect(await systemDb().select().from(users).where(eq(users.email, email))).toHaveLength(0);
    expect(await systemDb().select().from(departments).where(eq(departments.code, deptCode))).toHaveLength(0);
    expect((await systemDb().select().from(courses).where(eq(courses.universityId, uni.id))).map((c) => c.title)).toEqual(["Data Analytics"]);
  });
});

describe("look inside: start, stop and the institute's log", () => {
  it("logs its start and stop in the institute's own log", async () => {
    const manager = await team("Mona Manager", "account_manager");
    const uni = await makeUniversity("Logged Inside U");
    const started = await startInspect(manager, uni.id);
    expect(started.slug).toBe(uni.slug);
    expect(started.expiresAt.getTime() - Date.now()).toBeGreaterThan(29 * 60_000);
    await stopInspect(manager, uni.id);
    const start = await instituteLog(uni.id, "plat.inspect.start");
    const stop = await instituteLog(uni.id, "plat.inspect.stop");
    expect(start).toHaveLength(1);
    expect(stop).toHaveLength(1);
    expect(start[0]).toMatchObject({ actorUserId: manager.userId, entity: "university", entityId: uni.id });
  });

  it("refuses a team role without platform.inspect, and writes nothing", async () => {
    const qa = await team("Cara Content", "content_qa");
    const uni = await makeUniversity("No Look U");
    await expect(startInspect(qa, uni.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(startInspect(await team("Sid Support", "support_agent"), "not-an-id")).rejects.toBeInstanceOf(NotFoundError);
    expect(await instituteLog(uni.id, "plat.inspect.start")).toHaveLength(0);
  });
});

describe("look inside: the cookie and spaceContext", () => {
  it("builds the read-only actor in spaceContext, lets it into the admin panel, and refuses every action", async () => {
    const agent = await team("Sid Support", "support_agent");
    const uni = await makeUniversity("Context Inside U");
    // Without the cookie a support agent has no role here.
    await browserOf(agent.userId);
    expect((await spaceContext(uni.slug)).isAdminUser).toBe(false);

    await browserOf(agent.userId, { universityId: uni.id });
    const ctx = await spaceContext(uni.slug);
    expect(ctx.isAdminUser).toBe(true);
    expect(ctx.inspecting?.expiresAt).toBeInstanceOf(Date);
    expect(ctx.actor.viewedBy?.userId).toBe(agent.userId);
    expect(ctx.actor.assignments.every((a) => a.scopeType !== "platform")).toBe(true);

    // A server action (Next sends next-action) is refused before it runs; so is a form post.
    browser.headers = { "next-action": "7f00aa", "x-site-method": "POST" };
    await expect(spaceContext(uni.slug)).rejects.toThrow(/looking inside Context Inside U, read only/);
    browser.headers = { "content-type": "multipart/form-data; boundary=x", "x-site-method": "POST" };
    await expect(spaceContext(uni.slug)).rejects.toBeInstanceOf(ForbiddenError);
    // So is any route handler's write (the proxy passes the method on), and a request whose
    // method nobody passed on.
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      browser.headers = { "x-site-method": method, "content-type": "application/json" };
      await expect(spaceContext(uni.slug), method).rejects.toBeInstanceOf(ForbiddenError);
    }
    browser.headers = null;
    await expect(spaceContext(uni.slug)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("allows only its short list of read-only actions, matched by id, and refuses every other action", async () => {
    const agent = await team("Sid Support", "support_agent");
    const { uni } = await setupCourse({ name: "Read Actions U" });
    // Next gives every server action its id ($$id); vitest doesn't, so the test does.
    const banners = await import("@/app/[uni]/admin/banner-actions");
    const certs = await import("@/modules/certificates/actions");
    const idOf = (fn: unknown, id: string) => {
      if (!(fn as { $$id?: string }).$$id) Object.defineProperty(fn, "$$id", { value: id });
      return (fn as { $$id: string }).$$id;
    };
    const bannersId = idOf(banners.bannersAction, "40aa01banners");
    const previewId = idOf(certs.previewTemplateAction, "40aa02preview");
    const restoreId = idOf(certs.restoreTemplateAction, "40aa03restore");
    await browserOf(agent.userId, { universityId: uni.id });

    // The banners action runs and answers.
    browser.headers = { "next-action": bannersId, "x-site-method": "POST", "content-type": "text/plain;charset=UTF-8" };
    await expect(banners.bannersAction(uni.slug, "/users/students")).resolves.not.toThrow();
    // The template preview gets past spaceContext (its answer is the service's, not a refusal).
    browser.headers = { "next-action": previewId, "x-site-method": "POST" };
    expect((await spaceContext(uni.slug)).inspecting).not.toBeNull();
    const preview = await certs.previewTemplateAction(uni.slug, "00000000-0000-4000-8000-000000000000", {} as never);
    expect(preview.error ?? "").not.toMatch(/looking inside/);

    // A write action is refused before it runs, and so is an id that is merely like an allowed one.
    browser.headers = { "next-action": restoreId, "x-site-method": "POST" };
    const data = new FormData();
    data.set("uni", uni.slug);
    data.set("templateId", "00000000-0000-4000-8000-000000000000");
    await expect(certs.restoreTemplateAction({} as never, data)).rejects.toThrow(/looking inside Read Actions U, read only/);
    for (const like of [`${bannersId}x`, bannersId.slice(0, -1), bannersId.toUpperCase(), ""]) {
      browser.headers = { "next-action": like || "0", "x-site-method": "POST" };
      await expect(spaceContext(uni.slug), like).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it("refuses the route handlers' writes (uploads, Start class, video progress, documents) for the look-inside actor", async () => {
    const agent = await team("Sid Support", "support_agent");
    const { uni, batch } = await setupCourse({ name: "Route Writes U" });
    await browserOf(agent.userId, { universityId: uni.id });
    browser.headers = { "x-site-method": "POST", "content-type": "application/json" };
    const base = `http://app.zinny.test/${uni.slug}`;
    const post = (path: string, body: unknown = {}) => new Request(`${base}${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
    const params = <T,>(p: T) => ({ params: Promise.resolve(p) });
    const routes: [string, () => Promise<unknown>][] = [
      ["content upload", async () => (await import("@/app/[uni]/admin/products/content/uploads/route")).POST(post("/admin/products/content/uploads"), params({ uni: uni.slug }))],
      ["document upload", async () => (await import("@/app/[uni]/admin/choose-plan/documents/upload/route")).POST(post("/admin/choose-plan/documents/upload"), params({ uni: uni.slug }))],
      ["website upload", async () => (await import("@/app/[uni]/admin/website/upload/route")).POST(post("/admin/website/upload"), params({ uni: uni.slug }))],
      ["video progress", async () => (await import("@/app/[uni]/learn/lessons/[lessonId]/progress/route")).POST(post("/learn/lessons/x/progress"), params({ uni: uni.slug, lessonId: "00000000-0000-4000-8000-000000000000" }))],
      [
        "Start class",
        async () => {
          const { NextRequest } = await import("next/server");
          const req = new NextRequest(`${base}/admin/products/batches/${batch.id}/attendance/2030-11-04/start`, { method: "POST", body: new URLSearchParams({}) });
          return (await import("@/app/[uni]/admin/products/batches/[id]/attendance/[date]/start/route")).POST(req, params({ uni: uni.slug, id: batch.id, date: "2030-11-04" }));
        },
      ],
    ];
    for (const [what, run] of routes) {
      const refused = await run().then(
        async (res) => (res instanceof Response ? res.status === 403 && /looking inside/.test(await res.text()) : false),
        (e) => e instanceof ForbiddenError && /looking inside/.test(e.message),
      );
      expect(refused, what).toBe(true);
    }
  });

  it("is refused by the proxy before any handler runs: every write but a server action or the team panel's", async () => {
    vi.stubEnv("APP_URL", "https://app.zinny.test");
    try {
      const { proxy } = await import("@/proxy");
      const { NextRequest } = await import("next/server");
      const agent = await team("Sid Support", "support_agent");
      const uni = await makeUniversity("Proxy Inside U");
      const cookie = `${inspectCookieName()}=${sealCookie("inspect", [uni.id, agent.userId], new Date(Date.now() + 60_000))}`;
      const send = (method: string, path: string, extra: Record<string, string> = {}) =>
        proxy(new NextRequest(new URL(path, "https://app.zinny.test"), { method, headers: { host: "app.zinny.test", origin: "https://app.zinny.test", ...extra } }));
      const refused = [
        `/${uni.slug}/admin/products/content/uploads`,
        `/${uni.slug}/admin/choose-plan/documents/upload`,
        `/${uni.slug}/admin/products/batches/x/attendance/2030-11-04/start`,
        `/${uni.slug}/learn/lessons/x/progress`,
        `/${uni.slug}/admin/website/upload`,
        "/api/v1/students",
        "/api/storage/x",
        `/${uni.slug}/admin/users/students`,
      ];
      for (const path of refused) {
        for (const method of ["POST", "PUT", "DELETE"]) {
          const res = await send(method, path, { cookie });
          expect(res.status, `${method} ${path}`).toBe(403);
          expect(await res.text()).toMatch(/looking inside this institute, read only/);
        }
      }
      // Reads pass, and carry the method on to spaceContext.
      const read = await send("GET", `/${uni.slug}/admin/users/students`, { cookie });
      expect(read.status).toBe(200);
      expect(read.headers.get("x-middleware-request-x-site-method")).toBe("GET");
      // A server action passes to spaceContext, which allows only its read-only list.
      const action = await send("POST", `/${uni.slug}/admin`, { cookie, "next-action": "7f00aa" });
      expect(action.status).toBe(200);
      expect(action.headers.get("x-middleware-request-x-site-method")).toBe("POST");
      // The team panel (Leave, support mode) is the team member's own, never the look inside's.
      expect((await send("POST", "/platform/support", { cookie })).status).toBe(200);
      // Without the cookie, or with an ended or edited one, nothing changes; a client can't send the method itself.
      expect((await send("POST", `/${uni.slug}/learn/lessons/x/progress`)).status).toBe(200);
      const ended = `${inspectCookieName()}=${sealCookie("inspect", [uni.id, agent.userId], new Date(Date.now() - 1000))}`;
      expect((await send("POST", `/${uni.slug}/learn/lessons/x/progress`, { cookie: ended })).status).toBe(200);
      const spoofed = await send("GET", `/${uni.slug}/admin`, { cookie, "x-site-method": "GET" });
      expect(spoofed.headers.get("x-middleware-request-x-site-method")).toBe("GET");
      const spoofedPost = await send("POST", `/${uni.slug}/admin`, { cookie, "next-action": "7f00aa", "x-site-method": "GET" });
      expect(spoofedPost.headers.get("x-middleware-request-x-site-method")).toBe("POST");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("ignores a cookie that was edited, ended, belongs to someone else or names another institute", async () => {
    const agent = await team("Sid Support", "support_agent");
    const other = await team("Olga Other", "support_agent");
    const uni = await makeUniversity("Cookie Inside U");
    const elsewhere = await makeUniversity("Cookie Elsewhere U");
    const good = sealCookie("inspect", [uni.id, agent.userId], new Date(Date.now() + 60_000));
    const cases: Record<string, string> = {
      edited: good.replace(agent.userId, other.userId),
      "edited end": good.replace(/\.(\d+)\./, (_, ms) => `.${Number(ms) + 3_600_000}.`),
      ended: sealCookie("inspect", [uni.id, agent.userId], new Date(Date.now() - 1000)),
      "someone else's": sealCookie("inspect", [uni.id, other.userId], new Date(Date.now() + 60_000)),
      "another institute's": sealCookie("inspect", [elsewhere.id, agent.userId], new Date(Date.now() + 60_000)),
      "a view-as seal": sealCookie("view_as", [uni.id, agent.userId], new Date(Date.now() + 60_000)),
      unsigned: `${uni.id}.${agent.userId}`,
    };
    for (const [what, value] of Object.entries(cases)) {
      await browserOf(agent.userId, value);
      const ctx = await spaceContext(uni.slug);
      expect(ctx.inspecting, what).toBeNull();
      expect(ctx.isAdminUser, what).toBe(false);
    }
    expect(openCookie("inspect", good, 2)?.parts).toEqual([uni.id, agent.userId]);
  });

  it("stops working the moment the person loses platform.inspect", async () => {
    const u = await makeUser("Losing Agent");
    await grant(u.id, "support_agent");
    const uni = await makeUniversity("Lost Role U");
    await browserOf(u.id, { universityId: uni.id });
    expect((await spaceContext(uni.slug)).inspecting).not.toBeNull();
    await systemDb().update(roleAssignments).set({ revokedAt: new Date() }).where(eq(roleAssignments.userId, u.id));
    const ctx = await spaceContext(uni.slug);
    expect(ctx.inspecting).toBeNull();
    expect(ctx.isAdminUser).toBe(false);
  });

  it("can't be carried into a session signed in as someone else", async () => {
    const boss = await team("Zara Super", "super_admin");
    const uni = await makeUniversity("No Carry U");
    const asha = await person("Asha Learner", "student", { universityId: uni.id });
    const own = await createSession(boss.userId, "password", client);
    const jar = cookieJar({ [sessionCookieName()]: own.token });
    await beginImpersonation(asha.user.id, { jar, client });
    // The boss's look-inside cookie, now in a browser signed in as Asha.
    jar.values.set(inspectCookieName(), sealCookie("inspect", [uni.id, boss.userId], new Date(Date.now() + 60_000)));
    browser.jar = jar;
    const ctx = await spaceContext(uni.slug);
    expect(ctx.inspecting).toBeNull();
    expect(ctx.actor.userId).toBe(asha.user.id);
    expect(ctx.actor.viewedBy).toBeUndefined();
  });
});

/** Every element of this type in a tree as the layout returned it (props as given, not rendered). */
function elementsOf(node: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap((n) => elementsOf(n, type));
  if (!isValidElement(node)) return [];
  const el = node as ReactElement<Record<string, unknown>>;
  const inProps = Object.entries(el.props).flatMap(([k, v]) => (k === "children" || isValidElement(v) || Array.isArray(v) ? elementsOf(v, type) : []));
  return [...(el.type === type ? [el] : []), ...inProps];
}

describe("look inside: the admin panel", () => {
  it("renders the institute's own admin panel with the info bar, and no create menu", async () => {
    const agent = await team("Sid Support", "support_agent");
    const { uni } = await setupCourse({ name: "Rendered Inside U" });
    await browserOf(agent.userId, { universityId: uni.id });
    const tree = await AdminLayout({ children: null, params: Promise.resolve({ uni: uni.slug }) });
    const [shell] = elementsOf(tree, AppShell);
    expect(shell).toBeDefined();
    const [bar] = elementsOf(shell.props.bars, LookInsideBar);
    expect(bar.props).toMatchObject({ institute: "Rendered Inside U", universityId: uni.id });
    expect(bar.props.minutes as number).toBeGreaterThanOrEqual(29);
    // Areas open from view actions only, and nothing to create.
    expect((shell.props.areas as unknown[]).length).toBeGreaterThan(0);
    expect(shell.props.create).toEqual([]);
  });

  it("shows no info bar without a look inside", async () => {
    const uni = await makeUniversity("Plain Panel U");
    const admin = await person("Plain Admin", "institute_admin", { universityId: uni.id });
    await browserOf(admin.user.id);
    const tree = await AdminLayout({ children: null, params: Promise.resolve({ uni: uni.slug }) });
    const [shell] = elementsOf(tree, AppShell);
    expect(elementsOf(shell.props.bars, LookInsideBar)).toEqual([]);
  });
});

describe("view as: the cookie is sealed and bound to the Super Admin who opened it", () => {
  it("lets the Super Admin who opened it view, and nobody holding a copy", async () => {
    const boss = await team("Zara Super", "super_admin");
    const other = await team("Zed Super", "super_admin");
    const { uni, student } = await setupCourse({ name: "View As Seal U" });
    const riya = await student("Riya Sharma");
    const sealed = sealCookie("view_as", [uni.id, riya.userId, boss.userId], new Date(Date.now() + 60_000));

    const s = await createSession(boss.userId, "password", client);
    browser.jar = cookieJar({ [sessionCookieName()]: s.token, zinny_view_as: sealed });
    expect((await spaceContext(uni.slug)).actor.userId).toBe(riya.userId);

    for (const value of [sealed, `${uni.id}:${riya.userId}`, sealed.replace(boss.userId, other.userId)]) {
      const o = await createSession(other.userId, "password", client);
      browser.jar = cookieJar({ [sessionCookieName()]: o.token, zinny_view_as: value });
      expect((await spaceContext(uni.slug)).actor.userId).toBe(other.userId);
    }
  });
});
