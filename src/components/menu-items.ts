import { isDestructive, type ActionIconName } from "./action-icons";
import type { ConfirmSpec } from "./dialog";
import type { FormAction } from "./forms";
import type { SheetTarget } from "./motion-names";

/*
 * What a Menu holds, as plain data, so a server page can build it: a link (`href`), a sheet
 * (`sheet`), or a server action (`action` with `fields`, asked first with `confirm`). Client
 * code can also give `onSelect`. Plain module: the helpers run on the server too.
 */

export type MenuAction = {
  label: string;
  /** Picked from the label's first word when not given; `false` for none. */
  icon?: ActionIconName | false;
  /** Opens a page. */
  href?: string;
  /** Opens a sheet in the address; it grows out of the menu's button. */
  sheet?: SheetTarget;
  /** A server action, posted with `fields`. With `confirm`, a dialog asks first. Its message shows as a toast. */
  action?: FormAction;
  fields?: Record<string, string>;
  confirm?: ConfirmSpec;
  /** Runs in the browser (client components only). */
  onSelect?: () => void;
  /** Shown last, after a divider, in red. Delete and Remove are destructive from their label alone. */
  destructive?: boolean;
  disabled?: boolean;
  /** A short note on the right: a count, a shortcut. */
  hint?: string;
  /** For a menu that picks one option: whether this one is chosen (a check shows). */
  checked?: boolean;
};

export type MenuEntry = MenuAction | { divider: true } | { heading: string };

export const isAction = (e: MenuEntry): e is MenuAction => "label" in e;
export const destructive = (a: MenuAction) => !!a.destructive || isDestructive(a.label);

/** Destructive actions move to the end, after a divider. */
export function orderEntries(entries: MenuEntry[]): MenuEntry[] {
  const plain = entries.filter((e) => !isAction(e) || !destructive(e));
  const red = entries.filter((e): e is MenuAction => isAction(e) && destructive(e));
  // No divider left dangling at either end of the plain part.
  while (plain.length && "divider" in plain[plain.length - 1]) plain.pop();
  return red.length ? [...plain, ...(plain.length ? [{ divider: true } as const] : []), ...red] : plain;
}

/** A menu's entries split into groups with headings, for long pickers. */
export function menuGroups(groups: { heading?: string; items: MenuAction[] }[]): MenuEntry[] {
  return groups.flatMap((g, i) => [...(i > 0 ? [{ divider: true } as const] : []), ...(g.heading ? [{ heading: g.heading }] : []), ...g.items]);
}

