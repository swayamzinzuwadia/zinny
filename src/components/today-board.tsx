import Link from "next/link";
import type { ReactNode } from "react";
import type { DashboardData } from "@/server/services/dashboard";
import { formatDate, formatMoney, formatRange, formatTime } from "./format";
import { cx } from "./ui";

/*
 * The "now" board (admin redesign 6.7 and 6.8): brand-deep, the day as the title, one summary
 * line, and the day's classes on one timeline with the gold now line. Home and Live classes ›
 * Today both draw it; each class opens its class (today's register until part 8 brings the
 * class page). With no class today it folds to the title and a line.
 */

const LANE_H = 76;

/** Where a block sits on the day: over, live now, the next one, or later. */
export type BoardState = "past" | "live" | "next" | "later";

/** One class on the board. */
export type BoardBlock = {
  key: string;
  /** "09:00". */
  startTime: string;
  endTime: string;
  /** Course title. */
  title: string;
  /** "Weekday morning, 24 students". */
  detail: string;
  state: BoardState;
  /** The class it opens. */
  href: string | null;
};

/** Above this many batches in a day the timeline would be a wall: the board shows only what is on now. */
export const BOARD_MAX_BATCHES = 12;

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Stack overlapping classes into lanes so blocks never sit on top of each other. */
function lanes<T extends { startTime: string; endTime: string }>(items: T[]): (T & { lane: number })[] {
  const ends: number[] = [];
  return [...items]
    .sort((a, b) => toMin(a.startTime) - toMin(b.startTime) || toMin(a.endTime) - toMin(b.endTime))
    .map((s) => {
      let lane = ends.findIndex((end) => end <= toMin(s.startTime));
      if (lane === -1) lane = ends.length;
      ends[lane] = toMin(s.endTime);
      return { ...s, lane };
    });
}

/** Each class's place in the day at `nowMin`: over, live, the first one still to come (next), or later. */
export function boardStates<T extends { startTime: string; endTime: string }>(items: T[], nowMin: number): (T & { state: BoardState })[] {
  let nextMarked = false;
  return [...items]
    .sort((a, b) => toMin(a.startTime) - toMin(b.startTime))
    .map((s) => {
      let state: BoardState = toMin(s.endTime) <= nowMin ? "past" : toMin(s.startTime) <= nowMin ? "live" : "later";
      if (state === "later" && !nextMarked) {
        state = "next";
        nextMarked = true;
      }
      return { ...s, state };
    });
}

/** "6 classes today · 1 live now". */
export function boardSummary(blocks: Pick<BoardBlock, "state">[], extra: string[] = []): string {
  const live = blocks.filter((b) => b.state === "live").length;
  return [`${blocks.length} ${blocks.length === 1 ? "class" : "classes"} today`, live ? `${live} live now` : null, ...extra].filter(Boolean).join(" · ");
}

/**
 * The board itself. `nowOnly` (more than 12 batches in the day) swaps the timeline for a line of
 * what is live now and what comes next; the page's lists carry the rest.
 */
export function DayBoard({
  title,
  summary,
  blocks,
  nowMin,
  actions,
  empty,
  nowOnly = false,
  children,
}: {
  title: string;
  summary?: ReactNode;
  blocks: BoardBlock[];
  nowMin: number;
  actions?: ReactNode;
  /** The line under the title on a day without classes. */
  empty?: ReactNode;
  nowOnly?: boolean;
  /** Instead of the timeline (Home's money strip for accounts staff). */
  children?: ReactNode;
}) {
  const none = blocks.length === 0 && !children;
  return (
    <section className="on-dark relative overflow-hidden rounded-board bg-brand-deep text-canvas">
      <div className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-4 px-5 pt-5 sm:px-8 sm:pt-8">
        <div className="min-w-0">
          <h1 className="text-display font-semibold tracking-display">{title}</h1>
          {none ? empty && <p className="mt-1 text-body text-canvas/70">{empty}</p> : summary && <p className="mt-1 text-body text-canvas/70">{summary}</p>}
        </div>
        {actions}
      </div>
      {children ?? (none ? <div className="h-5 sm:h-8" /> : nowOnly ? <NowLine blocks={blocks} /> : <Timeline blocks={blocks} nowMin={nowMin} />)}
    </section>
  );
}

/** More than 12 batches today: what is live now, and the next class. */
function NowLine({ blocks }: { blocks: BoardBlock[] }) {
  const live = blocks.filter((b) => b.state === "live");
  const next = blocks.find((b) => b.state === "next");
  return (
    <div className="relative mt-5 flex flex-wrap items-center gap-2 px-5 pb-5 text-body sm:px-8 sm:pb-8">
      {live.length > 0 ? (
        <>
          <span className="inline-flex items-center gap-2 font-medium text-gold" data-tone="gold">
            <span aria-hidden className="now-dot size-2 rounded-full bg-gold" />
            Live now
          </span>
          {live.slice(0, 6).map((b) =>
            b.href ? (
              <Link key={b.key} href={b.href} className="rounded-chip bg-canvas/10 px-2.5 py-1 text-meta hover:bg-canvas/15">
                {b.title}, {b.detail}
              </Link>
            ) : (
              <span key={b.key} className="rounded-chip bg-canvas/10 px-2.5 py-1 text-meta">
                {b.title}, {b.detail}
              </span>
            ),
          )}
          {live.length > 6 && <span className="text-meta text-canvas/70">and {live.length - 6} more</span>}
        </>
      ) : (
        <span className="text-canvas/70">Nothing is live right now.</span>
      )}
      {next && (
        <span className="text-meta text-canvas/70">
          Next: {formatTime(next.startTime)}, {next.title}
        </span>
      )}
    </div>
  );
}

function hourLabel(h: number) {
  return formatTime(`${String(h % 24).padStart(2, "0")}:00`);
}

function Timeline({ blocks, nowMin }: { blocks: BoardBlock[]; nowMin: number }) {
  // Fit the rail to the day's classes (with an hour either side), but never less than 8 hours.
  const placed = lanes(blocks);
  let from = Math.max(0, Math.min(...placed.map((s) => Math.floor(toMin(s.startTime) / 60))) - 1);
  let to = Math.min(24, Math.max(...placed.map((s) => Math.ceil(toMin(s.endTime) / 60))) + 1);
  while (to - from < 8) {
    if (from > 6) from--;
    if (to - from < 8 && to < 23) to++;
    if (from <= 6 && to >= 23) break;
  }
  const span = (to - from) * 60;
  const pct = (min: number) => `${((min - from * 60) / span) * 100}%`;
  const laneCount = Math.max(1, ...placed.map((s) => s.lane + 1));
  const nowVisible = nowMin >= from * 60 && nowMin <= to * 60;
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);

  return (
    <div className="relative mt-5 overflow-x-auto px-5 pb-5 sm:px-8 sm:pb-8">
      {/* Fits a tablet beside the rail; only phones scroll the day sideways. */}
      <div className="relative min-w-140">
        <div className="relative h-5 text-caption text-canvas/50" aria-hidden>
          {hours.map((h, i) =>
            i % 2 === 0 || hours.length <= 10 ? (
              <span
                key={h}
                className={cx("tabular absolute whitespace-nowrap", i === 0 ? "" : i === hours.length - 1 ? "-translate-x-full" : "-translate-x-1/2")}
                style={{ left: pct(h * 60) }}
              >
                {hourLabel(h)}
              </span>
            ) : null,
          )}
        </div>
        <ol className="relative" style={{ height: laneCount * LANE_H + 8 }} aria-label="Today's classes">
          {hours.map((h) => (
            <li key={h} aria-hidden className="absolute top-0 bottom-0 w-px bg-canvas/10" style={{ left: pct(h * 60) }} />
          ))}
          {/* The now line runs behind the classes, so a live block's words stay clear of it. */}
          {nowVisible && (
            <li aria-hidden data-tone="gold" className="pointer-events-none absolute top-0 bottom-0" style={{ left: pct(nowMin) }}>
              <span className="absolute top-0 bottom-0 w-0.5 -translate-x-1/2 bg-gold" />
              <span className="now-dot absolute -top-1.5 size-3 -translate-x-1/2 rounded-full bg-gold" />
            </li>
          )}
          {placed.map((s) => {
            const width = `calc(${((toMin(s.endTime) - toMin(s.startTime)) / span) * 100}% - 6px)`;
            const live = s.state === "live";
            const body = (
              <>
                {live && (
                  <span data-tone="gold" className="absolute -top-2.5 left-3 rounded-chip bg-brand-deep px-2 text-caption font-medium text-gold">
                    Live now
                  </span>
                )}
                <span className="block truncate font-medium">{s.title}</span>
                <span className={cx("tabular block truncate", live ? "text-brand-deep/75" : s.state === "past" ? "text-canvas/40" : "text-canvas/65")}>
                  {formatRange(s.startTime, s.endTime)}
                </span>
                <span className={cx("block truncate", live ? "text-brand-deep/75" : s.state === "past" ? "text-canvas/40" : "text-canvas/65")}>{s.detail}</span>
              </>
            );
            const cls = cx(
              "absolute block rounded-control px-3 py-2 text-meta leading-snug transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-canvas",
              live && "bg-gold text-brand-deep",
              s.state === "next" && "border border-canvas/40 bg-canvas/10 hover:bg-canvas/15",
              s.state === "later" && "border border-canvas/15 bg-canvas/5 hover:bg-canvas/10",
              s.state === "past" && "bg-canvas/5 text-canvas/45 hover:bg-canvas/10",
            );
            const style = { left: pct(toMin(s.startTime)), width, top: 6 + s.lane * LANE_H, height: LANE_H - 8 };
            const label = `${s.title}, ${s.detail}, ${formatRange(s.startTime, s.endTime)}${live ? ", live now" : s.state === "past" ? ", ended" : ""}`;
            return (
              <li key={s.key}>
                {s.href ? (
                  <Link href={s.href} className={cls} style={style} aria-label={label} title={label}>
                    {body}
                  </Link>
                ) : (
                  <span className={cls} style={style} aria-label={label} title={label}>
                    {body}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

/** A class's register (its class page until part 8): `/admin/products/batches/<id>/attendance/<date>?start=HH:MM`. */
export function classHref(base: string, s: { batchId: string; date: string; startTime: string }) {
  return `${base}/products/batches/${s.batchId}/attendance/${s.date}?start=${s.startTime.slice(0, 5)}`;
}

/**
 * Home's board: today's classes in reach, each opening its class. Accounts staff, who don't see
 * batches, get the month's collections on the same board instead. `actions` sit at the top right.
 */
export function TodayBoard({ data, base, actions }: { data: DashboardData; base: string; actions?: ReactNode }) {
  const blocks: BoardBlock[] = data.board.map((s, i) => ({
    key: `${s.batchId}-${s.date}-${s.startTime}-${i}`,
    startTime: s.startTime.slice(0, 5),
    endTime: s.endTime.slice(0, 5),
    title: s.courseTitle,
    detail: `${s.batchName}, ${s.students} student${s.students === 1 ? "" : "s"}`,
    state: s.state,
    href: classHref(base, s),
  }));
  const empty = data.nextDay ? `No classes today. Next up: ${data.nextDay.count} class${data.nextDay.count === 1 ? "" : "es"} on ${data.nextDay.label}.` : "No classes today.";
  return (
    <DayBoard
      title={data.todayLabel}
      summary={data.canSeeBatches ? boardSummary(blocks) : undefined}
      blocks={data.canSeeBatches ? blocks : []}
      nowMin={data.nowMin}
      actions={actions}
      empty={data.canSeeBatches ? empty : undefined}
      nowOnly={new Set(data.board.map((s) => s.batchId)).size > BOARD_MAX_BATCHES}
    >
      {!data.canSeeBatches && data.money ? <MoneyStrip money={data.money} /> : undefined}
    </DayBoard>
  );
}

function MoneyStrip({ money }: { money: NonNullable<DashboardData["money"]> }) {
  const max = Math.max(1, ...money.days.map((d) => d.paise));
  return (
    <div className="relative mt-5 grid gap-8 px-5 pb-5 sm:grid-cols-[auto_1fr] sm:px-8 sm:pb-8">
      <div>
        <div className="text-meta text-canvas/65">Collected this month</div>
        <div className="tabular mt-1.5 text-display font-semibold leading-none tracking-display">{formatMoney(money.monthPaise)}</div>
        <div className="mt-2 text-meta text-canvas/65">{money.monthOrders} paid orders</div>
      </div>
      <div>
        <div className="flex h-20 items-end gap-1.5" role="img" aria-label="Collections over the last 14 days">
          {money.days.map((d, i) => (
            <div
              key={d.date}
              data-tone={i === money.days.length - 1 ? "gold" : undefined}
              className={cx("flex-1 rounded-chip", i === money.days.length - 1 ? "bg-gold" : "bg-canvas/25")}
              style={{ height: `${Math.max(4, (d.paise / max) * 80)}px` }}
              title={`${formatDate(d.date)}: ${formatMoney(d.paise)}`}
            />
          ))}
        </div>
        <div className="mt-2 flex justify-between text-caption text-canvas/55">
          <span>{formatDate(money.days[0].date, { year: false })}</span>
          <span>Today</span>
        </div>
      </div>
    </div>
  );
}
