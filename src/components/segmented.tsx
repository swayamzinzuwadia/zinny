"use client";

import Link from "next/link";
import { useRef, type KeyboardEvent } from "react";
import { ActionIcon, type ActionIconName } from "./action-icons";
import { cx } from "./ui";

/*
 * Segmented (section 6.8): a 32 px pill-shaped track on `sunken`, the chosen item raised on
 * `surface` with `shadow-card`. For views of one thing: Week, Month and List. Give items
 * `href`s to switch through the address, or `onChange` to switch in place (arrow keys move
 * between items either way).
 */

export type SegmentedItem = { value: string; label: string; href?: string; icon?: ActionIconName };

export function Segmented({ label, items, value, onChange }: { label: string; items: SegmentedItem[]; value: string; onChange?: (value: string) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const links = items.every((i) => i.href);

  function onKeyDown(e: KeyboardEvent) {
    const at = items.findIndex((i) => i.value === value);
    const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!by && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + by + items.length) % items.length;
    const els = track.current?.querySelectorAll<HTMLElement>("[data-segment]");
    els?.[next]?.focus();
    if (!links) onChange?.(items[next].value);
  }

  const item = (on: boolean) =>
    cx(
      "inline-flex h-7 min-w-0 items-center justify-center gap-1.5 rounded-full px-3 text-meta font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 motion-reduce:transition-none",
      on ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink",
    );

  return (
    <div
      ref={track}
      role={links ? "navigation" : "radiogroup"}
      aria-label={label}
      onKeyDown={onKeyDown}
      className="inline-flex h-8 max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-sunken p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {items.map((i) => {
        const on = i.value === value;
        const inner = (
          <>
            {i.icon && <ActionIcon name={i.icon} className="size-3.5 shrink-0" />}
            {i.label}
          </>
        );
        return links ? (
          <Link key={i.value} href={i.href!} data-segment="" aria-current={on ? "page" : undefined} tabIndex={on ? 0 : -1} className={item(on)} scroll={false}>
            {inner}
          </Link>
        ) : (
          <button key={i.value} type="button" data-segment="" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className={item(on)} onClick={() => onChange?.(i.value)}>
            {inner}
          </button>
        );
      })}
    </div>
  );
}
