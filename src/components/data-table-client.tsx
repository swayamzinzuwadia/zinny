"use client";

import Link from "next/link";
import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ConfirmButton, Dialog } from "./dialog";
import { useListNav, useListPending } from "./list-nav";
import { Menu, type MenuAction } from "./menu";
import { MorphLink } from "./motion-client";
import { SheetLink } from "./sheet";
import { toast } from "./toast";
import { ButtonLabel, actionClass, buttonClass, cx } from "./ui";

/*
 * The parts of DataTable that need the browser: ticking rows and the bulk bar, sorting by a
 * column's head, the row's own action, and dimming while new rows load. DataTable itself is
 * rendered on the server; these sit inside it.
 */

/* ─────────────── Waiting for rows ─────────────── */

/** The table's card. Dims its rows while a filter, sort or page change is loading (after 160 ms). */
export function TableFrame({ className, density, label, children }: { className: string; density: "default" | "compact"; label: string; children: ReactNode }) {
  const pending = useListPending();
  return (
    <div data-card="" role="region" aria-label={label} aria-busy={pending || undefined} data-pending={pending || undefined} data-density={density} className={className}>
      {children}
    </div>
  );
}

/* ─────────────── Ticking rows ─────────────── */

type Selection = {
  keys: string[];
  selected: Set<string>;
  toggle: (key: string, range?: boolean) => void;
  setAll: (on: boolean) => void;
  clear: () => void;
};

const SelectionContext = createContext<Selection | null>(null);

/** Holds which rows are ticked. Rows that leave the page are unticked. */
export function SelectionScope({ keys, children }: { keys: string[]; children: ReactNode }) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const anchor = useRef<string | null>(null);
  const signature = keys.join("\u0000");
  // A new page of rows keeps only the ticks still on it.
  useEffect(() => {
    setSelected((s) => {
      const still = new Set([...s].filter((k) => keys.includes(k)));
      return still.size === s.size ? s : still;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const toggle = useCallback(
    (key: string, range = false) => {
      setSelected((s) => {
        const next = new Set(s);
        const on = !s.has(key);
        if (range && anchor.current && keys.includes(anchor.current)) {
          const [a, b] = [keys.indexOf(anchor.current), keys.indexOf(key)].sort((x, y) => x - y);
          for (const k of keys.slice(a, b + 1)) {
            if (on) next.add(k);
            else next.delete(k);
          }
        } else if (on) next.add(key);
        else next.delete(key);
        return next;
      });
      anchor.current = key;
    },
    [keys],
  );
  const setAll = useCallback((on: boolean) => setSelected(on ? new Set(keys) : new Set()), [keys]);
  const clear = useCallback(() => setSelected(new Set()), []);
  const value = useMemo(() => ({ keys, selected, toggle, setAll, clear }), [keys, selected, toggle, setAll, clear]);
  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

function useSelection(): Selection {
  const s = useContext(SelectionContext);
  if (!s) throw new Error("Row checkboxes belong inside a DataTable with `select`.");
  return s;
}

const BOX = "size-4 shrink-0 cursor-pointer accent-brand";

/** The head's box: ticks or clears every row on this page; half-ticked when some are. */
export function SelectAll({ label }: { label: string }) {
  const s = useSelection();
  const box = useRef<HTMLInputElement>(null);
  const all = s.keys.length > 0 && s.selected.size === s.keys.length;
  const some = s.selected.size > 0 && !all;
  useEffect(() => {
    if (box.current) box.current.indeterminate = some;
  }, [some]);
  return <input ref={box} type="checkbox" aria-label={label} checked={all} disabled={s.keys.length === 0} onChange={() => s.setAll(!all)} className={BOX} />;
}

/** One row's box. Shift-click ticks every row between this one and the last one ticked. */
export function RowCheck({ rowKey, label }: { rowKey: string; label: string }) {
  const s = useSelection();
  const shift = useRef(false);
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={s.selected.has(rowKey)}
      onClick={(e: MouseEvent<HTMLInputElement>) => {
        shift.current = e.shiftKey;
      }}
      onChange={() => {
        s.toggle(rowKey, shift.current);
        shift.current = false;
      }}
      className={BOX}
    />
  );
}

/** Something to do with the ticked rows. The rows' keys go to the server action as `ids`, joined by commas. */
export type BulkAction = Omit<MenuAction, "fields" | "sheet" | "href" | "checked"> & { fields?: Record<string, string> };

/**
 * Slides up from the bottom while rows are ticked: "3 selected · Add to batch · Export · More
 * · Clear". The first two actions show as buttons; the rest go under More.
 */
export function BulkBar({ actions, noun }: { actions: BulkAction[]; noun: [string, string] }) {
  const s = useSelection();
  const count = s.selected.size;
  const [shown, setShown] = useState(count > 0);
  const [leaving, setLeaving] = useState(false);
  if (count > 0 && (!shown || leaving)) {
    setShown(true);
    setLeaving(false);
  } else if (count === 0 && shown && !leaving) setLeaving(true);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => {
      setShown(false);
      setLeaving(false);
    }, 150);
    return () => clearTimeout(t);
  }, [leaving]);

  const ids = [...s.selected].join(",");
  const withIds = (a: BulkAction): MenuAction => ({ ...a, fields: { ...a.fields, ids } });
  const buttons = actions.slice(0, 2);
  const more = actions.slice(2);
  if (!shown) return null;
  return (
    <div className="pointer-events-none sticky bottom-4 z-(--z-sticky) flex justify-center px-4 pt-3 pb-1">
      <div
        role="toolbar"
        aria-label="With the ticked rows"
        className={cx(
          "pointer-events-auto flex max-w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-control border border-line bg-surface py-2 pr-2 pl-4 text-body shadow-pop",
          leaving ? "kit-rise-leave" : "kit-bar-enter",
        )}
      >
        <span className="font-medium whitespace-nowrap text-ink tabular-nums" aria-live="polite">
          {count} selected
        </span>
        <span aria-hidden className="text-faint">
          ·
        </span>
        {buttons.map((a) => (
          <ActionButton key={a.label} action={withIds(a)} onDone={s.clear} />
        ))}
        {more.length > 0 && <Menu items={more.map(withIds)} label={`More for the ${count} selected ${count === 1 ? noun[0] : noun[1]}`} trigger={{ label: "More", icon: false, variant: "quiet", caret: true }} align="start" />}
        <span aria-hidden className="text-faint">
          ·
        </span>
        <button type="button" className={buttonClass("quiet", "sm")} onClick={s.clear}>
          <ButtonLabel>Clear</ButtonLabel>
        </button>
      </div>
    </div>
  );
}

/* ─────────────── Sorting ─────────────── */

export type SortDir = "asc" | "desc";

/**
 * A sortable column's head: a link to the same list sorted by this column (again flips the
 * direction), applied in place. The direction shows in brand.
 */
export function SortLink({
  column,
  label,
  sort,
  keys = { sort: "sort", dir: "dir", page: "page" },
  defaultSort,
  align,
}: {
  column: string;
  label: string;
  sort?: { key: string; dir: SortDir };
  keys?: { sort: string; dir: string; page: string };
  defaultSort?: { key: string; dir: SortDir };
  align?: "left" | "right" | "center";
}) {
  const nav = useListNav({ pageKey: keys.page });
  const on = sort?.key === column;
  // Again on the same column flips it; a new column starts ascending.
  const nextDir: SortDir = on && sort?.dir === "asc" ? "desc" : "asc";
  // The default sort leaves the address alone, so old links keep working.
  const href = nav.hrefWith({ [keys.sort]: defaultSort && column === defaultSort.key ? null : column, [keys.dir]: nextDir === (defaultSort?.dir ?? "asc") ? null : nextDir });
  return (
    <Link
      href={href}
      scroll={false}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        nav.go(href);
      }}
      title={label}
      className={cx("group/sort relative inline-flex h-8 max-w-full min-w-0 items-center rounded-chip hover:text-ink", on && "text-ink")}
    >
      <span className="truncate">{label}</span>
      {/* In the cell's padding, so a head never gives up room to its arrow. */}
      <svg
        aria-hidden
        viewBox="0 0 12 12"
        className={cx(
          "absolute top-1/2 size-3 -translate-y-1/2 transition-[opacity,rotate] duration-150 motion-reduce:transition-none",
          align === "right" ? "right-full mr-0.5" : "left-full ml-0.5",
          on ? "text-brand" : "text-faint opacity-0 group-hover/sort:opacity-100 group-focus-visible/sort:opacity-100",
          on && sort?.dir === "desc" && "rotate-180",
        )}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6 9.5v-7M3.2 5.2 6 2.4l2.8 2.8" />
      </svg>
      <span className="sr-only">{on ? (sort?.dir === "asc" ? ", sorted ascending" : ", sorted descending") : ", sort"}</span>
    </Link>
  );
}

/* ─────────────── A row's link ─────────────── */

/** The record's link in the first column; it stretches over the whole row. */
export function RowLink({ href, label, children }: { href: string; label?: string; children: ReactNode }) {
  return (
    <MorphLink href={href} aria-label={label} className="dt-link flex min-w-0 flex-1 items-center">
      {children}
    </MorphLink>
  );
}

/* ─────────────── A row's own action ─────────────── */

/**
 * One action as a quiet button: a link, a sheet, or a server action (asked first with
 * `confirm`). Used for a row's action and the bulk bar's.
 */
export function ActionButton({ action: a, onDone }: { action: MenuAction; onDone?: () => void }) {
  const cls = actionClass(a.destructive ? "Delete" : a.label);
  const [failure, setFailure] = useState<string | null>(null);
  const label = <ButtonLabel icon={a.icon}>{a.label}</ButtonLabel>;
  if (a.disabled)
    return (
      <button type="button" disabled className={cls}>
        {label}
      </button>
    );
  if (a.sheet)
    return (
      <SheetLink sheet={a.sheet.sheet} params={a.sheet.params} className={cls}>
        {label}
      </SheetLink>
    );
  if (a.href)
    return (
      <Link href={a.href} className={cls}>
        {label}
      </Link>
    );
  if (a.action && a.confirm)
    return (
      <ConfirmButton {...a.confirm} variant={a.destructive ? "quietDanger" : "quiet"} size="sm" icon={a.icon} action={a.action} fields={a.fields} onSuccess={onDone}>
        {a.label}
      </ConfirmButton>
    );
  const act = a.action;
  return (
    <>
      <button
        type="button"
        className={cls}
        onClick={() => {
          if (!act) return a.onSelect?.();
          const data = new FormData();
          for (const [k, v] of Object.entries(a.fields ?? {})) data.set(k, v);
          startTransition(async () => {
            const res = await act(null, data);
            if (res?.ok) {
              toast(res.ok);
              onDone?.();
            } else if (res?.error) setFailure(res.error);
          });
        }}
      >
        {label}
      </button>
      <Dialog
        open={!!failure}
        onClose={() => setFailure(null)}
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

