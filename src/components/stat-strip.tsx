import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "./ui";

/*
 * StatStrip (section 6.8): one card holding 2 to 5 figures, divided by hairlines, each at
 * least 160 px wide (they wrap onto a second line on narrow screens). A figure has a label
 * (meta, muted, with its definition in a tooltip), a value (stat 24/28, tabular) and an
 * optional change (caption, with an arrow: brand when better, danger when worse, muted when
 * direction doesn't matter). A link makes the whole figure clickable.
 */

export type StatChange = {
  /** "12% on last month", "3 more than last week". */
  text: string;
  direction: "up" | "down" | "flat";
  /** Which direction is good. Leave it out where direction doesn't matter: the change stays muted. */
  better?: "up" | "down";
};

export type StatItem = {
  label: string;
  value: ReactNode;
  change?: StatChange;
  /** The metric's definition (6.11), shown in the label's tooltip. */
  definition?: string;
  /** Opens what the figure counts. */
  href?: string;
};

function Arrow({ direction }: { direction: StatChange["direction"] }) {
  if (direction === "flat")
    return (
      <svg aria-hidden viewBox="0 0 12 12" className="size-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <path d="M2.5 6h7" />
      </svg>
    );
  return (
    <svg aria-hidden viewBox="0 0 12 12" className={cx("size-3 shrink-0", direction === "down" && "rotate-180")} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9.5v-7M3 5.2 6 2.5l3 2.7" />
    </svg>
  );
}

function changeTone(c: StatChange) {
  if (!c.better || c.direction === "flat") return "text-muted";
  return c.direction === c.better ? "text-brand" : "text-danger";
}

/** A label with its definition in a tooltip that shows on hover and keyboard focus. */
function Defined({ label, definition, focusable }: { label: string; definition?: string; focusable: boolean }) {
  if (!definition) return <span className="truncate">{label}</span>;
  return (
    <span className="group/def relative inline-flex min-w-0">
      <span
        tabIndex={focusable ? 0 : undefined}
        className="cursor-help truncate rounded-chip underline decoration-faint decoration-dotted underline-offset-4"
        title={focusable ? undefined : definition}
      >
        {label}
      </span>
      <span
        role="tooltip"
        className="pointer-events-none absolute top-full left-0 z-(--z-pop) mt-2 w-64 max-w-[80vw] rounded-control border border-line bg-surface p-3 text-meta font-normal whitespace-normal text-ink opacity-0 shadow-pop transition-opacity duration-150 group-focus-within/def:opacity-100 group-hover/def:opacity-100 motion-reduce:transition-none"
      >
        {definition}
      </span>
    </span>
  );
}

export function StatStrip({ items, label }: { items: StatItem[]; /** Read out for the whole strip: "This month". */ label?: string }) {
  return (
    <div data-card="" role="group" aria-label={label} className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
      {/* Each figure draws the line on its left and top; the outer ones fall outside and are cut off. */}
      <dl className="-mt-px -ml-px flex flex-wrap">
        {items.map((s) => (
          <div
            key={s.label}
            className={cx("relative min-w-40 flex-1 basis-40 border-t border-l border-line px-5 py-4", s.href && "transition-colors duration-150 has-[a:hover]:bg-canvas")}
          >
            <dt className="flex min-w-0 items-center text-meta text-muted">
              {s.href ? (
                // The label's link stretches over the whole figure.
                <Link href={s.href} title={s.definition} className="truncate rounded-chip after:absolute after:inset-0 after:content-[''] hover:text-ink">
                  {s.label}
                </Link>
              ) : (
                <Defined label={s.label} definition={s.definition} focusable />
              )}
            </dt>
            <dd className="mt-1 truncate text-stat font-medium tracking-stat text-ink tabular-nums">{s.value}</dd>
            {s.change && (
              <dd className={cx("mt-1 flex items-center gap-1 text-caption font-medium tabular-nums", changeTone(s.change))}>
                <Arrow direction={s.change.direction} />
                <span className="truncate">{s.change.text}</span>
              </dd>
            )}
          </div>
        ))}
      </dl>
    </div>
  );
}
