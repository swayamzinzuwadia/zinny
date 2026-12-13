// @vitest-environment jsdom
/**
 * The area's pages as top-bar tabs (admin redesign 6.6), with widths stubbed the way a browser
 * lays them out (jsdom lays out nothing): moving to an area with fewer pages starts a fresh
 * fit (it crashed the panel when the last area's tab indexes carried over), and tabs that were
 * hidden behind the page column are measured again once "Hide pages" shows them, so they
 * never run past their room without a More menu.
 */
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoleName } from "@/db/schema";
import { AppShell, type AppShellProps } from "@/components/app-shell/shell";
import { InstituteMark } from "@/components/app-shell/marks";
import type { Actor } from "@/server/authz/engine";
import { areasFor } from "@/server/authz/menu";
import { $, $$, at, byRole, cleanup, click, render, settle } from "../components/harness";

vi.mock("next/navigation", async () => ({ ...(await import("../components/harness")).navigation, useParams: () => ({ uni: "demo" }) }));
vi.mock("next/link", async () => (await import("../components/harness")).link);

const U = "uni-1";
const admin: Actor = {
  userId: "me",
  name: "Asha Rao",
  email: "asha@demo.edu",
  universityId: U,
  supportSessionId: null,
  assignments: [{ role: "institute_admin" as RoleName, scopeType: "university", universityId: U, departmentId: null, batchId: null, startsAt: new Date(0), endsAt: null }],
};
const BASE = "/demo/admin";
const areas = areasFor(admin, U);

/** The layout a browser would give: the tab strip's room, each tab's width, and whether the tabs show at all. */
const layout = { room: 300, tab: 100, tabsShown: true };
const clientWidth = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth")!;
const rect = Element.prototype.getBoundingClientRect;

beforeEach(() => {
  Object.assign(layout, { room: 300, tab: 100, tabsShown: true });
  Object.defineProperty(Element.prototype, "clientWidth", {
    configurable: true,
    get(this: Element) {
      return this.classList.contains("shell-tabs") && layout.tabsShown ? layout.room : 0;
    },
  });
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const w = this.classList.contains("shell-tab") && layout.tabsShown ? layout.tab : 0;
    return { width: w, height: 0, x: 0, y: 0, top: 0, left: 0, right: w, bottom: 0, toJSON: () => ({}) } as DOMRect;
  };
});
afterEach(() => {
  cleanup();
  Object.defineProperty(Element.prototype, "clientWidth", clientWidth);
  Element.prototype.getBoundingClientRect = rect;
});

function shell(over: Partial<AppShellProps> = {}) {
  const props: AppShellProps = {
    panel: "admin",
    base: BASE,
    areas,
    columnHidden: true,
    columnCookie: "zinny-sb-admin",
    logo: <InstituteMark name="Sunrise Academy" />,
    homeLabel: "Sunrise Academy home",
    orgName: "Sunrise Academy",
    create: [],
    help: { lines: ["Help"] },
    account: { name: admin.name, email: admin.email, roles: "Institute Admin", links: [], signOut: async () => {} },
    commands: [],
    recentKey: "test.palette",
    children: <p>Page</p>,
    ...over,
  };
  return render(<AppShell {...props} />);
}

const tabs = () => $$(".shell-tabs-row [data-tab]").map((a) => a.textContent);
const more = () => byRole("button", /^More/);
const go = async (href: string) => {
  act(() => window.history.pushState({}, "", href));
  await settle();
};
const resize = async () => {
  act(() => void window.dispatchEvent(new Event("resize")));
  await settle();
};

describe("area tabs", () => {
  it("fit as many as there is room for, with the rest under More and the page you are on shown", () => {
    at(`${BASE}/users/staff`);
    shell();
    // 300 px, 100 px a tab, 88 px for More: two tabs, the first and Staff.
    expect(tabs()).toEqual(["Students", "Staff"]);
    expect(more()).not.toBeNull();
  });

  it("start afresh in an area with fewer pages (Back from People to Finance doesn't crash the panel)", async () => {
    at(`${BASE}/users/roles`);
    shell();
    expect(tabs()).toEqual(["Students", "Roles and permissions"]);
    // Roles and permissions is People's eighth page; Finance has five. The old fit named a tab Finance doesn't have.
    await go(`${BASE}/finance/sales`);
    expect(tabs()).toEqual(["Overview", "Orders"]);
    expect($('.shell-tabs-row [aria-current="page"]')?.textContent).toBe("Orders");
    await go(BASE);
    expect(tabs()).toEqual(["Overview", "Announcements"]);
    expect(more()).toBeNull();
  });

  it("are measured again when Hide pages shows them, so they never overflow without More", async () => {
    // Wide screen, page column shown: the tabs are display:none, so nothing can be measured.
    layout.tabsShown = false;
    at(`${BASE}/users/import`);
    shell({ columnHidden: false });
    // Hide pages: the tabs show, with real widths, in 300 px.
    layout.tabsShown = true;
    click(byRole("button", "Hide pages: show them as tabs in the top bar"));
    await settle();
    await resize();
    expect(tabs()).toEqual(["Students", "Import"]);
    expect(more()).not.toBeNull();
    // A narrower window later: fewer tabs, still the page you are on.
    layout.room = 200;
    await resize();
    expect(tabs()).toEqual(["Import"]);
  });
});
