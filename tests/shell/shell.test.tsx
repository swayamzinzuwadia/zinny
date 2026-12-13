// @vitest-environment jsdom
/**
 * The app shell in a browser (admin redesign, part 5): where you are lights up the rail and
 * the page column, nested pages get crumbs, Ctrl K, Cmd K and "/" open the palette and Escape
 * closes it, the phone menu opens from its button, a palette command opens exactly what its
 * button opens, and an institute's panel shows its own mark and never Zinny's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoleName } from "@/db/schema";
import { AppShell, type AppShellProps } from "@/components/app-shell/shell";
import { shellCommands } from "@/components/app-shell/commands";
import { InstituteMark } from "@/components/app-shell/marks";
import { QuickActionButtons, QuickActionPanel, QuickActions, type QuickActionsProps } from "@/components/quick-actions";
import type { Actor } from "@/server/authz/engine";
import { createMenuFor } from "@/server/authz/create-menu";
import { areaCtx, areasFor } from "@/server/authz/menu";
import { $, $$, at, byRole, cleanup, click, press, render, settle } from "../components/harness";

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
const create = createMenuFor(areaCtx(admin, U)).map((i) => ({ ...i, href: BASE + i.href }));

function shell(over: Partial<AppShellProps> = {}) {
  const props: AppShellProps = {
    panel: "admin",
    base: BASE,
    areas,
    columnHidden: false,
    columnCookie: "zinny-sb-admin",
    logo: <InstituteMark name="Sunrise Academy" />,
    homeLabel: "Sunrise Academy home",
    orgName: "Sunrise Academy",
    create,
    help: { lines: ["Help"] },
    account: { name: admin.name, email: admin.email, roles: "Institute Admin", links: [{ label: "Your profile", href: "/demo/profile" }], signOut: async () => {} },
    commands: shellCommands(BASE, areas, create),
    recentKey: "test.palette",
    children: <p>Page</p>,
    ...over,
  };
  return render(<AppShell {...props} />);
}

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("where you are", () => {
  it("lights up the area on the rail and the page in the column", () => {
    at(`${BASE}/users/students`);
    shell();
    expect($('.shell-rail-item[aria-current="page"]')?.textContent).toBe("People");
    expect($('.shell-page-item[aria-current="page"]')?.textContent).toBe("Students");
    // The column's head names the area and the institute; full access adds no reach.
    expect($(".shell-column-head")?.textContent).toBe("PeopleSunrise Academy");
    // Every page of the area is listed, under its group, none folded away.
    expect($$(".shell-column .shell-page-item[href]").map((a) => a.textContent)).toEqual(
      areas
        .find((a) => a.key === "people")!
        .pages.filter((p) => !p.hidden)
        .map((p) => p.label),
    );
  });

  it("lights up Live classes › Batches on a batch's page, with crumbs to it", () => {
    at(`${BASE}/products/batches/b1/attendance`);
    shell();
    expect($('.shell-page-item[aria-current="page"]')?.textContent).toBe("Batches");
    expect($$(".shell-auto-crumbs a").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Live classes", `${BASE}/live`],
      ["Batches", `${BASE}/live/batches`],
    ]);
  });

  it("shows no crumbs on a menu page itself", () => {
    at(`${BASE}/users/students`);
    shell();
    expect($(".shell-auto-crumbs")).toBeNull();
  });
});

describe("the command palette", () => {
  const palette = () => byRole("dialog", "Search and commands");

  it("opens with Ctrl K, Cmd K or /, and Escape closes it", async () => {
    at(BASE);
    shell();
    press("k", { ctrl: true, target: document.body });
    await settle();
    expect(palette()).not.toBeNull();
    press("Escape");
    await settle();
    expect(palette()).toBeNull();
    press("k", { meta: true, target: document.body });
    await settle();
    expect(palette()).not.toBeNull();
    press("Escape");
    await settle();
    press("/", { target: document.body });
    await settle();
    expect(palette()).not.toBeNull();
  });

  it("opens from the top bar's search button", async () => {
    at(BASE);
    shell();
    click($(".tb-search-wide"));
    await settle();
    expect(palette()).not.toBeNull();
  });

  it("goes to every page the menus list, by old names too", () => {
    const go = shellCommands(BASE, areas, create)[0].commands;
    expect(go.map((c) => c.href).sort()).toEqual(areas.flatMap((a) => a.pages.filter((p) => !p.hidden).map((p) => BASE + p.href)).sort());
    // Arrivals is People › Admissions now (part 12a): the old name still finds it.
    expect(go.find((c) => c.keywords?.includes("Arrivals"))?.href).toBe(`${BASE}/users/admissions`);
    expect(go.find((c) => c.keywords?.includes("Sales"))?.href).toBe(`${BASE}/finance/sales`);
  });
});

describe("a palette command opens the same thing as its button", () => {
  const command = (label: string) => shellCommands(BASE, areas, create)[1].commands.find((c) => c.label === label)!;

  it("matches the Create menu, item for item", () => {
    expect(shellCommands(BASE, areas, create)[1].commands.map((c) => [c.label, c.href])).toEqual(create.map((c) => [c.label, c.href]));
  });

  const batch = { id: "b1", courseId: "c1", label: "Data Analytics: Weekday morning", pricePaise: 0, seatsLeft: 4, startTime: "09:00", endTime: "11:00" };
  const quick: QuickActionsProps = {
    uni: "demo",
    today: "2026-12-07",
    tomorrow: "2026-12-08",
    place: [batch],
    departments: [],
    announce: [batch],
    schedule: [],
    fee: null,
    actions: { addStudent: async () => null, recordFee: async () => null, announce: async () => null, extraClass: async () => null },
  };
  const board = () =>
    render(
      <QuickActions {...quick}>
        <QuickActionButtons />
        <QuickActionPanel />
      </QuickActions>,
    );
  const panelTitle = () => $("#quick-action-panel h2")?.textContent ?? null;

  it("Send an announcement: the command opens the Announcements sheet, where sent announcements are kept (4.3)", () => {
    expect(command("Send an announcement").href).toBe(`${BASE}/announcements?sheet=announce`);
  });

  it.each(["Add a student"])("%s: the command's address opens the form the board's button opens", async (label) => {
    // The palette command: its address, opened.
    at(command(label).href!);
    board();
    await settle();
    expect(panelTitle()).toBe(label);
    cleanup();

    // The board's button: the same form, and the same address.
    at(BASE);
    board();
    click(byRole("button", label));
    await settle();
    expect(panelTitle()).toBe(label);
    expect(window.location.pathname + window.location.search).toBe(command(label).href);
  });
});

describe("the phone menu", () => {
  it("opens from its button with the areas and the current area's pages, and Escape closes it", async () => {
    at(`${BASE}/finance/invoices`);
    shell();
    click(byRole("button", "Menu: areas and pages"));
    await settle();
    const menu = byRole("dialog", "Menu");
    expect(menu).not.toBeNull();
    expect($$('nav[aria-label="Areas"] button', menu!).map((b) => b.textContent)).toEqual(areas.map((a) => a.label));
    expect($$('nav[aria-label="Finance pages"] a', menu!).map((a) => a.textContent)).toEqual(["Overview", "Orders", "Invoices", "Fees", "Refunds"]);
    press("Escape");
    await settle();
    expect(byRole("dialog", "Menu")).toBeNull();
  });
});

describe("white label", () => {
  it("shows the institute's own mark, and no Zinny mark anywhere in its panel", async () => {
    at(BASE);
    const { host } = shell();
    click(byRole("button", "Menu: areas and pages"));
    await settle();
    const html = document.body.innerHTML;
    expect(host.querySelector("[data-institute-mark]")?.textContent).toBe("SA");
    expect(html).not.toMatch(/\/brand\/zinny/);
    expect(html).not.toMatch(/aria-label="Zinny"|alt="zinny"/i);
  });

  it("uses the institute's logo when it has one", () => {
    const { host } = render(<InstituteMark name="Sunrise Academy" logoUrl="/uploads/sunrise.png" />);
    expect(host.querySelector("img")?.getAttribute("src")).toBe("/uploads/sunrise.png");
  });
});
