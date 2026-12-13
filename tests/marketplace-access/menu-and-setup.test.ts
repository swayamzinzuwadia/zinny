/**
 * The marketplace as each role sees it, and the core steps that follow the seller state (admin
 * redesign, part 1, spec 3.3 and 3.4): the Marketplace section opens for whoever may see its
 * sales or sell, not for whoever edits courses; "Sell on the marketplace" is an ability of its
 * own; the setup checklist and the New course form follow whether the institute is Selling.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { customRoles, roleAssignments } from "@/db/schema";
import { abilitiesFor, actionsForAbilities, effectiveGrants, PLATFORM_ABILITIES } from "@/server/authz/abilities";
import { roleSummaries } from "@/server/authz/capabilities";
import { canPlatform } from "@/server/authz/engine";
import { setMarketplaceAccess } from "@/server/core";
import { menuFor } from "@/server/authz/menu";
import { ROLE_GRANTS } from "@/server/authz/roles";
import { loadActor } from "@/server/actor";
import { courseNextSteps, setupChecklist } from "@/server/services/setup";
import { createCourseQuickly, marketplaceFor } from "@/server/services/quick-course";
import { enterSupportMode, exitSupportMode } from "@/server/services/support";
import { grant, makeUser, person, uniqueCode } from "../fixtures";
import { cast, setSeller } from "./helpers";

afterAll(closeDb);

type Cast = Awaited<ReturnType<typeof cast>>;
let c: Cast;

beforeAll(async () => {
  c = await cast("Menu U");
});

const marketplaceSection = (actor: Parameters<typeof menuFor>[0]) => menuFor(actor, c.uni.id).find((s) => s.key === "marketplace");

describe("the Marketplace section", () => {
  it("opens with Seller status, in full for the Institute Admin and for a HOD's department", () => {
    expect(marketplaceSection(c.admin)).toMatchObject({ access: "full", items: [expect.objectContaining({ label: "Seller status", href: "/marketplace/seller" }), expect.anything(), expect.anything(), expect.anything()] });
    expect(marketplaceSection(c.hod)?.access).toBe("dept");
  });

  it("opens read only for Board / Owner and Accounts & Fees, who see the sales", () => {
    expect(marketplaceSection(c.board)?.access).toBe("view");
    expect(marketplaceSection(c.accounts)?.access).toBe("view");
  });

  it("stays closed for faculty and students", async () => {
    const faculty = await (await person("Faculty Farah", "permanent_faculty", { universityId: c.uni.id, departmentId: c.dept.id })).actor();
    expect(marketplaceSection(faculty)).toBeUndefined();
    expect(menuFor(c.student, c.uni.id).find((s) => s.key === "marketplace")).toBeUndefined();
  });

  it("follows the marketplace actions, not course editing, for a custom role", async () => {
    const make = async (actions: string[], kind: "custom_institute" | "custom_department") => {
      const [role] = await systemDb()
        .insert(customRoles)
        .values({ universityId: c.uni.id, kind, name: `Role ${uniqueCode()}`, actions })
        .returning();
      const u = await makeUser("Custom Person");
      await grant(u.id, kind, kind === "custom_department" ? { universityId: c.uni.id, departmentId: c.dept.id } : { universityId: c.uni.id });
      await systemDb().update(roleAssignments).set({ customRoleId: role.id }).where(eq(roleAssignments.userId, u.id));
      return loadActor(u.id, c.uni.id);
    };
    // Edits courses, but selling is switched off: no Marketplace.
    const editor = await make(actionsForAbilities("custom_department", ["courses.view", "courses.edit"]), "custom_department");
    expect(marketplaceSection(editor)).toBeUndefined();
    // Only sees the sales, across the institute.
    const viewer = await make(actionsForAbilities("custom_institute", ["marketplace.view"]), "custom_institute");
    expect(marketplaceSection(viewer)?.access).toBe("view");
    // Sells in one department.
    const seller = await make(actionsForAbilities("custom_department", ["marketplace.manage"]), "custom_department");
    expect(marketplaceSection(seller)?.access).toBe("dept");
  });
});

describe("abilities", () => {
  it("offer 'See marketplace sales' and 'Sell on the marketplace' to the roles that work at department reach or wider", () => {
    for (const role of ["hod", "board_owner", "accounts_fees", "custom_institute", "custom_department"] as const) {
      expect(abilitiesFor(role).map((a) => a.key), role).toEqual(expect.arrayContaining(["marketplace.view", "marketplace.manage"]));
    }
    expect(abilitiesFor("permanent_faculty").map((a) => a.key)).not.toContain("marketplace.manage");
    // Selling needs seeing the sales.
    expect(actionsForAbilities("custom_institute", ["marketplace.manage"]).sort()).toEqual(["marketplace.manage", "marketplace.view"]);
  });

  it("give the built-in roles what the spec says", () => {
    expect(ROLE_GRANTS.institute_admin).toEqual(expect.arrayContaining(["marketplace.view", "marketplace.manage"]));
    expect(ROLE_GRANTS.hod).toEqual(expect.arrayContaining(["marketplace.view", "marketplace.manage"]));
    expect(ROLE_GRANTS.board_owner).toContain("marketplace.view");
    expect(ROLE_GRANTS.board_owner).not.toContain("marketplace.manage");
    expect(ROLE_GRANTS.accounts_fees).toContain("marketplace.view");
    expect(ROLE_GRANTS.accounts_fees).not.toContain("marketplace.manage");
    expect(ROLE_GRANTS.permanent_faculty).not.toContain("marketplace.view");
  });

  it("keep an edited HOD role's selling only when it was saved with it", () => {
    expect(effectiveGrants("hod", ["course.view", "course.update"])).not.toContain("marketplace.manage");
    expect(effectiveGrants("hod", ["course.view", "course.update", "marketplace.view", "marketplace.manage"])).toEqual(expect.arrayContaining(["marketplace.view", "marketplace.manage"]));
  });

  it("show the Marketplace section on the Roles and permissions page", () => {
    const admin = roleSummaries().find((r) => r.key === "institute_admin")!;
    expect(admin.sections.find((s) => s.key === "marketplace")).toMatchObject({ access: "full", abilities: expect.arrayContaining([expect.objectContaining({ key: "marketplace.manage", can: true })]) });
    const board = roleSummaries().find((r) => r.key === "board_owner")!;
    expect(board.sections.find((s) => s.key === "marketplace")).toMatchObject({ access: "view" });
  });

  // Flipped on purpose in the admin redesign, part 2 (7.2 and appendix B, decision 9): part 1 kept
  // this with the Super Admin alone; now the ability is no longer locked, so a team role can be
  // given it (the seeded Marketplace Manager). No other built-in team role holds it by default.
  it("keep deciding on sellers with the Super Admin by default, and let a team role be given it", async () => {
    expect(ROLE_GRANTS.super_admin).toContain("platform.marketplace");
    expect(PLATFORM_ABILITIES.find((a) => a.key === "platform.marketplace")?.locked).toBeFalsy();
    for (const role of ["account_manager", "support_agent", "content_qa", "finance_admin", "custom_platform"] as const) {
      expect(ROLE_GRANTS[role], role).not.toContain("platform.marketplace");
      expect(abilitiesFor(role).map((a) => a.key), role).toContain("platform.marketplace");
      expect(effectiveGrants(role, ["platform.marketplace", "platform.view_analytics"]) ?? ROLE_GRANTS[role], role).toContain("platform.marketplace");
    }
    expect(canPlatform(c.superAdmin, "platform.marketplace")).toBe(true);
    expect(canPlatform(c.accountManager, "platform.marketplace")).toBe(false);
    expect(canPlatform(c.supportAgent, "platform.marketplace")).toBe(false);
  });
});

describe("the setup checklist and the New course form", () => {
  const step = async () => (await setupChecklist(c.admin, c.uni.slug))!.items.find((i) => i.key === "marketplace")!;

  it("ask to apply until the institute is Selling, then to list", async () => {
    await setSeller(c.uni.id, "off");
    expect(await step()).toMatchObject({ label: "Apply to sell on the marketplace", action: "Apply to sell", done: false, href: `/${c.uni.slug}/admin/marketplace/seller` });
    await setSeller(c.uni.id, "applied");
    expect(await step()).toMatchObject({ label: "Apply to sell on the marketplace", action: "See your application", done: false });
    // Not approved, in Seller status's words: Zinny declined the application, or ended selling it had approved.
    await setMarketplaceAccess(c.superAdmin, c.uni.id, { from: "applied", to: "declined", note: "Not yet, add a recorded course first." });
    expect(await step()).toMatchObject({ label: "Apply to sell on the marketplace", action: "See why", done: false, hint: expect.stringMatching(/^Zinny didn't approve your application\./) });
    await setSeller(c.uni.id, "approved");
    expect(await step()).toMatchObject({ label: "List on the marketplace", done: false, href: `/${c.uni.slug}/admin/marketplace` });
    await setMarketplaceAccess(c.superAdmin, c.uni.id, { from: "approved", to: "declined", note: "Ended after refund complaints." });
    expect(await step()).toMatchObject({ label: "Apply to sell on the marketplace", action: "See why", done: false, hint: expect.stringMatching(/^Zinny ended your selling\./) });
    await setSeller(c.uni.id, "approved");
  });

  it("offers selling a seat on the New course form only while Selling with live seats, and otherwise says why", async () => {
    await setSeller(c.uni.id, "off");
    expect(await marketplaceFor(c.uni.id)).toBe("off");
    await setSeller(c.uni.id, "applied");
    expect(await marketplaceFor(c.uni.id)).toBe("applied");
    await setMarketplaceAccess(c.superAdmin, c.uni.id, { from: "applied", to: "declined", note: "Not yet, add a recorded course first." });
    expect(await marketplaceFor(c.uni.id)).toBe("declined");
    await setSeller(c.uni.id, "approved");
    await setMarketplaceAccess(c.superAdmin, c.uni.id, { from: "approved", to: "declined", note: "Ended after refund complaints." });
    expect(await marketplaceFor(c.uni.id)).toBe("ended");
    // Zinny already approved these two, so the form doesn't ask them to get approved.
    await setSeller(c.uni.id, "paused", { note: "Paused for a check." });
    expect(await marketplaceFor(c.uni.id)).toBe("paused");
    await setSeller(c.uni.id, "approved", { liveAllowed: false });
    expect(await marketplaceFor(c.uni.id)).toBe("no_live_seats");
    await setSeller(c.uni.id, "approved");
    expect(await marketplaceFor(c.uni.id)).toBe("selling");
  });

  it("refuses a seat on the marketplace from the New course form when not Selling, naming the part to fix", async () => {
    await setSeller(c.uni.id, "paused", { note: "Paused." });
    await expect(
      createCourseQuickly(c.hod, {
        title: `Quick ${uniqueCode()}`,
        departmentId: c.dept.id,
        pricePaise: 0,
        batch: { name: "Morning", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 10, slots: [{ weekday: 1, startTime: "09:00", endTime: "11:00" }] },
        teachMyself: true,
        marketplace: { pricePaise: 100_000 },
      }),
    ).rejects.toMatchObject({ status: 422, code: "not_selling", details: { section: "publish" } });
  });

  it("suggests applying after a new course only to someone who may apply", async () => {
    await setSeller(c.uni.id, "off");
    const course = await createCourseQuickly(c.hod, { title: `Next ${uniqueCode()}`, departmentId: c.dept.id, pricePaise: 0 });
    const adminSteps = await courseNextSteps(c.admin, c.uni.slug, course.courseId, { canInvite: true });
    expect(adminSteps.find((s) => s.key === "marketplace")).toMatchObject({ label: "Apply to sell on the marketplace" });
    const hodSteps = await courseNextSteps(c.hod, c.uni.slug, course.courseId, { canInvite: false });
    expect(hodSteps.find((s) => s.key === "marketplace")).toBeUndefined();
    await setSeller(c.uni.id, "approved");
    expect((await courseNextSteps(c.hod, c.uni.slug, course.courseId, { canInvite: false })).find((s) => s.key === "marketplace")).toMatchObject({
      label: "Sell the recordings on the marketplace",
    });
  });

  it("suggests selling a new course's recordings only to someone who may sell it", async () => {
    await setSeller(c.uni.id, "approved");
    // A role saved after this part, with "Create and edit courses" but not "Sell on the marketplace":
    // the course's Marketplace tab isn't there for it, so neither is the step that leads to it.
    const [role] = await systemDb()
      .insert(customRoles)
      .values({ universityId: c.uni.id, kind: "custom_department", name: `Course editor ${uniqueCode()}`, actions: actionsForAbilities("custom_department", ["courses.view", "courses.edit"]) })
      .returning();
    const u = await makeUser("Course Editor");
    await grant(u.id, "custom_department", { universityId: c.uni.id, departmentId: c.dept.id });
    await systemDb().update(roleAssignments).set({ customRoleId: role.id }).where(eq(roleAssignments.userId, u.id));
    const editor = await loadActor(u.id, c.uni.id);
    const course = await createCourseQuickly(editor, { title: `Edited ${uniqueCode()}`, departmentId: c.dept.id, pricePaise: 0 });
    const step = async (who: Parameters<typeof courseNextSteps>[0]) => (await courseNextSteps(who, c.uni.slug, course.courseId, { canInvite: false })).find((s) => s.key === "marketplace");
    expect(await step(editor)).toBeUndefined();
    expect(await step(c.hod)).toMatchObject({ label: "Sell the recordings on the marketplace", href: `/${c.uni.slug}/admin/products/courses/${course.courseId}?tab=marketplace` });
  });

  it("doesn't suggest applying to the Zinny team in support mode, who can't apply for the institute", async () => {
    await setSeller(c.uni.id, "off");
    const course = await createCourseQuickly(c.hod, { title: `Support ${uniqueCode()}`, departmentId: c.dept.id, pricePaise: 0 });
    const session = await enterSupportMode(c.supportAgent, c.uni.id, "Helping them set up a course");
    const inside = await loadActor(c.supportAgent.userId, c.uni.id, { session: null });
    expect(inside.supportSessionId).toBe(session.id);
    expect((await courseNextSteps(inside, c.uni.slug, course.courseId, { canInvite: true })).find((s) => s.key === "marketplace")).toBeUndefined();
    expect((await courseNextSteps(c.admin, c.uni.slug, course.courseId, { canInvite: true })).find((s) => s.key === "marketplace")).toMatchObject({ label: "Apply to sell on the marketplace" });
    await exitSupportMode(c.supportAgent, session.id);
  });
});
