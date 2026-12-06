/**
 * Two clicks (admin redesign 6.13): every page is within 2 clicks of its area's first page, at
 * every layout. With the page column, every page of the area is listed: 1 click. As top-bar
 * tabs (tablets, or the column hidden), a page is a tab (1 click) or under More, under the
 * same group labels (2 clicks). On a phone, Menu opens the area's pages: 2 clicks. Pages
 * below a menu page (a record, a form) belong to it in the route map, so the menus light it up.
 */
import { describe, expect, it } from "vitest";
import type { RoleName } from "@/db/schema";
import { MORE_WIDTH } from "@/components/app-shell/area-tabs";
import { groupedPages } from "@/components/app-shell/context";
import { fitTabs } from "@/components/app-shell/tabs-fit";
import { menuPages, type ShellArea } from "@/server/authz/area-map";
import type { Actor, Assignment } from "@/server/authz/engine";
import { areasFor } from "@/server/authz/menu";
import { platformAreasFor } from "@/modules/zinny-team-panel/lib/access";

const U = "uni-1";
const actor = (universityId: string | null, a: Partial<Assignment>): Actor => ({
  userId: "me",
  name: "Me",
  email: "me@x",
  universityId,
  supportSessionId: null,
  assignments: [{ role: "student" as RoleName, scopeType: "university", universityId, departmentId: null, batchId: null, startsAt: new Date(0), endsAt: null, ...a }],
});

const PEOPLE: [string, ShellArea[]][] = [
  ["Institute Admin", areasFor(actor(U, { role: "institute_admin" }), U)],
  ["HOD", areasFor(actor(U, { role: "hod", scopeType: "department", departmentId: "cs" }), U)],
  ["Faculty", areasFor(actor(U, { role: "permanent_faculty", scopeType: "batch", batchId: "b1" }), U)],
  ["Board or owner", areasFor(actor(U, { role: "board_owner" }), U)],
  ["Super Admin", platformAreasFor(actor(null, { role: "super_admin", scopeType: "platform" }))],
  ["Marketplace Manager", platformAreasFor(actor(null, { role: "custom_platform", scopeType: "platform", grants: ["platform.marketplace", "platform.inspect", "platform.view_analytics"] }))],
  ["Finance Admin", platformAreasFor(actor(null, { role: "finance_admin", scopeType: "platform" }))],
];

/** A tab's width at 14/500 with 12 px padding, generously: 8 px a letter. */
const tabWidth = (label: string) => label.length * 8 + 24;

/** Clicks from an area's first page to `page`, in each layout. */
function clicks(area: ShellArea, key: string, room: number): { column: number; tabs: number; phone: number } {
  const pages = menuPages(area);
  const at = pages.findIndex((p) => p.key === key);
  const shown = fitTabs(
    pages.map((p) => tabWidth(p.label)),
    room,
    0,
    MORE_WIDTH,
  );
  return { column: at === 0 ? 0 : 1, tabs: at === 0 ? 0 : shown.includes(at) ? 1 : 2, phone: 2 };
}

describe.each(PEOPLE)("for the %s", (_name, areas) => {
  it.each([400, 600, 900])("every page is within 2 clicks of its area's first page, with %i px for tabs", (room) => {
    for (const area of areas) {
      expect(area.href, area.key).toBe(menuPages(area)[0].href);
      for (const page of menuPages(area)) {
        const c = clicks(area, page.key, room);
        expect(Math.max(c.column, c.tabs, c.phone), `${area.label} › ${page.label}`).toBeLessThanOrEqual(2);
      }
    }
  });

  it("lists every page under More in its group, in order, so nothing folds away", () => {
    for (const area of areas) {
      const grouped = groupedPages(area).flatMap((g) => g.pages.map((p) => p.key));
      expect(grouped).toEqual(menuPages(area).map((p) => p.key));
    }
  });
});

describe("the Marketplace (part 7 in the shell)", () => {
  const market = (areas: ShellArea[]) => areas.find((a) => a.key === "marketplace")!;

  it("opens on its Overview, with its eight pages in 4.8's order, each within 2 clicks", () => {
    const area = market(PEOPLE[0][1]);
    expect(area.href).toBe("/marketplace");
    expect(menuPages(area).map((p) => p.label)).toEqual(["Overview", "Listings", "Discount codes", "Orders", "Buyers", "Analytics", "Storefront", "Seller status"]);
    for (const room of [400, 600, 900]) for (const p of menuPages(area)) expect(Math.max(...Object.values(clicks(area, p.key, room)))).toBeLessThanOrEqual(2);
  });

  it("on Zinny's side opens on its Overview for the Marketplace Manager, and on Orders for Finance", () => {
    const manager = market(PEOPLE.find(([n]) => n === "Marketplace Manager")![1]);
    expect(menuPages(manager).map((p) => [p.label, p.href])).toEqual([
      ["Overview", "/marketplace"],
      ["Sellers", "/marketplace/sellers"],
      ["Orders", "/marketplace/orders"],
      ["Buyers", "/marketplace/buyers"],
    ]);
    const finance = market(PEOPLE.find(([n]) => n === "Finance Admin")![1]);
    expect(finance.href).toBe("/marketplace/orders");
    expect(menuPages(finance).map((p) => p.label)).toEqual(["Orders"]);
  });
});

describe("People, Finance, Insights and Settings (part 12 a-c in the shell)", () => {
  const admin = PEOPLE.find(([n]) => n === "Institute Admin")![1];
  const area = (key: string) => admin.find((a) => a.key === key)!;
  const within2 = (a: ShellArea) => {
    for (const room of [400, 600, 900]) for (const p of menuPages(a)) expect(Math.max(...Object.values(clicks(a, p.key, room))), `${a.label} › ${p.label} at ${room}`).toBeLessThanOrEqual(2);
  };
  it("open People on Students, with Admissions, Parents and Staff in their groups, each within 2 clicks", () => {
    expect(area("people").href).toBe("/users/students");
    expect(menuPages(area("people")).map((p) => p.href)).toEqual(["/users/students", "/users/admissions", "/users/parents", "/users/import", "/users/staff", "/users/departments", "/users/invites", "/users/roles"]);
    within2(area("people"));
  });
  it("open Finance on its Overview, then Orders, Invoices, Fees and Refunds (4.7)", () => {
    expect(area("finance").href).toBe("/finance");
    expect(menuPages(area("finance")).map((p) => p.label)).toEqual(["Overview", "Orders", "Invoices", "Fees", "Refunds"]);
    within2(area("finance"));
  });
  it("open Insights on its Overview, with Reports and the Activity log (4.10)", () => {
    expect(menuPages(area("insights")).map((p) => p.href)).toEqual(["/insights", "/insights/reports", "/insights/activity"]);
    within2(area("insights"));
  });
  it("open Settings on its Overview, with every settings page of 4.11 within 2 clicks", () => {
    expect(area("settings").href).toBe("/settings");
    expect(menuPages(area("settings")).map((p) => p.href)).toEqual(["/settings", "/settings/institute", "/settings/seats", "/settings/joining", "/settings/students", "/settings/invoices", "/settings/notifications", "/settings/privacy", "/choose-plan/documents"]);
    within2(area("settings"));
  });
  it("give Home its Announcements", () => {
    expect(menuPages(area("home")).map((p) => p.href)).toEqual(["", "/announcements"]);
  });
});
