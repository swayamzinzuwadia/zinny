"use client";

import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { cx } from "../ui";
import { ChartTooltip, HEIGHTS, useMeasuredWidth, type ChartPoint, type ChartSize } from "./chart-card";
import { axisLabel, labelledIndexes, niceTicks, type ChartUnit } from "./scale";

/*
 * The drawing both charts share, in plain SVG at the measured width (so text never
 * stretches): gridlines in `line`, axis labels in meta, muted, the current period's label in
 * ink, a hover band or guide, and the tooltip. Arrow keys move through the periods when the
 * chart has focus; Escape lets go.
 */

export type Geometry = {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** One period's share of the width. */
  slot: number;
  /** The centre of period `i`. */
  x: (i: number) => number;
  /** The height of a value. */
  y: (v: number) => number;
  active: number;
  current: number;
};

const PAD_TOP = 8;
const PAD_BOTTOM = 28;
const PAD_RIGHT = 8;
/** Roughly the width of a meta-size figure, for the axis labels' column. */
const CHAR = 7.5;

export function Plot({
  title,
  data,
  unit,
  size,
  currentKey,
  previousLabel,
  empty,
  edgeToEdge,
  marks,
}: {
  title: string;
  data: ChartPoint[];
  unit: ChartUnit;
  size: ChartSize;
  currentKey?: string;
  previousLabel?: string;
  empty: string;
  /** Lines run from edge to edge; bars sit in the middle of their period. */
  edgeToEdge?: boolean;
  marks: (g: Geometry) => ReactNode;
}) {
  const [box, measured] = useMeasuredWidth();
  const [active, setActive] = useState(-1);
  const width = measured ?? 640;
  const height = HEIGHTS[size];
  const n = data.length;
  const current = currentKey ? data.findIndex((d) => d.key === currentKey) : -1;
  const max = Math.max(0, ...data.map((d) => Math.max(d.value, d.previous ?? 0)));
  const ticks = niceTicks(max, size === "small" ? 2 : 4);
  const domain = ticks[ticks.length - 1] || 1;
  const left = Math.round(Math.max(...ticks.map((t) => axisLabel(t, unit).length)) * CHAR + 12);
  const right = width - PAD_RIGHT;
  const plotW = Math.max(1, right - left);
  const bottom = height - PAD_BOTTOM;
  const plotH = bottom - PAD_TOP;
  const slot = n ? plotW / n : plotW;
  const x = (i: number) => (edgeToEdge ? (n <= 1 ? left + plotW / 2 : left + 6 + ((plotW - 12) * i) / (n - 1)) : left + slot * (i + 0.5));
  const y = (v: number) => bottom - (Math.max(0, v) / domain) * plotH;
  const g: Geometry = { width, height, left, right, top: PAD_TOP, bottom, slot, x, y, active, current };
  const labels = labelledIndexes(n, plotW / 64, current);
  const nothing = max === 0;

  function pick(e: PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / (rect.width || 1)) * width;
    if (px < left - 4 || px > right + 4 || !n) return setActive(-1);
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    setActive(best);
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!n) return;
    const next =
      e.key === "ArrowRight" ? Math.min(n - 1, active < 0 ? (current >= 0 ? current : 0) : active + 1) : e.key === "ArrowLeft" ? Math.max(0, active < 0 ? (current >= 0 ? current : n - 1) : active - 1) : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (e.key === "Escape") return setActive(-1);
    if (next === null) return;
    e.preventDefault();
    setActive(next);
  }

  const summary = nothing ? `${title}: ${empty}` : `${title}, ${n} periods. Use the arrow keys to read each one, or show it as a table.`;

  return (
    <div
      ref={box}
      tabIndex={0}
      role="group"
      aria-label={summary}
      onKeyDown={onKey}
      onBlur={() => setActive(-1)}
      className="relative w-full rounded-chip outline-offset-4"
      style={{ height }}
    >
      <svg
        role="img"
        aria-label={summary}
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMinYMin meet"
        className={cx("block overflow-visible transition-opacity duration-200 motion-reduce:transition-none", measured ? "opacity-100" : "opacity-0")}
        onPointerMove={pick}
        onPointerLeave={() => setActive(-1)}
      >
        {/* Gridlines and the axis */}
        {(nothing ? [0] : ticks).map((t) => (
          <g key={t}>
            <line x1={left} x2={right} y1={y(t)} y2={y(t)} className={t === 0 ? "stroke-line-strong" : "stroke-line"} strokeWidth={1} shapeRendering="crispEdges" />
            {!nothing && (
              <text x={left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted text-meta tabular-nums">
                {axisLabel(t, unit)}
              </text>
            )}
          </g>
        ))}
        {/* The period under the pointer */}
        {active >= 0 && !edgeToEdge && <rect x={left + slot * active} y={PAD_TOP} width={slot} height={plotH} rx={6} className="fill-sunken/70" />}
        {active >= 0 && edgeToEdge && <line x1={x(active)} x2={x(active)} y1={PAD_TOP} y2={bottom} className="stroke-line-strong" strokeWidth={1} />}
        {nothing ? (
          <text x={left + plotW / 2} y={PAD_TOP + plotH / 2} textAnchor="middle" className="fill-muted text-body">
            {empty}
          </text>
        ) : (
          marks(g)
        )}
        {/* Period labels: every nth, with the current one always labelled */}
        {data.map((d, i) =>
          labels.has(i) ? (
            <text
              key={d.key}
              x={x(i)}
              y={height - 8}
              textAnchor={edgeToEdge && i === 0 ? "start" : edgeToEdge && i === n - 1 ? "end" : "middle"}
              className={cx("text-meta", i === current ? "fill-ink font-medium" : "fill-muted")}
            >
              {d.label}
            </text>
          ) : null,
        )}
      </svg>
      {active >= 0 && data[active] && !nothing && <ChartTooltip x={x(active)} width={width} point={data[active]} unit={unit} previousLabel={previousLabel} current={active === current} />}
    </div>
  );
}
