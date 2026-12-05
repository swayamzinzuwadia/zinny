/**
 * The Zinny team's Users page keeps its filter form true to the address. Its fields are custom
 * controls that hold their own value, and "Clear filters" is a link that keeps the page on
 * screen, so the form is keyed on the search: after every search and after clearing, its
 * fields start again from the filters in the address. The joined dates bound each other by
 * what is picked now, not by the range already applied.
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
const { JoinedFields } = await import("@/app/platform/people/joined-fields");
const { DateField, Tabs } = await import("@/components/ui");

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
const formOf = async (search: Record<string, string>) => {
  const [form] = elements(await page(search), "form");
  expect(form, "the filter form").toBeDefined();
  return form;
};

describe("the Users page's filters", () => {
  it("draw the form again from the address after every search and after Clear filters", async () => {
    const january = await formOf({ from: "2026-01-01", to: "2026-01-31" });
    const february = await formOf({ from: "2026-02-01", to: "2026-02-28" });
    const cleared = await formOf({});
    expect(january.key).toBeTruthy();
    expect(new Set([january.key, february.key, cleared.key]).size).toBe(3);
    // The same search keeps the same form, so a page of results doesn't reset what's typed.
    expect((await formOf({ from: "2026-01-01", to: "2026-01-31", page: "2" })).key).toBe(january.key);
  });

  it("bound the joined dates by each other's current pick, starting from the applied range", async () => {
    const form = await formOf({ from: "2026-01-01", to: "2026-01-31" });
    const [joined] = elements(form, JoinedFields);
    expect(joined.props).toEqual({ from: "2026-01-01", to: "2026-01-31" });
    // No date field on the server page takes its bounds from the applied range: both live in JoinedFields.
    expect(elements(form, DateField)).toEqual([]);
  });

  it("show the groups as filter pills, named for screen readers", async () => {
    const [groups] = elements(await page({}), Tabs);
    expect(groups.props.variant).toBe("pills");
    expect(groups.props.label).toBe("Filter users by group");
  });
});
