/**
 * The Zinny team's actions added in the admin redesign, part 2 (7.2): platform.inspect ("Look
 * inside institutes"), platform.activity ("See all activity") and platform.monitor ("Watch jobs,
 * errors and messages"). Who holds each by default, an allow and a deny per team role where the
 * reads happen (withPlatformRead), that any team role can be given each, and that holding one
 * opens the panel and nothing more.
 */
import { afterAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import type { RoleName } from "@/db/schema";
import { PLATFORM_ABILITIES, PLATFORM_SECTIONS, abilitiesFor, actionsForAbilities, effectiveGrants } from "@/server/authz/abilities";
import { canPlatform, type Actor, type Assignment } from "@/server/authz/engine";
import { ACTIONS, ROLE_GRANTS, type ZinnyTeamAction } from "@/server/authz/roles";
import { withPlatformRead } from "@/server/core";
import { ForbiddenError } from "@/server/errors";
import { PLATFORM_ACTIONS, isZinnyTeam, platformAreasFor } from "@/modules/zinny-team-panel/lib/access";
import { MARKETPLACE_MANAGER } from "@/modules/zinny-team-panel/seed";

afterAll(closeDb);

const NEW = ["platform.inspect", "platform.activity", "platform.monitor"] as const satisfies readonly ZinnyTeamAction[];

/** A Zinny team member holding one role, as they act on /platform; `stored` is a saved edit or a custom role's actions. */
function member(role: RoleName, stored: readonly string[] | null = null): Actor {
  const grants = effectiveGrants(role, stored);
  const assignment: Assignment = { role, scopeType: "platform", universityId: null, departmentId: null, batchId: null, startsAt: new Date(0), endsAt: null, ...(grants ? { grants } : {}) };
  return { userId: "00000000-0000-4000-8000-00000000a11d", name: role, email: `${role}@zinny.test`, universityId: null, assignments: [assignment], supportSessionId: null };
}

const marketplaceManager = () => member("custom_platform", actionsForAbilities("custom_platform", MARKETPLACE_MANAGER.abilities));

/** Who holds each new action by default (7.2). */
const HOLDERS: [string, () => Actor, Record<(typeof NEW)[number], boolean>][] = [
  ["Super Admin", () => member("super_admin"), { "platform.inspect": true, "platform.activity": true, "platform.monitor": true }],
  ["Account Manager", () => member("account_manager"), { "platform.inspect": true, "platform.activity": false, "platform.monitor": false }],
  ["Support Agent", () => member("support_agent"), { "platform.inspect": true, "platform.activity": true, "platform.monitor": false }],
  ["Content QA", () => member("content_qa"), { "platform.inspect": false, "platform.activity": false, "platform.monitor": false }],
  ["Finance Admin", () => member("finance_admin"), { "platform.inspect": false, "platform.activity": false, "platform.monitor": false }],
  ["Partnerships", () => member("partnerships"), { "platform.inspect": false, "platform.activity": false, "platform.monitor": false }],
  ["Marketplace Manager", marketplaceManager, { "platform.inspect": true, "platform.activity": false, "platform.monitor": false }],
];

describe("who holds the new actions by default", () => {
  it.each(HOLDERS)("%s", (_, who, expected) => {
    const actor = who();
    for (const action of NEW) expect([action, canPlatform(actor, action)]).toEqual([action, expected[action]]);
  });

  it("is written into the built-in roles, and no institute role holds any of them, whatever a saved row says", () => {
    expect(ROLE_GRANTS.super_admin).toEqual(expect.arrayContaining([...NEW]));
    for (const role of ["institute_admin", "board_owner", "accounts_fees", "hod", "permanent_faculty", "custom_institute", "custom_department", "student"] as RoleName[]) {
      const grants = effectiveGrants(role, [...ACTIONS]) ?? ROLE_GRANTS[role];
      for (const action of NEW) expect(grants, `${role} ${action}`).not.toContain(action);
    }
  });
});

describe("an allow and a deny per team role, where the reads happen", () => {
  it.each(HOLDERS)("%s reads across institutes with exactly the actions it holds", async (_, who, expected) => {
    const actor = who();
    for (const action of NEW) {
      const outcome = await withPlatformRead(actor, action, {}, async () => "read").catch((e) => (e instanceof ForbiddenError ? "refused" : e));
      expect([action, outcome]).toEqual([action, expected[action] ? "read" : "refused"]);
    }
  });
});

describe("any team role can be given each of them", () => {
  const editable: RoleName[] = ["account_manager", "support_agent", "content_qa", "finance_admin", "partnerships", "custom_platform"];
  const KEYS = { "platform.inspect": "platform.inspect", "platform.activity": "platform.activity", "platform.monitor": "platform.monitor" } as const;

  it.each(editable)("%s is offered all three, and a saved edit gives or takes each away", (role) => {
    const offered = abilitiesFor(role).map((a) => a.key);
    for (const action of NEW) expect(offered).toContain(KEYS[action]);
    // What the role switches on today, as the editor shows it.
    const on = abilitiesFor(role)
      .filter((a) => a.actions.every((x) => ROLE_GRANTS[role].includes(x)))
      .map((a) => a.key);
    for (const action of NEW) {
      const given = effectiveGrants(role, actionsForAbilities(role, [...on, KEYS[action]])) ?? [];
      expect(given, `${role} given ${action}`).toContain(action);
      const taken = effectiveGrants(role, actionsForAbilities(role, on.filter((k) => k !== KEYS[action]))) ?? [];
      expect(taken, `${role} without ${action}`).not.toContain(action);
    }
  });

  it("an Account Manager whose edit leaves out Look inside can't look inside", async () => {
    const edited = member("account_manager", actionsForAbilities("account_manager", ["platform.institutes", "platform.licences", "platform.analytics"]));
    expect(canPlatform(edited, "platform.manage_universities")).toBe(true);
    expect(canPlatform(edited, "platform.inspect")).toBe(false);
    await expect(withPlatformRead(edited, "platform.inspect", {}, async () => "read")).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("the abilities and the panel", () => {
  it("are switches in the team's roles: Look inside under Institutes, the other two under a Monitor section", () => {
    const find = (key: string) => PLATFORM_ABILITIES.find((a) => a.key === key)!;
    expect(find("platform.inspect")).toMatchObject({ section: "institutes", label: "Look inside institutes", actions: ["platform.inspect"], readOnly: true });
    expect(find("platform.activity")).toMatchObject({ section: "monitor", label: "See all activity", actions: ["platform.activity"], readOnly: true });
    expect(find("platform.monitor")).toMatchObject({ section: "monitor", label: "Watch jobs, errors and messages", actions: ["platform.monitor"] });
    expect(find("platform.monitor").readOnly).toBeFalsy();
    for (const key of NEW) expect(find(key).locked || find(key).hidden, key).toBeFalsy();
    expect(PLATFORM_SECTIONS.map((s) => s.key)).toContain("monitor");
  });

  it.each(NEW)("holding only %s opens the panel on Home, and nothing else yet", (action) => {
    expect(PLATFORM_ACTIONS).toContain(action);
    const only = member("custom_platform", [action]);
    expect(canPlatform(only, action)).toBe(true);
    expect(isZinnyTeam(only)).toBe(true);
    expect(platformAreasFor(only).map((s) => s.key)).toEqual(["home"]);
  });

  it("leaves the built-in roles' menus as they were, plus the Marketplace's Overview for those who read analytics (part 7)", () => {
    const keys = (role: RoleName) => platformAreasFor(member(role)).map((s) => s.key);
    expect(keys("support_agent")).toEqual(["home", "institutes", "marketplace", "monitor", "analytics"]);
    expect(keys("account_manager")).toEqual(["home", "institutes", "marketplace", "people", "billing", "content", "analytics"]);
    expect(keys("content_qa")).toEqual(["home", "content"]);
  });
});
