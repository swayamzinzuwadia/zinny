"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { ShellArea } from "@/server/authz/area-map";
import { CommandPalette, openCommandPalette, type CommandGroup } from "../command-palette";
import { prefersReducedMotion } from "../motion";
import { ToastProvider } from "../toast";
import "./app-shell.css";
import { ShellBanners } from "./banners";
import { ShellContext, type ShellPanel, type ShellValue } from "./context";
import { ShellCrumbs } from "./crumbs";
import { PageColumn } from "./page-column";
import { PhoneMenu } from "./phone-menu";
import { Rail } from "./rail";
import { TopBar, type CreateLink, type HelpInfo, type UpdateItem } from "./topbar";
import type { AccountLink } from "./account-menu";

/*
 * The shell both panels share (admin redesign, section 2 and 6.6): the rail of areas, the page
 * column for the area you are in, the top bar, the bars above it, and the page. One component
 * for the institute admin panel and the Zinny team panel; each layout hands it the areas its
 * person's actions open (src/server/authz/menu.ts, zinny-team-panel lib/access.ts).
 *
 * Breakpoints are plain CSS (app-shell.css): 1280 and wider shows the rail and the page column
 * (unless hidden); 768 to 1279 the rail and the pages as top-bar tabs; below 768 a Menu button
 * and a full-screen menu. Ctrl K, Cmd K or "/" opens the command palette.
 */

/** One result group from a panel's search route. A group of `kind: "page"` is left out: pages are filtered in the browser. */
type FoundGroup = { id?: string; kind?: string; label: string; hits: { id: string; title: string; detail?: string; href: string; tag?: string }[] };

export type AppShellProps = {
  panel: ShellPanel;
  base: string;
  areas: ShellArea[];
  /** The page column hidden, from the panel's cookie, so the first paint is right. */
  columnHidden: boolean;
  /** The cookie that keeps the choice: zinny-sb-admin or zinny-sb-platform. */
  columnCookie: string;
  /** The rail's top tile: the institute's logo or monogram, or the Zinny mark. */
  logo: ReactNode;
  homeLabel: string;
  /** The institute's name, or "Zinny team": the page column's head and the phone menu's. */
  orgName: string;
  /** The bars above the top bar, rendered on the server. */
  bars?: ReactNode;
  /** The page's banners (the adminBanners slot) as the layout drew them: a full banner above the page, or a bar above the top bar. */
  banners?: ReactNode;
  /** The page those banners are for, below the panel's root. */
  bannersRel?: string;
  /** The banners for another page, when the browser moves there (a server action). */
  loadBanners?: (rel: string) => Promise<ReactNode>;
  create: CreateLink[];
  updates?: UpdateItem[];
  help: HelpInfo;
  account: { name: string; email: string; roles: string; links: AccountLink[]; signOut: () => Promise<void> };
  /** Pages and actions, filtered in the browser. */
  commands: CommandGroup[];
  /** Records found as you type: GET `${searchUrl}?q=…`. */
  searchUrl?: string;
  recentKey: string;
  children: ReactNode;
};

export function AppShell(p: AppShellProps) {
  const [columnHidden, setHidden] = useState(p.columnHidden);
  const [menuOpen, setMenuOpen] = useState(false);

  const setColumnHidden = useCallback(
    (hidden: boolean) => {
      try {
        document.cookie = `${p.columnCookie}=${hidden ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
      } catch {
        // Cookies blocked: the choice lasts until the page is reloaded.
      }
      // The column and the page move to their new places rather than jump (6.12).
      // Only while it moves do the column and the page carry view-transition names.
      const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
      const root = document.querySelector<HTMLElement>(".shell");
      if (doc.startViewTransition && root && !prefersReducedMotion()) {
        root.dataset.toggling = "";
        doc.startViewTransition(() => flushSync(() => setHidden(hidden))).finished.finally(() => delete root.dataset.toggling);
      } else setHidden(hidden);
    },
    [p.columnCookie],
  );

  // "/" opens the palette too, unless someone is typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      openCommandPalette();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const search = useMemo(() => {
    const url = p.searchUrl;
    if (!url) return undefined;
    return async (q: string, signal: AbortSignal): Promise<CommandGroup[]> => {
      const res = await fetch(`${url}?q=${encodeURIComponent(q)}`, { signal, credentials: "same-origin" });
      if (!res.ok) return [];
      const { groups } = (await res.json()) as { groups: FoundGroup[] };
      return groups
        .filter((g) => g.kind !== "page")
        .map((g) => {
          const id = g.id ?? g.kind ?? g.label;
          return { id, label: g.label, commands: g.hits.map((h) => ({ id: `${id}:${h.id}`, label: h.title, detail: h.detail, href: h.href, hint: h.tag, icon: "open" as const })) };
        });
    };
  }, [p.searchUrl]);

  const value = useMemo<ShellValue>(() => ({ panel: p.panel, base: p.base, areas: p.areas, columnHidden, setColumnHidden }), [p.panel, p.base, p.areas, columnHidden, setColumnHidden]);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  return (
    <ShellContext.Provider value={value}>
      {/* The panel's body size. text-body alone fixes the line at 20 px for everything inside; leading-snug keeps it a ratio. */}
      <div className="shell min-h-dvh text-body leading-snug" data-panel={p.panel} data-column={columnHidden ? "hidden" : "shown"}>
        <Rail logo={p.logo} homeLabel={p.homeLabel} />
        <PageColumn orgName={p.orgName} />
        <div className="shell-body">
          {p.bars}
          <TopBar create={p.create} updates={p.updates} help={p.help} account={p.account} onMenu={() => setMenuOpen(true)} />
          {/* Banners: a page's full banner sits above it; a bar moves above the top bar (CSS order). */}
          <ShellBanners initial={p.banners} initialRel={p.bannersRel ?? ""} load={p.loadBanners} />
          <main id="main" className="shell-main">
            <div className="shell-main-inner">
              <ShellCrumbs />
              {p.children}
            </div>
          </main>
        </div>
        <PhoneMenu open={menuOpen} onClose={closeMenu} orgName={p.orgName} />
        <CommandPalette groups={p.commands} search={search} recentKey={p.recentKey} placeholder={p.panel === "platform" ? "Search pages, institutes, people and actions" : "Search pages, students, courses and actions"} />
        <ToastProvider />
      </div>
    </ShellContext.Provider>
  );
}
