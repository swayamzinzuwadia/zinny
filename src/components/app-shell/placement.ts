/**
 * Pure helpers shared by the shell's banners and bars on the server and in the browser (no
 * "use client" here, so a server component can call them).
 */

/** The panel's pages, below its root, where a banner shows in full: "" is Home only; any other path is that page and the pages below it. */
export function onPages(rel: string, pages: readonly string[]): boolean {
  const path = rel === "/" ? "" : rel.replace(/\/+$/, "");
  return pages.some((p) => (p === "" ? path === "" : path === p || path.startsWith(p + "/")));
}

/** Home and Settings › Plan and usage: where the licence and trial banners show in full (4.2). */
export const PLAN_PAGES = ["", "/settings/seats"] as const;

/** The cookie that hides a bar for a day ("Hide for a day"). The server reads it, so a hidden bar is never drawn. */
export const barCookie = (key: string) => `zinny-hide-${key.replace(/[^\w-]/g, "")}`;

/** How long "Hide for a day" lasts, in seconds. */
export const BAR_HIDDEN_FOR = 24 * 60 * 60;
