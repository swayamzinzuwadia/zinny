import { formatCount } from "./format";
import { cx } from "./ui";

/*
 * Meter (section 6.8): use against a cap. A 6 px bar in brand; warn from 90%; danger above
 * 100%. The figures read "18 of 13", in tabular figures. With no cap, just the count.
 */

/** The tone a use against a cap reads in. */
export function meterTone(value: number, max: number): "brand" | "warn" | "danger" {
  if (max <= 0) return value > 0 ? "danger" : "brand";
  const ratio = value / max;
  return ratio > 1 ? "danger" : ratio >= 0.9 ? "warn" : "brand";
}

const FILL = { brand: "bg-brand", warn: "bg-warn", danger: "bg-danger" } as const;
const TEXT = { brand: "text-ink", warn: "text-warn", danger: "text-danger" } as const;

export function Meter({
  value,
  max,
  label,
  showLabel = true,
  unit,
  className,
}: {
  value: number;
  /** The cap. `null` when there is none: the count shows alone. */
  max: number | null;
  /** What is counted: "Students". Read out, and shown on the left unless `showLabel` is false. */
  label: string;
  showLabel?: boolean;
  /** After the figures: "students" in "18 of 13 students". */
  unit?: string;
  className?: string;
}) {
  if (!max)
    return (
      <span className={cx("text-body text-ink tabular-nums", className)}>
        {formatCount(value)}
        {unit ? ` ${unit}` : ""}
      </span>
    );
  const tone = meterTone(value, max);
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const figures = `${formatCount(value)} of ${formatCount(max)}${unit ? ` ${unit}` : ""}`;
  return (
    <div className={cx("w-full min-w-0", className)}>
      <div className="flex items-baseline justify-between gap-2 text-meta">
        {showLabel && <span className="truncate text-muted">{label}</span>}
        <span className={cx("font-medium whitespace-nowrap tabular-nums", showLabel && "ml-auto", TEXT[tone])}>{figures}</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={figures}
        className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-sunken"
      >
        <div data-tone={tone} className={cx("h-full rounded-full", FILL[tone])} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
