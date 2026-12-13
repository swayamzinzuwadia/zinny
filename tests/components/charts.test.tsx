// @vitest-environment jsdom
/**
 * Charts (admin redesign 6.8): brand bars at 85% with a 4 px top, the current period in gold,
 * the previous period dashed; Indian figures on the axis; and "Show as a table" in the
 * header, which shows the same numbers as a table.
 */
import { afterEach, describe, expect, it } from "vitest";
import { BarChart, LineChart, axisLabel, fullLabel, niceTicks, type ChartPoint } from "@/components/charts";
import { labelledIndexes, topRoundedBar } from "@/components/charts/scale";
import { $, $$, byRole, cleanup, click, render } from "./harness";

const DATA: ChartPoint[] = [
  { key: "oct", label: "Oct", value: 12, previous: 9 },
  { key: "nov", label: "Nov", value: 18, previous: 11 },
  { key: "dec", label: "Dec", value: 7, previous: 14 },
];

afterEach(() => cleanup());

describe("scales and labels", () => {
  it("rounds the axis up to an easy number", () => {
    expect(niceTicks(18)).toEqual([0, 5, 10, 15, 20]);
    expect(niceTicks(0.91)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(niceTicks(0)).toEqual([0, 1, 2, 3, 4]);
  });

  it("writes axis figures short, Indian style, and full figures in the tooltip and table", () => {
    expect(axisLabel(1_200, "count")).toBe("1.2K");
    expect(axisLabel(3_60_000_00, "money")).toBe("₹3.6L");
    expect(axisLabel(1_25_00_000_00, "money")).toBe("₹1.3Cr");
    expect(axisLabel(0.5, "percent")).toBe("50%");
    expect(fullLabel(3_64_000_00, "money")).toBe("₹3,64,000");
    expect(fullLabel(1234567, "count")).toBe("12,34,567");
  });

  it("labels every nth period counting back from now, so now always has its label", () => {
    expect([...labelledIndexes(12, 4, 11)].sort((a, b) => a - b)).toEqual([2, 5, 8, 11]);
    expect([...labelledIndexes(5, 10, 2)].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
  });

  it("draws a bar with a 4 px round top and a flat foot", () => {
    expect(topRoundedBar(10, 20, 30, 100)).toBe("M10,120V24A4,4 0 0 1 14,20H36A4,4 0 0 1 40,24V120Z");
    expect(topRoundedBar(0, 0, 30, 0)).toBe("");
  });
});

describe("BarChart", () => {
  it("draws brand bars at 85%, the current one in gold, and the previous period dashed", () => {
    render(<BarChart title="Enrolments per week" data={DATA} currentKey="dec" valueLabel="Enrolments" previousLabel="Last year" />);
    const bars = $$("svg[role=img] path");
    expect(bars).toHaveLength(3);
    expect(bars.map((b) => b.getAttribute("class")?.match(/fill-[a-z/0-9-]+/)?.[0])).toEqual(["fill-brand/85", "fill-brand/85", "fill-gold"]);
    expect(bars[2].getAttribute("data-tone")).toBe("gold");
    const dashed = $("polyline[data-previous]")!;
    expect(dashed.getAttribute("stroke-dasharray")).toBe("4 4");
    expect(dashed.getAttribute("class")).toContain("stroke-line-strong");
    // 240 px tall (main); the legend names what is what.
    expect($("svg[role=img]")!.getAttribute("height")).toBe("240");
    expect($("figure")!.textContent).toContain("Last year");
  });

  it("shows the same numbers as a table, from its header", () => {
    render(<BarChart title="Student fees per month" data={DATA.map((d) => ({ ...d, value: d.value * 100_000_00, previous: (d.previous ?? 0) * 100_000_00 }))} unit="money" valueLabel="Student fees" previousLabel="Last year" />);
    const toggle = byRole("button", "Show as a table")!;
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    // In the card's header, beside the title.
    expect(toggle.closest("figure")!.querySelector("figcaption")!.textContent).toContain("Student fees per month");
    click(toggle);
    const table = $("table")!;
    expect($$("thead th", table).map((t) => t.textContent)).toEqual(["Period", "Student fees", "Last year"]);
    expect($$("tbody tr", table).map((r) => r.textContent)).toEqual(["Oct₹12,00,000₹9,00,000", "Nov₹18,00,000₹11,00,000", "Dec₹7,00,000₹14,00,000"]);
    expect($("svg[role=img]")).toBeNull();
    click(byRole("button", "Show as a chart"));
    expect($("svg[role=img]")).not.toBeNull();
  });

  it("says so when there is nothing to draw", () => {
    render(<BarChart title="Refunds" data={DATA.map((d) => ({ ...d, value: 0, previous: undefined }))} empty="No refunds in these weeks" size="small" />);
    expect($("svg[role=img]")!.textContent).toContain("No refunds in these weeks");
    expect($("svg[role=img]")!.getAttribute("height")).toBe("160");
    expect($$("svg[role=img] path")).toHaveLength(0);
  });
});

describe("LineChart", () => {
  it("draws a brand line with the current point in gold and the previous period dashed", () => {
    render(<LineChart title="Money through Zinny" data={DATA} currentKey="dec" previousLabel="Last year" />);
    expect($("polyline[data-series]")!.getAttribute("class")).toContain("stroke-brand");
    expect($("polyline[data-previous]")).not.toBeNull();
    const now = $("circle[data-current]")!;
    expect(now.getAttribute("class")).toContain("fill-gold");
    expect(now.getAttribute("data-tone")).toBe("gold");
    expect(byRole("button", "Show as a table")).not.toBeNull();
  });
});
