"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import "./combobox.css";
import { DateField } from "./date-time-fields";
import { RANGE_PRESETS, rangeQuery, type RangeKey } from "./date-range";
import { TabStrip } from "./tab-strip";
import { cx } from "./ui";

/**
 * Picks a date range for the page it sits on. Presets are plain links, so they prefetch and
 * switch at once; the From and To fields apply as soon as both hold a real date. The choice
 * lives in the address (`?range=last-7-days` or `?from=…&to=…`), so a view can be shared.
 */
export function DateRangeFilter({
  basePath,
  active,
  today,
  keep = {},
}: {
  basePath: string;
  active: { key: RangeKey; from: string; to: string };
  /** The latest date that can be picked. */
  today: string;
  /** Other address parameters to carry along. */
  keep?: Record<string, string>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [from, setFrom] = useState(active.from);
  const [to, setTo] = useState(active.to);
  const [syncedTo, setSyncedTo] = useState(`${active.from}|${active.to}`);
  // The fields follow the range when a preset is clicked.
  if (syncedTo !== `${active.from}|${active.to}`) {
    setSyncedTo(`${active.from}|${active.to}`);
    setFrom(active.from);
    setTo(active.to);
  }

  const extra = Object.entries(keep)
    .map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("");
  const href = (query: string) => `${basePath}?${query}${extra}`;
  const bad = !!from && !!to && from > to;
  const custom = active.key === "custom";

  function apply(nextFrom: string, nextTo: string) {
    if (!nextFrom || !nextTo || nextFrom > nextTo) return;
    start(() => router.push(href(rangeQuery({ key: "custom", from: nextFrom, to: nextTo })), { scroll: false }));
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3" aria-busy={pending}>
      {/* A segmented control: the open range sits raised on the sunken track. On a phone it scrolls, with the open range in view. */}
      <TabStrip
        active={active.key}
        label="Date range"
        className="flex h-8 max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-sunken p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {RANGE_PRESETS.map((p) => {
          const on = active.key === p.key;
          return (
            <Link
              key={p.key}
              href={href(`range=${p.key}`)}
              scroll={false}
              aria-current={on ? "true" : undefined}
              className={cx(
                // The ring is drawn inside the pill: the track scrolls, so it would clip one outside.
                "flex h-7 shrink-0 items-center rounded-full px-3 text-meta font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 focus-visible:-outline-offset-2",
                on ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink",
              )}
            >
              {p.label}
            </Link>
          );
        })}
      </TabStrip>
      {/* While a custom range is the one applied, its fields sit on a brand-outlined band, as the open preset sits raised. */}
      <div
        role="group"
        aria-label="Custom date range"
        aria-current={custom ? "true" : undefined}
        className={cx(
          "-mx-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control px-2 py-1 ring-inset transition-[background-color,box-shadow] duration-150",
          custom && "bg-brand-tint ring-1 ring-brand",
        )}
      >
        <label className="flex items-center gap-2 text-meta font-medium text-muted">
          From
          <DateField
            value={from}
            max={to || today}
            required
            onChange={(e) => {
              setFrom(e.target.value);
              apply(e.target.value, to);
            }}
            className="h-8 w-36"
          />
        </label>
        <label className="flex items-center gap-2 text-meta font-medium text-muted">
          To
          <DateField
            value={to}
            min={from || undefined}
            max={today}
            required
            onChange={(e) => {
              setTo(e.target.value);
              apply(from, e.target.value);
            }}
            className="h-8 w-36"
          />
        </label>
        <span aria-hidden className={cx("size-4 rounded-full border-2 border-line border-t-brand [transition-property:opacity] duration-150", pending ? "cbx-spin opacity-100" : "opacity-0")} />
      </div>
      {bad && (
        <p role="alert" className="basis-full text-meta text-danger">
          The start date is after the end date. Pick a start on or before the end.
        </p>
      )}
    </div>
  );
}
