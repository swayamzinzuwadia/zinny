"use client";

import { useState } from "react";
import { TimeField, cx } from "@/components/ui";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
type Timing = { on: boolean; start: string; end: string };

/**
 * A batch's weekly timings, one row per day (admin redesign 4.4: timings per day). Each ticked
 * day posts `day=<1..7>` with its own `start<d>` and `end<d>`, which slotsFrom (the admin
 * actions) and New batch read. A day ticked for the first time takes the times of the last day
 * set, so a weekday batch is five clicks.
 */
export function DayTimings({ initial = [], legend = "Days and times", hint = "Tick the days it meets. Each day can have its own times." }: { initial?: { weekday: number; startTime: string; endTime: string }[]; legend?: string; hint?: string }) {
  const [days, setDays] = useState<Timing[]>(
    DAYS.map((_, i) => {
      const s = initial.find((x) => x.weekday === i + 1);
      return s ? { on: true, start: s.startTime.slice(0, 5), end: s.endTime.slice(0, 5) } : { on: false, start: "09:00", end: "11:00" };
    }),
  );
  const toggle = (i: number) =>
    setDays((all) => {
      const last = [...all].reverse().find((d) => d.on);
      return all.map((d, j) => (j === i ? { ...d, on: !d.on, ...(!d.on && last ? { start: last.start, end: last.end } : {}) } : d));
    });
  const set = (i: number, key: "start" | "end", value: string) => setDays((all) => all.map((d, j) => (j === i ? { ...d, [key]: value } : d)));
  return (
    <fieldset>
      <legend className="mb-1.5 block text-meta font-medium">{legend}</legend>
      <p className="mb-2 text-meta text-muted">{hint}</p>
      <ul className="divide-y divide-line rounded-control border border-line">
        {DAYS.map((label, i) => {
          const d = days[i];
          return (
            <li key={label} className={cx("flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2", d.on && "bg-brand-tint/50")}>
              <label className="flex min-w-28 items-center gap-2 text-body">
                <input type="checkbox" name="day" value={i + 1} checked={d.on} onChange={() => toggle(i)} className="size-4 accent-brand" />
                {label}
              </label>
              {d.on && (
                <span className="flex flex-1 items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <TimeField name={`start${i + 1}`} aria-label={`${label}: starts at`} value={d.start} onChange={(e) => set(i, "start", e.target.value)} required />
                  </span>
                  <span aria-hidden className="text-faint">
                    to
                  </span>
                  <span className="min-w-0 flex-1">
                    <TimeField name={`end${i + 1}`} aria-label={`${label}: ends at`} value={d.end} onChange={(e) => set(i, "end", e.target.value)} required />
                  </span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
