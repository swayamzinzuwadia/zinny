#!/usr/bin/env node
/*
 * Browser check for the kit's overlays (admin redesign, part 4): what jsdom can't show, because
 * it doesn't paint, ignores `inert`, has no implicit form submission, no view transitions and
 * mounts React on a box instead of the document.
 *
 *   - Enter in a typed confirmation does nothing until the text matches, then confirms.
 *   - A dropdown or calendar inside "More filters" takes a mouse pick (nested popups).
 *   - Dropdowns opened in a sheet open above it, and Escape there closes only the dropdown.
 *   - A click on the scrim closes a sheet (asking first after a change).
 *   - Toasts stay live while a sheet is open.
 *   - Focus comes back to a menu's button after its item's confirmation closes.
 *   - A sheet grows out of the button that opened it, names never repeat, and with reduced
 *     motion nothing morphs; reduced motion keeps the table's 160 ms waits with quick fades.
 *
 * Signs in as the demo Super Admin and works on the kit page (development only):
 *
 *   npm run dev                                   # in this worktree
 *   node tests/components/e2e/overlays.cjs
 *
 * Options (environment): BASE_URL (default http://localhost:<PORT from .env.local>),
 * TEAM_PASSWORD (default zinny123). Exit code 0 when every check passed, 1 otherwise.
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
const KIT = `${BASE}/dev/kit`;

const failures = [];
function check(name, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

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

/**
 * Records the view-transition names on the page when each transition starts (the old side)
 * and once its update has run (the new side). React sets them as inline styles.
 */
function recordTransitions() {
  window.__vt = [];
  const start = Document.prototype.startViewTransition;
  if (!start) return;
  const names = () => [...document.querySelectorAll("*")].map((el) => el.style && el.style.viewTransitionName).filter((n) => n && n !== "none");
  Document.prototype.startViewTransition = function (arg) {
    const rec = { before: names(), after: [] };
    window.__vt.push(rec);
    const wrap = (fn) =>
      function () {
        const out = fn.apply(this, arguments);
        rec.after = names();
        Promise.resolve(out).then(() => (rec.after = [...new Set([...rec.after, ...names()])]));
        return out;
      };
    if (typeof arg === "function") arg = wrap(arg);
    else if (arg && typeof arg.update === "function") arg = { ...arg, update: wrap(arg.update) };
    return start.call(this, arg);
  };
}

async function newPage(browser, storageState, opts = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, storageState, ...opts });
  await context.addInitScript(recordTransitions);
  const page = await context.newPage();
  const problems = [];
  page.on("console", (m) => {
    if (/same name|duplicate view-transition-name/i.test(m.text())) problems.push(m.text().slice(0, 200));
  });
  page.on("pageerror", (e) => problems.push(String(e).slice(0, 200)));
  await page.goto(KIT, { waitUntil: "networkidle", timeout: 120000 });
  return { context, page, problems };
}

const transitions = (page) => page.evaluate(() => window.__vt.splice(0));
const repeated = (list) => list.filter((n, i) => list.indexOf(n) !== i);
const toastText = (page) => page.evaluate(() => document.querySelector('[role="status"][aria-label="Notifications"]')?.textContent ?? "");
const sheet = (page, id) => page.locator(`[data-sheet="${id}"]`);

async function typedConfirmation(page) {
  await page.getByRole("button", { name: "Suspend institute", exact: true }).first().click();
  const dialog = page.getByRole("alertdialog", { name: "Suspend Riverside College?" });
  await dialog.waitFor();
  const box = dialog.locator('input[name="confirmText"]');
  await box.fill("riverside");
  await box.press("Enter");
  // The kit's action takes 700 ms: long enough to see it would have run.
  await page.waitForTimeout(1500);
  check("Enter before the text matches leaves the typed confirmation open", await dialog.isVisible());
  check("Enter before the text matches runs nothing", (await dialog.locator('[role="alert"]').count()) === 0 && !(await toastText(page)).includes("suspended"));
  await box.fill("riverside.zinny.in");
  await box.press("Enter");
  const done = await page
    .getByText("Riverside College is suspended.")
    .waitFor({ timeout: 6000 })
    .then(() => true, () => false);
  check("Enter once the text matches confirms", done);
  await dialog.waitFor({ state: "hidden", timeout: 3000 }).catch(() => {});
}

async function menuFocus(page) {
  const more = page.getByRole("button", { name: "More actions for Weekday morning", exact: true });
  await more.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menu", { name: "More actions for Weekday morning", exact: true }).waitFor();
  await page.keyboard.press("a");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Archive Weekday morning?", exact: true });
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.waitForTimeout(100);
  const at = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName);
  check("Focus comes back to the menu's button after its item's confirmation closes", at === "More actions for Weekday morning", `focus on ${at}`);
}

async function nestedPopups(page) {
  await page.getByRole("button", { name: /^More filters/ }).click();
  const panel = page.getByRole("dialog", { name: "More filters" });
  await panel.waitFor();
  await panel.getByRole("combobox").first().click();
  await page.getByRole("option", { name: "Farah Faculty", exact: true }).click();
  const picked = await page.waitForURL(/kteacher=Farah/, { timeout: 8000 }).then(() => true, () => false);
  check("A mouse pick in More filters' dropdown applies", picked, page.url());
  check("More filters stays open after a pick in its dropdown", await panel.isVisible());
  await panel.locator('button[aria-haspopup="dialog"]').first().click();
  const day = page.locator("[data-popup]").last().locator("[data-day]:not([aria-disabled])").first();
  const value = await day.getAttribute("data-day");
  await day.click();
  const dated = await page.waitForURL(new RegExp(`kfrom=${value}`), { timeout: 8000 }).then(() => true, () => false);
  check("A mouse pick in More filters' calendar applies", dated, page.url());
  await page.keyboard.press("Escape");
}

async function sheetPopups(page) {
  const s = sheet(page, "kit-new-batch");
  await page.locator('a[aria-haspopup="dialog"]', { hasText: "New batch" }).first().click();
  await s.waitFor();
  const course = s.getByRole("combobox").first();
  await course.click();
  const list = page.getByRole("listbox");
  await list.waitFor();
  const onTop = await list.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 20));
    return !!hit && el.contains(hit);
  });
  check("A dropdown opened in a sheet shows above the sheet", onTop);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  check("Escape in a dropdown in a sheet closes the dropdown", (await list.count()) === 0);
  check("Escape in a dropdown in a sheet leaves the sheet open", await s.isVisible());

  // Tab inside a calendar opened in the sheet stays in the calendar.
  await s.locator('button[aria-haspopup="dialog"]').first().click();
  const calendar = page.locator("[data-day]").first().locator("xpath=ancestor::div[contains(@class,'pop-in')][1]");
  await calendar.waitFor();
  await page.keyboard.press("Tab");
  check("Tab in a calendar opened in a sheet stays in the calendar", await calendar.evaluate((el) => el.contains(document.activeElement)));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const choice = (await course.textContent()).trim() === "Python Basics" ? "Data Analytics" : "Python Basics";
  await course.click();
  await page.getByRole("option", { name: choice, exact: true }).click();
  check("A mouse pick in a sheet's dropdown applies", (await course.textContent()).trim() === choice);
}

async function sheetScrim(page) {
  const s = sheet(page, "kit-new-batch");
  await page.locator('a[aria-haspopup="dialog"]', { hasText: "New batch" }).first().click();
  await s.waitFor();
  await page.waitForTimeout(400);

  // The live region stays usable while the sheet is open.
  const live = await page.evaluate(() => {
    const r = document.querySelector('[role="status"][aria-label="Notifications"]');
    return !!r && r.parentElement === document.body && !r.closest("[inert]");
  });
  check("Toasts stay live while a sheet is open", live);

  // After a change, a click on the scrim asks first.
  await s.locator('input[name="name"]').fill("Weekend");
  await page.mouse.click(40, 450);
  const ask = page.getByRole("alertdialog", { name: "Discard your changes?" });
  check("A click on the scrim after a change asks first", await ask.waitFor({ timeout: 3000 }).then(() => true, () => false));
  await page.getByRole("button", { name: "Discard changes" }).click();
  await s.waitFor({ state: "hidden", timeout: 3000 }).catch(() => {});
  check("Discarding closes the sheet", !(await s.isVisible()));

  // Unchanged, a click on the scrim simply closes it.
  await page.locator('a[aria-haspopup="dialog"]', { hasText: "New batch" }).first().click();
  await s.waitFor();
  await page.waitForTimeout(400);
  await page.mouse.click(40, 450);
  const closed = await s.waitFor({ state: "hidden", timeout: 3000 }).then(() => true, () => false);
  check("A click on the scrim closes the sheet", closed);

  // Saved from the sheet, the toast shows.
  await page.locator('a[aria-haspopup="dialog"]', { hasText: "New batch" }).first().click();
  await s.waitFor();
  await s.locator('input[name="name"]').fill("Weekend");
  await s.getByRole("button", { name: "Add batch" }).click();
  const saved = await page
    .getByText("Weekend is added.", { exact: false })
    .waitFor({ timeout: 6000 })
    .then(() => true, () => false);
  check("A sheet's success shows as a toast", saved);
}

async function morphs(page, problems) {
  await transitions(page);
  const s = sheet(page, "kit-new-batch");
  await page.locator('a[aria-haspopup="dialog"]', { hasText: "New batch" }).first().click();
  await s.waitFor();
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await s.waitFor({ state: "hidden" });
  await page.waitForTimeout(500);
  // A row's menu and the button above it open the same sheet; then page 2's Edit beside "Edit Weekday morning".
  const detail = sheet(page, "kit-batch-detail");
  await page.getByRole("button", { name: /^More actions for Weekday morning, / }).first().click().catch(async () => {
    await page.locator('.dt [aria-haspopup="menu"]').first().click();
  });
  await page.getByRole("menuitem", { name: "See batch details" }).click();
  await detail.waitFor();
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await detail.waitFor({ state: "hidden" });
  await page.waitForTimeout(500);
  await page.locator('a[aria-haspopup="dialog"]', { hasText: "See batch details" }).first().click();
  await detail.waitFor();
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await detail.waitFor({ state: "hidden" });
  await page.waitForTimeout(500);
  const recs = await transitions(page);
  const sheetNames = (list) => list.filter((n) => n.startsWith("morph-sheet-"));
  check("Opening a sheet from its button names the button and the sheet alike", recs.length > 0 && sheetNames(recs[0].before).length === 1 && sheetNames(recs[0].before).every((n) => sheetNames(recs[0].after).includes(n)), JSON.stringify(recs[0] ?? null).slice(0, 200));
  const dupes = recs.flatMap((r) => [...repeated(r.before), ...repeated(r.after)]);
  check("No view-transition name repeats in any transition", dupes.length === 0, dupes.join(", "));
  check("No duplicate-name warnings", problems.length === 0, problems.join(" | "));
}

async function reducedMotion(browser, storageState) {
  const { context, page } = await newPage(browser, storageState, { reducedMotion: "reduce" });
  try {
    await transitions(page);
    const s = sheet(page, "kit-new-batch");
    await page.locator('a[aria-haspopup="dialog"]', { hasText: "New batch" }).first().click();
    await s.waitFor();
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    await s.waitFor({ state: "hidden" });
    await page.waitForTimeout(400);
    const recs = await transitions(page);
    const named = recs.flatMap((r) => [...r.before, ...r.after]).filter((n) => n.startsWith("morph-"));
    check("With reduced motion a sheet doesn't morph", named.length === 0, named.join(", "));
    const css = await page.evaluate(() => {
      const bone = document.querySelector(".dt .dt-row.page-skeleton");
      const row = document.querySelector(".dt .dt-row[data-row]");
      const b = bone && getComputedStyle(bone);
      const r = row && getComputedStyle(row);
      return b && r ? { boneName: b.animationName, boneDelay: b.animationDelay, boneTime: b.animationDuration, rowProps: r.transitionProperty, rowTimes: r.transitionDuration } : null;
    });
    const secs = (s) => parseFloat(s) * (s.endsWith("ms") ? 0.001 : 1);
    check("With reduced motion the skeleton still waits 160 ms", !!css && css.boneName === "skeleton-in" && secs(css.boneDelay) === 0.16 && secs(css.boneTime) <= 0.1, JSON.stringify(css));
    const props = css ? css.rowProps.split(",").map((p) => p.trim()) : [];
    const times = css ? css.rowTimes.split(",").map((t) => secs(t.trim())) : [];
    check("With reduced motion rows dim in 100 ms or less", props.includes("opacity") && times[props.indexOf("opacity")] <= 0.1, JSON.stringify(css));
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    const storageState = await signIn(browser);
    const { context, page, problems } = await newPage(browser, storageState);
    try {
      // Each part starts from a fresh kit page; one that breaks off counts as a failure and the rest still run.
      for (const [name, step] of [
        ["Typed confirmation", typedConfirmation],
        ["Menu focus", menuFocus],
        ["Nested popups", nestedPopups],
        ["Popups in a sheet", sheetPopups],
        ["The scrim and toasts", sheetScrim],
        ["Morphs", (p) => morphs(p, problems)],
      ]) {
        await page.goto(KIT, { waitUntil: "networkidle", timeout: 120000 });
        await step(page).catch((e) => check(`${name} ran to the end`, false, String(e.message ?? e).split("\n")[0]));
      }
    } finally {
      await context.close();
    }
    await reducedMotion(browser, storageState).catch((e) => check("Reduced motion ran to the end", false, String(e.message ?? e).split("\n")[0]));
    console.log(failures.length ? `\n${failures.length} problem(s):\n  ${failures.join("\n  ")}` : "\nEvery check passed.");
  } finally {
    await browser.close();
  }
  process.exit(failures.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
