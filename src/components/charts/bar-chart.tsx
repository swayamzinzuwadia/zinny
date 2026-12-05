"use client";

import type { ReactNode } from "react";
import { cx } from "../ui";
import { ChartFrame, ChartTable, Legend, type ChartPoint, type ChartSize } from "./chart-card";
import { Plot } from "./plot";
import { topRoundedBar, type ChartUnit } from "./scale";

/**
 * A bar per period (section 6.8): 240 px tall (160 small), bars in brand at 85% with a 4 px
 * rounded top, the current period in gold, the previous period as a dashed `line-strong`
 * line. Axes in meta, muted; gridlines in `line`; a tooltip on hover or arrow keys; "Show as
 * a table" in the card's header.
 */
export function BarChart({
  title,
  hint,
  data,
  currentKey,
  unit = "count",
  size = "main",
  valueLabel = "Value",
  previousLabel,
  empty = "Nothing in this period yet",
  bare,
}: {
  title: string;
  hint?: ReactNode;
  data: ChartPoint[];
  /** The period that is now: gold. */
  currentKey?: string;
  unit?: ChartUnit;
  size?: ChartSize;
  /** The table's value column: "Enrolments". */
  valueLabel?: string;
  /** What the dashed line is: "Last year". */
  previousLabel?: string;
  /** Shown when every value is 0. */
  empty?: string;
  /** Without the card, inside a card of its own. */
  bare?: boolean;
}) {
  const withPrevious = data.some((d) => d.previous !== undefined);
  const hasCurrent = !!currentKey && data.some((d) => d.key === currentKey);
  return (
    <ChartFrame
      title={title}
      hint={hint}
      bare={bare}
      legend={
        hasCurrent || withPrevious ? (
          <Legend
            items={[
              { label: valueLabel, swatch: "bar" as const },
              ...(hasCurrent ? [{ label: "Now", swatch: "gold" as const }] : []),
              ...(withPrevious ? [{ label: previousLabel ?? "Previous period", swatch: "dashed" as const }] : []),
            ]}
          />
        ) : null
      }
      table={<ChartTable data={data} unit={unit} valueLabel={valueLabel} previousLabel={previousLabel} caption={title} />}
      chart={
        <Plot
          title={title}
          data={data}
          unit={unit}
          size={size}
          currentKey={currentKey}
          previousLabel={previousLabel}
          empty={empty}
          marks={(g) => {
            const bw = Math.max(2, Math.min(g.slot * 0.62, 48));
            const prev = data.map((d, i) => (d.previous === undefined ? null : `${g.x(i)},${g.y(d.previous)}`));
            return (
              <>
                {data.map((d, i) => {
                  const top = g.y(d.value);
                  const now = i === g.current;
                  return (
                    <path
                      key={d.key}
                      d={topRoundedBar(g.x(i) - bw / 2, top, bw, g.bottom - top)}
                      data-current={now || undefined}
                      data-tone={now ? "gold" : undefined}
                      className={cx("transition-[fill] duration-150 motion-reduce:transition-none", now ? "fill-gold" : i === g.active ? "fill-brand" : "fill-brand/85")}
                    />
                  );
                })}
                {withPrevious && <Dashed points={prev} />}
              </>
            );
          }}
        />
      }
    />
  );
}

/** The previous period: a dashed line through the points it has, broken where it has none. */
export function Dashed({ points }: { points: (string | null)[] }) {
  const runs: string[][] = [[]];
  for (const p of points) {
    if (p) runs[runs.length - 1].push(p);
    else if (runs[runs.length - 1].length) runs.push([]);
  }
  return (
    <>
      {runs
        .filter((r) => r.length > 0)
        .map((r, i) =>
          r.length === 1 ? (
            <circle key={i} cx={r[0].split(",")[0]} cy={r[0].split(",")[1]} r={2} className="fill-line-strong" />
          ) : (
            <polyline key={i} data-previous="" points={r.join(" ")} fill="none" className="stroke-line-strong" strokeWidth={2} strokeDasharray="4 4" strokeLinecap="round" strokeLinejoin="round" />
          ),
        )}
    </>
  );
}
