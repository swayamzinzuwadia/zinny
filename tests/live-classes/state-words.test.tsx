/**
 * A class's state reads the same in its badge and in every sentence about it (section 6.3 of
 * the admin redesign: one word per state). In part 3b the badge said "Opens soon" for a class
 * students could already join while the banner beside it said "Opening now", and "On now" sat
 * next to "Live now" on the same screens.
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { statusTone } from "@/components/status";
import { StateBadge, classStatus } from "@/modules/live-classes/components/bits";

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");

describe("a class's state words", () => {
  it("are statusTone()'s for a class on now: Live now, gold, with a pulsing dot", () => {
    expect(classStatus("live")).toEqual(statusTone("class", "live"));
    expect(classStatus("live")).toMatchObject({ word: "Live now", tone: "gold", pulse: true });
    const badge = renderToStaticMarkup(<StateBadge state="live" />);
    expect(badge).toContain("Live now");
    expect(badge).toContain("now-dot");
  });

  it("never say Opens soon for a class students can already join", () => {
    expect(classStatus("open")).toMatchObject({ word: "Opening", label: "Opening", tone: "info", pulse: false });
    const badge = renderToStaticMarkup(<StateBadge state="open" />);
    expect(badge).toContain("Opening");
    expect(badge).not.toContain("Opens soon");
  });

  it("are statusTone()'s for a class still to come and one that has ended", () => {
    expect(classStatus("upcoming")).toEqual(statusTone("class", "upcoming"));
    expect(classStatus("ended")).toEqual(statusTone("class", "ended"));
  });

  it("are the only ones the class screens write: no On now beside a Live now badge", () => {
    for (const f of [
      "src/modules/live-classes/components/staff.tsx",
      "src/modules/live-classes/components/learner.tsx",
      "src/modules/live-classes/components/today-panel.tsx",
      // The batch's attendance and a class's page moved into Live classes (admin redesign, part 8).
      "src/modules/live-classes/components/batch-attendance.tsx",
      "src/app/[uni]/admin/live/classes/[batchId]/[date]/page.tsx",
      "src/app/[uni]/admin/live/batches/[id]/page.tsx",
    ]) {
      expect(read(f), f).not.toMatch(/\bOn now\b|Opening now|Opens soon/);
    }
  });
});
