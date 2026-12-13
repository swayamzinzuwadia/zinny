"use client";

import type { ReactNode } from "react";
import { ChartFrame, ChartTable, Legend, type ChartPoint, type ChartSize } from "./chart-card";
import { Dashed } from "./bar-chart";
import { Plot } from "./plot";
import type { ChartUnit } from "./scale";

/**
 * A line through the periods (section 6.8): 240 px tall (160 small), the line in brand, the
 * current period's point in gold, the previous period as a dashed `line-strong` line. Axes in
 * meta, muted; gridlines in `line`; a tooltip on hover or arrow keys; "Show as a table" in
 * the card's header.
 */
export function LineChart({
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
  currentKey?: string;
  unit?: ChartUnit;
  size?: ChartSize;
  valueLabel?: string;
  previousLabel?: string;
  empty?: string;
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
              { label: valueLabel, swatch: "line" as const },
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
          edgeToEdge
          marks={(g) => {
            const line = data.map((d, i) => `${g.x(i)},${g.y(d.value)}`).join(" ");
            const prev = data.map((d, i) => (d.previous === undefined ? null : `${g.x(i)},${g.y(d.previous)}`));
            const dots = data.length <= 16;
            return (
              <>
                {withPrevious && <Dashed points={prev} />}
                <polyline data-series="" points={line} fill="none" className="stroke-brand" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                {data.map((d, i) => {
                  const now = i === g.current;
                  const on = i === g.active;
                  if (!now && !on && !dots) return null;
                  return (
                    <circle
                      key={d.key}
                      cx={g.x(i)}
                      cy={g.y(d.value)}
                      r={now ? 4.5 : on ? 4 : 2.5}
                      data-current={now || undefined}
                      data-tone={now ? "gold" : undefined}
                      className={now ? "fill-gold stroke-surface" : on ? "fill-brand stroke-surface" : "fill-surface stroke-brand"}
                      strokeWidth={now || on ? 2 : 1.5}
                    />
                  );
                })}
              </>
            );
          }}
        />
      }
    />
  );
}
