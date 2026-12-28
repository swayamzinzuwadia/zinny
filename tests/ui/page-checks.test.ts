/**
 * Checks on the pages' own source that the lint rules can't make (section 6.13 of
 * docs/v2/admin-redesign.md). Each comes from a mistake the part 3b build check found: a shell
 * that held everything inside to a fixed line height, morphs that clipped at an old radius, a
 * green button on the green board, an outlined red button in a list row, sizes that collapsed
 * or stayed half converted across breakpoints, and a list's "this year" read in India time.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const read = (f: string) => readFileSync(path.join(ROOT, f), "utf8");

function walk(dir: string, ext: RegExp): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = path.posix.join(dir, e.name);
    return e.isDirectory() ? walk(rel, ext) : ext.test(e.name) ? [rel] : [];
  });
}

const pages = [...walk("src/app", /\.tsx?$/), ...walk("src/modules", /\.tsx?$/)];

/** Every string in a file's source: class lists live in them. */
const strings = (src: string) => [...src.matchAll(/(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[2]);

/** A file's JSX tree, for checks that need to know what sits inside what. */
const tsx = (f: string) => ts.createSourceFile(f, read(f), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const tagOf = (n: ts.Node) => (ts.isJsxElement(n) ? n.openingElement.tagName.getText() : ts.isJsxSelfClosingElement(n) ? n.tagName.getText() : null);
/** The variant a button is given: undefined when none (the default, primary), "?" when it is worked out. */
function variantOf(n: ts.Node): string | undefined {
  const attrs = ts.isJsxElement(n) ? n.openingElement.attributes : (n as ts.JsxSelfClosingElement).attributes;
  for (const a of attrs.properties) {
    if (!ts.isJsxAttribute(a) || a.name.getText() !== "variant") continue;
    if (a.initializer && ts.isStringLiteral(a.initializer)) return a.initializer.text;
    return "?";
  }
  return undefined;
}
const BUTTONS = ["SubmitButton", "ButtonLink", "ActionButton"];
const where = (f: string, sf: ts.SourceFile, n: ts.Node) => `${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;

describe("the panel shells", () => {
  // Both panels draw their frame in the app shell (admin redesign, part 5).
  const SHELLS = ["src/components/app-shell/shell.tsx", "src/app/[uni]/learn/layout.tsx", "src/app/[uni]/profile/layout.tsx"];

  it("set the body size with a line height that scales, so text not on a token yet isn't held to 20 px", () => {
    for (const f of SHELLS) {
      // The shell's own wrapper: the one that fills the screen.
      const wrappers = strings(read(f)).filter((s) => /(^|\s)min-h-dvh(\s|$)/.test(s));
      expect(wrappers.length, f).toBeGreaterThan(0);
      for (const w of wrappers) {
        expect(w, f).toMatch(/(^|\s)text-body(\s|$)/);
        // text-body alone sets line-height: 1.25rem, which everything inside inherits as 20 px.
        expect(w, `${f}: pair text-body with a unitless leading`).toMatch(/(^|\s)leading-(none|tight|snug|normal|relaxed|loose)(\s|$)/);
      }
    }
  });
});

describe("morphs", () => {
  const css = read("src/app/globals.css");
  const radii = new Map([...css.matchAll(/--radius-(chip|control|card|board):\s*([\d.]+)rem;/g)].map((m) => [m[1], Number(m[2]) * 16]));

  it("clip to one of the four radii, so a card shrinks back onto its own corners", () => {
    expect(radii.size).toBe(4);
    const wrong: string[] = [];
    for (const f of [...walk("src/app", /\.css$/), ...walk("src/modules", /\.css$/), ...walk("src/components", /\.css$/)]) {
      for (const block of read(f).matchAll(/::view-transition-group\(([^)]*)\)\s*\{([^}]*)\}/g)) {
        for (const r of block[2].matchAll(/border-radius:\s*([^;]+);/g)) {
          const value = r[1].trim();
          const token = /^var\(--radius-(chip|control|card|board)\)$/.exec(value);
          const px = /^([\d.]+)px$/.exec(value);
          if (!token && !(px && [...radii.values()].includes(Number(px[1])))) wrong.push(`${f} ${block[1]}: ${value}`);
        }
      }
    }
    expect(wrong, "use var(--radius-card) (or the radius of the cards it grows from)").toEqual([]);
  });
});

describe("buttons", () => {
  it("on a green board are on-dark or a light pill: primary green sinks into it, and gold is only for live classes", () => {
    const wrong: string[] = [];
    for (const f of pages.filter((p) => p.endsWith(".tsx") && read(p).includes("@/modules/connect/components/board"))) {
      const sf = tsx(f);
      const visit = (n: ts.Node, onBoard: boolean) => {
        const tag = tagOf(n);
        const inside = onBoard || tag === "Board";
        if (inside && tag && BUTTONS.includes(tag) && !["onDark", "secondary"].includes(variantOf(n) ?? "primary")) wrong.push(`${where(f, sf, n)} ${tag} ${variantOf(n) ?? "(primary)"}`);
        if (inside && ts.isCallExpression(n) && n.expression.getText() === "buttonClass") {
          const v = n.arguments[0] && ts.isStringLiteral(n.arguments[0]) ? n.arguments[0].text : "primary";
          if (!["onDark", "secondary"].includes(v)) wrong.push(`${where(f, sf, n)} buttonClass("${v}")`);
        }
        ts.forEachChild(n, (c) => visit(c, inside));
      };
      visit(sf, false);
    }
    expect(wrong).toEqual([]);
  });

  it("in a list or table row are quiet when red: danger (outlined) is for a page's own button", () => {
    const wrong: string[] = [];
    for (const f of pages.filter((p) => p.endsWith(".tsx"))) {
      const sf = tsx(f);
      const visit = (n: ts.Node, inRow: boolean) => {
        const tag = tagOf(n);
        const row = inRow || tag === "li" || tag === "tr" || tag === "Td";
        if (row && tag && BUTTONS.includes(tag) && variantOf(n) === "danger") wrong.push(`${where(f, sf, n)} ${tag} in a row`);
        ts.forEachChild(n, (c) => visit(c, row));
      };
      visit(sf, false);
    }
    expect(wrong, 'use variant="quietDanger"').toEqual([]);
  });
});

describe("text sizes across breakpoints", () => {
  const SIZE = "caption|meta|body|lead|heading|title|display";

  it("never repeat the same token at a breakpoint, or mix a token with a pixel size", () => {
    const wrong: string[] = [];
    for (const f of pages) {
      for (const s of strings(read(f))) {
        const base = new RegExp(`(?:^|\\s)text-(${SIZE})(?=\\s|$)`).exec(s)?.[1];
        const px = /(?:^|\s)text-\[\d+(?:\.\d+)?px\](?=\s|$)/.test(s);
        for (const m of s.matchAll(new RegExp(`(?:^|\\s)(sm|md|lg|xl|2xl):text-(?:(${SIZE})|\\[\\d+(?:\\.\\d+)?px\\])(?=\\s|$)`, "g"))) {
          const at = m[2];
          if (at && at === base) wrong.push(`${f}: text-${base} ${m[1]}:text-${at} says the same size twice`);
          if ((at && px) || (!at && base)) wrong.push(`${f}: "${s.trim()}" mixes a token and a pixel size`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe("dates in an institute's lists", () => {
  it("leave out the year by the institute's own calendar: year \"auto\" always comes with its time zone", () => {
    // An institute's pages and the modules'. The Zinny team's panel works in India time,
    // formatDate()'s default; an institute's may differ.
    const wrong = pages
      .filter((f) => f.startsWith("src/app/[uni]/") || f.startsWith("src/modules/"))
      .flatMap((f) => [...read(f).matchAll(/formatDate\([^)]*year:\s*"auto"[^)]*\)/g)].filter((m) => !/timeZone/.test(m[0])).map((m) => `${f}: ${m[0]}`));
    expect(wrong).toEqual([]);
  });
});

describe("the learner home on a phone", () => {
  // A grid child is as wide as its widest unbreakable row unless it may shrink. Without
  // min-w-0 the cards ran 13 px past their column at 390 px wide (found on 26 Dec 2026).
  it("lets both columns shrink, so every card stays inside the screen's margins", () => {
    const sf = tsx("src/app/[uni]/learn/page.tsx");
    const columns: string[] = [];
    const visit = (n: ts.Node) => {
      if (ts.isJsxElement(n)) {
        const cls = n.openingElement.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText() === "className");
        const value = cls && ts.isJsxAttribute(cls) && cls.initializer && ts.isStringLiteral(cls.initializer) ? cls.initializer.text : "";
        if (/lg:grid-cols-\[3fr_2fr\]/.test(value)) {
          for (const c of n.children) {
            const attrs = ts.isJsxElement(c) ? c.openingElement.attributes : ts.isJsxSelfClosingElement(c) ? c.attributes : null;
            if (!attrs) continue;
            const a = attrs.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === "className");
            columns.push(a && ts.isJsxAttribute(a) && a.initializer && ts.isStringLiteral(a.initializer) ? a.initializer.text : "");
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    expect(columns).toHaveLength(2);
    for (const c of columns) expect(c).toMatch(/(^|\s)min-w-0(\s|$)/);
  });
});
