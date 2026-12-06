/**
 * The Zinny team's Users page filters from the address through FilterBar: the group pills,
 * then search, institute, role, account, mobile number and the joined dates (from and to,
 * the same address parameters as before, so old links still work). FilterBar's own Clear
 * removes them (tests/components/filter-bar.test.tsx); here the page reads them.
 */
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeDb } from "@/db/client";
import type { Actor } from "@/server/core";
import { team } from "../zinny-team-panel/helpers";

const session = vi.hoisted(() => ({ actor: null as unknown }));
vi.mock("@/server/context", async (original) => ({
  ...(await original<typeof import("@/server/context")>()),
  platformContext: async () => session.actor,
}));

const { default: UsersPage } = await import("@/app/platform/people/page");
const { FilterBar } = await import("@/components/filter-bar");
const { Tabs } = await import("@/components/ui");

afterAll(closeDb);

/** Every element of a type in a tree that hasn't been rendered. */
function elements(node: ReactNode, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap((n) => elements(n, type));
  if (!isValidElement<{ children?: ReactNode }>(node)) return [];
  const inside = elements(node.props.children, type);
  return node.type === type ? [node as ReactElement<Record<string, unknown>>, ...inside] : inside;
}

let boss: Actor;
beforeAll(async () => {
  boss = await team("Zara Filters", "super_admin");
  session.actor = boss;
});

const page = async (search: Record<string, string>) => UsersPage({ searchParams: Promise.resolve(search) });
const barOf = async (search: Record<string, string>) => {
  const [bar] = elements(await page(search), FilterBar);
  expect(bar, "the filter bar").toBeDefined();
  return bar;
};

describe("the Users page's filters", () => {
  it("keep the joined dates on their old address parameters, under More filters", async () => {
    const bar = await barOf({});
    const filters = bar.props.filters as { kind?: string; key?: string; fromKey?: string; toKey?: string; more?: boolean }[];
    const dates = filters.find((f) => f.kind === "dates");
    expect(dates).toMatchObject({ fromKey: "from", toKey: "to", more: true });
    expect(filters.map((f) => f.key).filter(Boolean)).toEqual(["university", "role", "account", "phone"]);
  });

  it("apply the joined dates from the address to the count", async () => {
    const all = (await barOf({})).props.count as number;
    expect(all).toBeGreaterThan(0);
    expect((await barOf({ from: "2099-01-01", to: "2099-12-31" })).props.count).toBe(0);
    // A range that holds today keeps the person just added.
    expect((await barOf({ from: "2000-01-01" })).props.count as number).toBeGreaterThan(0);
  });

  it("show the groups as filter pills, named for screen readers", async () => {
    const [groups] = elements(await page({}), Tabs);
    expect(groups.props.variant).toBe("pills");
    expect(groups.props.label).toBe("Filter users by group");
  });
});
