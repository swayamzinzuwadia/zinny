import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const COMPONENTS = join(ROOT, "src/modules/marketing/components");

/** Every internal href written in the landing page's own files. */
function landingHrefs(): string[] {
  const files = [join(ROOT, "src/modules/marketing/LandingPage.tsx"), ...readdirSync(COMPONENTS).map((f) => join(COMPONENTS, f))];
  const hrefs = new Set<string>();
  for (const f of files) {
    for (const m of readFileSync(f, "utf8").matchAll(/href=\{?["'`](\/[^"'`]*)["'`]/g)) hrefs.add(m[1]);
  }
  return [...hrefs];
}

/** True when a plain path (no dynamic segments) has a page under src/app, route groups included. */
function hasPage(path: string): boolean {
  const segments = path.split(/[?#]/)[0].split("/").filter(Boolean);
  const walk = (dir: string, rest: string[]): boolean => {
    if (rest.length === 0) {
      if (existsSync(join(dir, "page.tsx"))) return true;
    } else if (existsSync(join(dir, rest[0])) && walk(join(dir, rest[0]), rest.slice(1))) return true;
    // Route groups like (public) don't add a segment.
    return readdirSync(dir, { withFileTypes: true }).some((d) => d.isDirectory() && /^\(.+\)$/.test(d.name) && walk(join(dir, d.name), rest));
  };
  return walk(join(ROOT, "src/app"), segments);
}

describe("landing page", () => {
  it("links only to pages that exist", () => {
    const hrefs = landingHrefs();
    expect(hrefs).toEqual(expect.arrayContaining(["/login", "/signup", "/book-a-demo", "/marketplace", "/privacy"]));
    expect(hrefs.filter((h) => !hasPage(h))).toEqual([]);
  });

  it("points in-page anchors at ids that are on the page", () => {
    const source = readdirSync(COMPONENTS)
      .map((f) => readFileSync(join(COMPONENTS, f), "utf8"))
      .join("\n");
    const anchors = landingHrefs()
      .filter((h) => h.startsWith("/#"))
      .map((h) => h.slice(2));
    for (const id of anchors) expect(source).toContain(`id="${id}"`);
    const privacy = readFileSync(join(ROOT, "src/app/privacy/page.tsx"), "utf8");
    for (const h of landingHrefs().filter((h) => h.startsWith("/privacy#"))) expect(privacy).toContain(`id="${h.split("#")[1]}"`);
  });

  it("lays the film out in the flow when motion is reduced", () => {
    const css = readFileSync(join(ROOT, "src/modules/marketing/landing.module.css"), "utf8");
    const still = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    // The "used to run on WhatsApp" heading must not float over the green board.
    expect(still).toMatch(/\.messTitle\s*\{[^}]*position:\s*static/);
    // The sale scene keeps its green background, or its gold text vanishes on the gold panel.
    expect(still).toMatch(/\.saleScene\s*\{[^}]*background-color:\s*var\(--color-brand-deep\)/);
  });
});

describe("not found page", () => {
  it("has a tab title that says what happened", () => {
    // Read from source: importing the page pulls in next/font, which only runs inside Next.
    expect(readFileSync(join(ROOT, "src/app/not-found.tsx"), "utf8")).toMatch(/export const metadata[^;]*title:\s*"Page not found"/);
  });
});
