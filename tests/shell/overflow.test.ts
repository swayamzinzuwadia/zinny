/**
 * Nothing in the shell's menus overflows (admin redesign 6.6 and 6.13): every rail label fits
 * its 80 px item on one line, and the top-bar tabs never run past the room they have, at
 * the widths the redesign measures. Labels are measured in a real browser with Lexend, the
 * panels' font, at the shell's own sizes (caption 12/500 on the rail, body 14/500 for tabs).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MORE_WIDTH } from "@/components/app-shell/area-tabs";
import { fitTabs, fittedWidth } from "@/components/app-shell/tabs-fit";
import { AREAS } from "@/server/authz/menu";
import { PLATFORM_AREAS } from "@/modules/zinny-team-panel/lib/access";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
// Playwright is installed for the machine's browser checks, not as a dependency of the app.
const require_ = createRequire(import.meta.url);
type Page = { setContent(html: string): Promise<void>; evaluate<A, R>(fn: (arg: A) => R, arg: A): Promise<R> };
type Browser = { newPage(): Promise<Page>; close(): Promise<void> };
const { chromium } = require_(require_.resolve("playwright", { paths: [ROOT, "/opt/node-tools/node_modules"] })) as { chromium: { launch(): Promise<Browser> } };

const font = readFileSync(`${ROOT}node_modules/@fontsource-variable/lexend/files/lexend-latin-wght-normal.woff2`).toString("base64");

let browser: Browser;
let widths: (labels: string[], size: number, weight: number) => Promise<number[]>;

beforeAll(async () => {
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(`<style>@font-face{font-family:Lexend;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900}body{font-family:Lexend}</style><span id="x">x</span>`);
  await page.evaluate(() => document.fonts.load("500 12px Lexend"), undefined);
  widths = (labels, size, weight) =>
    page.evaluate(
      ({ labels, size, weight }: { labels: string[]; size: number; weight: number }) =>
        labels.map((l) => {
          const s = document.createElement("span");
          s.style.cssText = `font:${weight} ${size}px Lexend;white-space:nowrap;position:absolute`;
          s.textContent = l;
          document.body.append(s);
          const w = s.getBoundingClientRect().width;
          s.remove();
          return w;
        }),
      { labels, size, weight },
    );
}, 60_000);

afterAll(async () => {
  await browser?.close();
});

const panels = [
  { name: "institute admin panel", areas: AREAS.map((a) => ({ label: a.label, pages: a.pages.filter((p) => !p.hidden).map((p) => p.label) })) },
  { name: "Zinny team panel", areas: PLATFORM_AREAS.map((a) => ({ label: a.label, pages: a.pages.filter((p) => !p.hidden).map((p) => p.label) })) },
];

describe.each(panels)("the $name", ({ areas }) => {
  it("fits every rail label on one line in its 80 px item", async () => {
    const measured = await widths(
      areas.map((a) => a.label),
      12,
      500,
    );
    // The redesign measured "Marketplace" at 73.7 px and "Live classes" at 69.9.
    for (const [i, a] of areas.entries()) expect(measured[i], a.label).toBeLessThanOrEqual(80);
  });

  // The room the tabs have: a 768 and a 1024 tablet, and 1280 with the page column hidden
  // (the viewport less the rail, the page's padding and the top bar's right-hand buttons).
  it.each([
    { width: 768, room: 768 - 88 - 48 - 250 },
    { width: 1024, room: 1024 - 88 - 48 - 250 },
    { width: 1280, room: 1280 - 88 - 64 - 250 - 36 },
  ])("keeps the tabs inside their room at $width px, with the page you are on always shown", async ({ room }) => {
    for (const a of areas) {
      const w = (await widths(a.pages, 14, 500)).map((x) => x + 24);
      for (let active = 0; active < w.length; active++) {
        const shown = fitTabs(w, room, active, MORE_WIDTH);
        expect(fittedWidth(w, shown, MORE_WIDTH), `${a.label} with ${a.pages[active]} open`).toBeLessThanOrEqual(room);
        expect(shown, `${a.label}: ${a.pages[active]} is a visible tab`).toContain(active);
      }
    }
  });
});

describe("fitTabs", () => {
  it("shows every tab when they fit, and puts the rest under More in order", () => {
    expect(fitTabs([100, 100, 100], 300, 0, 88)).toEqual([0, 1, 2]);
    expect(fitTabs([100, 100, 100, 100], 300, 0, 88)).toEqual([0, 1]);
  });
  it("keeps the page you are on visible, dropping tabs before it", () => {
    expect(fitTabs([100, 100, 100, 100], 300, 3, 88)).toEqual([0, 3]);
  });
});
