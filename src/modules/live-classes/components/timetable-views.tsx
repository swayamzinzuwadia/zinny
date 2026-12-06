/**
 * Live classes › Timetable's Week and Month views (admin redesign 4.4). Server components.
 * A chip shows the time, course · batch, the day number and topic, and the teacher; an extra
 * class has a dashed border and says Extra, a moved one says Moved here, and a cancelled or
 * moved-away class is struck through and muted. Each chip opens its class. Phones get the
 * same classes as a list by day.
 */
import Link from "next/link";
import type { CSSProperties } from "react";
import { formatDate, formatRange, formatTime } from "@/components/format";
import { cx } from "@/components/ui";
import { addDays, isoWeekday, toMinutes } from "../time";
import type { ClassRow } from "../timetable";

const HOUR_PX = 56;
const WEEKDAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The chip's second line: "Day 12 · Ratios", or the section. */
const planLine = (r: ClassRow) => [r.dayNumber ? `Day ${r.dayNumber}` : null, r.topic ?? r.section].filter(Boolean).join(" · ");
const isOff = (r: ClassRow) => r.kind === "cancelled" || r.kind === "moved";

/** A word for what is unusual about a class, if anything. */
function kindWord(r: ClassRow): string | null {
  if (r.kind === "extra") return "Extra";
  if (r.kind === "rescheduled") return "Moved here";
  if (r.kind === "cancelled") return "Cancelled";
  if (r.kind === "moved") return r.movedTo ? `Moved to ${formatDate(r.movedTo, { year: r.movedTo.slice(0, 4) !== r.date.slice(0, 4) })}` : "Moved";
  return null;
}

/** Read out in full: the chip itself truncates. */
function chipLabel(r: ClassRow) {
  return [
    formatRange(r.startTime, r.endTime),
    `${r.courseTitle} · ${r.batchName}`,
    planLine(r),
    r.teachers.join(", "),
    kindWord(r),
    r.facts?.state === "live" ? "Live now" : null,
  ]
    .filter(Boolean)
    .join(", ");
}

function chipClass(r: ClassRow) {
  return cx(
    "block overflow-hidden rounded-control border px-2 py-1.5 text-caption leading-snug transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
    isOff(r)
      ? "border-line bg-sunken text-muted line-through"
      : r.kind === "extra"
        ? "border-dashed border-brand/60 bg-brand-tint text-brand-strong hover:bg-brand-soft"
        : r.facts?.state === "ended"
          ? "border-line bg-surface text-muted hover:bg-canvas"
          : "border-brand/15 bg-brand-soft text-brand-strong hover:border-brand/40",
  );
}

/** One chip's words, from most to least important, so a short class still shows its time and name. */
function ChipBody({ r }: { r: ClassRow }) {
  const word = kindWord(r);
  return (
    <>
      <span className="flex items-center gap-1.5">
        {r.facts?.state === "live" && <span aria-hidden data-tone="gold" className="now-dot size-1.5 shrink-0 rounded-full bg-gold" />}
        <span className="tabular truncate">{formatRange(r.startTime, r.endTime)}</span>
        {word && !isOff(r) && <span className="ml-auto shrink-0 font-medium no-underline">{word}</span>}
      </span>
      <span className="block truncate font-medium">{r.courseTitle}</span>
      <span className="block truncate">{[r.batchName, r.dayNumber ? `Day ${r.dayNumber}` : null].filter(Boolean).join(" · ")}</span>
      {(r.topic ?? r.section) && <span className="block truncate opacity-80">{r.topic ?? r.section}</span>}
      {r.teachers.length > 0 && <span className="block truncate opacity-80">{r.teachers.join(", ")}</span>}
      {isOff(r) && word && <span className="block truncate">{word}</span>}
    </>
  );
}

function Chip({ r, href, className, style }: { r: ClassRow; href: string | null; className?: string; style?: CSSProperties }) {
  const label = chipLabel(r);
  return href && !isOff(r) ? (
    <Link href={href} className={cx(chipClass(r), className)} style={style} aria-label={label} title={label}>
      <ChipBody r={r} />
    </Link>
  ) : (
    <span className={cx(chipClass(r), className)} style={style} aria-label={label} title={label}>
      <ChipBody r={r} />
    </span>
  );
}

/** Lanes for one day's classes, so two at the same time sit side by side. */
function dayLanes(rows: ClassRow[]) {
  const ends: number[] = [];
  const placed = rows.map((r) => {
    let lane = ends.findIndex((end) => end <= toMinutes(r.startTime));
    if (lane === -1) lane = ends.length;
    ends[lane] = toMinutes(r.endTime);
    return { r, lane };
  });
  return { placed, lanes: Math.max(1, ends.length) };
}

/** The classes of the days given, by day, for phones (and the list beside the grids). */
export function DayAgenda({ days, rows, today, hrefFor, className }: { days: string[]; rows: ClassRow[]; today: string; hrefFor: (r: ClassRow) => string | null; className?: string }) {
  const withClasses = days.filter((d) => rows.some((r) => r.date === d));
  if (withClasses.length === 0) return <p className={cx("text-body text-muted", className)}>No classes in these days.</p>;
  return (
    <ol className={cx("space-y-4", className)}>
      {withClasses.map((d) => (
        <li key={d}>
          <h3 className={cx("mb-2 text-meta font-medium", d === today ? "text-brand-strong" : "text-muted")}>{d === today ? `Today, ${formatDate(d, { year: false })}` : formatDate(d, { style: "long" })}</h3>
          <ul className="space-y-2">
            {rows
              .filter((r) => r.date === d)
              .map((r) => (
                <li key={r.key}>
                  <Chip r={r} href={hrefFor(r)} className="px-3 py-2 text-meta" />
                </li>
              ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

/**
 * Week: an hour grid, Monday to Sunday, fitted to the week's classes (at least 8 am to 6 pm),
 * today's column tinted and the gold now line across it.
 */
export function WeekGrid({ from, rows, today, nowMin, hrefFor }: { from: string; rows: ClassRow[]; today: string; nowMin: number; hrefFor: (r: ClassRow) => string | null }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const starts = rows.map((r) => Math.floor(toMinutes(r.startTime) / 60));
  const ends = rows.map((r) => Math.ceil(toMinutes(r.endTime) / 60));
  const first = Math.min(8, ...starts);
  const last = Math.max(18, ...ends);
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const height = (last - first) * HOUR_PX;
  const y = (t: string) => ((toMinutes(t) - first * 60) / 60) * HOUR_PX;
  const showNow = days.includes(today) && nowMin >= first * 60 && nowMin <= last * 60;

  return (
    <>
      <DayAgenda days={days} rows={rows} today={today} hrefFor={hrefFor} className="md:hidden" />
      <div className="hidden overflow-x-auto rounded-card border border-line bg-surface shadow-card md:block">
        <div className="min-w-160">
          <div className="sticky top-0 z-10 grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b border-line-strong bg-sunken">
            <div />
            {days.map((d) => (
              <div key={d} className={cx("border-l border-line px-2 py-2 text-meta", d === today ? "bg-brand-soft font-medium text-brand-strong" : "text-muted")}>
                {WEEKDAY[isoWeekday(d) - 1]} <span className="tabular">{Number(d.slice(8))}</span>
                {d === today && <span className="sr-only"> (today)</span>}
              </div>
            ))}
          </div>
          <div className="relative grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]" style={{ height }}>
            <div className="relative" aria-hidden>
              {hours.map((h, i) => (
                <span key={h} className={cx("tabular absolute right-2 text-caption text-muted", i === 0 ? "top-1" : "-translate-y-1/2")} style={i === 0 ? undefined : { top: i * HOUR_PX }}>
                  {formatTime(`${String(h).padStart(2, "0")}:00`)}
                </span>
              ))}
            </div>
            {days.map((d) => {
              const { placed, lanes } = dayLanes(rows.filter((r) => r.date === d));
              return (
                <div key={d} className={cx("relative border-l border-line", d === today && "bg-brand-tint/40")}>
                  {hours.map((h, i) => (
                    <div key={h} aria-hidden className="absolute inset-x-0 border-t border-line/70" style={{ top: i * HOUR_PX }} />
                  ))}
                  <ol aria-label={formatDate(d, { style: "long" })} className="absolute inset-0">
                    {placed.map(({ r, lane }) => (
                      <li
                        key={r.key}
                        className="absolute px-0.5"
                        style={{ top: y(r.startTime) + 1, height: Math.max(24, y(r.endTime) - y(r.startTime) - 2), left: `${(lane / lanes) * 100}%`, width: `${100 / lanes}%` }}
                      >
                        <Chip r={r} href={hrefFor(r)} className="h-full" />
                      </li>
                    ))}
                  </ol>
                  {showNow && d === today && (
                    <div aria-hidden data-tone="gold" className="pointer-events-none absolute inset-x-0 z-10" style={{ top: ((nowMin - first * 60) / 60) * HOUR_PX }}>
                      <span className="absolute inset-x-0 h-0.5 -translate-y-1/2 bg-gold" />
                      <span className="now-dot absolute -left-1 size-2.5 -translate-y-1/2 rounded-full bg-gold" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}

/** Month: a grid of the month's weeks; each day lists up to 3 classes and opens its week for the rest. */
export function MonthGrid({
  month,
  days,
  rows,
  today,
  weekHref,
  hrefFor,
}: {
  month: string;
  days: string[];
  rows: ClassRow[];
  today: string;
  weekHref: (week: string) => string;
  hrefFor: (r: ClassRow) => string | null;
}) {
  const inMonth = (d: string) => d.slice(0, 7) === month;
  return (
    <>
      <DayAgenda days={days.filter(inMonth)} rows={rows} today={today} hrefFor={hrefFor} className="md:hidden" />
      <div className="hidden overflow-hidden rounded-card border border-line bg-surface shadow-card md:block">
        <div className="grid grid-cols-7 border-b border-line-strong bg-sunken">
          {WEEKDAY.map((w, i) => (
            <div key={w} className={cx("px-2 py-2 text-meta text-muted", i > 0 && "border-l border-line")}>
              {w}
            </div>
          ))}
        </div>
        <ol className="grid grid-cols-7">
          {days.map((d, i) => {
            const on = rows.filter((r) => r.date === d);
            const week = addDays(d, 1 - isoWeekday(d));
            return (
              <li key={d} className={cx("min-h-28 border-line p-1.5", i % 7 > 0 && "border-l", i >= 7 && "border-t", !inMonth(d) && "bg-canvas/60", d === today && "bg-brand-tint/40")}>
                <Link
                  href={weekHref(week)}
                  className={cx(
                    "tabular mb-1 inline-flex size-6 items-center justify-center rounded-chip text-meta hover:bg-brand-soft",
                    d === today ? "bg-brand font-medium text-canvas hover:bg-brand-strong" : inMonth(d) ? "text-ink" : "text-faint",
                  )}
                  aria-label={`Week of ${formatDate(week)}${d === today ? " (today)" : ""}`}
                >
                  {Number(d.slice(8))}
                </Link>
                <ul className="space-y-1">
                  {on.slice(0, 3).map((r) => (
                    <li key={r.key}>
                      <Chip r={r} href={hrefFor(r)} className="px-1.5 py-0.5 [&>span:nth-child(n+3)]:hidden" />
                    </li>
                  ))}
                </ul>
                {on.length > 3 && (
                  <Link href={weekHref(week)} className="mt-1 block rounded-chip px-1.5 text-caption font-medium text-brand hover:bg-brand-soft">
                    {on.length - 3} more
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </>
  );
}
