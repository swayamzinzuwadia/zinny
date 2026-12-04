/**
 * A quick, read-only check of the demo's main flows against a live site (the full crawl is
 * scripts/demo-crawl.cjs). Runs from GitHub Actions (.github/workflows/live-check.yml):
 *
 *   BASE_URL=https://zinny-puce.vercel.app node scripts/live-flows.cjs
 *
 * Prints PASS/FAIL per check and exits 1 if any failed. Never submits a form that changes data.
 */
const { chromium } = require("playwright");

const BASE = (process.env.BASE_URL || "http://localhost:3100").replace(/\/+$/, "");
const TEAM_PASSWORD = process.env.TEAM_PASSWORD || "zinny123";
const results = [];
const ERROR_TEXT = /Something went wrong|Application error|Internal Server Error|This page could not be found/i;

async function check(name, fn) {
  try {
    const note = await fn();
    results.push({ name, ok: true, note: note || "" });
  } catch (e) {
    results.push({ name, ok: false, note: String(e && e.message ? e.message : e).split("\n")[0].slice(0, 200) });
  }
}

async function open(page, path, { expectText } = {}) {
  const res = await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  const status = res ? res.status() : 0;
  if (status >= 400) throw new Error(`${path} answered ${status}`);
  const text = await page.innerText("body");
  if (ERROR_TEXT.test(text)) throw new Error(`${path} shows an error page`);
  if (expectText && !expectText.test(text)) throw new Error(`${path} lacks ${expectText}`);
  return `${status} ${new URL(page.url()).pathname}`;
}

/** Fetches every same-origin image on the page directly (lazy images may not have loaded yet). */
async function brokenImages(page) {
  const srcs = await page.$$eval("img", (imgs) => [...new Set(imgs.map((i) => i.currentSrc || i.src).filter((s) => s.startsWith(location.origin)))]);
  const bad = [];
  for (const src of srcs.slice(0, 40)) {
    const res = await page.request.get(src);
    if (res.status() >= 400 || !/^image\//.test(res.headers()["content-type"] || "")) bad.push(`${new URL(src).pathname} ${res.status()}`);
  }
  return bad;
}

/** Fetches a file link the way a signed-in browser would, following redirects. */
async function fetchFile(page, path) {
  const res = await page.request.get(`${BASE}${path}`, { maxRedirects: 5 });
  const type = res.headers()["content-type"] || "";
  const len = (await res.body()).length;
  if (res.status() >= 400) throw new Error(`${path} answered ${res.status()}`);
  if (/text\/html/.test(type)) throw new Error(`${path} sent a page, not a file`);
  return `${res.status()} ${type} ${len} bytes`;
}

async function signIn(browser, { label, email, team }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 60000 });
  const essential = page.getByRole("button", { name: /essential only/i });
  if (await essential.waitFor({ state: "visible", timeout: 4000 }).then(() => true, () => false)) await essential.click().catch(() => {});
  if (!team) {
    const button = page.locator("form button", { hasText: label }).first();
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 }), button.click()]);
  } else {
    await page.fill('input[name="email"]', email);
    await page.fill('input[name="password"]', TEAM_PASSWORD);
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 }), page.locator('input[name="password"]').press("Enter")]);
  }
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  return { context, page };
}

(async () => {
  const browser = await chromium.launch();
  const anon = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();

  await check("landing page", () => open(anon, "/", { expectText: /Zinny/ }));
  await check("marketplace home, institute logos load", async () => {
    const r = await open(anon, "/marketplace");
    const broken = await brokenImages(anon);
    if (broken.length) throw new Error(`broken images: ${broken.slice(0, 3).join(", ")}`);
    return r;
  });
  await check("sample institute website is connected and lists courses", async () => {
    const r = await open(anon, "/sample-website");
    const text = await anon.innerText("body");
    if (/isn.t connected/i.test(text)) throw new Error("says the sample website isn't connected (SAMPLE_WEBSITE_API_KEY)");
    return r;
  });
  await check("sign-up pages", async () => `${await open(anon, "/signup")}; ${await open(anon, "/signup/institute")}`);
  await check("book a demo", () => open(anon, "/book-a-demo"));
  await check("keyed API refuses a call without a key", async () => {
    const res = await anon.request.get(`${BASE}/api/v1/ping`);
    if (res.status() !== 401) throw new Error(`expected 401, got ${res.status()}`);
    return "401";
  });
  await check("demo institute public site, images load", async () => {
    const r = await open(anon, "/site/demo");
    const broken = await brokenImages(anon);
    if (broken.length) throw new Error(`broken images: ${broken.slice(0, 3).join(", ")}`);
    return r;
  });

  const flows = [
    { label: "Institute Admin", lands: /^\/demo\/admin/, pages: ["/demo/admin", "/demo/admin/arrivals", "/demo/admin/settings", "/demo/admin/settings/seats", "/demo/admin/settings/website", "/demo/admin/users/students", "/demo/admin/users/roles", "/demo/admin/users/import", "/demo/admin/finance/sales"], images: ["/demo/admin/website/sections/gallery", "/demo/admin/products/certificates/templates/955b8b0a-d53a-4ddd-b394-01d7d4a4d8a2"] },
    { label: "Student (PRD example week)", lands: /^\/demo\/learn/, pages: ["/demo/learn", "/demo/learn/timetable"], files: ["/demo/learn/lessons/d9b3ca39-8f87-439f-9614-27d1f50da2dd/file"] },
    { label: "Marketplace learner", lands: /^\/marketplace/, pages: ["/marketplace/library"] },
    { label: "Parent of Riya", lands: /^\/demo\/learn/, pages: [] },
    { label: "Super Admin", email: "zara@zinny.demo", team: true, lands: /^\/platform/, pages: ["/platform"] },
  ];
  for (const f of flows) {
    let session;
    await check(`sign in: ${f.label}`, async () => {
      session = await signIn(browser, f);
      const path = new URL(session.page.url()).pathname;
      if (!f.lands.test(path)) throw new Error(`landed on ${path}`);
      const text = await session.page.innerText("body");
      if (ERROR_TEXT.test(text)) throw new Error(`${path} shows an error page`);
      return path;
    });
    if (!session) continue;
    for (const p of f.pages) await check(`${f.label}: ${p}`, () => open(session.page, p));
    for (const p of f.files || []) await check(`${f.label}: file ${p}`, () => fetchFile(session.page, p));
    if (f.images) {
      for (const p of f.images) {
        await check(`${f.label}: images on ${p}`, async () => {
          const r = await open(session.page, p);
          const broken = await brokenImages(session.page);
          if (broken.length) throw new Error(`broken: ${broken.slice(0, 3).join(", ")}`);
          return r;
        });
      }
    }
    await session.context.close();
  }
  await browser.close();

  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.note ? `  (${r.note})` : ""}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("ERROR", e);
  process.exit(1);
});
