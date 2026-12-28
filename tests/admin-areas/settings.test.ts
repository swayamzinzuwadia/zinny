/**
 * Settings and Insights completed (admin redesign part 12c): an Institute Admin edits the
 * institute's own details (university.update, checked first) and the change is logged; the
 * Activity log is for audit.view and shows Zinny's visits with a badge, the reason and how long
 * they lasted.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, roleAssignments, supportSessions, universities } from "@/db/schema";
import { loadActor } from "@/server/actor";
import { changeRole, ownInstitute, updateOwnInstitute } from "@/server/core";
import { canSeeActivity, instituteActivity } from "@/modules/reports-board/activity";
import { grant, makeUser, person, setupCourse } from "../fixtures";

afterAll(closeDb);

type World = Awaited<ReturnType<typeof setupCourse>>;
let w: World;

beforeAll(async () => {
  w = await setupCourse({ name: "Settings Areas U" });
});

describe("updateOwnInstitute", () => {
  it("lets an Institute Admin change the name, legal name, address, GSTIN, state, colour and logo, logged with before and after", async () => {
    const after = await updateOwnInstitute(w.admin, {
      name: "Settings Areas College",
      legalName: "Settings Areas Education Trust",
      address: "12 MG Road\nPune 411001",
      gstin: "27abcde1234f1z5",
      stateCode: "27",
      primaryColor: "#0B5E4C",
      logoUrl: "https://example.org/logo.png",
    });
    expect(after).toMatchObject({ name: "Settings Areas College", gstin: "27ABCDE1234F1Z5", branding: { primaryColor: "#0b5e4c", logoUrl: "https://example.org/logo.png" } });
    const [log] = await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, w.uni.id), eq(auditLog.action, "university.update"), eq(auditLog.actorUserId, w.admin.userId)));
    expect(log.data).toMatchObject({ by: "institute", before: { name: "Settings Areas U" }, after: { name: "Settings Areas College" } });
    expect((await ownInstitute(w.admin)).address).toBe("12 MG Road\nPune 411001");
  });

  it("refuses everyone without university.update, before changing anything", async () => {
    const board = await (await person("Bo Board", "board_owner", { universityId: w.uni.id })).actor();
    const accounts = await (await person("Al Accounts", "accounts_fees", { universityId: w.uni.id })).actor();
    for (const who of [w.hod, board, accounts]) await expect(updateOwnInstitute(who, { name: "Taken over" })).rejects.toThrow(/access/);
    const [u] = await systemDb().select().from(universities).where(eq(universities.id, w.uni.id));
    expect(u.name).toBe("Settings Areas College");
  });

  it("follows the action, not the role name: a custom role with only university.update may", async () => {
    const editor = await makeUser("Dee Details");
    await grant(editor.id, "custom_institute", { universityId: w.uni.id });
    // A custom role's grants come from its saved row; this one holds only the details ability.
    const base = await loadActor(editor.id, w.uni.id);
    const actor = { ...base, assignments: base.assignments.map((a) => ({ ...a, grants: ["university.view", "university.update"] as never })) };
    await expect(updateOwnInstitute(actor, { legalName: "Edited By Details Editor" })).resolves.toMatchObject({ legalName: "Edited By Details Editor" });
  });

  it("keeps the web address, time zone and invoice prefix with Zinny, and checks what it is given", async () => {
    await expect(updateOwnInstitute(w.admin, { gstin: "29ABCDE1234F1Z5" })).rejects.toThrow(/must match/);
    await expect(updateOwnInstitute(w.admin, { primaryColor: "#fafafa" })).rejects.toThrow(/too light/);
    await expect(updateOwnInstitute(w.admin, { logoUrl: "javascript:alert(1)" })).rejects.toThrow(/https/);
    for (const logoUrl of ["https://127.0.0.1/logo.png", "https://10.0.0.5/logo.png", "https://[::1]/logo.png", "https://localhost/logo.png", "https://metadata.internal/x", "https://example.org:8443/logo.png"]) {
      await expect(updateOwnInstitute(w.admin, { logoUrl }), logoUrl).rejects.toThrow(/private address/);
    }
    await expect(updateOwnInstitute({ ...w.admin, limitedSession: "website" }, { name: "From a link" })).rejects.toThrow(/password/);
    // Fields the institute doesn't own are simply not part of the patch.
    await updateOwnInstitute(w.admin, { slug: "taken", timezone: "UTC", invoicePrefix: "XX" } as never);
    const [u] = await systemDb().select().from(universities).where(eq(universities.id, w.uni.id));
    expect([u.slug, u.timezone, u.invoicePrefix]).toEqual([w.uni.slug, w.uni.timezone, w.uni.invoicePrefix]);
  });
});

describe("the Activity log", () => {
  it("opens for audit.view across the institute only", async () => {
    expect(canSeeActivity(w.admin)).toBe(true);
    expect(canSeeActivity(w.hod)).toBe(false);
    await expect(instituteActivity(w.hod)).rejects.toThrow(/access/);
    const board = await (await person("Bea Board", "board_owner", { universityId: w.uni.id })).actor();
    await expect(instituteActivity(board)).rejects.toThrow(/access/);
  });

  it("lists the institute's own changes, newest first, filtered by person and kind", async () => {
    const page = await instituteActivity(w.admin, { kind: "settings" });
    expect(page.entries.map((e) => e.action)).toContain("university.update");
    expect(page.entries.every((e) => e.kind === "settings")).toBe(true);
    const mine = await instituteActivity(w.admin, { person: w.admin.userId });
    expect(mine.entries.every((e) => e.whoId === w.admin.userId)).toBe(true);
    expect(mine.entries.find((e) => e.action === "university.update")?.label).toBe("Changed the institute's details");
  });

  it("shows Zinny's visits with a badge, the reason and how long they lasted", async () => {
    const staff = await makeUser("Sid Support");
    await grant(staff.id, "support_agent");
    const started = new Date(Date.now() - 50 * 60_000);
    const [session] = await systemDb()
      .insert(supportSessions)
      .values({ staffUserId: staff.id, universityId: w.uni.id, reason: "Fixing a problem they reported", startedAt: started, expiresAt: new Date(started.getTime() + 120 * 60_000), endedAt: new Date(started.getTime() + 35 * 60_000) })
      .returning();
    await systemDb()
      .insert(auditLog)
      .values([
        { universityId: w.uni.id, actorUserId: staff.id, supportSessionId: session.id, action: "support.enter", entity: "support_session", entityId: session.id, data: { reason: session.reason }, at: started },
        { universityId: w.uni.id, actorUserId: staff.id, supportSessionId: session.id, action: "batch.update", entity: "batch", entityId: w.batch.id, data: {}, at: new Date(started.getTime() + 10 * 60_000) },
        { universityId: w.uni.id, actorUserId: staff.id, supportSessionId: session.id, action: "support.exit", entity: "support_session", entityId: session.id, data: {}, at: new Date(started.getTime() + 35 * 60_000) },
        { universityId: w.uni.id, actorUserId: staff.id, action: "plat.inspect.start", entity: "university", entityId: w.uni.id, data: { expiresAt: new Date(started.getTime() + 5 * 60_000).toISOString() }, at: started },
      ]);
    const page = await instituteActivity(w.admin, { kind: "zinny" });
    const enter = page.entries.find((e) => e.action === "support.enter")!;
    expect(enter.zinny).toEqual({ how: "Support mode", reason: "Fixing a problem they reported", minutes: 35, open: false });
    // A change made inside the session is Zinny's too, even though its own action is ordinary.
    expect(page.entries.find((e) => e.action === "batch.update")?.zinny?.how).toBe("Support mode");
    // A look inside that ran out by itself lasted until it expired.
    expect(page.entries.find((e) => e.action === "plat.inspect.start")?.zinny).toMatchObject({ how: "Looking inside", minutes: 5 });
    // The institute's own work carries no badge.
    const own = await instituteActivity(w.admin, { person: w.admin.userId });
    expect(own.entries.every((e) => e.zinny === null)).toBe(true);
  });

  it("pages through every entry once, even when several share a millisecond", async () => {
    const x = await setupCourse({ name: "Activity Paging U" });
    // Seven entries a few microseconds apart, as rows written by one request are.
    await systemDb().execute(sql`
      insert into audit_log (university_id, actor_user_id, action, entity, entity_id, data, at)
      select ${x.uni.id}::uuid, ${x.admin.userId}::uuid, 'batch.update', 'paging_probe', n::text, '{}'::jsonb,
             timestamptz '2026-03-04 10:00:00.123+00' + (n * interval '100 microseconds')
      from generate_series(1, 7) n`);
    const seen: string[] = [];
    let before: string | undefined;
    for (let i = 0; i < 10; i++) {
      const page = await instituteActivity(x.admin, { entity: "paging_probe", before }, 3);
      seen.push(...page.entries.map((e) => e.entityId!));
      if (!page.next) break;
      before = page.next;
    }
    expect(seen).toEqual(["7", "6", "5", "4", "3", "2", "1"]);
  });

  it("calls an entry Zinny's by who made it, never by its action's name", async () => {
    const x = await setupCourse({ name: "Activity Who U" });
    const member = await makeUser("Tia Team");
    await grant(member.id, "account_manager");
    const signedInAs = await makeUser("Ivy Impersonated");
    await grant(signedInAs.id, "board_owner", { universityId: x.uni.id });
    const at = new Date(Date.now() - 60_000);
    await systemDb()
      .insert(auditLog)
      .values([
        // An institute's own entry whose action happens to start with "plat.": not Zinny's.
        { universityId: x.uni.id, actorUserId: x.admin.userId, action: "plat.lookalike", entity: "university", entityId: x.uni.id, data: {}, at },
        // A Zinny team member's change here, outside any support session: Zinny's.
        { universityId: x.uni.id, actorUserId: member.id, action: "plat.licence.update", entity: "university", entityId: x.uni.id, data: {}, at },
        // Done by a Super Admin signed in as an institute person: Zinny's.
        { universityId: x.uni.id, actorUserId: signedInAs.id, action: "batch.update", entity: "batch", entityId: x.batch.id, data: { impersonatedBy: member.id }, at },
      ]);
    const all = await instituteActivity(x.admin);
    const by = (a: string) => all.entries.find((e) => e.action === a)!;
    expect(by("plat.lookalike").zinny).toBeNull();
    expect(by("plat.lookalike").kind).toBeNull();
    expect(by("plat.licence.update").zinny?.how).toBe("Zinny team");
    expect(by("batch.update").zinny?.how).toBe("Signed in as them");
    const zinny = await instituteActivity(x.admin, { kind: "zinny" });
    expect(zinny.entries.map((e) => e.action).sort()).toEqual(["batch.update", "plat.licence.update"]);
  });

  it("says whose role changed, from what to what, in plain words", async () => {
    const x = await setupCourse({ name: "Activity Words U" });
    const t = await person("Tara Words", "permanent_faculty", { universityId: x.uni.id, departmentId: x.dept.id });
    const [role] = await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, t.user.id), eq(roleAssignments.universityId, x.uni.id)));
    await changeRole(x.admin, role.id, { role: "visiting_faculty", departmentId: x.dept.id, endsAt: new Date(Date.now() + 30 * 86_400_000) });
    const page = await instituteActivity(x.admin, { kind: "people" });
    const labels = page.entries.map((e) => e.label);
    expect(labels).toContain("Changed Tara Words's role from Permanent Faculty to Visiting Faculty");
    expect(labels).toContain("Gave Tara Words the Visiting Faculty role");
    expect(labels).toContain("Took back Tara Words's Permanent Faculty role");
    expect(page.entries.find((e) => e.action === "role.change")?.record).toBe("Role");
  });
});
