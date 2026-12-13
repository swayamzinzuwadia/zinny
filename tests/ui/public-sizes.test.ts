/**
 * Public pages keep Playfair Display and their own sizes (section 6.2 of
 * docs/v2/admin-redesign.md): the landing page, sign-in and sign-up, the public marketplace,
 * institute websites and the pages around them. The panels' size codemod skips every file
 * here, and a shared component a public page renders is a public file too: in part 3b the
 * codemod reached the public blog's text, the sign-in phone box, the cookie banner and the
 * privacy pages through such components, and changed their sizes.
 *
 * PUBLIC is the list the codemod's follow-up skips. A file a public page renders that uses the
 * panels' size tokens must be on it, keeping its own sizes, or be named in SHARED_WITH_PANELS
 * with the reason the panels' sizes are right there.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** Shared components the public pages render, found by the part 3b build check. */
const SHARED_PUBLIC: RegExp[] = [
  /^src\/modules\/website-builder\/components\/prose\.ts$/, // a public blog post's text (the admin editor shows the same)
  /^src\/modules\/identity\/components\/(phone-field|no-access)\.tsx$/, // sign-in's phone box; the "no access here" page /login shows
  /^src\/modules\/privacy\/components\/(cookie-banner|my-privacy|forms)\.tsx$/, // the cookie banner; /privacy/my, the guardian page, sign-up's age
  /^src\/modules\/onboarding\/components\/file-drop\.tsx$/, // the institute sign-up's documents
];

const PUBLIC: RegExp[] = [
  /^src\/app\/(page|error|layout)\.tsx$/, // the root layout's body is the public pages' 15 px base
  /^src\/modules\/marketing\//,
  /^src\/app\/(login|signup|reset|invite|enter|join|verify|book-a-demo|frozen|suspended|privacy|marketplace|site|sample-website)\//,
  /^src\/app\/\[uni\]\/join-poster\//,
  /^src\/modules\/identity\/components\/(auth-shell|auth-forms|demo-note)\.tsx$/,
  /^src\/modules\/onboarding\/components\/(shell|institute-signup|signup-choice|prefer-call)\.tsx$/,
  /^src\/modules\/website-builder\/components\/site\//,
  /^src\/modules\/connect\/components\/sample-site\//,
  /^src\/modules\/privacy\/components\/public-shell\.tsx$/,
  // The public marketplace's own parts.
  /^src\/modules\/marketplace\/components\/(add-to-cart|browse|buy-now|cart-link|clash-note|code-field|jacket|library|listing-book|live|market-nav|price)\.tsx$/,
  ...SHARED_PUBLIC,
];

/** Reached from public pages, yet on the panels' size tokens, and why that is right. */
const SHARED_WITH_PANELS: Record<string, string> = {
  "src/app/[uni]/learn/account-menu.tsx": "the signed-in person's account menu in the marketplace header: the same menu on every page",
  "src/modules/zinny-team-panel/components/impersonation-banner.tsx": "the Zinny team's signed-in-as bar: the same bar on every page",
  "src/modules/zinny-team-panel/components/return-to-panel.tsx": "the button on that bar",
  "src/modules/identity/components/profile-forms.tsx": "the profile page's forms; sign-up's phone step shows PhoneChange at the 13, 14 and 16 px it always had",
  "src/modules/identity/components/share-join-code.tsx": "the join poster renders only its PrintButton, which sets no text size",
};

/** The panels' size tokens: a public page never uses them. */
const TOKEN = /(?<![\w-])text-(caption|meta|body|lead|heading|title|display|stat)(?![\w-])/g;

function walk(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = path.posix.join(dir, e.name);
    return e.isDirectory() ? walk(rel) : /\.(ts|tsx)$/.test(e.name) ? [rel] : [];
  });
}

// Pages and modules. The kit (src/components) is made for both panels and public pages.
const files = [...walk("src/app"), ...walk("src/modules")];
const source = (f: string) => readFileSync(path.join(ROOT, f), "utf8");
const isPublic = (f: string) => PUBLIC.some((r) => r.test(f));
const usesTokens = (f: string) => new RegExp(TOKEN.source).test(source(f));

describe("public pages keep their own sizes", () => {
  it("no public file uses the panels' size tokens", () => {
    const found = files.filter(isPublic).flatMap((f) => [...source(f).matchAll(TOKEN)].map((m) => `${f}: ${m[0]}`));
    expect(found, "public pages keep their own px sizes (section 6.2): the size codemod skips these files").toEqual([]);
  });

  it("every shared file the lists name still exists", () => {
    for (const r of SHARED_PUBLIC) expect(files.some((f) => r.test(f)), String(r)).toBe(true);
    for (const f of Object.keys(SHARED_WITH_PANELS)) expect(files, f).toContain(f);
  });

  it("a file a public page renders is public, or named as shared with the panels", () => {
    const all = new Set(files);
    const resolve = (from: string, spec: string) => {
      const base = spec.startsWith("@/") ? `src/${spec.slice(2)}` : spec.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(from), spec)) : null;
      return base ? ([base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((c) => all.has(c)) ?? null) : null;
    };
    // The public routes' files, and the root layout and not-found page, which every visitor sees.
    const entries = files.filter((f) => (isPublic(f) && f.startsWith("src/app/")) || f === "src/app/layout.tsx" || f === "src/app/not-found.tsx");
    const from = new Map<string, string | null>(entries.map((f) => [f, null]));
    const queue = [...entries];
    while (queue.length) {
      const f = queue.shift()!;
      for (const m of source(f).matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
        const next = resolve(f, m[1]);
        if (next && !from.has(next)) {
          from.set(next, f);
          queue.push(next);
        }
      }
    }
    const chain = (f: string) => {
      const out: string[] = [];
      for (let c = from.get(f); c; c = from.get(c)) out.push(c);
      return out.join(" <- ");
    };
    const unlisted = [...from.keys()].filter((f) => !isPublic(f) && !(f in SHARED_WITH_PANELS) && usesTokens(f)).map((f) => `${f}, rendered by ${chain(f)}`);
    expect(unlisted, "add it to PUBLIC with its own px sizes, or to SHARED_WITH_PANELS with the reason the panels' sizes are right on a public page").toEqual([]);
  });
});
