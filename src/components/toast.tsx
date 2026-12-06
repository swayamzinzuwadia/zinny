"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ActionIcon } from "./action-icons";
import { buttonClass, cx, iconButtonClass } from "./ui";
import "./motion.css";

/*
 * Toasts (section 6.8): a success message, 360 px at the bottom right (bottom centre, full
 * width minus 32, on phones), for 5 s. It pauses while the pointer or focus is on it, offers
 * Undo where the service can undo, and is read out politely. Successes only: an error stays
 * next to what caused it.
 *
 *   toast("Saved Riya Sharma's details.")
 *   toast("Batch archived.", { undo: () => restore(id) })
 *
 * `toast()` works from any client component, for example after a server action returns; a
 * <ToastProvider /> on the page (later, in the shell) shows them.
 */

export const TOAST_DURATION = 5000;
/** How many show at once; older ones leave as new ones arrive. */
const MAX_SHOWN = 3;
/** The leaving animation (150 ms) before a toast is removed. */
const LEAVE_MS = 150;

export type ToastOptions = {
  /** Shows an Undo button that runs this, then closes the toast. Only where the service supports it. */
  undo?: () => unknown;
  /** The undo button's label: "Undo". */
  undoLabel?: string;
  /** How long it stays, in milliseconds: 5 s. */
  duration?: number;
};

type Item = { id: string; message: string; undo?: () => unknown; undoLabel: string; duration: number; at: number; leaving: boolean };

let items: Item[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => items;
const EMPTY: Item[] = [];

/** Shows a success toast. Returns its id, for `dismissToast`. */
export function toast(message: string, opts: ToastOptions = {}): string {
  const id = `toast-${++seq}`;
  const next: Item = { id, message, undo: opts.undo, undoLabel: opts.undoLabel ?? "Undo", duration: opts.duration ?? TOAST_DURATION, at: Date.now(), leaving: false };
  const live = items.filter((t) => !t.leaving);
  // The oldest leaves when a fourth arrives.
  const over = live.length + 1 - MAX_SHOWN;
  const leaving = new Set(over > 0 ? live.slice(0, over).map((t) => t.id) : []);
  items = [...items.map((t) => (leaving.has(t.id) ? { ...t, leaving: true } : t)), next];
  for (const gone of leaving) setTimeout(() => remove(gone), LEAVE_MS);
  emit();
  return id;
}

function remove(id: string) {
  const before = items.length;
  items = items.filter((t) => t.id !== id);
  if (items.length !== before) emit();
}

/** Closes a toast early, with its leaving animation. */
export function dismissToast(id: string) {
  if (!items.some((t) => t.id === id && !t.leaving)) return;
  items = items.map((t) => (t.id === id ? { ...t, leaving: true } : t));
  emit();
  setTimeout(() => remove(id), LEAVE_MS);
}

/** The same `toast`, for components that prefer a hook. */
export function useToast() {
  return toast;
}

/** Which mounted provider shows the toasts: the first one, so two never show the same toast. */
let owner: string | null = null;
const owners = new Set<() => void>();

/**
 * Shows the toasts. Put one on a page (later, in the shell); a second one stays quiet. It can
 * wrap the page (`<ToastProvider>{children}</ToastProvider>`) or stand alone.
 */
export function ToastProvider({ children }: { children?: ReactNode }) {
  const me = useId();
  const [mine, setMine] = useState(false);
  useEffect(() => {
    const claim = () => {
      if (owner === null) owner = me;
      setMine(owner === me);
    };
    owners.add(claim);
    claim();
    return () => {
      owners.delete(claim);
      if (owner === me) {
        owner = null;
        owners.forEach((c) => c());
      }
    };
  }, [me]);
  return (
    <>
      {children}
      {mine && <ToastRegion />}
    </>
  );
}

/**
 * The toasts' live region. It is drawn straight on the page body, marked `data-stay-live`: while
 * a sheet, dialog or the palette is open everything else on the body goes inert, and a toast
 * raised then (a sheet's form saved) must still be read out and its Undo still pressed.
 * Mounted only in the browser (the provider claims it in an effect), so `document` is there.
 */
function ToastRegion() {
  const all = useSyncExternalStore(subscribe, snapshot, () => EMPTY);
  // Toasts raised long before a region was on the page are out of date: drop them.
  useEffect(() => {
    const now = Date.now();
    for (const t of items) if (now - t.at > t.duration + LEAVE_MS) remove(t.id);
  }, []);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      aria-label="Notifications"
      data-stay-live=""
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      className="pointer-events-none fixed inset-x-4 bottom-4 z-(--z-toast) flex flex-col items-stretch gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-90"
    >
      {all.map((t) => (
        <ToastCard key={t.id} item={t} paused={paused} />
      ))}
    </div>,
    document.body,
  );
}

function ToastCard({ item, paused }: { item: Item; paused: boolean }) {
  const left = useRef(item.duration);
  const started = useRef(0);
  useEffect(() => {
    if (paused || item.leaving) return;
    started.current = Date.now();
    const t = setTimeout(() => dismissToast(item.id), left.current);
    return () => {
      clearTimeout(t);
      left.current = Math.max(0, left.current - (Date.now() - started.current));
    };
  }, [paused, item.leaving, item.id]);

  return (
    <div
      data-toast={item.id}
      className={cx(
        "pointer-events-auto flex items-start gap-3 rounded-control border border-line bg-surface px-4 py-3 text-body text-ink shadow-pop",
        item.leaving ? "kit-rise-leave" : "kit-rise-enter",
      )}
    >
      <span aria-hidden className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-brand">
        <ActionIcon name="check" />
      </span>
      <p className="min-w-0 flex-1">{item.message}</p>
      {item.undo && (
        <button
          type="button"
          className={cx(buttonClass("quiet", "sm"), "-my-1.5 shrink-0")}
          onClick={() => {
            dismissToast(item.id);
            void item.undo?.();
          }}
        >
          <ActionIcon name="restore" />
          {item.undoLabel}
        </button>
      )}
      <button type="button" aria-label="Close" title="Close" className={cx(iconButtonClass("quiet", "sm"), "-my-1.5 -mr-2 shrink-0 text-muted")} onClick={() => dismissToast(item.id)}>
        <ActionIcon name="close" />
      </button>
    </div>
  );
}

/** For tests: forget every toast. */
export function resetToasts() {
  items = [];
  emit();
}
