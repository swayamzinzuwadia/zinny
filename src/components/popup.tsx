"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cx } from "./ui";

const EDGE = 8;
const GAP = 6;

/**
 * The z-index popups open at: --z-pop on the page, and one above the sheet, dialog or palette
 * they were opened from, so a list or calendar never opens under the panel it belongs to.
 */
const LayerContext = createContext("var(--z-pop)");

/** Popups opened inside `children` stack above `z`, a CSS z-index such as "var(--z-sheet)". Sheet, Dialog and the palette use it. */
export function PopupLayer({ z, children }: { z: string; children: ReactNode }) {
  return <LayerContext.Provider value={`calc(${z} + 1)`}>{children}</LayerContext.Provider>;
}

/**
 * A popup opened from inside another one (the dropdown in "More filters", a calendar in a
 * panel) is drawn on the page body too, outside the older panel: each popup tells the one it
 * was opened from where it is, so a press in the newer one doesn't close the older one.
 */
type Nest = { add: (inside: (node: Node) => boolean) => () => void };
const NestContext = createContext<Nest | null>(null);

/**
 * A floating panel pinned to the control that opened it. It is drawn on the page body, so
 * no card, table or sidebar can clip it, and it opens upward when there's no room below.
 * `onClose(true)` means the keyboard closed it, so focus should go back to the control.
 * `align` lines its left ("start") or right ("end") edge up with the control's, and makes it
 * grow out of that corner. Opened inside a sheet or dialog it stacks above it (PopupLayer);
 * opened inside another popup, a press in it doesn't close that one.
 */
export function Popup({
  anchor,
  onClose,
  matchWidth,
  align,
  className,
  children,
}: {
  anchor: RefObject<HTMLElement | null>;
  onClose: (refocus: boolean) => void;
  matchWidth?: boolean;
  align?: "start" | "end";
  className?: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const layer = useContext(LayerContext);
  const parent = useContext(NestContext);
  // See-through, not hidden, until it is measured: a hidden panel can't take keyboard focus.
  const [place, setPlace] = useState<CSSProperties>({ top: 0, left: 0, opacity: 0 });

  // This panel, and the panels of the popups opened from inside it.
  const nested = useRef(new Set<(node: Node) => boolean>());
  const inside = useCallback((node: Node) => !!panel.current?.contains(node) || [...nested.current].some((within) => within(node)), []);
  useLayoutEffect(() => parent?.add(inside), [parent, inside]);
  const nest = useMemo<Nest>(
    () => ({
      add: (within) => {
        nested.current.add(within);
        return () => {
          nested.current.delete(within);
        };
      },
    }),
    [],
  );

  useLayoutEffect(() => {
    const put = (e?: Event) => {
      const a = anchor.current?.getBoundingClientRect();
      const el = panel.current;
      if (!a || !el || (e?.target instanceof Node && el.contains(e.target))) return;
      const wide = document.documentElement.clientWidth;
      const tall = window.innerHeight;
      const below = tall - a.bottom - GAP - EDGE;
      const above = a.top - GAP - EDGE;
      const height = el.scrollHeight + 2;
      const up = height > below && above > below;
      const room = up ? above : below;
      // Too tall for either side: cover the control rather than scroll the panel's own buttons away.
      const over = height > room && height <= tall - EDGE * 2;
      const side = align === "end" ? " right" : align === "start" ? " left" : "";
      const from = align === "end" ? a.right - el.offsetWidth : a.left;
      setPlace({
        left: Math.max(EDGE, Math.min(from, wide - el.offsetWidth - EDGE)),
        ...(over
          ? { top: tall - height - EDGE, transformOrigin: `bottom${side}` }
          : up
            ? { bottom: tall - a.top + GAP, transformOrigin: `bottom${side}` }
            : { top: a.bottom + GAP, transformOrigin: `top${side}` }),
        maxHeight: over ? height : room,
        ...(matchWidth ? { minWidth: a.width } : {}),
      });
    };
    put();
    window.addEventListener("resize", put);
    window.addEventListener("scroll", put, true);
    return () => {
      window.removeEventListener("resize", put);
      window.removeEventListener("scroll", put, true);
    };
  }, [anchor, matchWidth, align]);

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      const a = anchor.current;
      // A press in a popup opened from this one (its list, its calendar) is inside.
      if (inside(t) || a?.contains(t)) return;
      // The control's own label toggles it with the click that follows.
      if (t instanceof Element && a && t.closest("label")?.contains(a)) return;
      onClose(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [anchor, onClose, inside]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // Already handled inside: a list that closed itself, a popup opened from this one.
    if (e.defaultPrevented) return;
    if (e.key === "Escape") {
      // Marked as handled, not only stopped: a sheet or dialog underneath listens on the
      // document and leaves handled keys alone, whatever order the listeners run in.
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
    }
    // Keep Tab inside the panel: it sits at the end of the page, far from its control. A panel
    // with nothing to tab to hands focus back to its control.
    if (e.key === "Tab" && panel.current && !e.defaultPrevented) {
      const stops = [...panel.current.querySelectorAll<HTMLElement>("button:not([disabled]), input, a[href]")].filter((b) => b.tabIndex >= 0);
      if (stops.length === 0) {
        e.preventDefault();
        onClose(true);
        return;
      }
      const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
      if (document.activeElement === edge) {
        e.preventDefault();
        (e.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
      }
    }
  }

  return createPortal(
    <NestContext.Provider value={nest}>
      <PopupLayer z={layer}>
        <div ref={panel} data-popup="" onKeyDown={onKeyDown} style={{ ...place, zIndex: layer }} className={cx("pop-in fixed rounded-control border border-line bg-surface shadow-pop", className)}>
          {children}
        </div>
      </PopupLayer>
    </NestContext.Provider>,
    document.body,
  );
}

type FormValue = { value: string; start: string; changed: boolean };

/**
 * What a field holds once its starting value changes. Like a native field's default value: a
 * field nobody has changed follows the new start (a filter form the page draws again after
 * "Clear filters"), and a field someone has changed keeps what they picked.
 */
export function followStart(field: FormValue, start: string): FormValue {
  if (field.start === start) return field;
  return { value: field.changed ? field.value : start, start, changed: field.changed };
}

/**
 * The value of a custom control that sits on a hidden native field. Forms, validation and
 * change events all keep working through that field; this follows the form when it resets,
 * and follows a new `start` (the page's defaultValue) until someone changes the field.
 * Pair it with useSyncField, passing the third value it returns.
 */
export function useFormValue(field: RefObject<HTMLInputElement | HTMLSelectElement | null>, start: string) {
  const [state, setState] = useState<FormValue>({ value: start, start, changed: false });
  const [resets, setResets] = useState(0);
  // Adjusted while rendering, so the new value shows in the same paint as the new page.
  if (state.start !== start) setState(followStart(state, start));
  useEffect(() => {
    const form = field.current?.form;
    if (!form) return;
    const back = () => {
      setState({ value: start, start, changed: false });
      setResets((n) => n + 1);
    };
    form.addEventListener("reset", back);
    return () => form.removeEventListener("reset", back);
  }, [field, start]);
  /** Someone picked a value. */
  const change = useCallback((value: string) => setState((s) => ({ ...s, value, changed: true })), []);
  return [state.value, change, resets] as const;
}

/** A form reset moves the hidden field on its own; this puts it back on the shown value. */
export function useSyncField(field: RefObject<HTMLInputElement | HTMLSelectElement | null>, value: string, resets: number) {
  useLayoutEffect(() => {
    if (field.current && field.current.value !== value) field.current.value = value;
  }, [field, value, resets]);
}
