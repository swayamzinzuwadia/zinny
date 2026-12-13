/**
 * The demo seed gives the Zinny team its Marketplace Manager (admin redesign, part 2; 7.2 and
 * appendix B, decision 9). marketplace-manager.test.ts calls seedMarketplaceManager itself, so
 * this runs the real demo seed: Manav holds custom_platform, pointed at a live Zinny team role
 * named Marketplace Manager that decides who sells, views analytics and looks inside institutes.
 */
import { afterAll, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { customRoles, roleAssignments, users } from "@/db/schema";
import { seedDemo } from "@/db/seed";
import { loadActor } from "@/server/actor";
import { canPlatform } from "@/server/authz/engine";
import { ACTIONS, type Action } from "@/server/authz/roles";
import { setTestModules } from "@/server/registry";
import zinnyTeamPanel from "@/modules/zinny-team-panel";

afterAll(async () => {
  setTestModules([]);
  await closeDb();
});

async function quietSeed() {
  const log = console.log;
  console.log = () => {};
  try {
    return await seedDemo();
  } finally {
    console.log = log;
  }
}

const THREE_ACTIONS = ["platform.inspect", "platform.marketplace", "platform.view_analytics"];

describe("the demo seed's Marketplace Manager", () => {
  it("gives Manav custom_platform, pointed at a live Zinny team role named Marketplace Manager with exactly its three actions", async () => {
    setTestModules([zinnyTeamPanel], { only: true });
    await quietSeed();

    const [manav] = await systemDb().select().from(users).where(eq(users.email, "manav@zinny.demo"));
    expect(manav).toBeTruthy();
    // He signs in to the demo with the demo password, like the rest of the Zinny team.
    expect(manav.passwordHash).toBeTruthy();

    // His only live role: custom_platform on the Zinny team, pointed at a custom role.
    const held = await systemDb()
      .select()
      .from(roleAssignments)
      .where(and(eq(roleAssignments.userId, manav.id), isNull(roleAssignments.revokedAt)));
    expect(held.map((a) => [a.role, a.scopeType, a.universityId, a.endsAt])).toEqual([["custom_platform", "platform", null, null]]);
    expect(held[0].customRoleId).toEqual(expect.any(String));

    // A Zinny team role (no institute), not archived, with exactly its three actions.
    const [role] = await systemDb().select().from(customRoles).where(eq(customRoles.id, held[0].customRoleId!));
    expect(role).toMatchObject({ universityId: null, kind: "custom_platform", name: "Marketplace Manager", archivedAt: null });
    expect([...role.actions].sort()).toEqual(THREE_ACTIONS);

    // So Manav, signed in, holds those three Zinny team actions and no other.
    const actor = await loadActor(manav.id, null);
    const teamActions = (ACTIONS.filter((a) => a.startsWith("platform.")) as Action[]).filter((a) => canPlatform(actor, a));
    expect(teamActions.sort()).toEqual(THREE_ACTIONS);
  });
});
