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
});

describe("the focus ring", () => {
  const base = css.slice(css.indexOf("@layer base"));

  it("is brand green, 2 px, outside the element", () => {
    const rule = /:focus-visible\s*\{([^}]*)\}/.exec(base)?.[1] ?? "";
    expect(rule).toMatch(/outline:\s*2px solid var\(--color-brand\)/);
    expect(rule).toMatch(/outline-offset:\s*2px/);
    expect(css).not.toMatch(/outline:\s*2px solid var\(--color-gold\)/);
  });

  it("turns cream on dark surfaces", () => {
    expect(base).toMatch(/\.on-dark[^{]*:focus-visible\s*\{\s*outline-color:\s*var\(--color-canvas\)/);
  });

  it("lives in the base layer, so a field's own focus style wins", () => {
    const layer = css.indexOf("@layer base");
    expect(layer).toBeGreaterThan(-1);
    expect(css.indexOf(":focus-visible")).toBeGreaterThan(layer);
  });
});
