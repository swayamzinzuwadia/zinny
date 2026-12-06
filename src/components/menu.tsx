"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { startTransition, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ActionIcon, iconFor, type ActionIconName } from "./action-icons";
import { ConfirmDialog, Dialog } from "./dialog";
import type { SheetTarget } from "./motion-names";
import { destructive, isAction, orderEntries, type MenuAction, type MenuEntry } from "./menu-items";
import { SheetMorph } from "./motion-client";
import { Popup } from "./popup";
import { openSheet, sheetHref } from "./sheet";
import { toast } from "./toast";
import { buttonClass, cx, iconButtonClass, type ButtonVariant } from "./ui";

/*
 * Menus (section 6.8), built on Popup: 220 to 320 px, radius 12, 4 px inside, 36 px items with
 * 16 px icons; destructive items last, after a divider, in red. Arrow keys, Home and End,
 * type-ahead and Escape work; it opens outward from its button (scale from 0.96 and fade,
 * 200 ms) and focus goes back to the button when it closes.
 *
 * Items are plain data, so a server page can pass them: a link (`href`), a sheet (`sheet`), or
 * a server action (`action` with `fields`, asked first with `confirm`). Client code can also
 * give `onSelect`.
 */

export { menuGroups, orderEntries, type MenuAction, type MenuEntry } from "./menu-items";

function MoreGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0" fill="currentColor">
      <circle cx="3.5" cy="8" r="1.25" />
      <circle cx="8" cy="8" r="1.25" />
      <circle cx="12.5" cy="8" r="1.25" />
    </svg>
  );
}

export function Caret({ open }: { open?: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className={cx("size-4 shrink-0 text-faint transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 6.2 8 10l4-3.8" />
    </svg>
  );
}

/** What the menu's button looks like: the round "More" button, or a labelled button. */
export type MenuTrigger =
  | "more"
  | {
      label: ReactNode;
      icon?: ActionIconName | false;
      variant?: ButtonVariant;
      size?: "md" | "sm";
      /** A chevron after the label (filter pills, pickers). */
      caret?: boolean;
      className?: string;
    };

/** Lists longer than this get a search box. */
const SEARCH_FROM = 9;

export function Menu({
  items,
  label,
  trigger = "more",
  align,
  searchable,
  size = "sm",
  onOpenChange,
}: {
  items: MenuEntry[];
  /** The menu's name, read out, and the "More" button's label: "More actions for Riya Sharma". */
  label: string;
  trigger?: MenuTrigger;
  /** Which edge lines up with the button: "end" for the More button, "start" otherwise. */
  align?: "start" | "end";
  /** A search box over the list; on by default for long lists. */
  searchable?: boolean;
  /** The More button: 32 px ("sm", 40 on touch screens) or 40 px. */
  size?: "sm" | "md";
  onOpenChange?: (open: boolean) => void;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const search = useSearchParams();
  const menuId = useId();
  const returnKey = useId();
  const trigger_ = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: "", at: 0 });

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState<MenuAction | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [morphTo, setMorphTo] = useState<SheetTarget | null>(null);

  const entries = useMemo(() => orderEntries(items), [items]);
  const actions = entries.filter(isAction);
  const canSearch = searchable ?? actions.length >= SEARCH_FROM;
  const needle = query.trim().toLowerCase();
  const shown = useMemo(() => (needle ? entries.filter((e) => isAction(e) && e.label.toLowerCase().includes(needle)) : entries), [entries, needle]);
  const options = shown.filter(isAction);

  const setOpenTo = useCallback(
    (next: boolean) => {
      setOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );

  const hide = useCallback(
    (refocus: boolean) => {
      setOpenTo(false);
      setQuery("");
      if (refocus) trigger_.current?.focus();
    },
    [setOpenTo],
  );

  const firstEnabled = (from: number, by: 1 | -1, list_: MenuAction[] = options) => {
    for (let i = from; i >= 0 && i < list_.length; i += by) if (!list_[i].disabled) return i;
    return -1;
  };

  function show(at: "first" | "last" | "none") {
    setQuery("");
    setActive(at === "first" ? firstEnabled(0, 1, actions) : at === "last" ? firstEnabled(actions.length - 1, -1, actions) : -1);
    setOpenTo(true);
  }

  // Focus follows the active item; with a search box, focus stays in the box.
  useEffect(() => {
    if (!open) return;
    if (canSearch) {
      searchBox.current?.focus();
      return;
    }
    const el = active >= 0 ? list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`) : null;
    (el ?? list.current)?.focus({ preventScroll: true });
  }, [open, active, canSearch]);

  useEffect(() => {
    if (open && active >= 0) list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [open, active, query]);

  function run(a: MenuAction) {
    if (a.disabled) return;
    if (a.sheet) {
      setMorphTo(a.sheet);
      hide(false);
      openSheet(router, sheetHref(pathname, search, a.sheet), returnKey);
      return;
    }
    if (a.href) {
      hide(false);
      startTransition(() => router.push(a.href!));
      return;
    }
    if (a.action && a.confirm) {
      hide(false);
      setConfirming(a);
      return;
    }
    hide(true);
    if (a.action) {
      const data = new FormData();
      for (const [k, v] of Object.entries(a.fields ?? {})) data.set(k, v);
      const act = a.action;
      startTransition(async () => {
        const res = await act(null, data);
        if (res?.ok) toast(res.ok);
        else if (res?.error) setFailure(res.error);
      });
      return;
    }
    a.onSelect?.();
  }

  function step(by: 1 | -1) {
    if (!options.length) return;
    for (let n = 1; n <= options.length; n++) {
      const i = (((active < 0 ? (by === 1 ? -1 : 0) : active) + by * n) % options.length + options.length) % options.length;
      if (!options[i].disabled) return setActive(i);
    }
  }

  function typeAhead(key: string) {
    const now = Date.now();
    let text = (now - typed.current.at > 600 ? "" : typed.current.text) + key.toLowerCase();
    // The same letter again moves on to the next item that starts with it.
    if (text.length > 1 && text.split("").every((c) => c === text[0])) text = text[0];
    typed.current = { text, at: now };
    const start = text.length === 1 ? active + 1 : Math.max(active, 0);
    for (let n = 0; n < options.length; n++) {
      const i = (start + n) % options.length;
      if (!options[i].disabled && options[i].label.toLowerCase().startsWith(text)) return setActive(i);
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    const inBox = e.target === searchBox.current;
    if (e.key === "ArrowDown") step(1);
    else if (e.key === "ArrowUp") step(-1);
    else if (e.key === "Home" && !inBox) setActive(firstEnabled(0, 1));
    else if (e.key === "End" && !inBox) setActive(firstEnabled(options.length - 1, -1));
    else if (e.key === "Enter" || (e.key === " " && !inBox)) {
      if (active >= 0 && options[active]) run(options[active]);
    } else if (e.key === "Escape") hide(true);
    else if (e.key === "Tab") {
      // Leaves the menu: back to its button, and Tab carries on from there.
      hide(true);
      return;
    } else {
      if (!inBox && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeAhead(e.key);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  }

  const iconOnly = trigger === "more";
  const t = trigger === "more" ? null : trigger;
  const activeId = active >= 0 ? `${menuId}-${active}` : undefined;
  let index = -1;

  return (
    <>
      <SheetMorph target={morphTo} opener={returnKey}>
        <button
          ref={trigger_}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          aria-label={iconOnly ? label : undefined}
          title={iconOnly ? label : undefined}
          data-sheet-return={returnKey}
          onClick={() => (open ? hide(false) : show("none"))}
          onKeyDown={(e) => {
            if (open) return;
            if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              show("first");
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              show("last");
            }
          }}
          className={
            iconOnly
              ? cx(iconButtonClass("quiet", size), "text-muted hover:text-ink aria-expanded:bg-sunken aria-expanded:text-ink")
              : cx(buttonClass(t?.variant ?? "secondary", t?.size ?? "sm"), "aria-expanded:border-control", t?.className)
          }
        >
          {iconOnly ? (
            <MoreGlyph />
          ) : (
            <>
              {t?.icon !== false && (t?.icon ?? iconFor(t?.label)) && <ActionIcon name={(t?.icon ?? iconFor(t?.label)) as ActionIconName} />}
              <span className="min-w-0 truncate">{t?.label}</span>
              {t?.caret && <Caret open={open} />}
            </>
          )}
        </button>
      </SheetMorph>

      {open && (
        <Popup anchor={trigger_} onClose={hide} align={align ?? (iconOnly ? "end" : "start")} className="flex w-max max-w-[min(20rem,calc(100vw-16px))] min-w-55 flex-col overflow-hidden">
          <div onKeyDown={onKeyDown} className="flex min-h-0 flex-col">
            {canSearch && (
              <div className="border-b border-line p-1">
                <input
                  ref={searchBox}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActive(e.target.value.trim() ? 0 : -1);
                  }}
                  placeholder="Search"
                  aria-label={`Search ${label.toLowerCase()}`}
                  aria-controls={menuId}
                  aria-activedescendant={activeId}
                  autoComplete="off"
                  className="h-9 w-full rounded-chip bg-canvas px-3 text-body text-ink outline-none placeholder:text-muted"
                />
              </div>
            )}
            <div ref={list} id={menuId} role="menu" aria-label={label} tabIndex={-1} aria-activedescendant={canSearch ? activeId : undefined} className="pick-scroll max-h-80 min-h-0 overflow-y-auto overscroll-contain p-1 outline-none">
              {options.length === 0 && <p className="px-3 py-2 text-body text-muted">Nothing matches</p>}
              {shown.map((e, i) => {
                if ("divider" in e) return <div key={`d${i}`} role="separator" className="-mx-1 my-1 h-px bg-line" />;
                if ("heading" in e)
                  return (
                    <div key={`h${i}`} role="presentation" className="px-3 pt-2 pb-1 text-caption font-medium text-muted">
                      {e.heading}
                    </div>
                  );
                index += 1;
                const at = index;
                return <MenuRow key={`${at}-${e.label}`} id={`${menuId}-${at}`} index={at} entry={e} active={at === active} focusable={!canSearch} onHover={() => !e.disabled && setActive(at)} onRun={() => run(e)} />;
              })}
            </div>
          </div>
        </Popup>
      )}

      {/* The item that opened these has gone with the menu: focus comes back to the menu's button. */}
      {confirming?.confirm && <ConfirmDialog open onClose={() => setConfirming(null)} spec={confirming.confirm} action={confirming.action} fields={confirming.fields} returnFocus={() => trigger_.current} />}
      <Dialog
        open={!!failure}
        onClose={() => setFailure(null)}
        returnFocus={() => trigger_.current}
        title="That didn't work"
        footer={
          <button type="button" className={buttonClass("secondary")} onClick={() => setFailure(null)}>
            Close
          </button>
        }
      >
        {failure}
      </Dialog>
    </>
  );
}

function MenuRow({ id, index, entry, active, focusable, onHover, onRun }: { id: string; index: number; entry: MenuAction; active: boolean; focusable: boolean; onHover: () => void; onRun: () => void }) {
  const red = destructive(entry);
  const icon = entry.icon === false ? null : (entry.icon ?? iconFor(entry.label));
  const radio = entry.checked !== undefined;
  const cls = cx(
    "flex h-9 w-full min-w-0 items-center gap-3 rounded-chip px-3 text-left text-body whitespace-nowrap outline-none transition-colors duration-100 motion-reduce:transition-none",
    entry.disabled ? "cursor-not-allowed text-faint" : red ? "cursor-pointer text-danger" : "cursor-pointer text-ink",
    active && !entry.disabled && (red ? "bg-danger-soft" : "bg-sunken"),
    radio && entry.checked && "font-medium text-brand-strong",
  );
  const inner = (
    <>
      {icon ? <ActionIcon name={icon} className={cx("size-4 shrink-0", !red && !entry.disabled && "text-muted")} /> : radio ? <span aria-hidden className="size-4 shrink-0" /> : null}
      <span className="min-w-0 flex-1 truncate">{entry.label}</span>
      {entry.hint && <span className="shrink-0 text-meta text-muted tabular-nums">{entry.hint}</span>}
      {radio && entry.checked && <ActionIcon name="check" className="size-4 shrink-0 text-brand" />}
    </>
  );
  const common = {
    id,
    "data-index": index,
    role: radio ? "menuitemradio" : "menuitem",
    "aria-checked": radio ? !!entry.checked : undefined,
    "aria-disabled": entry.disabled || undefined,
    tabIndex: focusable ? -1 : undefined,
    onPointerMove: onHover,
    className: cls,
  } as const;
  if (entry.href && !entry.disabled)
    return (
      <Link
        {...common}
        href={entry.href}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          onRun();
        }}
      >
        {inner}
      </Link>
    );
  return (
    <button type="button" {...common} onClick={onRun}>
      {inner}
    </button>
  );
}
