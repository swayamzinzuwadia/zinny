import { MINUS, formatCount, formatMoney, formatPercent } from "../format";

/** What a chart's values are: counts, money in paise, or fractions (0.82 for 82%). */
export type ChartUnit = "count" | "money" | "percent";

/** A round top for the axis and 4 gridlines under it: 0, ¼, ½, ¾ and the top. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1, 2, 3, 4].slice(0, count + 1);
  const rough = max / count;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rough) ?? 10 * mag;
  return Array.from({ length: count + 1 }, (_, i) => Math.round(i * step * 1e6) / 1e6);
}

/** Short figures for an axis, Indian style: 950, 1.2K, 3.6L, 1.2Cr. */
function compact(n: number): string {
  const a = Math.abs(n);
  const sign = n < 0 ? MINUS : "";
  const one = (x: number) => (x >= 100 || Number.isInteger(x) ? String(Math.round(x)) : x.toFixed(1).replace(/\.0$/, ""));
  if (a >= 1e7) return `${sign}${one(a / 1e7)}Cr`;
  if (a >= 1e5) return `${sign}${one(a / 1e5)}L`;
  if (a >= 1e3) return `${sign}${one(a / 1e3)}K`;
  return `${sign}${one(a)}`;
}

/** An axis label: "1.2K", "₹3.6L", "82%". */
export function axisLabel(value: number, unit: ChartUnit): string {
  if (unit === "money") return `${value < 0 ? MINUS : ""}₹${compact(Math.abs(value) / 100)}`;
  if (unit === "percent") return formatPercent(value);
  return compact(value);
}

/** A value in full, for tooltips and the table: "1,234", "₹3,64,000", "82%". */
export function fullLabel(value: number, unit: ChartUnit): string {
  if (unit === "money") return formatMoney(value);
  if (unit === "percent") return formatPercent(value);
  return formatCount(value);
}

/** Which bars get an axis label: every nth, counting back from the current one so "now" always has its own. */
export function labelledIndexes(n: number, room: number, current: number): Set<number> {
  const most = Math.max(1, Math.floor(room));
  const step = Math.max(1, Math.ceil(n / most));
  const anchor = current >= 0 ? current : n - 1;
  const out = new Set<number>();
  for (let i = 0; i < n; i++) if ((((anchor - i) % step) + step) % step === 0) out.add(i);
  return out;
}

/** A bar with a 4 px rounded top (smaller when the bar is narrow or short), as a path. */
export function topRoundedBar(x: number, y: number, w: number, h: number, radius = 4): string {
  if (h <= 0 || w <= 0) return "";
  const r = Math.min(radius, w / 2, h);
  return `M${x},${y + h}V${y + r}A${r},${r} 0 0 1 ${x + r},${y}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${y + r}V${y + h}Z`;
}
