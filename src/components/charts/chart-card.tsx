"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ButtonLabel, buttonClass, cx } from "../ui";
import { fullLabel, type ChartUnit } from "./scale";

/*
 * What every chart shares (section 6.8): the card, its header with "Show as a table" in the
 * same place on every chart, the table itself, the tooltip, and the chart's measured width.
 */

/** One period of a chart. */
export type ChartPoint = {
  key: string;
  /** The axis label: "Dec", "1 Dec". */
  label: string;
  value: number;
  /** The value in words, for the tooltip and the table; worked out from `unit` when left out. */
  display?: string;
  /** The same period last time, drawn as the dashed line. */
  previous?: number;
  previousDisplay?: string;
};

export const HEIGHTS = { main: 240, small: 160 } as const;

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
export type ChartSize = keyof typeof HEIGHTS;

/** The chart area's width, measured as it changes. `null` until it has been measured. */
export function useMeasuredWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => setWidth(Math.round(el.getBoundingClientRect().width) || null);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** The values as a table: the period, the value and, when there is one, the previous period. */
export function ChartTable({ data, unit, valueLabel, previousLabel, caption }: { data: ChartPoint[]; unit: ChartUnit; valueLabel: string; previousLabel?: string; caption: string }) {
  const withPrevious = data.some((d) => d.previous !== undefined);
  return (
    <div className="kit-fade-enter overflow-hidden rounded-control border border-line">
      <table className="w-full text-left text-body">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-sunken text-meta text-muted">
          <tr>
            <th scope="col" className="h-10 border-b border-line-strong px-4 font-medium">
              Period
            </th>
            <th scope="col" className="h-10 border-b border-line-strong px-4 text-right font-medium">
              {valueLabel}
            </th>
            {withPrevious && (
              <th scope="col" className="h-10 border-b border-line-strong px-4 text-right font-medium">
                {previousLabel ?? "Previous period"}
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {data.map((d) => (
            <tr key={d.key}>
              <th scope="row" className="h-10 px-4 text-left font-normal text-ink">
                {d.label}
              </th>
              <td className="h-10 px-4 text-right text-ink tabular-nums">{d.display ?? fullLabel(d.value, unit)}</td>
              {withPrevious && <td className="h-10 px-4 text-right text-muted tabular-nums">{d.previous === undefined ? "—" : (d.previousDisplay ?? fullLabel(d.previous, unit))}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The card a chart sits in: its title (lead 500) with a hint, and "Show as a table" on the
 * right. `bare` leaves the card out, for a chart inside a card that already has a header; the
 * toggle then sits above the chart, on the right.
 */
export function ChartFrame({
  title,
  hint,
  bare,
  legend,
  chart,
  table,
}: {
  title: string;
  hint?: ReactNode;
  bare?: boolean;
  legend?: ReactNode;
  chart: ReactNode;
  table: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  const id = useId();
  const toggle = (
    <button type="button" aria-controls={id} aria-pressed={asTable} className={buttonClass("quiet", "sm")} onClick={() => setAsTable((t) => !t)}>
      <ButtonLabel>{asTable ? "Show as a chart" : "Show as a table"}</ButtonLabel>
    </button>
  );
  const body = (
    <div id={id}>
      {asTable ? table : chart}
      {!asTable && legend}
    </div>
  );
  if (bare)
    return (
      <figure className="min-w-0">
        <figcaption className="sr-only">{title}</figcaption>
        <div className="-mt-1 mb-2 flex justify-end">{toggle}</div>
        {body}
      </figure>
    );
  return (
    <figure data-card="" className="min-w-0 rounded-card border border-line bg-surface p-5 shadow-card">
      <div className="mb-4 flex items-start justify-between gap-3">
        {/* The title wraps rather than truncate: on a phone the toggle leaves it little room. */}
        <figcaption className="min-w-0">
          <span className="block text-balance text-lead font-medium text-ink">{title}</span>
          {hint && <span className="block text-meta text-muted">{hint}</span>}
        </figcaption>
        <div className="-my-1 -mr-3 shrink-0">{toggle}</div>
      </div>
      {body}
    </figure>
  );
}

/** A legend's entries: the current period, the previous one, and any series. */
export function Legend({ items }: { items: { label: string; swatch: "bar" | "gold" | "line" | "dashed" }[] }) {
  return (
    <ul className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-muted">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-2">
          {i.swatch === "dashed" ? (
            <svg aria-hidden width="18" height="4" className="shrink-0">
              <line x1="0" x2="18" y1="2" y2="2" className="stroke-line-strong" strokeWidth="2" strokeDasharray="4 3" />
            </svg>
          ) : i.swatch === "line" ? (
            <svg aria-hidden width="18" height="4" className="shrink-0">
              <line x1="0" x2="18" y1="2" y2="2" className="stroke-brand" strokeWidth="2" />
            </svg>
          ) : (
            <span aria-hidden className={cx("size-2.5 shrink-0 rounded-sm", i.swatch === "gold" ? "bg-gold" : "bg-brand/85")} />
          )}
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/** The tooltip over the active point: on surface, with shadow-pop. */
export function ChartTooltip({ x, width, point, unit, previousLabel, current }: { x: number; width: number; point: ChartPoint; unit: ChartUnit; previousLabel?: string; current?: boolean }) {
  // Kept inside the chart: it flips to the left of the point near the right edge.
  const left = Math.min(Math.max(x, 80), Math.max(80, width - 80));
  return (
    <div role="status" className="pointer-events-none absolute top-0 z-(--z-pop) -translate-x-1/2 rounded-control border border-line bg-surface px-3 py-2 text-meta whitespace-nowrap shadow-pop" style={{ left }}>
      <div className="text-muted">
        {point.label}
        {current ? " (now)" : ""}
      </div>
      <div className="text-body font-medium text-ink tabular-nums">{point.display ?? fullLabel(point.value, unit)}</div>
      {point.previous !== undefined && (
        <div className="text-muted tabular-nums">
          {previousLabel ?? "Previous period"}: {point.previousDisplay ?? fullLabel(point.previous, unit)}
        </div>
      )}
    </div>
  );
}
