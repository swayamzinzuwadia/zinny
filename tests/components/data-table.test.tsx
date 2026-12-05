// @vitest-environment jsdom
/**
 * DataTable (admin redesign 6.9): columns by priority, the sticky head on the sunken band,
 * numbers on the right, the row's link stretched over it with a chevron, one action then More,
 * sorting through the address, ticking rows with the bulk bar, and its loading and empty
 * states.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { $, $$, at, byRole, cleanup, click, navigations, render, router, settle } from "./harness";

vi.mock("next/navigation", async () => (await import("./harness")).navigation);
vi.mock("next/link", async () => (await import("./harness")).link);

type Row = { id: string; name: string; course: string; teacher: string; students: number; fee: string; status: string };

const ROWS: Row[] = [
  { id: "b1", name: "Weekday morning", course: "Data Analytics", teacher: "Farah Faculty", students: 12, fee: "₹12,000", status: "Running" },
  { id: "b2", name: "Weekend", course: "Python Basics", teacher: "Hema Head", students: 8, fee: "Free", status: "Upcoming" },
  { id: "b3", name: "Fast track", course: "Digital Marketing", teacher: "Kabir Mehta", students: 30, fee: "₹9,999", status: "Full" },
];

const COLUMNS: Column<Row>[] = [
  { key: "name", header: "Batch", priority: 1, sortable: true, width: "minmax(180px, 2fr)", render: (r) => <RowTitle title={r.name} meta={r.course} /> },
  { key: "teacher", header: "Teacher", priority: 2, render: (r) => r.teacher },
  { key: "students", header: "Students", priority: 1, sortable: true, align: "right", width: 96, render: (r) => r.students },
  { key: "fee", header: "Fee", priority: 3, align: "right", width: 104, render: (r) => r.fee },
  { key: "status", header: "Status", priority: 1, stack: "status", render: (r) => r.status },
];

function table(extra: Partial<Parameters<typeof DataTable<Row>>[0]> = {}) {
  return (
    <DataTable<Row>
      label="Batches"
      columns={COLUMNS}
      rows={ROWS}
      rowKey={(r) => r.id}
      rowHref={(r) => `/batches/${r.id}`}
      rowLabel={(r) => r.name}
      sort={{ key: "name", dir: "asc" }}
      defaultSort={{ key: "name", dir: "asc" }}
      actions={(r) => ({ primary: { label: "Edit", href: `/batches/${r.id}/edit` }, more: [{ label: "Duplicate", onSelect: () => {} }] })}
      {...extra}
    />
  );
}

beforeEach(() => at("/batches"));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("DataTable", () => {
  it("lays columns on one grid: priorities collapse to nothing, numbers sit on the right", () => {
    render(table());
    const grid = $<HTMLTableElement>("table.dt-table")!;
    expect(grid.getAttribute("role")).toBe("table");
    const tracks = grid.style.gridTemplateColumns;
    // Priority 2 and 3 tracks go to 0 when the table is too narrow for them (data-table.css).
    expect(tracks).toContain("var(--dt-hide-p2, minmax(0, 1fr))");
    expect(tracks).toContain("var(--dt-hide-p3, minmax(0, 104px))");
    expect(tracks).toContain("minmax(180px, 2fr)");
    const heads = $$("thead th");
    expect(heads.map((h) => h.getAttribute("data-priority"))).toEqual(["1", "2", "1", "3", "1", null, null]);
    for (const c of $$('[data-align="right"]')) expect(c.className).toContain("dt-cell");
    expect($$('td[data-align="right"]').map((c) => c.textContent)).toEqual(["12", "₹12,000", "8", "Free", "30", "₹9,999"]);
  });

  it("hides priority 3 below 840 px of table and priority 2 below 640, and stacks rows on phones", () => {
    const css = readFileSync("src/components/data-table.css", "utf8");
    expect(css).toMatch(/@container \(max-width: 839\.98px\)[^@]*--dt-hide-p3: 0px[^@]*\[data-priority="3"\][^@]*display: none/);
    expect(css).toMatch(/@container \(max-width: 639\.98px\)[^@]*--dt-hide-p2: 0px[^@]*\[data-priority="2"\][^@]*display: none/);
    expect(css).toMatch(/@media \(max-width: 767\.98px\)/);
    render(table());
    const first = $$("tbody tr")[0];
    const stack = $$("td", first).map((c) => c.getAttribute("data-stack"));
    // The name, two key values (the first priority 1 columns after it) and the status.
    expect(stack).toEqual(["name", null, "v1", null, "status", "actions", null]);
  });

  it("has a 40 px head of meta 500 on the sunken band that stays under the top bar", () => {
    const css = readFileSync("src/components/data-table.css", "utf8");
    expect(css).toMatch(/\.dt-head \.dt-row \{[^}]*position: sticky;[^}]*top: var\(--dt-sticky-top, var\(--shell-topbar\)\);[^}]*min-height: 2\.5rem;[^}]*background: var\(--color-sunken\);[^}]*border-bottom: 1px solid var\(--color-line-strong\)/);
    expect(css).toMatch(/\.dt-row \{[^}]*align-items: center;[^}]*min-height: 3rem;/);
    render(table());
    for (const th of $$("thead th")) expect(th.className).toContain("dt-cell");
    expect($("thead th")!.className).toEqual(expect.stringContaining("font-medium"));
    expect($("thead th")!.className).toEqual(expect.stringContaining("text-meta"));
  });

  it("stretches the record's link over its row, with a chevron at the end", () => {
    render(table());
    const row = $$("tbody tr")[1];
    const link = $<HTMLAnchorElement>("a.dt-link", row)!;
    expect(link.getAttribute("href")).toBe("/batches/b2");
    expect(link.textContent).toContain("Weekend");
    expect($(".dt-chevron svg", row)).not.toBeNull();
    // Enter on the focused link opens it, like any link.
    click(link);
    expect(router.push).toHaveBeenCalledWith("/batches/b2", expect.anything());
  });

  it("shows one quiet action, then More, on every row", () => {
    render(table());
    const row = $$("tbody tr")[0];
    expect(byRole("link", "Edit", row)?.getAttribute("href")).toBe("/batches/b1/edit");
    expect(byRole("button", "More actions for Weekday morning", row)).not.toBeNull();
  });

  it("sorts through the address: again on the same head flips it, the default leaves the address bare", () => {
    render(table());
    const name = $<HTMLAnchorElement>('th[aria-sort="ascending"] a')!;
    expect(name.textContent).toContain("Batch");
    expect(name.getAttribute("href")).toBe("/batches?dir=desc");
    const students = [...$$<HTMLAnchorElement>("thead a")].find((a) => a.textContent?.includes("Students"))!;
    expect(students.closest("th")!.getAttribute("aria-sort")).toBe("none");
    expect(students.getAttribute("href")).toBe("/batches?sort=students");
    click(students);
    expect(router.replace).toHaveBeenCalledWith("/batches?sort=students", { scroll: false, transitionTypes: ["list-filter"] });
    // Not sortable: a plain head.
    expect($$("thead th").find((t) => t.textContent === "Teacher")!.getAttribute("aria-sort")).toBeNull();
  });

  it("keeps other filters and starts at the first page when the sort changes", () => {
    at("/batches?q=week&page=3&sort=students");
    render(table({ sort: { key: "students", dir: "asc" } }));
    const students = $<HTMLAnchorElement>('th[aria-sort="ascending"] a')!;
    expect(students.getAttribute("href")).toBe("/batches?q=week&sort=students&dir=desc");
    const name = [...$$<HTMLAnchorElement>("thead a")].find((a) => a.textContent?.includes("Batch"))!;
    expect(name.getAttribute("href")).toBe("/batches?q=week");
  });

  it("ticks rows and shows the bulk bar: n selected, its actions, Clear", async () => {
    const archive = vi.fn(async () => ({ ok: "Archived." }));
    render(table({ select: { actions: [{ label: "Export", action: archive }], noun: ["batch", "batches"] } }));
    const boxes = $$<HTMLInputElement>('tbody input[type="checkbox"]');
    expect(boxes.map((b) => b.getAttribute("aria-label"))).toEqual(["Select Weekday morning", "Select Weekend", "Select Fast track"]);
    expect(byRole("toolbar")).toBeNull();
    click(boxes[0]);
    click(boxes[2]);
    expect(byRole("toolbar")!.textContent).toContain("2 selected");
    const all = $<HTMLInputElement>('thead input[type="checkbox"]')!;
    expect(all.indeterminate).toBe(true);
    click(all);
    expect(byRole("toolbar")!.textContent).toContain("3 selected");
    expect(boxes.every((b) => b.checked)).toBe(true);
    // The action gets the ticked keys.
    click(byRole("button", "Export"));
    await settle(10);
    const data = archive.mock.calls[0] as unknown as [unknown, FormData];
    expect(String(data[1].get("ids")).split(",").sort()).toEqual(["b1", "b2", "b3"]);
    await settle(200);
    // Done: the ticks clear and the bar leaves.
    expect(boxes.some((b) => b.checked)).toBe(false);
    expect(byRole("toolbar")).toBeNull();
  });

  it("ticks a range with Shift, and Clear unticks everything", async () => {
    render(table({ select: { actions: [] } }));
    const boxes = $$<HTMLInputElement>('tbody input[type="checkbox"]');
    click(boxes[0]);
    boxes[2].dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
    await settle();
    expect(boxes.map((b) => b.checked)).toEqual([true, true, true]);
    click(byRole("button", "Clear"));
    await settle(200);
    expect(boxes.map((b) => b.checked)).toEqual([false, false, false]);
  });

  it("shows 8 placeholder rows while loading, after 160 ms", () => {
    render(table({ loading: true, rows: [] }));
    const bones = $$("tbody tr");
    expect(bones).toHaveLength(8);
    for (const r of bones) {
      expect(r.className).toContain("page-skeleton");
      expect(r.getAttribute("aria-hidden")).toBe("true");
    }
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/\.page-skeleton \{[^}]*skeleton-in 180ms 160ms/);
  });

  it("puts its empty state inside the card", () => {
    render(table({ rows: [], empty: <p>No batches match “Ria”. Search by teacher too.</p> }));
    const frame = $("[data-card].dt")!;
    expect(frame.textContent).toContain("No batches match “Ria”");
    expect($$("tbody tr")).toHaveLength(1);
    expect($("tbody td")!.getAttribute("data-stack")).toBe("all");
  });

  it("dims its rows while new ones load, after 160 ms", () => {
    const css = readFileSync("src/components/data-table.css", "utf8");
    expect(css).toMatch(/\.dt\[data-pending\] \.dt-body \.dt-row\[data-row\] \{[^}]*opacity: 0\.55;[^}]*transition-delay: 0s, 160ms;/);
  });

  it("uses compact 40 px rows with meta text for monitors", () => {
    render(table({ density: "compact" }));
    expect($(".dt")!.getAttribute("data-density")).toBe("compact");
    const css = readFileSync("src/components/data-table.css", "utf8");
    expect(css).toMatch(/\.dt\[data-density="compact"\] \.dt-body \.dt-row \{[^}]*min-height: 2\.5rem;[^}]*font-size: var\(--text-meta\)/);
    expect(navigations).toEqual([]);
  });
});
