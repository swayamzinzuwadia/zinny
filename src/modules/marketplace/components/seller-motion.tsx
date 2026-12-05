"use client";

import { ViewTransition, createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ButtonLabel, buttonClass, cx, type ActionIconName, type ButtonVariant } from "@/components/ui";
import "./seller-motion.css";

/*
 * Motion for selling on the marketplace (admin redesign, part 1). Nothing appears from nowhere:
 * a form opens out of the button that asked for it and folds back into it, a seller's row grows
 * into its page, and "done" messages rise into the corner. With reduced motion, only opacity.
 */

const Close = createContext<(() => void) | null>(null);

/**
 * A button that opens its form in place: the button (with `actions` beside it, and `children`,
 * the read view the form changes) folds away and the form unfolds where it was, growing from the
 * button's corner. Cancel folds it back and puts focus on the button again. The form stays mounted
 * while closed, so what was typed survives a Cancel.
 */
export function OpenInPlace({
  label,
  icon,
  variant = "primary",
  actions,
  panel,
  children,
  startOpen = false,
}: {
  label: string;
  icon?: ActionIconName;
  variant?: ButtonVariant;
  actions?: ReactNode;
  panel: ReactNode;
  children?: ReactNode;
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const trigger = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const id = useId();
  // Focus follows the motion, but only when someone opens or closes the form: not on the first
  // render (or React's second, development-only run of it).
  const shown = useRef(open);
  useEffect(() => {
    if (shown.current === open) return;
    shown.current = open;
    // Into the form as it opens, back to its button as it closes.
    const t = setTimeout(() => {
      if (open) body.current?.querySelector<HTMLElement>("input:not([type=hidden]), textarea, select, button")?.focus({ preventScroll: true });
      else trigger.current?.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(t);
  }, [open]);
  // One box, so the spacing around it is the same open or closed.
  return (
    <Close.Provider value={() => setOpen(false)}>
      <div>
        <div className="seller-fold" data-open={!open} inert={open}>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <button ref={trigger} type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(true)} className={buttonClass(variant)}>
                <ButtonLabel icon={icon}>{label}</ButtonLabel>
              </button>
              {actions}
            </div>
            {children}
          </div>
        </div>
        <div id={id} ref={body} className="seller-fold seller-grow" data-open={open} inert={!open}>
          <div>{panel}</div>
        </div>
      </div>
    </Close.Provider>
  );
}

/**
 * A row of buttons where each opens its own form in place (Zinny's decisions): the row folds
 * away and the chosen form unfolds, growing from the button that was pressed. `actions` are
 * buttons that act at once (a form of their own), shown first in the row.
 */
export function ChoiceButtons({
  items,
  actions,
}: {
  items: { key: string; label: string; icon?: ActionIconName; variant?: ButtonVariant; panel: ReactNode }[];
  actions?: ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [origin, setOrigin] = useState(0);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const last = useRef<string | null>(null);
  const panels = useRef<HTMLDivElement>(null);
  const shown = useRef(open);
  useEffect(() => {
    if (shown.current === open) return;
    shown.current = open;
    const t = setTimeout(() => {
      if (open) panels.current?.querySelector<HTMLElement>(`[data-panel="${open}"] :is(input:not([type=hidden]), textarea, select, button)`)?.focus({ preventScroll: true });
      else if (last.current) triggers.current.get(last.current)?.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(t);
  }, [open]);
  return (
    <Close.Provider value={() => setOpen(null)}>
      <div>
        <div className="seller-fold" data-open={open === null} inert={open !== null}>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              {actions}
              {items.map((i) => (
                <button
                  key={i.key}
                  ref={(el) => {
                    if (el) triggers.current.set(i.key, el);
                  }}
                  type="button"
                  aria-expanded={open === i.key}
                  onClick={(e) => {
                    setOrigin(e.currentTarget.offsetLeft);
                    last.current = i.key;
                    setOpen(i.key);
                  }}
                  className={buttonClass(i.variant ?? "secondary")}
                >
                  <ButtonLabel icon={i.icon}>{i.label}</ButtonLabel>
                </button>
              ))}
            </div>
          </div>
        </div>
        <div ref={panels} style={{ "--seller-origin": `${origin}px` } as React.CSSProperties}>
          {items.map((i) => (
            <div key={i.key} data-panel={i.key} className="seller-fold seller-grow" data-open={open === i.key} inert={open !== i.key}>
              <div>{i.panel}</div>
            </div>
          ))}
        </div>
      </div>
    </Close.Provider>
  );
}

/** The form's Cancel: folds it back into the button that opened it. */
export function CancelButton({ children = "Cancel" }: { children?: ReactNode }) {
  const close = useContext(Close);
  return (
    <button type="button" onClick={() => close?.()} className={buttonClass("secondary")}>
      <ButtonLabel icon="close">{children}</ButtonLabel>
    </button>
  );
}

/**
 * What just happened, in the bottom corner: it rises in, stays 5 seconds, then fades. The
 * address loses its `done` so a refresh doesn't say it again.
 */
export function Toast({ message }: { message: string }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("done")) {
      url.searchParams.delete("done");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
    const t = setTimeout(() => setShown(false), 5000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div role="status" aria-live="polite" className="seller-toast" data-shown={shown}>
      <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-brand text-canvas">
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3.5 8.4 3 2.9 6-6.3" />
        </svg>
      </span>
      <span className="min-w-0">{message}</span>
      <button type="button" aria-label="Dismiss" onClick={() => setShown(false)} className="-mr-1 ml-1 grid size-7 shrink-0 place-items-center rounded-full text-muted hover:bg-canvas hover:text-ink">
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" />
        </svg>
      </button>
    </div>
  );
}

/** One half of a row-to-page pair: a seller's row in Zinny's list grows into its page and shrinks back into it. */
export function SellerMorph({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  return (
    <ViewTransition name={`seller-${id.replace(/[^a-zA-Z0-9]/g, "-")}`} share="seller-morph" default="none">
      <div className={cx(className)}>{children}</div>
    </ViewTransition>
  );
}

/** Rows that a filter shows, hides or reorders glide to their places, scaling and fading as they come and go. */
export function SellerRowMotion({ id, children }: { id: string; children: ReactNode }) {
  return (
    <ViewTransition name={`seller-row-${id.replace(/[^a-zA-Z0-9]/g, "-")}`} enter="seller-arrive" exit="seller-leave" update="seller-move" default="none">
      {children}
    </ViewTransition>
  );
}
