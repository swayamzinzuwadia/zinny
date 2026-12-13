import { useEffect, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";

/*
 * Keyboard and focus for things that sit over the page (sheets, dialogs, the palette): focus
 * goes in, Tab stays in, Escape closes the top one only, the page behind is inert, and focus
 * goes back to the button that opened it. Used by client components only.
 */

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(",");

/** The elements Tab can reach inside `root`, in order. Doesn't depend on layout, so it works in tests too. */
export function focusableIn(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && !el.closest("[hidden],[inert],[aria-hidden='true']"));
}

/** Keeps Tab and Shift+Tab inside `root`. Call from a keydown handler; returns whether it moved focus. */
export function trapTab(e: KeyboardEvent | ReactKeyboardEvent, root: HTMLElement): boolean {
  if (e.key !== "Tab") return false;
  const stops = focusableIn(root);
  if (stops.length === 0) {
    e.preventDefault();
    root.focus();
    return true;
  }
  const first = stops[0];
  const last = stops[stops.length - 1];
  const at = document.activeElement as HTMLElement | null;
  const inside = !!at && root.contains(at);
  if (e.shiftKey && (at === first || !inside || at === root)) {
    e.preventDefault();
    last.focus();
    return true;
  }
  if (!e.shiftKey && (at === last || !inside)) {
    e.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

/**
 * Makes everything on the page except `keep` (and `also`, such as a scrim drawn beside the
 * panel) inert: no clicks, no focus, hidden from screen readers. Elements marked
 * `data-stay-live` (the toasts) stay usable. Returns the undo.
 */
export function inertOthers(keep: Element, also: (Element | null | undefined)[] = []): () => void {
  const hosts = [keep, ...also].filter((el): el is Element => !!el).map((el) => (el.parentElement === document.body ? el : el.closest("body > *")));
  const changed: Element[] = [];
  for (const el of Array.from(document.body.children)) {
    if (hosts.includes(el) || el.hasAttribute("inert") || el.hasAttribute("data-stay-live") || el.tagName === "SCRIPT") continue;
    el.setAttribute("inert", "");
    changed.push(el);
  }
  return () => changed.forEach((el) => el.removeAttribute("inert"));
}

/** Open overlays, newest last: Escape and Tab belong to the top one. */
const stack: symbol[] = [];

export type ModalOptions = {
  /** Escape, or a click on the scrim. */
  onEscape: () => void;
  /** Where focus goes first; the first field (or the panel itself) when not given. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Where focus goes back to when it closes, when the element that had focus is gone. */
  returnFocus?: () => HTMLElement | null | undefined;
  /**
   * The overlay's other parts on the page body that must stay usable while the rest goes
   * inert: a scrim drawn beside the panel (the Sheet's), whose click closes it.
   */
  alsoLive?: RefObject<HTMLElement | null>[];
};

/**
 * Turns `ref` into a modal while it is mounted: focus moves in, Tab is trapped, Escape calls
 * `onEscape` (only for the top modal), the page behind is inert, and on unmount focus returns
 * to what had it before (or to `returnFocus()`). Keys something inside already handled
 * (`preventDefault`), and keys pressed in a popup opened from it, are left alone.
 *
 * Everything else on the page body goes inert, so a modal's own scrim must sit in the same
 * host element as its panel (as Dialog's does) or be named in `alsoLive` (as Sheet's is), or
 * clicks on it never arrive.
 */
export function useModal(ref: RefObject<HTMLElement | null>, { onEscape, initialFocus, returnFocus, alsoLive }: ModalOptions) {
  const escape = useRef(onEscape);
  const back = useRef(returnFocus);
  // What had focus before it opened. A ref, so React's development double run keeps it.
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    escape.current = onEscape;
    back.current = returnFocus;
  });

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const me = Symbol("modal");
    stack.push(me);
    const before = document.activeElement as HTMLElement | null;
    if (before && before !== document.body && !root.contains(before)) opener.current = before;
    const undoInert = inertOthers(root, (alsoLive ?? []).map((r) => r.current));

    const target = initialFocus?.current ?? focusableIn(root).find((el) => el.matches("input,select,textarea,[contenteditable='true']")) ?? root;
    target.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      // Handled already, by something inside: a menu, list or calendar closing itself.
      if (stack[stack.length - 1] !== me || e.defaultPrevented) return;
      // A popup opened from inside (drawn on the page body, outside the panel) keeps its own
      // keys while focus is in it: Escape closes it, not the sheet, and Tab stays in it.
      const at = document.activeElement;
      if (at && !root.contains(at) && at.closest("[data-popup]")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        escape.current();
      } else if (e.key === "Tab") trapTab(e, root);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      undoInert();
      const at = stack.indexOf(me);
      if (at >= 0) stack.splice(at, 1);
      // Once the overlay has really left the page (not on React's development re-run), and
      // after it, so the browser doesn't move focus again.
      queueMicrotask(() => {
        if (root.isConnected) return;
        const to = opener.current?.isConnected ? opener.current : back.current?.();
        to?.focus({ preventScroll: true });
      });
    };
    // Set up once per opening: the options are read through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
