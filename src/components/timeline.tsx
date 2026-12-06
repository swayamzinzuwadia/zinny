import type { ReactNode } from "react";
import { ActionIcon } from "./action-icons";
import { formatDate, formatDateTime, formatRelative, formatTime } from "./format";
import type { Tone } from "./status";
import { cx } from "./ui";

/*
 * Timeline (section 6.8): what happened to a record, newest first. Each entry has who did it,
 * what they did, when (relative within 24 hours, with the full date in a tooltip), and an
 * optional before and after ("₹12,000" struck through, then "₹14,000").
 */

export type TimelineEntry = {
  id: string;
  /** Who: "Asha Admin", "Zinny system". */
  actor: string;
  /** What, as a phrase after the name: "changed the price". */
  action: ReactNode;
  at: Date;
  /** A badge or note after the action ("In support mode"). */
  tag?: ReactNode;
  before?: ReactNode;
  after?: ReactNode;
  /** A line of detail under it. */
  detail?: ReactNode;
  /** The dot's colour: brand for done, danger for refused, neutral otherwise. */
  tone?: Tone;
};

const DOT: Record<Tone, string> = {
  neutral: "bg-line-strong",
  brand: "bg-brand",
  gold: "bg-gold",
  info: "bg-info",
  warn: "bg-warn",
  danger: "bg-danger",
};

/** "2 h ago" within a day, then "3 Dec, 9:30 am"; the full date and time in the tooltip. */
function When({ at, now, timeZone }: { at: Date; now?: Date; timeZone?: string }) {
  const recent = Math.abs((now ?? new Date()).getTime() - at.getTime()) < 24 * 3_600_000;
  const text = recent ? formatRelative(at, { now, timeZone }) : `${formatDate(at, { year: "auto", now, timeZone })}, ${formatTime(at, { timeZone })}`;
  return (
    <time dateTime={at.toISOString()} title={formatDateTime(at, { timeZone })} className="text-meta whitespace-nowrap text-muted tabular-nums">
      {text}
    </time>
  );
}

export function Timeline({ entries, now, timeZone, empty = "Nothing has happened yet." }: { entries: TimelineEntry[]; now?: Date; timeZone?: string; empty?: ReactNode }) {
  if (entries.length === 0) return <p className="text-body text-muted">{empty}</p>;
  return (
    <ol className="relative">
      {entries.map((e, i) => (
        <li key={e.id} className="relative flex gap-3 pb-5 last:pb-0">
          {/* The line joining the dots, stopping at the last one. */}
          {i < entries.length - 1 && <span aria-hidden className="absolute top-4 bottom-0 left-1 w-px -translate-x-1/2 bg-line" />}
          <span aria-hidden className={cx("mt-1.5 size-2 shrink-0 rounded-full ring-4 ring-surface", DOT[e.tone ?? "neutral"])} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <p className="min-w-0 text-body text-ink">
                <span className="font-medium">{e.actor}</span> {e.action}
                {e.tag && <span className="ml-2 inline-flex align-middle">{e.tag}</span>}
              </p>
              <When at={e.at} now={now} timeZone={timeZone} />
            </div>
            {(e.before !== undefined || e.after !== undefined) && (
              <p className="mt-1 flex flex-wrap items-center gap-2 text-meta">
                {e.before !== undefined && (
                  <del className="text-muted decoration-faint">
                    <span className="sr-only">Before: </span>
                    {e.before}
                  </del>
                )}
                {e.before !== undefined && e.after !== undefined && <ActionIcon name="forward" className="size-3.5 shrink-0 text-faint" />}
                {e.after !== undefined && (
                  <ins className="text-ink no-underline">
                    <span className="sr-only">After: </span>
                    {e.after}
                  </ins>
                )}
              </p>
            )}
            {e.detail && <div className="mt-1 text-meta text-muted">{e.detail}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}
