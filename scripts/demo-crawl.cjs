#!/usr/bin/env node
/*
 * Demo crawler: signs in as every one-click demo account and opens every page that
 * role can reach from its menu and dashboard (plus one level of sub-links), and
 * reports server errors, error pages, console errors and broken images.
 *
 * It only reads: it follows links with GET, never submits a form, and skips sign-out
 * and anything that looks destructive.
 *
 *   BASE_URL=https://zinny-puce.vercel.app node scripts/demo-crawl.cjs
 *
 * Options (environment):
 *   BASE_URL      default http://localhost:<PORT from .env.local, or 3100>
 *   ROLES         comma list of role keys to run (default: all), e.g. ROLES=admin,student
 *   MAX_PAGES     pages per role and viewport (default 220)
 *   PER_PATTERN   pages per URL shape, ids collapsed (default 2)
 *   CONCURRENCY   roles crawled at once (default 3)
 *   SHOTS         a folder: saves a screenshot of each role's landing page and menu pages
 *   REPORT        a file: writes the full JSON report there
 *   TEAM_PASSWORD password for Zinny team accounts, which have no one-click button on a
 *                 production build (default zinny123)
 *   VERBOSE=1     prints every page as it is visited
 *
 * Exit code 0 when every page passed, 1 when anything failed, 2 when sign-in failed.
 */
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script, run without a build step */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

function localPort() {
  try {
    const env = fs.readFileSync(path.join(__dirname, "..", ".env.local"), "utf8");
    const m = env.match(/^PORT=(\d+)/m);
    if (m) return m[1];
  } catch {}
  return "3100";
}

const BASE = (process.env.BASE_URL || `http://localhost:${localPort()}`).replace(/\/$/, "");
const ORIGIN = new URL(BASE).origin;
const MAX_PAGES = Number(process.env.MAX_PAGES || 220);
const PER_PATTERN = Number(process.env.PER_PATTERN || 2);
const CONCURRENCY = Number(process.env.CONCURRENCY || 3);
const SHOTS = process.env.SHOTS || "";
const VERBOSE = !!process.env.VERBOSE;
const TEAM_PASSWORD = process.env.TEAM_PASSWORD || "zinny123";

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

/** key, label on the demo button, email (for the password form), viewports. */
const ROLES = [
  { key: "admin", label: "Institute Admin", email: "asha@demo.edu", views: ["desktop"] },
  { key: "board", label: "Board / Owner", email: "bharat@demo.edu", views: ["desktop"] },
  { key: "accounts", label: "Accounts & Fees", email: "arun@demo.edu", views: ["desktop"] },
  { key: "hod", label: "HOD, Computer Science", email: "hema@demo.edu", views: ["desktop"] },
  { key: "faculty", label: "Permanent Faculty", email: "farah@demo.edu", views: ["desktop"] },
  { key: "visiting", label: "Visiting Faculty", email: "vikram@demo.edu", views: ["desktop"] },
  { key: "student", label: "Student (PRD example week)", email: "riya@demo.edu", views: ["desktop", "phone"] },
  { key: "student2", label: "Student (switch pending)", email: "kabir@demo.edu", views: ["desktop"] },
  { key: "learner", label: "Marketplace learner", email: "neha@zinny.demo", views: ["desktop", "phone"] },
  { key: "parent", label: "Parent of Riya", email: "pallavi@demo.edu", views: ["desktop", "phone"] },
  { key: "superadmin", label: "Super Admin", email: "zara@zinny.demo", views: ["desktop"], team: true },
  { key: "support", label: "Support Agent", email: "sid@zinny.demo", views: ["desktop"], team: true },
];

/** Never follow these: signing out, anything that changes data, raw API calls, jobs. */
const SKIP = [
  /\/(logout|log-out|sign-?out)(\/|$|\?)/i,
  /\/(delete|remove|revoke|archive|cancel|unsubscribe|leave|end-support|stop)(\/|$|\?)/i,
  /\/api\/(jobs|payments|v1)\//i,
  /\/enter\//i, // one-time sign-in links
  /\/invite\//i,
  /\/reset(\/|$|\?)/i,
  /\/login(\/|$|\?)/i,
  /\/signup(\/|$|\?)/i,
  /\/_next\//,
];
/** Files: checked by status only, never opened in the page. */
const FILE_LIKE = /(\.(csv|pdf|xlsx|zip|png|jpe?g|webp|gif|svg|ics|xml|txt)$)|\/(export|download|pdf|file|sample|documents\/[^/]+)$|\/invoices\/[^/]+$|\/media\/[^/]+$/i;
/** URLs whose content lives in uploaded-file storage. */
const STORAGE_URL = /\/api\/storage\/|\/media\/[^/?]+|\/lessons\/[^/]+\/file|\/documents\/[^/]+$/i;
/** Words a client must never see on a page. */
const ERROR_TEXT = [
  /something went wrong/i,
  /application error/i,
  /internal server error/i,
  /unhandled runtime error/i,
  /this page could not be found/i,
  /page not found/i,
  /this page isn.t here/i,
  /\bundefined\b|\bNaN\b|\[object Object\]/,
];
/** Console noise that is not a defect of the page. */
const CONSOLE_IGNORE = [/favicon/i, /Download the React DevTools/i, /net::ERR_ABORTED/i, /ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_REFUSED/i];

// An id is a uuid, a number, a date, or a code mixing letters and digits (never a plain word).
const idLike = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+|\d{4}-\d{2}(-\d{2})?|(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{6,})$/;
function pattern(u) {
  const url = new URL(u);
  const p = url.pathname
    .split("/")
    .map((s) => (idLike.test(s) ? ":id" : s))
    .join("/");
  // Query strings that only page, sort or filter collapse to one shape.
  const keys = [...url.searchParams.keys()].sort().join("&");
  return keys ? `${p}?${keys}` : p;
}

function normalise(href, from) {
  try {
    const u = new URL(href, from);
    if (u.origin !== ORIGIN) return null;
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = "";
    const s = u.toString();
    if (SKIP.some((r) => r.test(u.pathname + u.search))) return null;
    return s;
  } catch {
    return null;
  }
}

async function signIn(context, role, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      return await signInOnce(context, role);
    } catch (e) {
      if (i >= tries) throw e;
      for (const p of context.pages()) await p.close().catch(() => {});
    }
  }
}

async function signInOnce(context, role) {
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  // Answer the cookie notice as a person would: on a phone it covers the last demo buttons.
  const essential = page.getByRole("button", { name: /essential only/i });
  if (await essential.waitFor({ state: "visible", timeout: 4000 }).then(() => true, () => false)) await essential.click().catch(() => {});
  const button = page.locator("form button", { hasText: role.label }).first();
  if (!role.team && (await button.count())) {
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 }), button.click()]);
  } else {
    if (!role.email) throw new Error(`no demo button "${role.label}" on /login`);
    await page.fill('input[name="email"]', role.email);
    await page.fill('input[name="password"]', TEAM_PASSWORD);
    await Promise.all([
      page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 }),
      page.locator('input[name="password"]').press("Enter"),
    ]);
  }
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  const landing = page.url();
  return { page, landing };
}

/** Links a person can click: menus, header, dashboard. */
async function linksOn(page) {
  return page.$$eval("a[href]", (as) =>
    as
      .filter((a) => !a.hasAttribute("download") && a.target !== "_blank")
      .map((a) => ({ href: a.getAttribute("href"), text: (a.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60) })),
  );
}

async function inspect(page, url, issues, warnings) {
  const consoleErrors = [];
  const failed = [];
  const onConsole = (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (CONSOLE_IGNORE.some((r) => r.test(t))) return;
    consoleErrors.push(t.slice(0, 300));
  };
  const onPageError = (e) => consoleErrors.push(`page error: ${String(e.message || e).slice(0, 300)}`);
  const onResponse = (r) => {
    const s = r.status();
    if (s >= 500 || (s === 404 && r.request().resourceType() !== "document" && !/favicon/.test(r.url()))) {
      failed.push(`${s} ${r.request().resourceType()} ${r.url().replace(ORIGIN, "")}`);
    }
  };
  page.on("console", onConsole);
  page.on("pageerror", onPageError);
  page.on("response", onResponse);
  let status = 0;
  let finalUrl = url;
  try {
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    status = res ? res.status() : 0;
    await page.waitForLoadState("networkidle", { timeout: 12000 }).catch(() => {});
    finalUrl = page.url();
  } catch (e) {
    const msg = String(e.message || e);
    if (/Download is starting/i.test(msg)) {
      const r = await page.context().request.get(url);
      status = r.status();
      if (status >= 400) issues.push(`download returned ${status}`);
      cleanup();
      return { status, finalUrl: url, download: true, storage: STORAGE_URL.test(url) ? [url] : [] };
    }
    issues.push(`navigation failed: ${msg.split("\n")[0].slice(0, 200)}`);
  }
  if (status >= 400) issues.push(`HTTP ${status}`);
  if (new URL(finalUrl).pathname.startsWith("/login")) issues.push("sent to sign-in (session lost or not allowed)");

  let info = { text: "", brokenImages: [], storage: [], overlay: false, h1: "" };
  try {
    info = await page.evaluate((storageSrc) => {
      const storageRe = new RegExp(storageSrc, "i");
      const imgs = [...document.images];
      const broken = imgs.filter((i) => i.complete && i.naturalWidth === 0 && i.getAttribute("src")).map((i) => i.currentSrc || i.src);
      const urls = [
        ...imgs.map((i) => i.currentSrc || i.src),
        ...[...document.querySelectorAll("a[href],iframe[src],video[src],source[src],embed[src],object[data]")].map(
          (e) => e.href || e.src || e.getAttribute("data") || "",
        ),
        ...[...document.querySelectorAll("[style*='url(']")].map((e) => e.getAttribute("style") || ""),
      ];
      const main = document.querySelector("main") || document.body;
      return {
        text: (main.innerText || "").slice(0, 20000),
        brokenImages: broken,
        storage: [...new Set(urls.filter((u) => storageRe.test(u)))].slice(0, 5),
        overlay: !!document.querySelector("nextjs-portal, [data-nextjs-dialog], #__next-build-watcher [data-nextjs-toast]"),
        h1: (document.querySelector("h1")?.textContent || "").trim().slice(0, 80),
      };
    }, STORAGE_URL.source);
  } catch (e) {
    issues.push(`could not read page: ${String(e.message || e).slice(0, 120)}`);
  }
  for (const r of ERROR_TEXT) {
    const m = info.text.match(r);
    if (m) {
      const i = info.text.indexOf(m[0]);
      issues.push(`page says "${info.text.slice(Math.max(0, i - 40), i + 60).replace(/\s+/g, " ").trim()}"`);
    }
  }
  if (info.overlay) issues.push("Next.js error overlay");
  for (const b of info.brokenImages.slice(0, 3)) {
    // Another site's image (a YouTube thumbnail) is noted, not failed: this crawler may run
    // where only the app itself is reachable.
    if (b.startsWith(ORIGIN) || b.startsWith("data:")) issues.push(`broken image ${b.replace(ORIGIN, "")}`);
    else warnings.push(`external image did not load: ${b}`);
  }
  for (const c of [...new Set(consoleErrors)].slice(0, 3)) issues.push(`console: ${c}`);
  for (const f of [...new Set(failed)].slice(0, 3)) issues.push(`request ${f}`);
  cleanup();
  return { status, finalUrl, h1: info.h1, storage: info.storage };

  function cleanup() {
    page.off("console", onConsole);
    page.off("pageerror", onPageError);
    page.off("response", onResponse);
  }
}

async function crawl(browser, role, view) {
  const tag = `${role.key}@${view}`;
  const context = await browser.newContext({ viewport: view === "phone" ? PHONE : DESKTOP, deviceScaleFactor: 1, acceptDownloads: false });
  const result = { role: role.key, label: role.label, view, landing: "", pages: [], signInError: null };
  try {
    let page, landing;
    try {
      ({ page, landing } = await signIn(context, role));
    } catch (e) {
      result.signInError = String(e.message || e).split("\n")[0];
      return result;
    }
    result.landing = landing.replace(ORIGIN, "");
    const seen = new Set();
    const perPattern = new Map();
    const queue = [{ url: landing, depth: 0, from: "(sign-in)", text: "landing" }];
    const accept = (url) => {
      if (seen.has(url)) return false;
      const p = pattern(url);
      const n = perPattern.get(p) || 0;
      if (n >= PER_PATTERN) return false;
      perPattern.set(p, n + 1);
      seen.add(url);
      return true;
    };
    accept(landing);
    while (queue.length && result.pages.length < MAX_PAGES) {
      const item = queue.shift();
      const issues = [];
      const warnings = [];
      if (FILE_LIKE.test(new URL(item.url).pathname)) {
        const r = await context.request.get(item.url, { maxRedirects: 5 }).catch((e) => ({ status: () => 0, err: e }));
        const status = r.status();
        if (status >= 400 || status === 0) issues.push(status ? `file returned HTTP ${status}` : "file request failed");
        result.pages.push({ url: item.url.replace(ORIGIN, ""), depth: item.depth, from: item.from, link: item.text, status, file: true, storage: STORAGE_URL.test(item.url), issues });
        if (VERBOSE) console.log(`${tag} ${status} ${item.url.replace(ORIGIN, "")} ${issues.join("; ")}`);
        continue;
      }
      const r = await inspect(page, item.url, issues, warnings);
      const entry = {
        url: item.url.replace(ORIGIN, ""),
        depth: item.depth,
        from: item.from,
        link: item.text,
        status: r.status,
        h1: r.h1,
        storage: (r.storage || []).map((s) => s.replace(ORIGIN, "")),
        issues,
        warnings,
      };
      result.pages.push(entry);
      if (VERBOSE) console.log(`${tag} ${r.status} ${entry.url} ${issues.join("; ")}`);
      if (SHOTS && item.depth <= 1 && result.pages.length <= 40) {
        const dir = path.join(SHOTS, tag);
        fs.mkdirSync(dir, { recursive: true });
        const name = (entry.url.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "_") || "home").slice(0, 80);
        await page.screenshot({ path: path.join(dir, `${String(result.pages.length).padStart(2, "0")}_${name}.png`), fullPage: false }).catch(() => {});
      }
      if (new URL(page.url()).pathname.startsWith("/login")) {
        // Signed out somehow: sign in again so the rest of the crawl still means something.
        await page.close().catch(() => {});
        ({ page } = await signIn(context, role));
        continue;
      }
      if (item.depth < 2 && !r.download) {
        const links = await linksOn(page).catch(() => []);
        for (const l of links) {
          const u = normalise(l.href, page.url());
          if (!u || !accept(u)) continue;
          queue.push({ url: u, depth: item.depth + 1, from: entry.url, text: l.text });
        }
      }
    }
    result.unvisited = queue.length;
  } finally {
    await context.close().catch(() => {});
  }
  return result;
}

async function main() {
  const only = (process.env.ROLES || "").split(",").map((s) => s.trim()).filter(Boolean);
  const jobs = [];
  for (const role of ROLES) {
    if (only.length && !only.includes(role.key)) continue;
    for (const view of role.views) jobs.push({ role, view });
  }
  console.log(`Crawling ${BASE} as ${jobs.length} role/viewport pairs (max ${MAX_PAGES} pages each)…`);
  const browser = await chromium.launch();
  const results = [];
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const { role, view } = jobs[next++];
      const t0 = Date.now();
      const r = await crawl(browser, role, view);
      r.seconds = Math.round((Date.now() - t0) / 1000);
      results.push(r);
      const bad = r.pages.filter((p) => p.issues.length).length;
      console.log(`  done ${role.key}@${view}: ${r.signInError ? "SIGN-IN FAILED" : `${r.pages.length} pages, ${bad} with problems`} (${r.seconds}s)`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));
  await browser.close();

  results.sort((a, b) => jobs.findIndex((j) => j.role.key === a.role && j.view === a.view) - jobs.findIndex((j) => j.role.key === b.role && j.view === b.view));
  if (process.env.REPORT) fs.writeFileSync(process.env.REPORT, JSON.stringify({ base: BASE, at: new Date().toISOString(), results }, null, 2));

  // Summary table.
  const rows = results.map((r) => {
    const bad = r.pages.filter((p) => p.issues.length).length;
    return [
      `${r.role}@${r.view}`,
      r.signInError ? "-" : String(r.pages.length),
      r.signInError ? "-" : String(bad),
      r.signInError ? "FAIL (sign-in)" : bad ? "FAIL" : "pass",
      r.landing || r.signInError || "",
    ];
  });
  const head = ["role", "pages", "problems", "result", "landing"];
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((c, i) => c.padEnd(w[i])).join("  ");
  console.log("\n" + line(head));
  console.log(w.map((n) => "-".repeat(n)).join("  "));
  rows.forEach((r) => console.log(line(r)));

  // Failures, grouped by URL shape so one broken template shows once.
  const byShape = new Map();
  for (const r of results)
    for (const p of r.pages) {
      if (!p.issues.length) continue;
      const key = `${pattern(ORIGIN + p.url)} | ${p.issues.join("; ")}`;
      if (!byShape.has(key)) byShape.set(key, { url: p.url, from: p.from, link: p.link, roles: new Set(), issues: p.issues });
      byShape.get(key).roles.add(`${r.role}@${r.view}`);
    }
  if (byShape.size) {
    console.log(`\nProblems (${byShape.size}):`);
    for (const f of byShape.values()) {
      console.log(`- ${f.url}  [${[...f.roles].join(", ")}]  via "${f.link}" on ${f.from}`);
      for (const i of f.issues) console.log(`    ${i}`);
    }
  }

  const warned = new Map();
  for (const r of results) for (const p of r.pages) for (const w of p.warnings || []) warned.set(pattern(ORIGIN + p.url) + w, `${p.url}: ${w}`);
  if (warned.size) {
    console.log(`\nWarnings (not counted as failures):`);
    for (const w of warned.values()) console.log(`- ${w}`);
  }

  // Pages that depend on uploaded-file storage.
  const storage = new Map();
  for (const r of results)
    for (const p of r.pages) {
      const hits = p.file && p.storage ? [p.url] : p.storage || [];
      if (hits.length) storage.set(pattern(ORIGIN + p.url), { url: p.url, files: hits });
    }
  if (storage.size) {
    console.log(`\nPages showing uploaded files (depend on storage):`);
    for (const s of storage.values()) console.log(`- ${s.url}  (${s.files.slice(0, 2).join(", ")})`);
  }

  const signInFailed = results.some((r) => r.signInError);
  const failed = signInFailed || byShape.size > 0;
  console.log(`\n${failed ? "FAILED" : "PASSED"}: ${results.reduce((n, r) => n + r.pages.length, 0)} pages checked.`);
  process.exit(signInFailed ? 2 : failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
