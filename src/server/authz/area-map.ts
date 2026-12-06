/**
 * The shape both panels' menus share (admin redesign, section 2 and 6.6): a rail of areas,
 * each with its pages in groups, and the one rule that says which area and page a path
 * belongs to. A plain module, with no server imports: the layouts build the areas on the
 * server (from the actor's actions) and the shell works out where you are in the browser.
 *
 * Adding a page to an area is one line in that area's `pages` (src/server/authz/menu.ts for
 * the institute, src/modules/zinny-team-panel/lib/access.ts for the Zinny team).
 */

/** An icon name the shell knows (src/components/app-shell/icons.tsx); an unknown one draws a dot. */
export type ShellIcon = string;

/** One page in an area, as the shell gets it: already filtered for this person. */
export type ShellPage = {
  key: string;
  label: string;
  /** The page's address below the panel's root ("" is the root itself): "/users/students". */
  href: string;
  /** The page column's group heading ("Students", "Staff"); pages without one come first. */
  group?: string;
  icon?: ShellIcon;
  /** Old names and other words that find it in search ("Arrivals", "Users"). */
  keywords?: string[];
  /** Extra paths it owns, below the panel's root: prefixes, or patterns with [param] segments. */
  match?: readonly string[];
  /** Owns paths for crumbs and highlighting, but has no entry in the menus (a page reached from another one). */
  hidden?: boolean;
  /** A count waiting for you, shown as a pill at the item's right. */
  count?: number;
};

export type ShellAreaBadge = { kind: "count"; count: number; label: string } | { kind: "live" | "danger" | "warn"; label: string };

/** One area of a panel, as the shell gets it. `href` is the area's home: its first page. */
export type ShellArea = {
  key: string;
  label: string;
  icon: ShellIcon;
  /** Sits at the rail's foot, under a hairline (Settings; System and Team). */
  foot?: boolean;
  href: string;
  /** "Own department", "View only"…; left out with full access. */
  reach?: string;
  badge?: ShellAreaBadge;
  pages: ShellPage[];
};

/** The pages that show in the menus (not `hidden` ones), in order. */
export const menuPages = (area: Pick<ShellArea, "pages">) => area.pages.filter((p) => !p.hidden);

const isPattern = (m: string) => m.includes("[");

/** Whether `rel` (a path below the panel root) is `prefix` or below it. "" only matches itself. */
function under(rel: string, prefix: string): boolean {
  if (prefix === "") return rel === "";
  return rel === prefix || rel.startsWith(prefix + "/");
}

/** Whether a pattern such as "/users/[group]" matches `rel` (and how many segments it fixes). */
function patternMatch(rel: string, pattern: string): number | null {
  const want = pattern.split("/").filter(Boolean);
  const got = rel.split("/").filter(Boolean);
  if (got.length < want.length) return null;
  for (let i = 0; i < want.length; i++) {
    const w = want[i];
    if (w.startsWith("[...") || w.startsWith("[[...")) return i;
    if (w.startsWith("[")) continue;
    if (w !== got[i]) return null;
  }
  return got.length === want.length ? want.length : null;
}

/** What locate() needs of an area: its pages' addresses. */
export type Locatable = { key: string; pages: readonly { key: string; href: string; match?: readonly string[] }[] };

export type Located<A extends Locatable> = { area: A; page: A["pages"][number]; exact: boolean };

/**
 * The area and page `rel` belongs to: the page whose address (or one of its `match` prefixes)
 * is the longest prefix of it. A plain prefix beats a pattern; a tie goes to the first page.
 * `exact` says the path is the page's own address, not something below it (a record).
 */
export function locate<A extends Locatable>(areas: readonly A[], rel: string): Located<A> | null {
  const path = rel === "/" ? "" : rel.replace(/\/+$/, "");
  let best: { area: A; page: A["pages"][number]; score: number; exact: boolean } | null = null;
  for (const area of areas) {
    for (const page of area.pages) {
      const candidates: { score: number; exact: boolean }[] = [];
      if (under(path, page.href)) candidates.push({ score: 1000 + page.href.length, exact: path === page.href });
      for (const m of page.match ?? []) {
        if (isPattern(m)) {
          const n = patternMatch(path, m);
          if (n !== null) candidates.push({ score: n, exact: false });
        } else if (under(path, m)) candidates.push({ score: 1000 + m.length - 0.5, exact: false });
      }
      for (const c of candidates) if (!best || c.score > best.score) best = { area, page, score: c.score, exact: c.exact };
    }
  }
  return best ? { area: best.area, page: best.page, exact: best.exact } : null;
}

/** A path inside a panel, relative to its root (`base`, "/demo/admin" or "/platform"), or null outside it. */
export function relativeTo(path: string, base: string): string | null {
  if (path === base) return "";
  return path.startsWith(base + "/") ? path.slice(base.length) : null;
}

/**
 * Faculty land on Live classes › Today (admin redesign 4.1 and 7.1). Worked out from the areas,
 * so from actions, not role names: someone whose widest reach anywhere is their own batches
 * (Home reads "Own batches") and who sees Live classes. A HOD who also teaches, or anyone with
 * a department or more, keeps Home.
 */
export function landsOnLive(areas: readonly Pick<ShellArea, "key" | "reach">[]): boolean {
  const home = areas.find((a) => a.key === "home");
  return !!home && home.reach === "Own batches" && areas.some((a) => a.key === "live");
}
