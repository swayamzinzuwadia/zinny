"use client";

import { useCallback, useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Popup } from "./popup";
import { cx } from "./ui";

/**
 * A button that opens a small panel beside it: the page header's "About these numbers" and the
 * tabs' More, until part 4's Menu. The panel is drawn by Popup, so it stays on the screen and
 * no scrolling row can clip it. Escape, a click outside it, or following a link inside it
 * closes it, and the keyboard brings focus back to the button.
 *
 * On opening, focus moves to the panel's first link or button, or to the panel itself when it
 * only has words, so a screen reader reads it out. Give `label` to make the panel a small
 * dialog with that name.
 */
export function Popover({
  trigger,
  className,
  label,
  align = "start",
  panelClassName,
  children,
}: {
  /** What the button shows. Inside it, `group-aria-expanded:` styles follow the panel. */
  trigger: ReactNode;
  className?: string;
  label?: string;
  align?: "start" | "end";
  panelClassName?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const el = panel.current;
    const first = el?.querySelector<HTMLElement>("a[href], button:not([disabled]), input");
    (first ?? el)?.focus({ preventScroll: true });
  }, [open]);

  function followLink(e: MouseEvent<HTMLDivElement>) {
    if (e.target instanceof Element && e.target.closest("a[href]")) close(false);
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.preventDefault();
            close(true);
          }
        }}
        className={cx("group", className)}
      >
        {trigger}
      </button>
      {open && (
        <Popup anchor={button} onClose={close} align={align} className={panelClassName}>
          <div ref={panel} id={id} tabIndex={-1} role={label ? "dialog" : undefined} aria-label={label} onClick={followLink} className="outline-none">
            {children}
          </div>
        </Popup>
      )}
    </>
  );
}
