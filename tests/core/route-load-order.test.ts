/**
 * A route handler is its own way into the code: nothing has loaded before it. The attendance
 * CSV under Live classes answered 500 to everyone (found on 26 Dec 2026) because of the order
 * things loaded in:
 *
 *   the handler imports live-classes/reports.ts, which starts loading and imports the core;
 *   the core loads the registry, and the registry loads live-classes/index.ts;
 *   index.ts puts `reports` in its module object, but reports.ts has not finished loading:
 *   "Cannot access 'reports' before initialization".
 *
 * A function declaration is ready before its file runs, so only a `const`, `let` or `class`
 * read this way fails. The fix is to import "@/server/core" first, so the registry and every
 * module are whole before the handler reaches into one.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const read = (f: string) => readFileSync(path.join(ROOT, f), "utf8");

function routes(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = path.posix.join(dir, e.name);
    return e.isDirectory() ? routes(rel) : e.name === "route.ts" ? [rel] : [];
  });
}

/** A file's value imports, in order: [names, specifier]. Type-only imports load nothing. */
function imports(src: string): { names: string[]; from: string }[] {
  return [...src.matchAll(/^import\s+(?!type\b)(?:([^"\n]*?)\s+from\s+)?"([^"]+)";/gm)].map((m) => ({
    names: (m[1] ?? "")
      .replace(/[{}]/g, "")
      .split(",")
      .map((n) => n.trim().split(/\s+as\s+/)[0])
      .filter((n) => n && !n.startsWith("type ")),
    from: m[2],
  }));
}

const source = (base: string) => [".ts", ".tsx"].map((x) => base + x).find((f) => existsSync(path.join(ROOT, f)));

/** What a handler would meet half built: "module/file: name", for each name the index reads too early. */
function halfBuilt(routeFile: string): string[] {
  const list = imports(read(routeFile));
  const out: string[] = [];
  list.forEach((imp, i) => {
    const m = /^@\/modules\/([^/]+)\/(.+)$/.exec(imp.from);
    if (!m) return;
    // Anything from the core, or from another module's file, imported earlier has already loaded the registry.
    if (list.slice(0, i).some((e) => e.from === "@/server/core")) return;
    const [, mod, file] = m;
    const index = source(`src/modules/${mod}/index`);
    const entry = source(`src/modules/${mod}/${file}`);
    if (!index || !entry) return;
    const entrySrc = read(entry);
    for (const fromIndex of imports(read(index)).filter((e) => e.from === `./${file}`)) {
      for (const name of fromIndex.names) {
        if (new RegExp(`^export\\s+(const|let|class)\\s+${name}\\b`, "m").test(entrySrc)) out.push(`${mod}/${file}: ${name}`);
      }
    }
  });
  return out;
}

const usingModules = routes("src/app").filter((f) => /from "@\/modules\//.test(read(f)));

describe("a route handler that uses module code", () => {
  it("is found by this test", () => {
    expect(usingModules.length).toBeGreaterThan(20);
    expect(usingModules).toContain("src/app/[uni]/admin/live/attendance/attendance.csv/route.ts");
  });

  it("never reaches into a module through a file whose values the module's index reads while loading", () => {
    const found = usingModules.flatMap((f) => halfBuilt(f).map((what) => `${f} meets ${what} half built: import "@/server/core" first`));
    expect(found).toEqual([]);
  });

  it("would be caught: the attendance CSV without its first import", () => {
    const file = "src/app/[uni]/admin/live/attendance/attendance.csv/route.ts";
    expect(read(file)).toMatch(/^import "@\/server\/core";$/m);
    expect(imports(read(file).replace(/^import "@\/server\/core";\n/m, "")).some((e) => e.from === "@/modules/live-classes/reports")).toBe(true);
  });
});
