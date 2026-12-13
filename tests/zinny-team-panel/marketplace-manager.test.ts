/**
 * The Marketplace Manager (admin redesign, part 2; 7.2 and appendix B, decision 9): a custom team
 * role the seed makes with "Decide who sells on the marketplace", "View analytics" and "Look
 * inside institutes". It decides on sellers beside the Super Admin, because the seller pages and
 * services check the action, never the role. It opens nothing that stays the Super Admin's: Team,
 * Roles, Accounts, the Data console, or editing billing.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, customRoles, roleAssignments } from "@/db/schema";
import { loadActor } from "@/server/actor";
import { canPlatform, type Actor } from "@/server/authz/engine";
import { ACTIONS, type Action } from "@/server/authz/roles";
import { grantPlatformRole, listRoles, saveRole, withPlatformRead } from "@/server/core";
import { applyToSell, decideSeller, sellerDetail, sellerQueue, type ApplicationInput } from "@/modules/marketplace/seller";
import { mktSellerApplications } from "@/modules/marketplace/schema";
import { isZinnyTeam, platformAreasFor } from "@/modules/zinny-team-panel/lib/access";
import { listTables, listRows, updateRow } from "@/modules/zinny-team-panel/data-console";
import { MARKETPLACE_MANAGER, seedMarketplaceManager } from "@/modules/zinny-team-panel/seed";
import { setPersonPassword, startImpersonation } from "@/modules/zinny-team-panel/services/accounts";
import { analytics } from "@/modules/zinny-team-panel/services/analytics";
import { runBillingNow } from "@/modules/zinny-team-panel/services/automation";
import { createInvoice, listInvoices } from "@/modules/zinny-team-panel/services/billing";
import { readBillingSettings, saveBillingSettings } from "@/modules/zinny-team-panel/services/billing-settings";
import { reviewQueue } from "@/modules/zinny-team-panel/services/content";
import { saveLicence } from "@/modules/zinny-team-panel/services/licences";
import { listPeople, personDetail } from "@/modules/zinny-team-panel/services/people";
import { createPlan } from "@/modules/zinny-team-panel/services/plans";
import { startSupport } from "@/modules/zinny-team-panel/services/support";
import { inviteMember, listTeam } from "@/modules/zinny-team-panel/services/team";
import { listUniversities, sellerApplicationsToReview, setUniversityStatus } from "@/modules/zinny-team-panel/services/universities";
import { startViewAs } from "@/modules/zinny-team-panel/services/view-as";
import { drainEvents } from "../helpers/events";
import { uniqueCode } from "../fixtures";
import { cast, sellerRow } from "../marketplace-access/helpers";
import { licence, team } from "./helpers";

afterAll(closeDb);

const ANSWERS: ApplicationInput = {
  storefrontName: "Lakeside Commerce Academy",
  about: "We teach accounting, GST and Tally to shop owners and accountants in training, in small evening batches. ".repeat(2),
  sells: "recorded",
  subjects: "GST, Tally",
  contactName: "Kavita Menon",
  contactPhone: "98200 55555",
  contactEmail: "kavita@lakeside.edu",
  agreed: true,
};

type Cast = Awaited<ReturnType<typeof cast>>;
let c: Cast;
let zara: Actor;
let manager: Actor;
let seeded: Awaited<ReturnType<typeof seedMarketplaceManager>>;
const member = { email: `mm.${uniqueCode().toLowerCase()}@test.zinny`, name: "Mina Marketplace" };

beforeAll(async () => {
  zara = await team("Manager Zara", "super_admin");
  seeded = await seedMarketplaceManager(zara, member);
  manager = await loadActor(seeded.userId, null);
  c = await cast("Manager Seller U");
});

const forbidden = { status: 403 };

describe("the seeded role", () => {
  it("is a custom team role, made once however often the seed runs", async () => {
    const again = await seedMarketplaceManager(zara, member);
    expect(again).toEqual(seeded);
    const rows = await systemDb()
      .select()
      .from(customRoles)
      .where(and(isNull(customRoles.universityId), eq(customRoles.name, MARKETPLACE_MANAGER.name), isNull(customRoles.archivedAt)));
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe("custom_platform");
    expect([...rows[0].actions].sort()).toEqual(["platform.inspect", "platform.marketplace", "platform.view_analytics"]);
    // No new role_name: the person holds custom_platform, pointed at the role.
    const held = await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, seeded.userId), isNull(roleAssignments.revokedAt)));
    expect(held.map((a) => [a.role, a.scopeType, a.customRoleId])).toEqual([["custom_platform", "platform", seeded.roleId]]);
    expect(manager.assignments.map((a) => a.label)).toEqual([MARKETPLACE_MANAGER.name]);
  });

  it("holds exactly its three actions, and no other Zinny team action", () => {
    const held = (ACTIONS.filter((a) => a.startsWith("platform.")) as Action[]).filter((a) => canPlatform(manager, a));
    expect(held.sort()).toEqual(["platform.inspect", "platform.marketplace", "platform.view_analytics"]);
  });

  it("opens the panel on Home, Marketplace and Analytics only", () => {
    expect(isZinnyTeam(manager)).toBe(true);
    expect(platformAreasFor(manager).map((s) => s.key)).toEqual(["home", "marketplace", "analytics"]);
    expect(platformAreasFor(manager).find((s) => s.key === "marketplace")!.pages.map((p) => [p.label, p.href])).toEqual([["Overview", "/marketplace"], ["Sellers", "/marketplace/sellers"], ["Orders", "/marketplace/orders"], ["Buyers", "/marketplace/buyers"]]);
  });
});

describe("what the Marketplace Manager may do", () => {
  it("decides on a seller: reads the queue and the seller page, approves the application, pauses and resumes", async () => {
    await applyToSell(c.admin, ANSWERS);
    expect(await sellerApplicationsToReview(manager)).toBeGreaterThanOrEqual(1);
    const queue = await sellerQueue(manager);
    expect(queue.rows.find((r) => r.id === c.uni.id)).toMatchObject({ state: "applied", application: expect.objectContaining({ storefrontName: ANSWERS.storefrontName }) });
    expect((await sellerDetail(manager, c.uni.id)).application?.storefrontName).toBe(ANSWERS.storefrontName);

    expect(await decideSeller(manager, c.uni.id, { from: "applied", to: "approved", review: "first", liveAllowed: false })).toMatchObject({ move: "approve", state: "approved" });
    expect(await sellerRow(c.uni.id)).toMatchObject({ state: "approved", liveAllowed: false, changedBy: manager.userId });
    const [app] = await systemDb().select().from(mktSellerApplications).where(eq(mktSellerApplications.universityId, c.uni.id));
    expect(app.status).toBe("approved");
    // In the institute's own log, as the Marketplace Manager.
    const logged = await systemDb()
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.universityId, c.uni.id), eq(auditLog.action, "marketplace.access"), eq(auditLog.actorUserId, manager.userId)));
    expect(logged.map((l) => (l.data as { action: string }).action)).toEqual(["approve"]);

    // Pausing still needs the web address typed, whoever decides.
    const pause = { from: "approved" as const, to: "paused" as const, note: "Paused while we check the recorded lessons." };
    await expect(decideSeller(manager, c.uni.id, pause)).rejects.toMatchObject({ status: 422, code: "confirm" });
    await decideSeller(manager, c.uni.id, { ...pause, confirm: c.uni.slug });
    await decideSeller(manager, c.uni.id, { from: "paused", to: "approved" });
    expect(await sellerRow(c.uni.id)).toMatchObject({ state: "approved" });
    await drainEvents();
  });

  it("reads analytics, and looks inside an institute read only", async () => {
    await expect(analytics(manager)).resolves.toBeTruthy();
    const seen = await withPlatformRead(manager, "platform.inspect", { universityId: c.uni.id }, (tx) => tx.select({ id: mktSellerApplications.id }).from(mktSellerApplications));
    expect(seen.length).toBeGreaterThan(0);
  });
});

describe("what stays out of the Marketplace Manager's reach", () => {
  it("the whole activity log and the monitors", async () => {
    await expect(withPlatformRead(manager, "platform.activity", {}, async () => "read")).rejects.toMatchObject(forbidden);
    await expect(withPlatformRead(manager, "platform.monitor", {}, async () => "read")).rejects.toMatchObject(forbidden);
  });

  it("Team: listing it, inviting, giving roles", async () => {
    await expect(listTeam(manager)).rejects.toMatchObject(forbidden);
    await expect(inviteMember(manager, { name: "Nope", email: `nope.${uniqueCode().toLowerCase()}@test.zinny`, role: "support_agent" })).rejects.toMatchObject(forbidden);
    await expect(grantPlatformRole(manager, { email: `nope.${uniqueCode().toLowerCase()}@test.zinny`, name: "Nope", role: "super_admin" })).rejects.toMatchObject(forbidden);
  });

  it("Roles: the team's and any institute's, so it can never widen its own role", async () => {
    await expect(listRoles(manager, null)).rejects.toMatchObject(forbidden);
    await expect(saveRole(manager, null, { id: seeded.roleId, name: MARKETPLACE_MANAGER.name, abilities: ["platform.marketplace", "platform.finance"] })).rejects.toMatchObject(forbidden);
    await expect(saveRole(manager, null, { kind: "custom_platform", name: `Wider ${uniqueCode()}`, abilities: ["platform.monitor"] })).rejects.toMatchObject(forbidden);
    await expect(listRoles(manager, c.uni.id)).rejects.toMatchObject(forbidden);
  });

  it("Accounts: the people list, a person's page, passwords, sign in as and view as", async () => {
    await expect(listPeople(manager, {})).rejects.toMatchObject(forbidden);
    await expect(personDetail(manager, c.admin.userId)).rejects.toMatchObject(forbidden);
    await expect(setPersonPassword(manager, c.admin.userId, { password: "a long new password", confirm: "a long new password" })).rejects.toMatchObject(forbidden);
    await expect(startImpersonation(manager, c.admin.userId)).rejects.toMatchObject(forbidden);
    await expect(startViewAs(manager, c.uni.id, c.student.userId)).rejects.toMatchObject(forbidden);
  });

  it("the Data console", async () => {
    await expect(listTables(manager)).rejects.toMatchObject(forbidden);
    await expect(listRows(manager, "universities")).rejects.toMatchObject(forbidden);
    await expect(updateRow(manager, "seller_access", [c.uni.id], { state: "approved" })).rejects.toMatchObject(forbidden);
  });

  it("editing billing: invoices, licences, plans, billing settings and running billing", async () => {
    await expect(listInvoices(manager)).rejects.toMatchObject(forbidden);
    await expect(
      createInvoice(manager, {
        universityId: c.uni.id,
        periodStart: "2026-12-01",
        periodEnd: "2026-12-31",
        description: "A charge the Marketplace Manager can't raise",
        listPricePaise: 1_000_00,
        gstRateBp: 1800,
        issueDate: "2026-12-01",
        dueDate: "2026-12-15",
      }),
    ).rejects.toMatchObject(forbidden);
    await expect(saveLicence(manager, c.uni.id, licence())).rejects.toMatchObject(forbidden);
    await expect(createPlan(manager, { name: "Not allowed", pricePaise: 100_00, billingMonths: 12, studentCap: 10, staffCap: 2, modules: [] })).rejects.toMatchObject(forbidden);
    await expect(saveBillingSettings(manager, await readBillingSettings())).rejects.toMatchObject(forbidden);
    await expect(runBillingNow(manager)).rejects.toMatchObject(forbidden);
  });

  it("institutes, support mode and content review, which other roles hold", async () => {
    await expect(listUniversities(manager)).rejects.toMatchObject(forbidden);
    await expect(setUniversityStatus(manager, c.uni.id, "suspended", "Ticket 12: should never happen")).rejects.toMatchObject(forbidden);
    await expect(startSupport(manager, c.uni.id, "Ticket 12: looking around")).rejects.toMatchObject(forbidden);
    await expect(reviewQueue(manager, "to-review")).rejects.toMatchObject(forbidden);
  });
});
