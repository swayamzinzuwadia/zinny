#!/usr/bin/env node
/*
 * Browser check for DataTable (admin redesign, part 4): columns hide by the table's own
 * width, not the screen's. Priority 3 columns hide below 840 px of table and priority 2 below
 * 640 px; the page never scrolls sideways.
 *
 * Signs in as the demo Super Admin and opens the Users list (/platform/people), whose table
 * has priority 2 and 3 columns, at 820 and 1280 px wide (the kit page too, in development):
 *
 *   npm run dev                                   # in this worktree
 *   node tests/components/e2e/data-table-widths.cjs
 *
 * Options (environment): BASE_URL (default http://localhost:<PORT from .env.local>),
 * TEAM_PASSWORD (default zinny123), KIT=0 to skip the kit page.
 * Exit code 0 when every check passed, 1 otherwise.
 */
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script, run without a build step */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

function localPort() {
  try {
    const env = fs.readFileSync(path.join(__dirname, "..", "..", "..", ".env.local"), "utf8");
    const m = env.match(/^PORT=(\d+)/m);
    if (m) return m[1];
  } catch {}
  return "3100";
}

const BASE = (process.env.BASE_URL || `http://localhost:${localPort()}`).replace(/\/$/, "");
const PASSWORD = process.env.TEAM_PASSWORD || "zinny123";
const WIDTHS = [820, 1280];
const PAGES = [{ path: "/platform/people", name: "Users" }, ...(process.env.KIT === "0" ? [] : [{ path: "/dev/kit#data-table", name: "Batches" }])];

async function signIn(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  const essential = page.getByRole("button", { name: /essential only/i });
  if (await essential.waitFor({ state: "visible", timeout: 4000 }).then(() => true, () => false)) await essential.click().catch(() => {});
  await page.fill('input[name="email"]', "zara@zinny.demo");
  await page.fill('input[name="password"]', PASSWORD);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 }), page.locator('input[name="password"]').press("Enter")]);
  const state = await context.storageState();
  await context.close();
  return state;
}

/** What the table shows at this width: its own width, and which priorities are on screen. */
async function measure(page, name) {
  return page.evaluate((label) => {
    const frame = document.querySelector(`.dt[aria-label="${label}"]`);
    if (!frame) return null;
    const shown = (p) => [...frame.querySelectorAll(`thead th[data-priority="${p}"]`)].some((th) => getComputedStyle(th).display !== "none" && th.getBoundingClientRect().width > 0);
    const heads = [...frame.querySelectorAll("thead th")].filter((th) => getComputedStyle(th).display !== "none");
    // Every visible head sits inside the table: nothing is pushed past its right edge.
    const right = frame.getBoundingClientRect().right;
    const overflow = heads.some((th) => th.getBoundingClientRect().right > right + 1);
    return {
      width: frame.clientWidth,
      p1: shown(1),
      p2: shown(2),
      p3: shown(3),
      overflow,
      pageScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  }, name);
}

(async () => {
  const browser = await chromium.launch();
  const failures = [];
  try {
    const storageState = await signIn(browser);
    for (const target of PAGES) {
      for (const width of WIDTHS) {
        const context = await browser.newContext({ viewport: { width, height: 900 }, storageState });
        const page = await context.newPage();
        await page.goto(`${BASE}${target.path}`, { waitUntil: "networkidle", timeout: 120000 });
        const m = await measure(page, target.name);
        const at = `${target.path} at ${width}px`;
        if (!m) {
          failures.push(`${at}: no "${target.name}" table`);
        } else {
          // What the container query should have done at this table width.
          const want = { p1: true, p2: m.width >= 640, p3: m.width >= 840 };
          for (const p of ["p1", "p2", "p3"]) if (m[p] !== want[p]) failures.push(`${at}: table ${m.width}px wide, priority ${p.slice(1)} ${m[p] ? "shown" : "hidden"}, expected ${want[p] ? "shown" : "hidden"}`);
          // The widths this check exists for: at 820 a list drops its priority 3 columns, at 1280 it shows all.
          if (width === 820 && m.p3) failures.push(`${at}: priority 3 columns should hide at 820`);
          if (width === 1280 && !m.p3) failures.push(`${at}: every column should show at 1280`);
          if (m.overflow) failures.push(`${at}: a column head runs past the table's edge`);
          if (m.pageScroll) failures.push(`${at}: the page scrolls sideways`);
          console.log(`${at}: table ${m.width}px · priority 2 ${m.p2 ? "shown" : "hidden"} · priority 3 ${m.p3 ? "shown" : "hidden"}`);
        }
        await context.close();
      }
    }
    const report = failures.length ? `\n${failures.length} problem(s):\n  ${failures.join("\n  ")}` : "\nEvery check passed.";
    console.log(report);
  } finally {
    await browser.close();
  }
  process.exit(failures.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
