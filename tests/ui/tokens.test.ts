/**
 * The tokens in src/app/globals.css meet the contrast the redesign promises (section 6.13 of
 * docs/v2/admin-redesign.md): words at least 4.5:1, the focus ring and field edges at least
 * 3:1. Read from the file itself, so a colour changed there is checked here.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../src/app/globals.css", import.meta.url), "utf8");
const theme = css.slice(css.indexOf("@theme"), css.indexOf("\n}\n", css.indexOf("@theme")));

/** Every `--color-name: #rrggbb` in the @theme block. */
const colours = new Map<string, string>([...theme.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2].toLowerCase()]));

function colour(name: string): string {
  const hex = colours.get(name);
  if (!hex) throw new Error(`--color-${name} is not in the @theme block of globals.css`);
  return hex;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio between two tokens. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(colour(a)), luminance(colour(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("the tokens", () => {
  it("define every colour the redesign names, and keep today's names", () => {
    const names = [
      // Names pages use today: they must keep working.
      "ink", "muted", "faint", "line", "canvas", "surface", "brand", "brand-strong", "brand-deep", "brand-soft",
      "gold", "gold-strong", "gold-soft", "warn", "warn-soft", "danger", "danger-soft",
      // New in the redesign.
      "sunken", "line-strong", "control", "brand-tint", "gold-hover", "info", "info-soft",
      "cat-1", "cat-1-soft", "cat-2", "cat-2-soft", "cat-3", "cat-3-soft", "cat-4", "cat-4-soft", "cat-5", "cat-5-soft", "cat-6", "cat-6-soft",
    ];
    for (const n of names) expect(colours.has(n), `--color-${n}`).toBe(true);
  });

  it("make warn its own orange, never the same as gold", () => {
    expect(colour("warn")).not.toBe(colour("gold-strong"));
    expect(colour("warn-soft")).not.toBe(colour("gold-soft"));
    expect(colour("surface")).toBe("#ffffff");
  });

  it("define the 7 type sizes plus figures, the 4 radii and the 4 shadows", () => {
    for (const t of ["caption", "meta", "body", "lead", "heading", "title", "display", "stat"]) {
      expect(theme, `--text-${t}`).toMatch(new RegExp(`--text-${t}:\\s*[\\d.]+rem;`));
      expect(theme, `--text-${t}--line-height`).toMatch(new RegExp(`--text-${t}--line-height:\\s*[\\d.]+rem;`));
    }
    // 12 px is the smallest text anywhere.
    expect(theme).toMatch(/--text-caption:\s*0\.75rem;/);
    for (const r of ["chip", "control", "card", "board"]) expect(theme).toMatch(new RegExp(`--radius-${r}:\\s*[\\d.]+rem;`));
    for (const s of ["card", "raised", "pop", "sheet"]) expect(theme).toMatch(new RegExp(`--shadow-${s}:`));
  });

  it("set the stacking order and the shell's measurements", () => {
    const z = Object.fromEntries([...css.matchAll(/--z-([a-z]+):\s*(\d+);/g)].map((m) => [m[1], Number(m[2])]));
    expect(z).toEqual({ sticky: 10, column: 20, topbar: 30, bars: 35, rail: 40, pop: 60, scrim: 69, sheet: 70, dialog: 80, toast: 90, progress: 95 });
    expect(css).toMatch(/--shell-rail:\s*88px;/);
    expect(css).toMatch(/--shell-topbar:\s*56px;/);
  });
});

describe("contrast", () => {
  it.each([
    ["ink", "canvas"],
    ["ink", "surface"],
    ["ink", "sunken"],
    ["muted", "canvas"],
    ["muted", "surface"],
    ["muted", "sunken"],
  ])("%s text on %s is at least 4.5:1", (text, on) => {
    expect(contrast(text, on)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    // Each tone's words on its own soft colour: badges and notices.
    ["brand-strong", "brand-soft"],
    ["gold-strong", "gold-soft"],
    ["info", "info-soft"],
    ["warn", "warn-soft"],
    ["danger", "danger-soft"],
    // Buttons: primary, danger, gold, and the quiet ones on paper.
    ["canvas", "brand"],
    ["canvas", "danger"],
    ["brand-deep", "gold"],
    ["brand", "surface"],
    ["danger", "surface"],
    ["brand", "brand-soft"],
    // Avatars: initials on their series colour.
    ["cat-1", "cat-1-soft"],
    ["cat-2", "cat-2-soft"],
    ["cat-3", "cat-3-soft"],
    ["cat-4", "cat-4-soft"],
    ["cat-5", "cat-5-soft"],
    ["cat-6", "cat-6-soft"],
  ])("%s on %s is at least 4.5:1", (text, on) => {
    expect(contrast(text, on)).toBeGreaterThanOrEqual(4.5);
  });

  it("the focus ring is at least 3:1 on canvas and on paper, and cream on the board", () => {
    expect(contrast("brand", "canvas")).toBeGreaterThanOrEqual(3);
    expect(contrast("brand", "surface")).toBeGreaterThanOrEqual(3);
    expect(contrast("canvas", "brand-deep")).toBeGreaterThanOrEqual(3);
  });

  it("a field's edge is at least 3:1 on paper, and faint at least 3:1 on canvas", () => {
    expect(contrast("control", "surface")).toBeGreaterThanOrEqual(3);
    expect(contrast("faint", "canvas")).toBeGreaterThanOrEqual(3);
    // Faint is for icons and separators: it is not meant to pass for words.
    expect(contrast("faint", "canvas")).toBeLessThan(4.5);
  });

  it("the figures written beside the tokens are the real ratios, rounded to one place", () => {
    // "15.8:1 on surface", "5.8:1 surface", "4.6:1 on gold-soft": each figure in a token's comment.
    const written = [...theme.matchAll(/--color-([a-z0-9-]+):\s*#[0-9a-f]{6};\s*\/\*([^*]*)\*\//gi)].flatMap(([, name, note]) =>
      [...note.matchAll(/(\d+\.\d):1 (?:on )?([a-z-]+)/g)].map(([, ratio, on]) => ({ name, on, ratio: Number(ratio) })),
    );
    expect(written.length).toBeGreaterThanOrEqual(10);
    for (const w of written) expect(Math.round(contrast(w.name, w.on) * 10) / 10, `${w.name} on ${w.on}`).toBe(w.ratio);

    // And the focus ring's: brand on canvas and on paper, cream on brand-deep.
    const ring = css.slice(css.indexOf("The focus ring"), css.indexOf("@layer base"));
    const figure = (re: RegExp) => Number(re.exec(ring)?.[1]);
    expect(figure(/(\d+\.\d):1 on[\s*]+canvas/)).toBe(Math.round(contrast("brand", "canvas") * 10) / 10);
    expect(figure(/(\d+\.\d):1 on[\s*]+surface/)).toBe(Math.round(contrast("brand", "surface") * 10) / 10);
    expect(figure(/(\d+\.\d):1 on[\s*]+brand-deep/)).toBe(Math.round(contrast("canvas", "brand-deep") * 10) / 10);
  });
});

describe("the focus ring", () => {
  const base = css.slice(css.indexOf("@layer base"));

  /** The colour each rule hands to what a surface holds: `selector > * { --focus-ring: var(--color-x) }`. */
  const rings = [...base.matchAll(/([^{}]+?)\s*>\s*\*\s*\{\s*--focus-ring:\s*var\(--color-([a-z-]+)\);\s*\}/g)].map((m) => ({ selector: m[1].trim(), ring: m[2], at: m.index }));
  /** The background tokens a rule names: `.bg-brand-deep` gives "brand-deep". */
  const surfaces = (selector: string) => [...selector.matchAll(/\.bg-([a-z-]+)/g)].map((m) => m[1]);

  it("is 2 px, outside the element, in the colour its surface picks: brand when none does", () => {
    const rule = /:focus-visible\s*\{([^}]*)\}/.exec(base)?.[1] ?? "";
    expect(rule).toMatch(/outline:\s*2px solid var\(--focus-ring,\s*var\(--color-brand\)\)/);
    expect(rule).toMatch(/outline-offset:\s*2px/);
    // A surface sets it for what it holds, not for itself: an element's own ring falls on its parent.
    expect(rings).toHaveLength(4);
    // Never gold (section 6.3).
    expect(css).not.toMatch(/outline:\s*2px solid var\(--color-gold\)/);
    expect(rings.map((r) => r.ring)).not.toContain("gold");
  });

  it("turns cream on dark surfaces, and is brand again on a light one inside them", () => {
    const dark = rings.filter((r) => r.ring === "canvas");
    const light = rings.filter((r) => r.ring === "brand");
    expect(dark.map((r) => r.selector)).toContain(".on-dark");
    expect(light.map((r) => r.selector)).toContain(".on-light");
    // The rail, the board and the marketplace's heroes are brand-deep; cards, panels and menus are surface or canvas.
    const darkTokens = dark.flatMap((r) => surfaces(r.selector));
    const lightTokens = light.flatMap((r) => surfaces(r.selector));
    expect(darkTokens).toEqual(expect.arrayContaining(["brand-deep", "brand-strong", "brand"]));
    expect(lightTokens).toEqual(expect.arrayContaining(["surface", "canvas", "sunken"]));
    expect(darkTokens.filter((t) => lightTokens.includes(t))).toEqual([]);
    // Whatever surface a token marks, its ring shows on it: at least 3:1.
    for (const t of darkTokens) expect(contrast("canvas", t), `cream ring on ${t}`).toBeGreaterThanOrEqual(3);
    for (const t of lightTokens) expect(contrast("brand", t), `brand ring on ${t}`).toBeGreaterThanOrEqual(3);
  });

  it("lets .on-dark and .on-light win over the background tokens", () => {
    const named = rings.filter((r) => r.selector === ".on-dark" || r.selector === ".on-light");
    const byToken = rings.filter((r) => r.selector.startsWith(":where("));
    expect(named).toHaveLength(2);
    expect(byToken).toHaveLength(2);
    // Token rules have no weight (:where), the named ones a class's, and they come last too.
    for (const n of named) for (const t of byToken) expect(n.at).toBeGreaterThan(t.at!);
  });

  it("lives in the base layer, so a field's own focus style wins", () => {
    const layer = css.indexOf("@layer base");
    expect(layer).toBeGreaterThan(-1);
    expect(css.indexOf(":focus-visible")).toBeGreaterThan(layer);
  });
});
