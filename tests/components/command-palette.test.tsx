// @vitest-environment jsdom
/**
 * CommandPalette (admin redesign 3.7 and 6.8): Ctrl K or Cmd K opens it and Escape closes
 * it; typing filters (old names find their pages); groups keep their order; the arrow keys
 * and Enter work; what was opened comes back first next time; records arrive as you type.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandPalette, commandScore, filterCommands, openCommandPalette, type CommandGroup } from "@/components/command-palette";
import { $$, at, byRole, cleanup, click, press, render, router, settle, type } from "./harness";
import { act } from "react";

vi.mock("next/navigation", async () => (await import("./harness")).navigation);
vi.mock("next/link", async () => (await import("./harness")).link);

const said: string[] = [];
const GROUPS: CommandGroup[] = [
  {
    id: "go",
    label: "Go to",
    commands: [
      { id: "overview", label: "Overview", href: "/platform" },
      { id: "accounts", label: "Accounts", detail: "People", href: "/platform/people", keywords: ["users", "passwords"] },
      { id: "activity", label: "Activity", detail: "Monitor", href: "/platform/monitor/activity", keywords: ["activity log"] },
      { id: "sessions", label: "Sessions", detail: "People", href: "/platform/people/sessions" },
    ],
  },
  { id: "actions", label: "Actions", commands: [{ id: "hello", label: "Say hello", onSelect: () => said.push("hello") }] },
];

const palette = () => byRole("dialog", "Search and commands");
const options = () => $$('[role="option"]').map((o) => o.querySelector(".truncate")?.textContent);
const box = () => document.querySelector<HTMLInputElement>('[role="combobox"]')!;

beforeEach(() => {
  at("/platform");
  window.localStorage.clear();
  said.length = 0;
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("matching", () => {
  it("finds a command by its label, its old names and its detail; every word must match", () => {
    const accounts = GROUPS[0].commands[1];
    expect(commandScore(accounts, "acc")).toBe(100);
    expect(commandScore(accounts, "users")).toBeGreaterThan(0);
    expect(commandScore(accounts, "people")).toBeGreaterThan(0);
    expect(commandScore(accounts, "users billing")).toBe(0);
    expect(commandScore(accounts, "")).toBe(1);
  });

  it("keeps the groups in order, best first within each, and drops empty groups", () => {
    const found = filterCommands(GROUPS, "s");
    expect(found.map((g) => g.label)).toEqual(["Go to", "Actions"]);
    // "Sessions" starts with it; the others only contain it.
    expect(found[0].commands[0].label).toBe("Sessions");
    expect(filterCommands(GROUPS, "zzz")).toEqual([]);
  });
});

describe("CommandPalette", () => {
  it("opens with Ctrl K or Cmd K, focused on its box, and closes with Escape", async () => {
    render(<CommandPalette groups={GROUPS} />);
    expect(palette()).toBeNull();
    press("k", { ctrl: true, target: document.body });
    expect(palette()).not.toBeNull();
    expect(document.activeElement).toBe(box());
    press("Escape");
    await settle();
    expect(palette()).toBeNull();
    press("k", { meta: true, target: document.body });
    expect(palette()).not.toBeNull();
    press("k", { meta: true });
    expect(palette()).toBeNull();
  });

  it("opens from a button through openCommandPalette()", () => {
    render(<CommandPalette groups={GROUPS} />);
    act(() => openCommandPalette());
    expect(palette()).not.toBeNull();
  });

  it("filters as you type; an old name finds its page", () => {
    render(<CommandPalette groups={GROUPS} />);
    act(() => openCommandPalette());
    expect(options()).toEqual(["Overview", "Accounts", "Activity", "Sessions", "Say hello"]);
    type(box(), "users");
    expect(options()).toEqual(["Accounts"]);
    type(box(), "nothing like it");
    expect(palette()!.textContent).toContain("Nothing matches “nothing like it”");
  });

  it("moves with the arrow keys and opens with Enter, through the router", async () => {
    render(<CommandPalette groups={GROUPS} />);
    act(() => openCommandPalette());
    expect($$('[role="option"]')[0].getAttribute("aria-selected")).toBe("true");
    press("ArrowDown");
    press("ArrowDown");
    expect($$('[role="option"]')[2].getAttribute("aria-selected")).toBe("true");
    expect(box().getAttribute("aria-activedescendant")).toBe($$('[role="option"]')[2].id);
    press("ArrowUp");
    press("Enter");
    await settle();
    expect(router.push).toHaveBeenCalledWith("/platform/people");
    expect(palette()).toBeNull();
  });

  it("runs a command that acts in the browser", async () => {
    render(<CommandPalette groups={GROUPS} />);
    act(() => openCommandPalette());
    type(box(), "hello");
    press("Enter");
    await settle();
    expect(said).toEqual(["hello"]);
  });

  it("brings what was opened back first, under Recent", async () => {
    render(<CommandPalette groups={GROUPS} recentKey="test.recent" />);
    act(() => openCommandPalette());
    type(box(), "sess");
    press("Enter");
    await settle();
    act(() => openCommandPalette());
    const groups = $$('[role="group"]').map((g) => g.getAttribute("aria-label"));
    expect(groups[0]).toBe("Recent");
    expect(options()[0]).toBe("Sessions");
    // Not listed twice.
    expect(options().filter((o) => o === "Sessions")).toHaveLength(1);
  });

  it("adds records found as you type, after a short pause", async () => {
    const search = vi.fn(async (q: string) => [{ id: "institutes", label: "Institutes", commands: [{ id: "i1", label: `Riverside College (${q})`, href: "/platform/institutes/i1" }] }]);
    render(<CommandPalette groups={GROUPS} search={search} />);
    act(() => openCommandPalette());
    type(box(), "riv");
    expect(search).not.toHaveBeenCalled();
    await settle(200);
    expect(search).toHaveBeenCalledWith("riv", expect.any(AbortSignal));
    expect(options()).toEqual(["Riverside College (riv)"]);
    click($$('[role="option"]')[0]);
    await settle();
    expect(router.push).toHaveBeenCalledWith("/platform/institutes/i1");
  });
});
