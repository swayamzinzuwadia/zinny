/**
 * The route map (admin redesign 6.13, part 5): every page under /admin and /platform maps to
 * exactly one area and page, so the shell always knows what to light up and which crumbs to
 * show. The test lists the page.tsx files when it runs, so a new page can't be forgotten.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { locate, type Locatable } from "@/server/authz/area-map";
import { AREAS } from "@/server/authz/menu";
import { PLATFORM_AREAS } from "@/modules/zinny-team-panel/lib/access";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** Every page.tsx below `dir`, as a route pattern relative to it: "/users/students/[id]". */
function pages(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) {
        // Parallel-route slots (@banners) and route groups aren't pages of their own.
        if (name.startsWith("@")) continue;
        walk(full);
      } else if (name === "page.tsx") {
        const rel = relative(dir, d).split(sep).filter((s) => s && !/^\(.*\)$/.test(s));
        out.push(rel.length ? `/${rel.join("/")}` : "");
      }
    }
  };
  walk(dir);
  return out.sort();
}

const UUID = "00000000-0000-4000-8000-000000000000";
/** A real path for a pattern: each [param] becomes an id. Catch-alls are the panels' not-found pages. */
const sample = (pattern: string) => pattern.replace(/\[[^\]]+\]/g, UUID);
const isCatchAll = (pattern: string) => /\[\[?\.\.\./.test(pattern);

/** Every page whose address or match covers `rel`, with how specific the match is. */
function owners(areas: readonly Locatable[], rel: string): string[] {
  const hit = locate(areas, rel);
  if (!hit) return [];
  // Ties: another page that would match exactly as well.
  const same = areas.flatMap((a) =>
    a.pages
      .filter((p) => p !== hit.page && (p.href === hit.page.href || (p.match ?? []).some((m) => hit.page.match?.includes(m) && locate([{ key: a.key, pages: [p] }], rel))))
      .map((p) => `${a.key}/${p.key}`),
  );
  return [`${hit.area.key}/${hit.page.key}`, ...same];
}

describe.each([
  { panel: "institute admin panel", dir: "src/app/[uni]/admin", areas: AREAS as readonly Locatable[], count: 110 },
  { panel: "Zinny team panel", dir: "src/app/platform", areas: PLATFORM_AREAS as readonly Locatable[], count: 39 },
])("the $panel", ({ dir, areas, count }) => {
  const found = pages(join(ROOT, dir));

  it("has the pages the route map was written for (update this count with the map)", () => {
    // 81 admin pages before part 5, plus Live classes › Today; part 7's Marketplace area (6 admin
    // pages, 2 team pages); part 6's Live classes › Timetable and Batches; part 8's batch workspace,
    // class page, Attendance, Class recordings, Changes and holidays and Settings (6 admin pages).
    // 39 team pages. Part 12 a-c: People › Admissions, Staff, a staff member, Parents; Home ›
    // Announcements; Finance › Overview and Refunds; Insights › Reports (moved) and Activity log;
    // Settings › Institute details, Sign-in and joining, Student records, Invoices and GST (13 admin
    // pages; the old addresses stay as redirects). Part 12d: Courses › Polls.
    expect(found.length).toBe(count);
  });

  it.each(found.filter((p) => !isCatchAll(p)))("maps %s to exactly one area and page", (pattern) => {
    expect(owners(areas, sample(pattern)), pattern).toHaveLength(1);
  });

  it("gives every page a unique address, and every menu page an existing page.tsx", () => {
    const hrefs = areas.flatMap((a) => a.pages.map((p) => p.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
    const served = (href: string) => found.some((f) => !isCatchAll(f) && new RegExp(`^${f.replace(/\[[^\]]+\]/g, "[^/]+")}$`).test(href));
    for (const href of hrefs) expect(served(href), href).toBe(true);
  });
});

describe("the map itself", () => {
  it("keeps batch pages with Live classes › Batches, and the old marketplace pages with Listings", () => {
    const at = (rel: string) => {
      const hit = locate(AREAS, rel)!;
      return `${hit.area.key}/${hit.page.key}`;
    };
    // Admin redesign, part 6: a batch's pages move from Courses › All courses to Live classes › Batches.
    expect(at(`/products/batches/${UUID}`)).toBe("live/batches");
    expect(at(`/products/batches/${UUID}/attendance/2026-12-07`)).toBe("live/batches");
    expect(at("/products/courses")).toBe("courses/all");
    expect(at("/live")).toBe("live/today");
    expect(at("/live/timetable")).toBe("live/timetable");
    expect(at("/live/batches")).toBe("live/batches");
    // The old My timetable redirects to the Timetable, and lights it up meanwhile.
    expect(at("/products/timetable")).toBe("live/timetable");
    expect(at(`/products/marketplace/${UUID}`)).toBe("marketplace/listings");
    expect(at("/products/marketplace")).toBe("marketplace/listings");
    expect(at("/marketplace/combos")).toBe("marketplace/listings");
    expect(at(`/marketplace/listings/${UUID}`)).toBe("marketplace/listings");
    // A listing's old address redirects to its new one before anything is drawn.
    expect(at(`/marketplace/${UUID}`)).toBe("marketplace/overview");
    expect(at("/marketplace")).toBe("marketplace/overview");
    expect(at("/marketplace/codes")).toBe("marketplace/codes");
    expect(at("/marketplace/seller")).toBe("marketplace/seller");
    expect(at("/choose-plan")).toBe("settings/plan");
    // Part 12 a-c: the old addresses redirect, and light up their new homes meanwhile.
    expect(at("/users/teaching")).toBe("people/staff");
    expect(at("/users/administration")).toBe("people/staff");
    expect(at(`/users/staff/${UUID}`)).toBe("people/staff");
    expect(at("/arrivals")).toBe("people/admissions");
    expect(at("/users/requests")).toBe("people/admissions");
    expect(at("/website/sections/enquiries")).toBe("people/admissions");
    expect(at(`/website/sections/enquiries/${UUID}`)).toBe("people/admissions");
    expect(at("/website/sections/reviews")).toBe("website/sections");
    expect(at("/users/parents")).toBe("people/parents");
    expect(at("/announcements")).toBe("home/announcements");
    expect(at("/finance")).toBe("finance/overview");
    expect(at("/finance/sales")).toBe("finance/orders");
    expect(at("/finance/refunds")).toBe("finance/refunds");
    expect(at("/finance/sales/settings")).toBe("settings/invoices");
    expect(at("/settings/invoices")).toBe("settings/invoices");
    expect(at("/settings/institute")).toBe("settings/institute");
    expect(at("/settings/joining")).toBe("settings/joining");
    expect(at("/settings/students")).toBe("settings/students");
    expect(at("/settings/website")).toBe("website/connection");
    expect(at("/finance/reports")).toBe("insights/reports");
    expect(at("/insights/reports")).toBe("insights/reports");
    expect(at("/insights/activity")).toBe("insights/activity");
    expect(at("")).toBe("home/overview");
    expect(locate(AREAS, "/nowhere")).toBeNull();
  });
});

describe("one trail per page", () => {
  it("a page that names its records in PageHeader's crumbs draws no trail of its own above them", () => {
    const admin = join(ROOT, "src/app/[uni]/admin");
    for (const pattern of pages(admin)) {
      const file = join(admin, pattern, "page.tsx");
      const src = readFileSync(file, "utf8");
      if (!src.includes("crumbs={")) continue;
      // The old hand-made trail: links with " / " between them ("Course / Batch").
      expect(src, file).not.toMatch(/<\/Link>\{" "\}\s*\/\{" "\}/);
    }
  });
});
