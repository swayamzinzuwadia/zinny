/** Calendar helpers. Dates are "YYYY-MM-DD" strings, times are "HH:MM" or "HH:MM:SS". */

export function todayIn(timezone: string, now = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** A time zone's offset from UTC at a moment, in ms (+5:30 for Asia/Kolkata, −5:00 for New York in winter). */
function offsetMs(timezone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour") % 24, n("minute"), n("second"));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/**
 * The moment a calendar date and time of day happen in a time zone:
 * ("2027-01-05", "23:59:59", "America/New_York") → 2027-01-06T04:59:59Z. An invalid date or
 * time gives an invalid Date, for the caller to refuse.
 */
export function instantIn(date: string, time: string, timezone: string): Date {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(time);
  if (!d || !t) return new Date(Number.NaN);
  const guess = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2], +(t[3] ?? 0));
  // "2027-02-30" is not a day, and "25:00" is not a time.
  if (new Date(guess).toISOString().slice(0, 10) !== date || +t[1] > 23 || +t[2] > 59 || +(t[3] ?? 0) > 59) return new Date(Number.NaN);
  const first = guess - offsetMs(timezone, new Date(guess));
  // Once more, in case the offset differs at the corrected moment (a daylight-saving change).
  return new Date(guess - offsetMs(timezone, new Date(first)));
}

/**
 * The last second of a calendar day in a time zone. Access given "until 5 Jan" ends here: at
 * the end of 5 Jan where the institute is, and `todayIn(timezone, …)` of it is 5 Jan again.
 */
export function endOfDayIn(date: string, timezone: string): Date {
  return instantIn(date, "23:59:59", timezone);
}

/**
 * Noon of a calendar day in a time zone: the moment kept for something known only by its day
 * (an order "paid on 15 Jun"), so it reads as that day where the institute is.
 */
export function noonIn(date: string, timezone: string): Date {
  return instantIn(date, "12:00", timezone);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Monday of the week containing `date`. */
export function weekStart(date: string): string {
  return addDays(date, 1 - isoWeekday(date));
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function maxDate(a: string, b: string) {
  return a > b ? a : b;
}
export function minDate(a: string, b: string) {
  return a < b ? a : b;
}

/** "09:00:00" → minutes since midnight. */
export function toMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

export function normaliseTime(t: string): string {
  const [h, m] = t.split(":");
  if (h === undefined || m === undefined) throw new Error(`Bad time: ${t}`);
  return `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
}

export function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return toMinutes(aStart) < toMinutes(bEnd) && toMinutes(bStart) < toMinutes(aEnd);
}

const WEEKDAY_SHORT = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export function weekdayLabel(n: number) {
  return WEEKDAY_SHORT[n] ?? "?";
}

/** "09:00" → "9 am", "19:30" → "7:30 pm" */
export function formatTime(t: string): string {
  const mins = toMinutes(t);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** Indian financial year for a date: April–March. 2026-10-28 → "26-27". */
export function financialYear(date: string): string {
  const [y, m] = date.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${String(start % 100).padStart(2, "0")}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** "2026-11-08" → "8 Nov 2026" (or "Sun 8 Nov" with weekday). */
export function formatDate(date: string, opts: { weekday?: boolean; year?: boolean } = { year: true }): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    ...(opts.year !== false && !opts.weekday && { year: "numeric" }),
    ...(opts.weekday && { weekday: "short" }),
  }).format(new Date(`${date}T00:00:00Z`));
}

/** Earliest class time in a set of slots, for ordering batches (morning before evening). */
export function earliestStart(slots: { startTime: string }[]): string {
  return slots.map((s) => s.startTime).sort()[0] ?? "99:99";
}

/** Minutes since midnight right now, in a time zone. */
export function minutesNowIn(timezone: string, now = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}
