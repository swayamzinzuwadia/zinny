"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ActionIcon } from "./action-icons";
import { DateField } from "./date-time-fields";
import { formatCount, formatDate } from "./format";
import { useListNav } from "./list-nav";
import { Caret, Menu, type MenuEntry } from "./menu";
import { Popup } from "./popup";
import { Select } from "./select";
import { ButtonLabel, Field, buttonClass, cx, fieldClass, iconButtonClass } from "./ui";

/*
 * FilterBar (section 6.9): a 288 px search box that applies 250 ms after typing stops, a pill
 * for each filter ("Role: Institute Admin") that opens a menu, the rarer filters under "More
 * filters", the result count, Clear, and the sort on the right. Everything lives in the
 * address and applies at once (router.replace in a transition), so a view can be shared and
 * Back leaves the list. There are no Apply buttons.
 */

export const SEARCH_DELAY = 250;

export type FilterOption = { value: string; label: string; count?: number };

export type FilterDef =
  | {
      kind?: "choice";
      /** The address parameter: `?role=institute_admin`. */
      key: string;
      label: string;
      options: FilterOption[];
      /** The option that clears it: "Any role". */
      anyLabel?: string;
      /** Under "More filters" instead of a pill of its own. */
      more?: boolean;
    }
  | {
      kind: "dates";
      /** "Joined": the pill reads "Joined: 1 Dec 2026 to 5 Dec 2026". */
      label: string;
      fromKey: string;
      toKey: string;
      more?: boolean;
    };

export type SortOption = { value: string; label: string };

export type SortDef = {
  options: SortOption[];
  /** The sort when the address names none. */
  defaultKey: string;
  defaultDir?: "asc" | "desc";
  key?: string;
  dirKey?: string;
};

function SearchGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="7" cy="7" r="4.3" />
      <path d="m10.2 10.2 3.3 3.3" />
    </svg>
  );
}

const keysOf = (f: FilterDef) => (f.kind === "dates" ? [f.fromKey, f.toKey] : [f.key]);

export function FilterBar({
  search,
  filters = [],
  sort,
  count,
  noun = ["result", "results"],
  pageKey = "page",
}: {
  /** The search box: `?q=…` by default. */
  search?: { key?: string; label: string; placeholder: string };
  filters?: FilterDef[];
  sort?: SortDef;
  /** How many rows match, for "312 users". */
  count?: number;
  noun?: [string, string];
  pageKey?: string;
}) {
  const nav = useListNav({ pageKey });
  const { params } = nav;
  const searchKey = search?.key ?? "q";
  const urlText = params?.get(searchKey) ?? "";

  // The address follows the box after a pause, and the box follows the address when something
  // else changes it (Back, Clear, a link). The searches the box sent itself are remembered
  // until the address shows them: when one lands, whatever was typed since stays in the box
  // (and a trailing space stays too), instead of the box jumping back to the older words.
  const [text, setText] = useState(urlText);
  const [synced, setSynced] = useState(urlText);
  const [sent, setSent] = useState<string[]>([]);
  if (urlText !== synced) {
    setSynced(urlText);
    const mine = sent.indexOf(urlText);
    if (mine >= 0) setSent(sent.slice(mine + 1));
    else {
      setText(urlText);
      setSent([]);
    }
  }
  const latest = useRef({ nav, text });
  useEffect(() => {
    latest.current = { nav, text };
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stopTimer, []);
  /** Puts the words in the address (trimmed), remembering that the box sent them. */
  const send = (value: string, via: Nav) => {
    const words = value.trim();
    if (words !== (via.params?.get(searchKey) ?? "")) setSent((s) => [...s.slice(-4), words]);
    via.apply({ [searchKey]: words || null });
  };
  const searchNow = (value: string) => {
    stopTimer();
    send(value, nav);
  };
  const type = (value: string) => {
    setText(value);
    stopTimer();
    // Built when it fires, from the address as it is then.
    timer.current = setTimeout(() => {
      timer.current = null;
      const { nav: now, text: shown } = latest.current;
      // The address changed the box since (Back, a link): that wins over the typing.
      if (shown !== value) return;
      if (value.trim() !== (now.params?.get(searchKey) ?? "").trim()) send(value, now);
    }, SEARCH_DELAY);
  };

  const pills = filters.filter((f) => !f.more);
  const extra = filters.filter((f) => f.more);
  const sortKey = sort?.key ?? "sort";
  const dirKey = sort?.dirKey ?? "dir";
  const own = [...(search ? [searchKey] : []), ...filters.flatMap(keysOf), ...(sort ? [sortKey, dirKey] : [])];
  const anySet = own.some((k) => !!params?.get(k));
  const extraSet = extra.flatMap(keysOf).filter((k) => !!params?.get(k)).length;

  const clearAll = () => {
    stopTimer();
    setText("");
    if (urlText) setSent((s) => [...s.slice(-4), ""]);
    nav.apply(Object.fromEntries(own.map((k) => [k, null])));
  };

  return (
    <div role="search" aria-label="Filter the list" className="mb-4 flex flex-wrap items-center gap-2">
      {search && (
        <div className="relative w-full sm:w-72">
          <SearchGlyph />
          <input
            type="search"
            value={text}
            onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                searchNow(text);
              }
            }}
            aria-label={search.label}
            placeholder={search.placeholder}
            autoComplete="off"
            spellCheck={false}
            className={cx(fieldClass("pl-9 pr-9"), "pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden")}
          />
          {text && (
            <button
              type="button"
              aria-label="Clear search"
              title="Clear search"
              onClick={() => {
                setText("");
                searchNow("");
              }}
              className={cx(iconButtonClass("quiet", "sm"), "absolute top-1/2 right-1 -translate-y-1/2 text-muted hover:text-ink pointer-coarse:size-8")}
            >
              <ActionIcon name="close" />
            </button>
          )}
        </div>
      )}

      {pills.map((f) => (
        <FilterPill key={keysOf(f).join("-")} filter={f} nav={nav} />
      ))}
      {extra.length > 0 && <MoreFilters filters={extra} nav={nav} active={extraSet} />}

      <div className="ml-auto flex items-center gap-2">
        {count !== undefined && (
          <span className="text-meta whitespace-nowrap text-muted tabular-nums" aria-live="polite">
            {formatCount(count)} {count === 1 ? noun[0] : noun[1]}
          </span>
        )}
        {anySet && (
          <button type="button" className={buttonClass("quiet", "sm")} onClick={clearAll}>
            <ButtonLabel>Clear</ButtonLabel>
          </button>
        )}
        {sort && <SortMenu sort={sort} nav={nav} />}
      </div>
    </div>
  );
}

type Nav = ReturnType<typeof useListNav>;

const pillClass = (on: boolean) => cx("max-w-full", on && "border-brand/40 bg-brand-tint text-brand-strong hover:border-brand/60 hover:bg-brand-tint");

function datesLabel(from: string, to: string) {
  if (from && to) return `${formatDate(from)} to ${formatDate(to)}`;
  if (from) return `from ${formatDate(from)}`;
  return `to ${formatDate(to)}`;
}

function FilterPill({ filter: f, nav }: { filter: FilterDef; nav: Nav }) {
  if (f.kind === "dates") return <DatesPill filter={f} nav={nav} />;
  const value = nav.params?.get(f.key) ?? "";
  const chosen = f.options.find((o) => o.value === value);
  const items: MenuEntry[] = [
    { label: f.anyLabel ?? `Any ${f.label.toLowerCase()}`, icon: false, checked: !chosen, onSelect: () => nav.apply({ [f.key]: null }) },
    { divider: true },
    ...f.options.map((o) => ({ label: o.label, icon: false as const, checked: o.value === value, hint: o.count === undefined ? undefined : formatCount(o.count), onSelect: () => nav.apply({ [f.key]: o.value }) })),
  ];
  return <Menu items={items} label={f.label} trigger={{ label: chosen ? `${f.label}: ${chosen.label}` : f.label, icon: false, variant: "secondary", size: "sm", caret: true, className: pillClass(!!chosen) }} align="start" />;
}

/** A date range as a pill: it opens a small panel with From and To. */
function DatesPill({ filter: f, nav }: { filter: Extract<FilterDef, { kind: "dates" }>; nav: Nav }) {
  const from = nav.params?.get(f.fromKey) ?? "";
  const to = nav.params?.get(f.toKey) ?? "";
  const on = !!(from || to);
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={anchor} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cx(buttonClass("secondary", "sm"), pillClass(on))}>
        <span className="min-w-0 truncate">{on ? `${f.label}: ${datesLabel(from, to)}` : f.label}</span>
        <Caret open={open} />
      </button>
      {open && (
        <Popup anchor={anchor} align="start" onClose={(refocus) => (setOpen(false), refocus && anchor.current?.focus())} className="w-72 p-4">
          <DatesFields filter={f} nav={nav} />
        </Popup>
      )}
    </>
  );
}

function DatesFields({ filter: f, nav }: { filter: Extract<FilterDef, { kind: "dates" }>; nav: Nav }) {
  const from = nav.params?.get(f.fromKey) ?? "";
  const to = nav.params?.get(f.toKey) ?? "";
  return (
    <div className="grid gap-3">
      <Field label={`${f.label} from`}>
        <DateField value={from} max={to || undefined} onChange={(e) => nav.apply({ [f.fromKey]: e.target.value || null })} />
      </Field>
      <Field label={`${f.label} to`}>
        <DateField value={to} min={from || undefined} onChange={(e) => nav.apply({ [f.toKey]: e.target.value || null })} />
      </Field>
    </div>
  );
}

/** The rarer filters, as fields in a panel under "More filters". Each applies as it changes. */
function MoreFilters({ filters, nav, active }: { filters: FilterDef[]; nav: Nav; active: number }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((o) => !o)}
        className={cx(buttonClass("secondary", "sm"), pillClass(active > 0))}
      >
        <ActionIcon name="settings" />
        More filters
        {active > 0 && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-caption font-medium text-canvas tabular-nums">{active}</span>}
        <Caret open={open} />
      </button>
      {open && (
        <Popup anchor={anchor} align="start" onClose={(refocus) => (setOpen(false), refocus && anchor.current?.focus())} className="w-80 p-4">
          <div id={panelId} role="dialog" aria-label="More filters" className="grid gap-4">
            {filters.map((f) =>
              f.kind === "dates" ? (
                <DatesFields key={`${f.fromKey}-${f.toKey}`} filter={f} nav={nav} />
              ) : (
                <Field key={f.key} label={f.label}>
                  <Select value={nav.params?.get(f.key) ?? ""} onChange={(e) => nav.apply({ [f.key]: e.target.value || null })}>
                    <option value="">{f.anyLabel ?? `Any ${f.label.toLowerCase()}`}</option>
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              ),
            )}
          </div>
        </Popup>
      )}
    </>
  );
}

/** "Sort: Name": the columns, then the direction, in one menu on the right. */
function SortMenu({ sort, nav }: { sort: SortDef; nav: Nav }) {
  const key = sort.key ?? "sort";
  const dirKey = sort.dirKey ?? "dir";
  const defaultDir = sort.defaultDir ?? "asc";
  const current = nav.params?.get(key) || sort.defaultKey;
  const dir = (nav.params?.get(dirKey) as "asc" | "desc" | null) || defaultDir;
  const chosen = sort.options.find((o) => o.value === current) ?? sort.options[0];
  const set = (k: string, d: "asc" | "desc") => nav.apply({ [key]: k === sort.defaultKey ? null : k, [dirKey]: d === defaultDir ? null : d });
  const items: MenuEntry[] = [
    { heading: "Sort by" },
    ...sort.options.map((o) => ({ label: o.label, icon: false as const, checked: o.value === chosen?.value, onSelect: () => set(o.value, dir) })),
    { divider: true },
    { label: "Ascending", icon: false, checked: dir === "asc", onSelect: () => set(chosen.value, "asc") },
    { label: "Descending", icon: false, checked: dir === "desc", onSelect: () => set(chosen.value, "desc") },
  ];
  return <Menu items={items} label="Sort" trigger={{ label: `Sort: ${chosen?.label ?? ""}${dir === "desc" ? ", descending" : ""}`, icon: false, variant: "quiet", size: "sm", caret: true }} align="end" searchable={false} />;
}
