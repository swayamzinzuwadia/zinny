"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Room left beside the open tab when it is scrolled into view, so it doesn't sit under the fade. */
const ROOM = 32;

/**
 * A row of tabs or pills that scrolls sideways when it doesn't fit, as on a phone. The open
 * one (`aria-current`) is scrolled into view, without moving the page, and an edge with more
 * beyond it fades out (`data-more`, styled in globals.css), so nothing is lost off screen.
 */
export function TabStrip({ active, label, className, children }: { active: string; label?: string; className?: string; children: ReactNode }) {
  const strip = useRef<HTMLElement>(null);

  // Scroll the open one into view when it changes; only the row moves, never the page.
  useEffect(() => {
    const el = strip.current;
    const open = el?.querySelector<HTMLElement>("[aria-current]");
    if (!el || !open) return;
    const box = el.getBoundingClientRect();
    const at = open.getBoundingClientRect();
    if (at.left < box.left) el.scrollLeft -= box.left - at.left + ROOM;
    else if (at.right > box.right) el.scrollLeft += at.right - box.right + ROOM;
  }, [active]);

  // Mark the edges with more beyond them, as it scrolls and as its size changes.
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const mark = () => {
      const start = el.scrollLeft > 1;
      const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      const more = start && end ? "both" : start ? "start" : end ? "end" : "";
      if (more) el.dataset.more = more;
      else delete el.dataset.more;
    };
    mark();
    el.addEventListener("scroll", mark, { passive: true });
    const sizes = new ResizeObserver(mark);
    sizes.observe(el);
    for (const child of el.children) sizes.observe(child);
    return () => {
      el.removeEventListener("scroll", mark);
      sizes.disconnect();
    };
  }, []);

  return (
    <nav ref={strip} aria-label={label} className={className ? `tab-strip ${className}` : "tab-strip"}>
      {children}
    </nav>
  );
}
