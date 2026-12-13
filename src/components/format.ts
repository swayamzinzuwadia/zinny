/**
 * Numbers, money, dates and times, written the same way on every screen (section 6.11 of the
 * admin redesign). Plain functions with no Node or React imports, so server pages, client
 * components and tests all share them.
 *
 *   formatMoney(1234567_00)                 "₹12,34,567"      whole rupees, Indian grouping
 *   formatMoney(4862164, { paise: true })   "₹48,621.64"      invoices, receipts, payment forms
 *   formatMoney(-1200_00)                   "−₹1,200"
 *   formatDate("2026-12-07")                "7 Dec 2026"
 *   formatDate("2026-12-07", { year: "auto", now })   "7 Dec" within the current year
 *   formatDate("2026-12-05", { style: "long" })        "Saturday, 5 December"
 *   formatTime("09:30")                     "9:30 am"         and "9 am" on the hour
 *   formatRange("09:00", "11:00")           "9–11 am"         and "11 am–1 pm"
 *   formatRelative(at, { now })             "2 h ago"         within 24 hours, otherwise a date
 *   formatCount(1234567)                    "12,34,567"
 *   formatPercent(0.082)                    "8.2%"            whole numbers from 10%
 *
 * Calendar dates are Zinny's "YYYY-MM-DD" strings and times of day are "HH:mm", both already
 * in the institute's time zone. A moment (a Date) is turned into the institute's day and time
 * with `timeZone`; the Zinny team panel works in India time, the default.
 */

/** Zinny's own time zone, and the default for an institute that hasn't set one. */
export const DEFAULT_TIME_ZONE = "Asia/Kolkata";

/** The minus sign (U+2212), not a hyphen: it lines up with the digits. */
export const MINUS = "−";
/** The en dash between the two ends of a range: "9–11 am". */
export const EN_DASH = "–";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/* ─────────────── Numbers and money ─────────────── */

const GROUPED = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const GROUPED_PAISE = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Money held in paise. Whole rupees with Indian grouping by default ("₹12,34,567"), rounded
 * half away from zero; `paise: true` keeps the paise ("₹48,621.64"). Negative amounts read
 * "−₹1,200".
 */
export function formatMoney(paise: number, opts: { paise?: boolean } = {}): string {
  if (!Number.isFinite(paise)) return "—";
  if (opts.paise) {
    const cents = Math.round(Math.abs(paise));
    return `${paise < 0 && cents > 0 ? MINUS : ""}₹${GROUPED_PAISE.format(cents / 100)}`;
  }
  const rupees = Math.round(Math.abs(paise) / 100);
  return `${paise < 0 && rupees > 0 ? MINUS : ""}₹${GROUPED.format(rupees)}`;
}

/** A count with Indian grouping: 1234567 → "12,34,567". Rounded to a whole number. */
export function formatCount(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const whole = Math.round(Math.abs(n));
  return `${n < 0 && whole > 0 ? MINUS : ""}${GROUPED.format(whole)}`;
}

/**
 * A share as a percentage: whole numbers ("82%"), with one decimal below 10% ("8.2%").
 * Pass a fraction (0.82), or a part and its whole with `of`.
 */
export function formatPercent(value: number, opts: { of?: number } = {}): string {
  const fraction = opts.of === undefined ? value : opts.of === 0 ? Number.NaN : value / opts.of;
  if (!Number.isFinite(fraction)) return "—";
  const pct = Math.abs(fraction * 100);
  const sign = fraction < 0 ? MINUS : "";
  const oneDecimal = Math.round(pct * 10) / 10;
  if (oneDecimal < 10) {
    const text = Number.isInteger(oneDecimal) ? String(oneDecimal) : oneDecimal.toFixed(1);
    return `${oneDecimal === 0 ? "" : sign}${text}%`;
  }
  return `${sign}${Math.round(pct)}%`;
}

/* ─────────────── Dates ─────────────── */

type Day = { year: number; month: number; day: number };

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})/;

function parseDay(s: string): Day | null {
  const m = DAY_RE.exec(s);
  if (!m) return null;
  const day = { year: +m[1], month: +m[2] - 1, day: +m[3] };
  const check = new Date(Date.UTC(day.year, day.month, day.day));
  return check.getUTCMonth() === day.month && check.getUTCDate() === day.day ? day : null;
}

const PARTS = new Map<string, Intl.DateTimeFormat>();

/**
 * The day and time a moment falls on in a time zone. A zone name the runtime doesn't know
 * reads as India time, so a bad setting never breaks a page.
 */
function zoned(at: Date, timeZone: string): Day & { hour: number; minute: number } {
  let f = PARTS.get(timeZone);
  if (!f) {
    const make = (zone: string) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    try {
      f = make(timeZone);
    } catch {
      f = make(DEFAULT_TIME_ZONE);
    }
    PARTS.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { year: +p.year, month: +p.month - 1, day: +p.day, hour: +p.hour % 24, minute: +p.minute };
}

/** A "YYYY-MM-DD" string, or the day a moment falls on in the time zone. */
function dayOf(value: string | Date, timeZone: string): Day | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : zoned(value, timeZone);
  return parseDay(value);
}

/** Today in a time zone, as "YYYY-MM-DD". */
export function todayIn(timeZone: string = DEFAULT_TIME_ZONE, now: Date = new Date()): string {
  const d = zoned(now, timeZone);
  return `${d.year}-${String(d.month + 1).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
}

export type DateOptions = {
  /** "short" is "7 Dec 2026"; "long" is "Saturday, 5 December", for boards. */
  style?: "short" | "long";
  /**
   * Whether the year shows. `true` always (the default for "short"), `false` never (the
   * default for "long"), "auto" only when the date isn't in the current year, as in lists.
   */
  year?: boolean | "auto";
  /** For a moment, and for "the current year": the institute's time zone. */
  timeZone?: string;
  /** What "now" is, for `year: "auto"`. */
  now?: Date;
};

/**
 * A calendar date, never all numbers: "7 Dec 2026"; with `year: "auto"`, "7 Dec" within the
 * current year; with `style: "long"`, "Saturday, 5 December". Takes a "YYYY-MM-DD" string or
 * a moment, which is read in `timeZone`. An empty or invalid value gives "".
 */
export function formatDate(value: string | Date | null | undefined, opts: DateOptions = {}): string {
  if (value === null || value === undefined || value === "") return "";
  const timeZone = opts.timeZone ?? DEFAULT_TIME_ZONE;
  const d = dayOf(value, timeZone);
  if (!d) return "";
  const style = opts.style ?? "short";
  const wantYear = opts.year ?? style === "short";
  const showYear = wantYear === "auto" ? zoned(opts.now ?? new Date(), timeZone).year !== d.year : wantYear;
  if (style === "long") {
    const weekday = WEEKDAYS[new Date(Date.UTC(d.year, d.month, d.day)).getUTCDay()];
    return `${weekday}, ${d.day} ${MONTHS[d.month]}${showYear ? ` ${d.year}` : ""}`;
  }
  return `${d.day} ${MONTHS[d.month].slice(0, 3)}${showYear ? ` ${d.year}` : ""}`;
}

/* ─────────────── Times ─────────────── */

type Clock = { hour: number; minute: number };

const CLOCK_RE = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/;

function clockOf(value: string | Date, timeZone: string): Clock | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const z = zoned(value, timeZone);
    return { hour: z.hour, minute: z.minute };
  }
  // A "YYYY-MM-DDTHH:mm" value from a date and time field: the time part.
  const text = value.includes("T") ? value.slice(value.indexOf("T") + 1) : value;
  const m = CLOCK_RE.exec(text.trim());
  if (!m) return null;
  const hour = +m[1];
  const minute = +m[2];
  return hour < 24 && minute < 60 ? { hour, minute } : null;
}

const period = (c: Clock) => (c.hour < 12 ? "am" : "pm");
const face = (c: Clock) => `${c.hour % 12 || 12}${c.minute ? `:${String(c.minute).padStart(2, "0")}` : ""}`;

/**
 * A time of day: "9 am", "9:30 am", "12 pm" (noon), "12 am" (midnight). Takes "HH:mm"
 * (seconds are ignored) or a moment, read in `timeZone`. An empty or invalid value gives "".
 */
export function formatTime(value: string | Date | null | undefined, opts: { timeZone?: string } = {}): string {
  if (value === null || value === undefined || value === "") return "";
  const c = clockOf(value, opts.timeZone ?? DEFAULT_TIME_ZONE);
  return c ? `${face(c)} ${period(c)}` : "";
}

/**
 * From one time to another: "9–11 am" when both are in the morning (or both after noon),
 * "11 am–1 pm" across noon, "9:30–11 am" with minutes. Either end alone, if the other is
 * missing.
 */
export function formatRange(start: string | Date | null | undefined, end: string | Date | null | undefined, opts: { timeZone?: string } = {}): string {
  const timeZone = opts.timeZone ?? DEFAULT_TIME_ZONE;
  const a = start === null || start === undefined || start === "" ? null : clockOf(start, timeZone);
  const b = end === null || end === undefined || end === "" ? null : clockOf(end, timeZone);
  if (!a || !b) return a ? formatTime(start, opts) : b ? formatTime(end, opts) : "";
  if (period(a) === period(b)) return `${face(a)}${EN_DASH}${face(b)} ${period(b)}`;
  return `${face(a)} ${period(a)}${EN_DASH}${face(b)} ${period(b)}`;
}

/** A moment as its date and time, for the tooltip behind a relative time: "7 Dec 2026, 9:30 am". */
export function formatDateTime(at: Date | null | undefined, opts: { timeZone?: string } = {}): string {
  if (!at || Number.isNaN(at.getTime())) return "";
  return `${formatDate(at, opts)}, ${formatTime(at, opts)}`;
}

/**
 * How long ago a moment was, within the last 24 hours: "just now", "5 min ago", "2 h ago".
 * Older (or further ahead) it is the date instead, without the year in the current year:
 * "3 Dec", "3 Dec 2025". A moment a little ahead (a clock running fast) reads "just now";
 * further ahead within the day, "in 5 min", "in 2 h".
 */
export function formatRelative(at: Date | null | undefined, opts: { now?: Date; timeZone?: string } = {}): string {
  if (!at || Number.isNaN(at.getTime())) return "";
  const now = opts.now ?? new Date();
  const ms = now.getTime() - at.getTime();
  const mins = Math.floor(Math.abs(ms) / 60_000);
  if (Math.abs(ms) < 24 * 3_600_000) {
    if (mins < 1) return "just now";
    const amount = mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h`;
    return ms >= 0 ? `${amount} ago` : `in ${amount}`;
  }
  return formatDate(at, { year: "auto", now, timeZone: opts.timeZone });
}
