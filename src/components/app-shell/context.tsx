"use client";

import { createContext, useContext, useMemo } from "react";
import { usePathname } from "next/navigation";
import { locate, menuPages, relativeTo, type ShellArea, type ShellPage } from "@/server/authz/area-map";
import { useAppPath } from "../app-base";
import { useNavPath } from "../nav-progress";

export type ShellPanel = "admin" | "platform";

export type ShellValue = {
  panel: ShellPanel;
  /** The panel's root as this address serves it: "/demo/admin", "/admin" or "/platform". */
  base: string;
  areas: ShellArea[];
  /** The page column is hidden (by choice; tablets and phones never show it). */
  columnHidden: boolean;
  setColumnHidden: (hidden: boolean) => void;
};

export const ShellContext = createContext<ShellValue | null>(null);

export function useShell(): ShellValue {
  const v = useContext(ShellContext);
  if (!v) throw new Error("useShell() is only for the app shell's own parts.");
  return v;
}

export type Where = {
  area: ShellArea | null;
  page: ShellPage | null;
  /** The path is the page's own address (not a record below it). */
  exact: boolean;
  /** The path below the panel's root. */
  rel: string;
};

/**
 * Where the browser is, in the panel's areas: the area and page that own the path (or the one
 * just clicked, while it loads, so the menus answer at once). A path no area of this person
 * owns lights up nothing.
 */
export function useWhere(): Where {
  return useWhereOf(useNavPath());
}

/**
 * Where the page on screen is: the committed path, never the one just clicked. For what
 * belongs to the page itself (its banners), which must not change before the page does.
 */
export function usePageWhere(): Where {
  return useWhereOf(usePathname());
}

function useWhereOf(navPath: string): Where {
  const { base, areas } = useShell();
  const path = useAppPath(navPath);
  return useMemo(() => {
    const rel = relativeTo(path, base) ?? "";
    const found = locate(areas, rel);
    return { area: found?.area ?? null, page: found?.page ?? null, exact: !!found?.exact, rel };
  }, [path, base, areas]);
}

/** A page's link: the panel's root plus its address. */
export const pageHref = (base: string, href: string) => base + href;

/** The pages of an area that show in menus, grouped under their headings in order. */
export function groupedPages(area: ShellArea): { group?: string; pages: ShellPage[] }[] {
  const out: { group?: string; pages: ShellPage[] }[] = [];
  for (const p of menuPages(area)) {
    const last = out[out.length - 1];
    if (last && last.group === p.group) last.pages.push(p);
    else out.push({ group: p.group, pages: [p] });
  }
  return out;
}
