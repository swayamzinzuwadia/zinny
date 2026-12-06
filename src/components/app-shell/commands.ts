import type { ShellArea } from "@/server/authz/area-map";
import type { CommandGroup } from "../command-palette";

/**
 * The palette's own commands (3.7 and 4.2), built from the same areas and Create items the
 * menus show, so a command opens exactly what its menu item or button opens: "Go to" every
 * page (old names kept as keywords), then the actions. Records come from the panel's search.
 */
/** Whether `href` is already a link inside the panel (its root, a page below it, or the root with a query). */
const within = (base: string, href: string) => href === base || href.startsWith(`${base}/`) || href.startsWith(`${base}?`);

export function shellCommands(
  base: string,
  areas: readonly ShellArea[],
  actions: readonly { key: string; label: string; href: string; area?: string; keywords?: string[] }[],
  actionLabel = "Create",
): CommandGroup[] {
  const pages = areas.flatMap((a) =>
    a.pages
      .filter((p) => !p.hidden)
      .map((p) => ({
        id: `page:${a.key}/${p.key}`,
        // "Overview" alone says nothing in a list of every page.
        label: p.label === "Overview" ? `${a.label} overview` : p.label,
        detail: a.label,
        keywords: [a.label, ...(p.keywords ?? [])],
        href: base + p.href,
        icon: "forward" as const,
      })),
  );
  const groups: CommandGroup[] = [{ id: "pages", label: "Go to", commands: pages }];
  if (actions.length) {
    groups.push({
      id: "actions",
      label: actionLabel,
      commands: actions.map((c) => ({ id: `action:${c.key}`, label: c.label, detail: c.area, keywords: c.keywords, href: within(base, c.href) ? c.href : base + c.href, icon: "add" as const })),
    });
  }
  return groups;
}
