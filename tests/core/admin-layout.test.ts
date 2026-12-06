/**
 * Both panels render in the one shell (admin redesign, part 5): the rail is the full-height
 * brand-deep column with only its contents sticky, the page column sits beside it, and the
 * top bar sticks. A real layout check (no sideways scroll, nothing folding) is in the
 * browser click-through recorded in docs/handoff/admin-redesign/part5.md.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
const css = read("src/components/app-shell/app-shell.css");
const rule = (selector: string) => css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

describe("the panels' shell", () => {
  it("both layouts render the app shell", () => {
    for (const f of ["src/app/[uni]/admin/layout.tsx", "src/app/platform/layout.tsx"]) expect(read(f), f).toMatch(/<AppShell\b/);
  });
  it("the rail is the full-height column, without sticky; an inner wrapper holds the sticky, one-screen part", () => {
    expect(rule(".shell-rail")).toMatch(/width: 88px/);
    expect(rule(".shell-rail")).toMatch(/background: var\(--color-brand-deep\)/);
    expect(rule(".shell-rail")).not.toMatch(/sticky|100dvh/);
    expect(rule(".shell-rail-inner")).toMatch(/position: sticky/);
    expect(rule(".shell-rail-inner")).toMatch(/height: 100dvh/);
  });
  it("the page column is 248 px and the top bar 56 px and sticky", () => {
    expect(rule(".shell-column")).toMatch(/width: 248px/);
    expect(rule(".shell-topbar")).toMatch(/height: 56px/);
    expect(rule(".shell-topbar")).toMatch(/position: sticky/);
  });
});
