/**
 * A page header's facts line is one line that truncates, with no tooltip (section 6.7), so the
 * team home passes it at most three facts. In part 3b it got all seven "needs attention" counts,
 * and on a busy day the overdue invoices were cut off with no way to read them.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { headerFacts } from "@/modules/zinny-team-panel/lib/format";

const seven = [
  "2 seller applications to review",
  "3 licence warnings",
  "1 without a licence",
  "1 in support mode now",
  "2 open content flags",
  "4 courses to review",
  "5 overdue invoices",
];

describe("header facts", () => {
  it("keeps up to three facts as they are", () => {
    expect(headerFacts([])).toEqual([]);
    expect(headerFacts(seven.slice(0, 3))).toEqual(seven.slice(0, 3));
  });

  it("past three, keeps the first two and counts the rest, which the page lists below", () => {
    expect(headerFacts(seven)).toEqual(["2 seller applications to review", "3 licence warnings", "5 more below"]);
    expect(headerFacts(seven.slice(0, 4))).toEqual(["2 seller applications to review", "3 licence warnings", "2 more below"]);
    // Short enough for one line at a 768 px tablet's 632 px of content.
    expect(headerFacts(seven).join(" · ").length).toBeLessThanOrEqual(70);
  });

  it("is what the team home's header shows", () => {
    const page = readFileSync(new URL("../../src/app/platform/page.tsx", import.meta.url), "utf8");
    expect(page).toMatch(/facts=\{summary\.length \? headerFacts\(summary\) : undefined\}/);
  });
});
