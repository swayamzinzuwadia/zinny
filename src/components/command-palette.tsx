"use client";

import { useRouter } from "next/navigation";
import { isValidElement, startTransition, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ActionIcon, type ActionIconName } from "./action-icons";
import { useIsClient } from "./dialog";
import { useModal } from "./focus";
import { PopupLayer } from "./popup";
import { cx } from "./ui";
import "./motion.css";

/*
 * The command palette (sections 3.7 and 6.8): 640 px, 15% from the top. Ctrl K or Cmd K
 * opens and closes it, Escape closes it. Type to filter; groups (Go to, records, actions)
 * keep their order; with nothing typed, the last things opened come first. Arrow keys, Home,
 * End and Enter work; the mouse too. Every command opens the same page or sheet as its
 * button: nothing runs from the palette alone.
 *
 *   <CommandPalette groups={[{ id: "go", label: "Go to", commands: [{ id: "people", label: "Accounts", href: "/platform/people", keywords: ["users"] }] }]} />
 *
 * `search` adds records looked up as you type (by the browser, after a short pause).
 * `openCommandPalette()` opens it from a button.
 */

export type Command = {
  id: string;
  label: string;
  /** A line under the label: the record's institute, the page's area. */
  detail?: string;
  /** Other words that find it: old names ("Users"), synonyms. */
  keywords?: string[];
  icon?: ActionIconName | ReactNode;
  /** Opens a page, or a sheet (an address with `?sheet=`). */
  href?: string;
  /** Runs in the browser. */
  onSelect?: () => void;
  /** A short tag on the right. */
  hint?: string;
};

export type CommandGroup = { id: string; label: string; commands: Command[] };

type Recent = { id: string; label: string; detail?: string; href?: string };

const OPEN_EVENT = "zinny:open-palette";
const MAX_RECENT = 5;
/** With nothing typed, each group shows at most this many. */
const IDLE_PER_GROUP = 6;
const SEARCH_DELAY = 150;

/** Opens the palette from anywhere (a search button in the top bar). */
export function openCommandPalette() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

/** How well a command matches what was typed: 0 is no match. Every word typed must appear. */
export function commandScore(c: Command, query: string): number {
  const q = norm(query.trim());
  if (!q) return 1;
  const label = norm(c.label);
  const keys = (c.keywords ?? []).map(norm);
  const detail = norm(c.detail ?? "");
  const words = q.split(/\s+/).filter(Boolean);
  const hay = [label, ...keys, detail].join(" ");
  if (!words.every((w) => hay.includes(w))) return 0;
  if (label.startsWith(q)) return 100;
  if (label.split(/\s+/).some((w) => w.startsWith(q))) return 80;
  if (label.includes(q)) return 60;
  if (keys.some((k) => k.startsWith(q))) return 50;
  return 30;
}

/** The groups and commands that match, best first within each group; empty groups drop out. */
export function filterCommands(groups: CommandGroup[], query: string, perGroup = Infinity): CommandGroup[] {
  return groups
    .map((g) => ({
      ...g,
      commands: g.commands
        .map((c, i) => ({ c, s: commandScore(c, query), i }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s || a.i - b.i)
        .slice(0, perGroup)
        .map((x) => x.c),
    }))
    .filter((g) => g.commands.length > 0);
}

function readRecent(key: string): Recent[] {
  try {
    const list = JSON.parse(window.localStorage.getItem(key) ?? "[]") as Recent[];
    return Array.isArray(list) ? list.filter((r) => r && typeof r.id === "string" && typeof r.label === "string").slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function remember(key: string, c: Command) {
  try {
    const next = [{ id: c.id, label: c.label, detail: c.detail, href: c.href }, ...readRecent(key).filter((r) => r.id !== c.id)].slice(0, MAX_RECENT);
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Storage blocked: recents just don't stay.
  }
}

/** The typed text in bold where it appears in a label. */
function Marked({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  const at = q ? norm(text).indexOf(norm(q)) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className="bg-transparent font-medium text-ink">{text.slice(at, at + q.length)}</mark>
      {text.slice(at + q.length)}
    </>
  );
}

export function CommandPalette({
  groups,
  search,
  open: openProp,
  onOpenChange,
  hotkey = true,
  placeholder = "Search pages, records and actions",
  recentKey = "zinny.palette.recent",
  label = "Search and commands",
}: {
  groups: CommandGroup[];
  /** Records found as you type (institutes, people…), looked up after a short pause. */
  search?: (query: string, signal: AbortSignal) => Promise<CommandGroup[]>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Ctrl K and Cmd K open and close it. */
  hotkey?: boolean;
  placeholder?: string;
  /** Where this browser keeps the recent list. */
  recentKey?: string;
  label?: string;
}) {
  const client = useIsClient();
  const [ownOpen, setOwnOpen] = useState(false);
  const open = openProp ?? ownOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (openProp === undefined) setOwnOpen(next);
      onOpenChange?.(next);
    },
    [openProp, onOpenChange],
  );

  useEffect(() => {
    if (!hotkey) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, [hotkey, open, setOpen]);

  if (!client || !open) return null;
  // A picker opened from inside the palette opens above it.
  return createPortal(
    <PopupLayer z="var(--z-dialog)">
      <PalettePanel groups={groups} search={search} placeholder={placeholder} recentKey={recentKey} label={label} onClose={() => setOpen(false)} />
    </PopupLayer>,
    document.body,
  );
}

type Row = { command: Command; group: string };

function PalettePanel({
  groups,
  search,
  placeholder,
  recentKey,
  label,
  onClose,
}: {
  groups: CommandGroup[];
  search?: (query: string, signal: AbortSignal) => Promise<CommandGroup[]>;
  placeholder: string;
  recentKey: string;
  label: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const uid = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [found, setFound] = useState<{ q: string; groups: CommandGroup[] }>({ q: "", groups: [] });
  const [loading, setLoading] = useState(false);
  const [recent] = useState(() => readRecent(recentKey));

  useModal(panel, { onEscape: onClose, initialFocus: input });

  // Records, after a pause; typing again cancels the lookup still running.
  useEffect(() => {
    const q = query.trim();
    if (!search || !q) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const ctl = new AbortController();
    const t = setTimeout(() => {
      search(q, ctl.signal)
        .then((g) => !ctl.signal.aborted && setFound({ q, groups: g }))
        .catch(() => {})
        .finally(() => !ctl.signal.aborted && setLoading(false));
    }, SEARCH_DELAY);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [query, search]);

  const shown = useMemo(() => {
    const q = query.trim();
    if (!q) {
      const all = new Map(groups.flatMap((g) => g.commands.map((c) => [c.id, c] as const)));
      const recents: Command[] = recent.map((r) => all.get(r.id) ?? { id: r.id, label: r.label, detail: r.detail, href: r.href, icon: "restore" as const }).filter((c) => c.href || c.onSelect);
      const idle = filterCommands(groups, "", IDLE_PER_GROUP).map((g) => ({ ...g, commands: g.commands.filter((c) => !recent.some((r) => r.id === c.id)) }));
      return [...(recents.length ? [{ id: "recent", label: "Recent", commands: recents }] : []), ...idle.filter((g) => g.commands.length)];
    }
    const records = found.q === q ? found.groups : [];
    return [...filterCommands(groups, q), ...records.filter((g) => g.commands.length)];
  }, [query, groups, recent, found]);

  const rows: Row[] = useMemo(() => shown.flatMap((g) => g.commands.map((command) => ({ command, group: g.label }))), [shown]);
  const at = Math.min(active, Math.max(0, rows.length - 1));

  useEffect(() => {
    document.getElementById(`${uid}-opt-${at}`)?.scrollIntoView?.({ block: "nearest" });
  }, [at, uid]);

  function choose(row: Row | undefined) {
    if (!row) return;
    const c = row.command;
    remember(recentKey, c);
    onClose();
    if (c.onSelect) c.onSelect();
    else if (c.href) {
      const href = c.href;
      startTransition(() => router.push(href));
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    const n = rows.length;
    if (e.key === "ArrowDown") setActive(n ? (at + 1) % n : 0);
    else if (e.key === "ArrowUp") setActive(n ? (at - 1 + n) % n : 0);
    else if (e.key === "Home" && e.ctrlKey) setActive(0);
    else if (e.key === "End" && e.ctrlKey) setActive(Math.max(0, n - 1));
    else if (e.key === "PageDown") setActive(Math.min(n - 1, at + 8));
    else if (e.key === "PageUp") setActive(Math.max(0, at - 8));
    else if (e.key === "Enter") choose(rows[at]);
    else return;
    e.preventDefault();
  }

  const q = query.trim();
  let index = -1;
  return (
    <div className="fixed inset-0 z-(--z-dialog)">
      <div aria-hidden className="kit-fade-enter fixed inset-0 bg-ink/30" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="pop-in relative mx-auto flex max-h-[70dvh] w-[calc(100%-2rem)] max-w-160 origin-top flex-col overflow-hidden rounded-card border border-line bg-surface shadow-pop"
        style={{ top: "15%" }}
      >
        <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
          <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <circle cx="7" cy="7" r="4.3" />
            <path d="m10.2 10.2 3.3 3.3" />
          </svg>
          <input
            ref={input}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-expanded="true"
            aria-controls={`${uid}-list`}
            aria-activedescendant={rows.length ? `${uid}-opt-${at}` : undefined}
            aria-autocomplete="list"
            aria-label={label}
            placeholder={placeholder}
            autoComplete="off"
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent text-lead text-ink outline-none placeholder:text-muted"
          />
          {loading && <span aria-hidden className="size-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-brand motion-reduce:animate-none" />}
          <kbd className="shrink-0 rounded-chip border border-line bg-canvas px-1.5 text-caption text-muted">Esc</kbd>
        </div>
        <div id={`${uid}-list`} role="listbox" aria-label="Results" className="pick-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
          {rows.length === 0 && (
            <p className="px-3 py-6 text-center text-body text-muted">{q ? (loading ? "Looking…" : `Nothing matches “${q}”. Try a shorter word, or the page's old name.`) : "Type to search."}</p>
          )}
          {shown.map((g) => (
            <div key={g.id} role="group" aria-label={g.label} className="[&+&]:mt-2">
              <div className="px-3 pt-2 pb-1 text-caption font-medium text-muted">{g.label}</div>
              {g.commands.map((c) => {
                index += 1;
                const i = index;
                const on = i === at;
                const icon = typeof c.icon === "string" ? <ActionIcon name={c.icon as ActionIconName} /> : isValidElement(c.icon) ? c.icon : <ActionIcon name="forward" />;
                return (
                  <div
                    key={`${g.id}-${c.id}`}
                    id={`${uid}-opt-${i}`}
                    role="option"
                    aria-selected={on}
                    onPointerMove={() => setActive(i)}
                    onClick={() => choose({ command: c, group: g.label })}
                    className={cx("flex min-h-11 cursor-pointer items-center gap-3 rounded-chip px-3 py-1.5 transition-colors duration-100 motion-reduce:transition-none", on && "bg-sunken")}
                  >
                    <span aria-hidden className={cx("flex size-8 shrink-0 items-center justify-center rounded-control border", on ? "border-line-strong bg-surface text-brand" : "border-line bg-canvas text-muted")}>
                      {icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body text-ink">
                        <Marked text={c.label} query={q} />
                      </span>
                      {c.detail && <span className="block truncate text-meta text-muted">{c.detail}</span>}
                    </span>
                    {c.hint && <span className="shrink-0 text-meta text-muted">{c.hint}</span>}
                    {on && <ActionIcon name="forward" className="size-4 shrink-0 text-faint" />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-canvas px-4 py-2 text-caption text-muted">
          <span>
            <kbd className="rounded-chip border border-line bg-surface px-1">↑</kbd> <kbd className="rounded-chip border border-line bg-surface px-1">↓</kbd> to move
          </span>
          <span>
            <kbd className="rounded-chip border border-line bg-surface px-1">Enter</kbd> to open
          </span>
          <span>
            <kbd className="rounded-chip border border-line bg-surface px-1">Esc</kbd> to close
          </span>
        </div>
      </div>
    </div>
  );
}
