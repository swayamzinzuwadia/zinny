/**
 * Charts for both panels (section 6.8 of docs/v2/admin-redesign.md), in plain SVG:
 *
 *   <BarChart title="Enrolments per week" data={points} currentKey="2026-W49" valueLabel="Enrolments" />
 *   <LineChart title="Money through Zinny" data={points} unit="money" previousLabel="Last year" size="small" />
 *
 * A point is `{ key, label, value, display?, previous?, previousDisplay? }`; `unit` ("count",
 * "money" in paise, or "percent" as a fraction) formats the axis and anything without a
 * `display`. Every chart has "Show as a table" in its header.
 */
export { BarChart } from "./bar-chart";
export { LineChart } from "./line-chart";
export { ChartTable, HEIGHTS as CHART_HEIGHTS, type ChartPoint, type ChartSize } from "./chart-card";
export { axisLabel, fullLabel, niceTicks, type ChartUnit } from "./scale";
