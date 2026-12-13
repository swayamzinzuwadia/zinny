/**
 * docs/plan/ownership.json after the admin redesign, part 2: the authz and contract files are
 * core again, the redesign's new route folders have their owners, and check:ownership reads it.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { allowedPrefixes, isAllowed, type Ownership } from "../../scripts/check-ownership";

const ownership = JSON.parse(readFileSync("docs/plan/ownership.json", "utf8")) as Ownership;

/** Every agent check:ownership would let change this path. Core's files have none. */
const owners = (path: string) => Object.keys(ownership.agents).filter((agent) => isAllowed(path, allowedPrefixes(ownership, agent)));

describe("ownership after the admin redesign, part 2", () => {
  it("gives the authz and contract files back to core", () => {
    for (const path of [
      "src/server/authz/menu.ts",
      "src/server/authz/roles.ts",
      "src/server/authz/abilities.ts",
      "src/server/authz/engine.ts",
      "src/server/authz/capabilities.ts",
      "src/contracts/module.ts",
      "docs/plan/ownership.json",
      "tests/authz.test.ts",
    ]) {
      expect([path, owners(path)]).toEqual([path, []]);
    }
    // These two live in the team panel's own folders, so only its agent shares them with core.
    expect(owners("src/modules/zinny-team-panel/lib/access.ts")).toEqual(["zinny-team-panel"]);
    expect(owners("tests/zinny-team-panel/permissions.test.ts")).toEqual(["zinny-team-panel"]);
  });

  it("gives the new route folders their owners", () => {
    expect(owners("src/app/[uni]/admin/live/page.tsx")).toEqual(["live-classes"]);
    expect(owners("src/app/[uni]/admin/live/batches/[id]/page.tsx")).toEqual(["live-classes"]);
    expect(owners("src/app/[uni]/admin/finance/page.tsx")).toEqual(["payments"]);
    expect(owners("src/app/[uni]/admin/finance/refunds/page.tsx")).toEqual(["payments"]);
    expect(owners("src/app/[uni]/admin/products/polls/page.tsx")).toEqual(["assignments-polls"]);
    expect(owners("src/app/[uni]/admin/marketplace/seller/page.tsx")).toEqual(["marketplace"]);
    // The team panel's own prefix (src/app/platform/) still covers it, as it covers Sign-ups and Privacy.
    expect(owners("src/app/platform/marketplace/sellers/page.tsx").sort()).toEqual(["marketplace", "zinny-team-panel"]);
  });

  it("keeps every other new admin route with core, and Insights with reports-board", () => {
    for (const path of [
      "src/app/[uni]/admin/users/admissions/page.tsx",
      "src/app/[uni]/admin/users/staff/page.tsx",
      "src/app/[uni]/admin/users/parents/page.tsx",
      "src/app/[uni]/admin/settings/institute/page.tsx",
      "src/app/[uni]/admin/inbox/page.tsx",
      "src/app/[uni]/admin/announcements/page.tsx",
      "src/app/[uni]/admin/updates/page.tsx",
      "src/app/[uni]/admin/finance/fees/page.tsx",
      "src/app/[uni]/admin/finance/invoices/page.tsx",
    ]) {
      expect([path, owners(path)]).toEqual([path, []]);
    }
    expect(owners("src/app/[uni]/admin/insights/activity/page.tsx")).toEqual(["reports-board"]);
  });
});
