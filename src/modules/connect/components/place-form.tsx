"use client";

import { createContext, useActionState, useContext, useEffect, useRef, type ReactNode } from "react";
import type { ActionState, FormAction } from "@/components/forms";
import { cx } from "@/components/ui";

type Placing = { one: (data: FormData) => void; all: (data: FormData) => void; last: ActionState };

const PlacingContext = createContext<Placing | null>(null);

/**
 * Holds the result of placing students for the whole Arrivals page. A student who has been
 * placed leaves the page, card and form with them, so the answer can't live in the form: it
 * lives here, above the list, and `PlacedNotice` shows it.
 */
export function PlacingProvider({ placeAction, placeAllAction, children }: { placeAction: FormAction; placeAllAction: FormAction; children: ReactNode }) {
  const [one, placeOne] = useActionState(placeAction, null);
  const [all, placeAll] = useActionState(placeAllAction, null);
  const last = (one?.at ?? 0) >= (all?.at ?? 0) ? one : all;
  return <PlacingContext.Provider value={{ one: placeOne, all: placeAll, last }}>{children}</PlacingContext.Provider>;
}

function usePlacing() {
  const ctx = useContext(PlacingContext);
  if (!ctx) throw new Error("PlaceForm must be inside PlacingProvider.");
  return ctx;
}

/** A form that places one student (`all` = false) or everyone with a suggestion. */
export function PlaceForm({ all = false, confirm, className, children }: { all?: boolean; confirm?: string; className?: string; children: ReactNode }) {
  const placing = usePlacing();
  return (
    <form
      action={all ? placing.all : placing.one}
      className={className}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {children}
    </form>
  );
}

/** What the last placing did, or why it was refused. */
export function PlacedNotice() {
  const { last } = usePlacing();
  const text = last?.error ?? last?.ok;
  const box = useRef<HTMLDivElement>(null);
  // Placing from a card far down the page: bring the answer into view, so a refusal is never missed.
  useEffect(() => {
    if (last?.at) box.current?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [last?.at]);
  return (
    <div ref={box} aria-live="polite" className="scroll-mt-6">
      {text && (
        <p key={last?.at} className={cx("pop-in rounded-xl px-4 py-3 text-[14px]", last?.error ? "bg-danger-soft text-danger" : "bg-brand-soft text-brand-strong")}>
          {text}
        </p>
      )}
    </div>
  );
}
