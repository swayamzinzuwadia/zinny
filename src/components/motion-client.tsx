"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as React from "react";
import { Children, isValidElement, useState, useSyncExternalStore, type ComponentProps, type ComponentType, type ReactNode, type ViewTransitionProps } from "react";
import { MOTION, sheetKey, sheetMorphName, type SheetTarget } from "./motion-names";
import "./motion.css";

/*
 * Motion helpers (section 6.12), generalised from the team panel's data-motion.tsx. The rule:
 * nothing appears from nowhere. Only transform and opacity animate; with reduced motion only
 * opacity changes, in 100 ms, and nothing morphs (./motion.css). View transitions are an
 * enhancement: no state depends on them, and where the browser or the React in use has none
 * (tests), everything still works, it just doesn't move.
 */

function NoTransition({ children }: ViewTransitionProps) {
  return <>{children}</>;
}

/** React's <ViewTransition>, or a plain wrapper where there is none. */
export const ViewTransition: ComponentType<ViewTransitionProps> = (React as unknown as { ViewTransition?: ComponentType<ViewTransitionProps> }).ViewTransition ?? NoTransition;

/**
 * Tags the transition being started (inside startTransition) with a type, so the right motion
 * runs: `addTransitionType(MOTION.filter)` before reordering a list in place. Does nothing
 * where React has no view transitions.
 */
export function addTransitionType(type: string) {
  (React as unknown as { addTransitionType?: (t: string) => void }).addTransitionType?.(type);
}

const REDUCED = "(prefers-reduced-motion: reduce)";
const subscribeReduced = (change: () => void) => {
  const query = window.matchMedia?.(REDUCED);
  query?.addEventListener?.("change", change);
  return () => query?.removeEventListener?.("change", change);
};

/** Whether the person asked for less motion, now (false on the server). */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.(REDUCED).matches;
}

/**
 * Whether the person asked for less motion, following the setting as it changes. Then nothing
 * morphs: a morph's frame would jump to its new size and place at once, which is a cut, not a
 * fade. False while rendering on the server.
 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, prefersReducedMotion, () => false);
}

/**
 * One half of a morph: the same `name` (from `morphName`) on a row and on its page makes one
 * grow into the other. With reduced motion there is no name, and the page simply fades. (A
 * boundary whose name comes or goes is a new one, as React expects names to stay put.)
 */
export function Morph({ name, children }: { name: string; children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <ViewTransition key={reduced ? "still" : "named"} name={reduced ? undefined : name} share="morph" default="none">
      {children}
    </ViewTransition>
  );
}

/**
 * A link that loads its page the moment the pointer, a finger or focus reaches it, so the page
 * is ready when the click lands and the row can grow straight into it. `direction="close"` on
 * the way back.
 */
export function MorphLink({
  direction = "open",
  types,
  onPointerEnter,
  onFocus,
  onTouchStart,
  ...props
}: Omit<ComponentProps<typeof Link>, "prefetch" | "transitionTypes"> & { direction?: "open" | "close" | "none"; types?: string[] }) {
  const [warm, setWarm] = useState(false);
  return (
    <Link
      {...props}
      prefetch={warm}
      transitionTypes={[...(direction === "none" ? [] : [MOTION[direction]]), ...(types ?? [])]}
      onPointerEnter={(e) => {
        setWarm(true);
        onPointerEnter?.(e);
      }}
      onFocus={(e) => {
        setWarm(true);
        onFocus?.(e);
      }}
      onTouchStart={(e) => {
        setWarm(true);
        onTouchStart?.(e);
      }}
    />
  );
}

/** How a list item moves: only when a filter, sort or page changed (MOTION.filter). */
const MOVE = {
  update: { [MOTION.filter]: "move", default: "none" },
  enter: { [MOTION.filter]: "pop", default: "none" },
  exit: { [MOTION.filter]: "pop", default: "none" },
  default: "none",
} as const;

/** One item of a list that moves: give it a stable `key` (the record's id). */
export function MoveItem({ children }: { children: ReactNode }) {
  return <ViewTransition {...MOVE}>{children}</ViewTransition>;
}

/**
 * A list whose items glide to their new places when it is filtered or sorted, while arriving
 * and leaving items scale from 0.98 and fade (200 ms). Every child needs a key.
 */
export function MoveList({ children }: { children: ReactNode }) {
  return <>{Children.map(children, (child) => (isValidElement(child) ? <MoveItem key={child.key ?? undefined}>{child}</MoveItem> : child))}</>;
}

/** Whether the address has this sheet open, with the same parameters. */
export function sheetIsOpen(params: URLSearchParams | null | undefined, target: SheetTarget): boolean {
  if (!params || params.get("sheet") !== target.sheet) return false;
  return Object.entries(target.params ?? {}).every(([k, v]) => params.get(k) === v);
}

/**
 * The button a sheet grows from and folds back into. While its sheet is closed it carries the
 * sheet's view-transition name; when the sheet opens, the name moves to the sheet, so the
 * button grows into it (and back again on the way out). `target` is the sheet it opens; a
 * menu sets it when one of its items is chosen. `opener` is the button's own key (the
 * `data-sheet-return` it passes to `openSheet`): it goes into the name, so only the button that
 * was used pairs with the sheet, and two buttons for one sheet never share a name. With
 * reduced motion there is no name: the sheet fades in on its own.
 */
export function SheetMorph({ target, opener, children }: { target?: SheetTarget | null; opener?: string | null; children: ReactNode }) {
  const params = useSearchParams();
  const reduced = useReducedMotion();
  const key = target ? sheetKey(target.sheet, target.params) : null;
  const named = !reduced && !!key && !!target && !sheetIsOpen(params, target);
  return (
    <ViewTransition key={named ? `to-${key}` : "plain"} name={named ? sheetMorphName(key, opener) : undefined} share="sheet-morph" default="none">
      {children}
    </ViewTransition>
  );
}
