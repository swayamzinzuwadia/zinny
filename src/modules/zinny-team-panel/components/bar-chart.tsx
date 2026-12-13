/**
 * The panel's old column chart, now drawn by the kit's BarChart (`@/components/charts`):
 * brand bars at 85%, the current period in gold, a tooltip, and "Show as a table". It keeps
 * its old props for anything still using them; new screens use the kit's BarChart directly,
 * with its own card.
 */
import { BarChart as KitBarChart } from "@/components/charts";

export type Bar = { key: string; label: string; value: number; display: string; current?: boolean };

export function BarChart({ bars, title, height, emptyText }: { bars: Bar[]; title: string; height?: number; emptyText: string }) {
  const current = bars.find((b) => b.current)?.key;
  return (
    <KitBarChart
      bare
      title={title}
      size={height !== undefined && height < 200 ? "small" : "main"}
      currentKey={current}
      empty={emptyText}
      data={bars.map((b) => ({ key: b.key, label: b.label, value: b.value, display: b.display }))}
    />
  );
}
