/**
 * A ratchet on links built by hand from an institute's slug. On an institute's own address
 * the app lives at /learn, /admin, /profile and the website at /, so a link written as
 * `/${uni}/…`, `/${slug}/…` or `/site/${…}` only works there through a redirect (and not at
 * all in an email or a PDF). The proxy's 308 keeps old links working; this stops new ones.
 *
 * The counts may only fall. When you convert some, lower the baseline here to the new count.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const BASELINE: Record<string, number> = {
  "/${uni}/": 367,
  "/${slug}/": 7,
  "/site/${": 50,
};

const root = fileURLToPath(new URL("../../src", import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

function count(text: string, literal: string): number {
  let n = 0;
  for (let at = text.indexOf(literal); at !== -1; at = text.indexOf(literal, at + literal.length)) n++;
  return n;
}

describe("links built from a slug", () => {
  const files = sources(root).map((f) => readFileSync(f, "utf8"));
  for (const [literal, baseline] of Object.entries(BASELINE)) {
    it(`has no more ${literal} than before (${baseline})`, () => {
      const now = files.reduce((n, text) => n + count(text, literal), 0);
      expect(
        now,
        `${now} uses of ${literal} in src, more than the ${baseline} allowed. Build the link with hrefs(slug) (src/server/site/context.ts) on a page, ` +
          `links(university) (src/server/site/links.ts) in an email, PDF or job, or a slot's href(path), instead of from the slug.`,
      ).toBeLessThanOrEqual(baseline);
    });
  }
});
