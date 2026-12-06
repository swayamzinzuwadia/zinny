/**
 * The batch calendar's class chips stay readable (section 6.13: AA contrast). Part 3b moved the
 * sections' colours to the series tokens (cat-1 to cat-5) while the chips still faded their
 * lines to 75–85%, which took 12 px text on the soft colours below 4.5:1.
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BatchCalendar } from "@/app/[uni]/admin/products/batches/[id]/batch-calendar";
import { SECTION_TONES } from "@/app/[uni]/admin/products/batches/[id]/plan-tab";
import type { BatchTimetable } from "@/server/services/schedule";

const css = readFileSync(new URL("../../src/app/globals.css", import.meta.url), "utf8");
const colours = new Map([...css.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2].toLowerCase()]));

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(text: string, on: string) {
  const [hi, lo] = [luminance(colours.get(text)!), luminance(colours.get(on)!)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const sections = SECTION_TONES.map((_, i) => ({ id: `s${i}`, title: `Section ${i + 1}`, facultyUserId: null, facultyName: "Ravi Kumar", topic: "Cleaning messy data" }));
const timetable: BatchTimetable = {
  days: sections.map((s, i) => ({
    dayNumber: i + 1,
    date: `2026-12-${String(7 + i).padStart(2, "0")}`,
    weekday: i + 1,
    entries: [{ startTime: "09:00", endTime: "11:00", kind: i === 4 ? "extra" : "regular", note: null, sections: [s] }],
    planned: true,
    shared: false,
  })),
  offDays: [],
  problems: [],
  classDays: 5,
  lastPlannedDay: 5,
};

describe("the batch calendar's class chips", () => {
  it("write each section in its own colour at full strength, at least 4.5:1 on its soft colour", () => {
    for (const tone of SECTION_TONES) {
      const text = /(?:^|\s)text-([a-z0-9-]+)/.exec(tone.chip)![1];
      const bg = /(?:^|\s)bg-([a-z0-9-]+)/.exec(tone.chip)![1];
      expect(contrast(text, bg), tone.chip).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("never fade a line: the section's name stands out by weight instead", () => {
    const html = renderToStaticMarkup(
      <BatchCalendar
        base="/demo/admin/products/batches/b1"
        view={{ mode: "week", from: "2026-12-07" }}
        timetable={timetable}
        sections={sections}
        today="2026-12-07"
        batch={{ startDate: "2026-12-07", endDate: "2026-12-31" }}
        fallbackFaculty={[]}
      />,
    );
    // Every section's chip is there, with its time, faculty, topic and the extra class's note.
    for (const tone of SECTION_TONES) expect(html).toContain(tone.chip);
    expect(html).toContain("with Ravi Kumar");
    expect(html).toContain("Cleaning messy data");
    expect(html).toContain("Extra class");
    const chips = [...html.matchAll(/<div class="rounded-control[^"]*">(.*?)<\/div><\/div>/g)].map((m) => m[0]);
    expect(chips.length).toBeGreaterThanOrEqual(SECTION_TONES.length);
    for (const chip of chips) expect(chip).not.toMatch(/opacity-/);
    expect(html).toContain('<div class="font-medium">Section 1</div>');
  });
});
