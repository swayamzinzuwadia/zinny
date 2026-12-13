/**
 * The learner app's tab bar on phones (390 px): the tab you're on must read at a glance on the
 * green bar, without gold (section 6.3). Part 3b turned it from a gold pill into cream at 12%,
 * about 1.4:1 against the bar.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LearnBottomBar } from "@/app/[uni]/learn/nav";

vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/demo/learn/timetable",
  useParams: () => ({ uni: "demo" }),
}));

describe("the learner tab bar", () => {
  const html = renderToStaticMarkup(<LearnBottomBar base="/demo/learn" view="student" canShop={false} />);
  const links = [...html.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);
  const classes = (link: string) => (/class="([^"]*)"/.exec(link)?.[1] ?? "").split(" ");

  it("shows the tab you're on as a cream pill with green words, never gold", () => {
    const on = links.filter((l) => l.includes('aria-current="page"'));
    expect(on).toHaveLength(1);
    expect(on[0]).toContain('href="/demo/learn/timetable"');
    expect(classes(on[0])).toEqual(expect.arrayContaining(["bg-canvas", "text-brand-deep"]));
    // Solid, not see-through: cream at 12% was 1.4:1 against the bar.
    expect(classes(on[0]).filter((c) => /^bg-/.test(c))).toEqual(["bg-canvas"]);
    expect(classes(on[0]).some((c) => c.includes("gold"))).toBe(false);
  });

  it("leaves the other tabs as cream words on the green", () => {
    const off = links.filter((l) => !l.includes('aria-current="page"'));
    expect(off.length).toBeGreaterThan(1);
    for (const l of off) {
      expect(classes(l)).toContain("text-canvas/70");
      expect(classes(l)).not.toContain("bg-canvas");
    }
  });
});
