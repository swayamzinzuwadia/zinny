import "server-only";
/**
 * Marketplace analytics (admin redesign, 5.8): the institute's Marketplace › Analytics and the
 * Overview's figures, and Zinny's Marketplace › Overview, all from the same definitions.
 *
 *  - Marketplace sales: Σ orders.base_paise (before GST) of marketplace orders with a gateway
 *    payment id, paid, refund due or refunded, paid in the period. GST collected: their GST.
 *  - Refunded: Σ mkt_refunds.base_paise of the orders paid in the period, whenever the money
 *    went back (the payments module's refunds are never read), as Finance › Orders counts every
 *    refund against its order's day. So a closed month never changes. Net sales: sales − refunded.
 *  - Days are the institute's own (its time zone), so a month starts at its midnight.
 *
 * So for any period the figures agree with Finance › Orders filtered to the Marketplace channel
 * over the same dates (tests/marketplace/analytics.test.ts holds that to the paisa).
 *
 * The institute's side needs marketplace.view or marketplace.manage, cut by reach: a HOD sees
 * the listings of their own department and the orders and refunds made through them. Zinny's
 * side reads across institutes through withPlatformRead, read only.
 */
import { and, eq, gte, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { auditLog, courses, orders, sellerAccess, students, universities, users } from "@/db/schema";
import { MINUS, formatDate, formatPercent, todayIn } from "@/components/format";
import { addDays } from "@/server/lib/dates";
import { audit, canPlatform, reach, withPlatformRead, withTenant, type Actor } from "@/server/core";
import { ForbiddenError } from "@/server/errors";
import { SELL_LABEL } from "./kinds";
import { mktCodes, mktLearners, mktListings, mktRedemptions, mktRefunds, mktSellerApplications, type ListingKind } from "./schema";

/* ───────────────────────────── The metric dictionary (6.11) ───────────────────────────── */

/** One name per figure, with its definition for the figure's tooltip and the definitions popover. */
export const METRICS = {
  sales: { label: "Marketplace sales", definition: "The base price (before GST) of paid marketplace orders, by the day they were paid." },
  gst: { label: "GST collected", definition: "The GST on those same orders." },
  refunded: { label: "Refunds", definition: "Money sent back on marketplace orders, before GST, counted in the period the order was paid, as Finance › Orders counts it." },
  net: { label: "Net sales", definition: "Marketplace sales minus refunds, before GST." },
  orders: { label: "Orders", definition: "Paid marketplace orders in the period." },
  buyers: { label: "Buyers", definition: "People who paid for at least one marketplace order in the period." },
  average: { label: "Average order", definition: "Marketplace sales divided by orders." },
  newToYou: { label: "New to you", definition: "Buyers whose student record here came from the marketplace and was made in the period." },
  checkouts: { label: "Checkouts started", definition: "Marketplace orders created in the period, paid or not." },
  paidRate: { label: "Paid", definition: "The share of checkouts started in the period that were paid." },
  abandoned: { label: "Abandoned", definition: "Checkouts started in the period that are still waiting for payment after 1 hour, expired or failed." },
  discount: { label: "Discount given", definition: "What codes took off paid orders, before GST." },
} as const;

export type MetricKey = keyof typeof METRICS;

/* ───────────────────────────── Periods ───────────────────────────── */

export const PERIOD_KEYS = ["7d", "30d", "90d", "month", "last_month", "fy", "custom"] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

export const PERIOD_LABEL: Record<PeriodKey, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  month: "This month",
  last_month: "Last month",
  fy: "This financial year",
  custom: "Custom",
};

export type Range = { from: string; to: string };
export type Period = Range & { key: PeriodKey; label: string; previous: Range & { label: string }; days: number };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day as YYYY-MM-DD: 2026-02-30 and 2026-13-01 are not. */
export function isCalendarDay(value: string | undefined): value is string {
  if (!value || !DATE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d;
}

/** The same day a year earlier, or that month's last day (29 Feb goes to 28 Feb). */
function yearBefore(day: string): string {
  const month = `${Number(day.slice(0, 4)) - 1}${day.slice(4, 7)}`;
  const same = `${month}${day.slice(7)}`;
  return same > lastDayOf(month) ? lastDayOf(month) : same;
}

/** Days from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const lastDayOf = (month: string) => addDays(`${nextMonth(month)}-01`, -1);
function nextMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}
function prevMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}
/** The 1 April that starts the financial year `day` is in. */
const fyStart = (day: string) => {
  const y = Number(day.slice(0, 4));
  return Number(day.slice(5, 7)) >= 4 ? `${y}-04-01` : `${y - 1}-04-01`;
};

const rangeText = (r: Range) => `${formatDate(r.from, { year: r.from.slice(0, 4) !== r.to.slice(0, 4) })} to ${formatDate(r.to)}`;

/**
 * A period of the institute's own days, and the one it is compared with: the same number of
 * days just before it, except that a month is compared with the month before (to the same day
 * for this month) and the financial year with the last one to the same date.
 */
export function periodFor(key: string | undefined, today: string, custom: { from?: string; to?: string } = {}): Period {
  const k: PeriodKey = (PERIOD_KEYS as readonly string[]).includes(key ?? "") ? (key as PeriodKey) : "30d";
  const rolling = (n: number): Range => ({ from: addDays(today, -(n - 1)), to: today });
  const before = (r: Range): Range => {
    const n = daysBetween(r.from, r.to);
    return { from: addDays(r.from, -n), to: addDays(r.from, -1) };
  };
  let range: Range;
  let previous: Range;
  switch (k) {
    case "7d":
    case "30d":
    case "90d":
      range = rolling(Number.parseInt(k, 10));
      previous = before(range);
      break;
    case "month": {
      range = { from: monthStart(today), to: today };
      const prev = prevMonth(today.slice(0, 7));
      const sameDay = `${prev}-${today.slice(8, 10)}`;
      previous = { from: `${prev}-01`, to: sameDay > lastDayOf(prev) ? lastDayOf(prev) : sameDay };
      break;
    }
    case "last_month": {
      const m = prevMonth(today.slice(0, 7));
      range = { from: `${m}-01`, to: lastDayOf(m) };
      const p = prevMonth(m);
      previous = { from: `${p}-01`, to: lastDayOf(p) };
      break;
    }
    case "fy": {
      range = { from: fyStart(today), to: today };
      previous = { from: yearBefore(range.from), to: yearBefore(today) };
      break;
    }
    case "custom": {
      // A day that isn't on the calendar (30 February) falls back to the default, as a missing one does.
      const from = isCalendarDay(custom.from) ? custom.from : addDays(today, -29);
      const to = isCalendarDay(custom.to) ? custom.to : today;
      range = from <= to ? { from, to } : { from: to, to: from };
      // At most two years, so a mistyped year can't ask for every order there is.
      if (daysBetween(range.from, range.to) > 731) range = { from: addDays(range.to, -730), to: range.to };
      previous = before(range);
      break;
    }
  }
  const label = k === "custom" ? rangeText(range) : PERIOD_LABEL[k];
  const prevLabel = k === "month" || k === "last_month" ? "last month" : k === "fy" ? "last year" : "the period before";
  return { key: k, ...range, label, previous: { ...previous, label: prevLabel }, days: daysBetween(range.from, range.to) };
}

/* ───────────────────────────── Who sees what ───────────────────────────── */

export type Scope = { all: boolean; departmentIds: string[] };

/** Where this person sees marketplace figures: marketplace.view, or selling there. Null when nowhere. */
export function marketplaceScope(actor: Actor): Scope | null {
  const universityId = actor.universityId;
  if (!universityId) return null;
  const sees = reach(actor, "marketplace.view", universityId);
  const sells = reach(actor, "marketplace.manage", universityId);
  const all = sees.all || sells.all;
  const departmentIds = [...new Set([...sees.departmentIds, ...sells.departmentIds])];
  return all || departmentIds.length > 0 ? { all, departmentIds } : null;
}

const NO_ACCESS = "Only people who sell or see sales on the marketplace can see its figures. Ask your Institute Admin.";

export function assertMarketplaceScope(actor: Actor): Scope {
  const scope = marketplaceScope(actor);
  if (!scope) throw new ForbiddenError(NO_ACCESS);
  return scope;
}

/* ───────────────────────────── The orders behind every figure ───────────────────────────── */

const MONEY_IN = ["paid", "refund_due", "refunded"] as const;

/** A marketplace order with the listing it was for (its seat sale, or the recorded listing of its hidden batch). */
export type MarketOrder = {
  id: string;
  universityId: string;
  userId: string;
  listingId: string | null;
  kind: ListingKind | null;
  title: string | null;
  departmentId: string | null;
  basePaise: number;
  gstPaise: number;
  totalPaise: number;
  status: string;
  paidAt: Date | null;
  createdAt: Date;
  gatewayPaymentId: string | null;
};

/**
 * The listing an order was for, as a column: the seat sold, or the recorded listing of its
 * batch. Spelled out with the table's name: in a one-table select drizzle leaves its columns
 * bare, and inside these subqueries a bare batch_id would be the listing's own.
 */
const ORDER_LISTING = sql.raw(`coalesce(
  (select s.listing_id from mkt_seat_sales s where s.order_id = orders.id),
  (select ml.id from mkt_listings ml where ml.batch_id = orders.batch_id and ml.kind <> 'batch' order by ml.created_at desc limit 1))`);

/** Start of `from` and the end of `to` (the next day's start) in a time zone, as moments. */
async function bounds(tx: Tx, r: Range, timezone: string): Promise<{ start: Date; end: Date }> {
  const [row] = await tx.execute<{ start: string | Date; end: string | Date }>(
    sql`select (${r.from}::date::timestamp at time zone ${timezone}) as start, ((${r.to}::date + 1)::timestamp at time zone ${timezone}) as end`,
  );
  return { start: new Date(row.start), end: new Date(row.end) };
}

/** Marketplace orders paid or started between two moments, with their listing; departments narrow it for a HOD. */
async function ordersBetween(tx: Tx, start: Date, end: Date, scope: Scope | "everywhere"): Promise<MarketOrder[]> {
  const rows = await tx
    .select({
      id: orders.id,
      universityId: orders.universityId,
      userId: orders.userId,
      listingId: sql<string | null>`${ORDER_LISTING}`,
      basePaise: orders.basePaise,
      gstPaise: orders.gstPaise,
      totalPaise: orders.totalPaise,
      status: orders.status,
      paidAt: orders.paidAt,
      createdAt: orders.createdAt,
      gatewayPaymentId: orders.gatewayPaymentId,
    })
    .from(orders)
    .where(
      and(
        eq(orders.channel, "marketplace"),
        or(and(gte(orders.paidAt, start), lt(orders.paidAt, end)), and(gte(orders.createdAt, start), lt(orders.createdAt, end))),
      ),
    );
  const listings = await listingFacts(tx, rows.map((r) => r.listingId).filter((id): id is string => !!id));
  return rows
    .map((r) => {
      const l = r.listingId ? listings.get(r.listingId) : undefined;
      return { ...r, kind: l?.kind ?? null, title: l?.title ?? null, departmentId: l?.departmentId ?? null };
    })
    .filter((o) => inScope(scope, o.departmentId));
}

function inScope(scope: Scope | "everywhere", departmentId: string | null) {
  if (scope === "everywhere" || scope.all) return true;
  return !!departmentId && scope.departmentIds.includes(departmentId);
}

async function listingFacts(tx: Tx, ids: string[]) {
  const out = new Map<string, { kind: ListingKind; title: string; departmentId: string; universityId: string }>();
  const unique = [...new Set(ids)];
  if (unique.length === 0) return out;
  const rows = await tx
    .select({ id: mktListings.id, kind: mktListings.kind, title: mktListings.title, departmentId: courses.departmentId, universityId: mktListings.universityId })
    .from(mktListings)
    .innerJoin(courses, eq(courses.id, mktListings.courseId))
    .where(inArray(mktListings.id, unique));
  for (const r of rows) out.set(r.id, r);
  return out;
}

/** A marketplace order's refunds so far, with the moment its order was paid: refunds count in that order's period. */
type RefundRow = { orderId: string; listingId: string; universityId: string; amountPaise: number; basePaise: number; paidAt: Date; kind: ListingKind | null; title: string | null; departmentId: string | null };

async function refundsBetween(tx: Tx, start: Date, end: Date, scope: Scope | "everywhere"): Promise<RefundRow[]> {
  const rows = await tx
    .select({
      orderId: mktRefunds.orderId,
      listingId: mktRefunds.listingId,
      universityId: mktRefunds.universityId,
      amountPaise: mktRefunds.amountPaise,
      basePaise: mktRefunds.basePaise,
      paidAt: orders.paidAt,
    })
    .from(mktRefunds)
    .innerJoin(orders, eq(orders.id, mktRefunds.orderId))
    .where(and(gte(orders.paidAt, start), lt(orders.paidAt, end)));
  const listings = await listingFacts(tx, rows.map((r) => r.listingId));
  return rows
    .map((r) => {
      const l = listings.get(r.listingId);
      return { ...r, paidAt: r.paidAt!, kind: l?.kind ?? null, title: l?.title ?? null, departmentId: l?.departmentId ?? null };
    })
    .filter((r) => inScope(scope, r.departmentId));
}

/** A sale: money came in through the gateway (5.8). */
export const isSale = (o: Pick<MarketOrder, "status" | "gatewayPaymentId" | "paidAt">) => (MONEY_IN as readonly string[]).includes(o.status) && !!o.gatewayPaymentId && !!o.paidAt;
const within = (at: Date | null, b: { start: Date; end: Date }) => !!at && at >= b.start && at < b.end;
const HOUR = 3_600_000;

/** Started and not paid: waiting after 1 hour, expired or failed. */
export function isAbandoned(o: Pick<MarketOrder, "status" | "createdAt">, now: Date): boolean {
  if (o.status === "failed" || o.status === "expired") return true;
  return o.status === "pending" && now.getTime() - o.createdAt.getTime() > HOUR;
}

export type Figures = {
  salesPaise: number;
  gstPaise: number;
  refundedPaise: number;
  /** Refunds including GST, as Finance shows them. */
  refundedTotalPaise: number;
  refunds: number;
  netPaise: number;
  orders: number;
  buyers: number;
  averagePaise: number;
  checkouts: number;
  checkoutsPaid: number;
  abandoned: number;
};

function figuresOf(all: MarketOrder[], refunds: RefundRow[], b: { start: Date; end: Date }, now: Date): Figures {
  const sales = all.filter((o) => isSale(o) && within(o.paidAt, b));
  const started = all.filter((o) => within(o.createdAt, b));
  const refunded = refunds.filter((r) => within(r.paidAt, b));
  const salesPaise = sales.reduce((n, o) => n + o.basePaise, 0);
  const refundedPaise = refunded.reduce((n, r) => n + r.basePaise, 0);
  return {
    salesPaise,
    gstPaise: sales.reduce((n, o) => n + o.gstPaise, 0),
    refundedPaise,
    refundedTotalPaise: refunded.reduce((n, r) => n + r.amountPaise, 0),
    refunds: refunded.length,
    netPaise: salesPaise - refundedPaise,
    orders: sales.length,
    buyers: new Set(sales.map((o) => o.userId)).size,
    averagePaise: sales.length ? Math.round(salesPaise / sales.length) : 0,
    checkouts: started.length,
    checkoutsPaid: started.filter((o) => (MONEY_IN as readonly string[]).includes(o.status)).length,
    abandoned: started.filter((o) => isAbandoned(o, now)).length,
  };
}

/* ───────────────────────────── Comparisons and the chart ───────────────────────────── */

export type Change = { text: string; direction: "up" | "down" | "flat"; better?: "up" | "down" };

/** "+12% vs last month", "−43% vs before", "Up from none", "Same as last month": short enough for a stat strip. */
export function changeOf(now: number, before: number, label: string, opts: { money?: boolean; better?: "up" | "down" } = {}): Change {
  const better = opts.better ?? "up";
  const short = label === "the period before" ? "before" : label;
  if (now === before) return { text: `Same as ${short}`, direction: "flat" };
  const direction = now > before ? "up" : "down";
  if (before === 0) return { text: "Up from none", direction, better };
  const pct = formatPercent(Math.abs(now - before) / before);
  return { text: `${direction === "up" ? "+" : MINUS}${pct} vs ${short}`, direction, better };
}

export type Bucket = "day" | "week" | "month";
export type SeriesPoint = { key: string; label: string; value: number; previous?: number };

/** By day up to 31 days, by week (from Monday) up to 26 weeks, otherwise by month. */
export function bucketFor(days: number): Bucket {
  if (days <= 31) return "day";
  if (days <= 182) return "week";
  return "month";
}

/** The bucket a day falls in: the day itself, its week's Monday, or its month's first. */
export function bucketKey(day: string, bucket: Bucket): string {
  if (bucket === "day") return day;
  if (bucket === "month") return monthStart(day);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

function bucketKeys(r: Range, bucket: Bucket): string[] {
  const keys: string[] = [];
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) {
    const k = bucketKey(d, bucket);
    if (keys.at(-1) !== k) keys.push(k);
  }
  return keys;
}

function bucketLabel(key: string, bucket: Bucket): string {
  if (bucket === "month") return formatDate(key, { year: true }).replace(/^1 /, "");
  return formatDate(key, { year: false });
}

/** Net sales per bucket over the period, with the previous period's matching bucket alongside. */
function seriesOf(orders: MarketOrder[], refunds: RefundRow[], period: Period, timezone: string): SeriesPoint[] {
  const bucket = bucketFor(period.days);
  const keys = bucketKeys(period, bucket);
  const prevKeys = bucketKeys(period.previous, bucket);
  const sum = (range: Range, ks: string[]) => {
    const totals = new Map(ks.map((k) => [k, 0]));
    for (const o of orders) {
      if (!isSale(o)) continue;
      const day = todayIn(timezone, o.paidAt!);
      if (day < range.from || day > range.to) continue;
      const k = bucketKey(day, bucket);
      if (totals.has(k)) totals.set(k, totals.get(k)! + o.basePaise);
    }
    for (const r of refunds) {
      const day = todayIn(timezone, r.paidAt);
      if (day < range.from || day > range.to) continue;
      const k = bucketKey(day, bucket);
      if (totals.has(k)) totals.set(k, totals.get(k)! - r.basePaise);
    }
    return ks.map((k) => totals.get(k)!);
  };
  const now = sum(period, keys);
  const before = sum(period.previous, prevKeys);
  return keys.map((key, i) => ({ key, label: bucketLabel(key, bucket), value: now[i], previous: before[i] }));
}

/* ───────────────────────────── The institute's analytics ───────────────────────────── */

export type ListingFigures = {
  listingId: string;
  title: string;
  kind: ListingKind;
  salesPaise: number;
  refundedPaise: number;
  netPaise: number;
  orders: number;
  checkouts: number;
  /** Paid ÷ checkouts started, 0 to 1; null with no checkouts. */
  paidRate: number | null;
};

export type CodeFigures = { codeId: string; code: string; orders: number; discountPaise: number; salesPaise: number };

export type LiveSeats = { listingId: string; title: string; batchName: string; seatLimit: number; sold: number; ownStudents: number; free: number };

export type MarketplaceAnalytics = {
  period: Period;
  timezone: string;
  today: string;
  figures: Figures;
  previous: Figures;
  newToYou: number;
  discountPaise: number;
  series: SeriesPoint[];
  bucket: Bucket;
  /** The chart's bucket holding today, drawn in gold, when the period reaches today. */
  currentKey: string | null;
  listings: ListingFigures[];
  byKind: { kind: ListingKind; salesPaise: number; netPaise: number; orders: number }[];
  codes: CodeFigures[];
  buyers: { new: number; returning: number };
  liveSeats: LiveSeats[];
};

const KINDS: ListingKind[] = ["course", "lecture", "combo", "batch"];

async function timezoneOf(tx: Tx, universityId: string) {
  const [u] = await tx.select({ timezone: universities.timezone }).from(universities).where(eq(universities.id, universityId));
  return u?.timezone ?? "Asia/Kolkata";
}

/** The institute's marketplace figures for a period, as Marketplace › Analytics shows them. */
export async function marketplaceAnalytics(actor: Actor, opts: { period?: string; from?: string; to?: string; now?: Date } = {}): Promise<MarketplaceAnalytics> {
  const scope = assertMarketplaceScope(actor);
  const universityId = actor.universityId!;
  const now = opts.now ?? new Date();
  return withTenant(actor, async (tx) => {
    const timezone = await timezoneOf(tx, universityId);
    const today = todayIn(timezone, now);
    const period = periodFor(opts.period, today, { from: opts.from, to: opts.to });
    const cur = await bounds(tx, period, timezone);
    const prev = await bounds(tx, period.previous, timezone);
    const span = { start: prev.start < cur.start ? prev.start : cur.start, end: prev.end > cur.end ? prev.end : cur.end };
    const [all, refunds] = await Promise.all([ordersBetween(tx, span.start, span.end, scope), refundsBetween(tx, span.start, span.end, scope)]);
    const figures = figuresOf(all, refunds, cur, now);
    const previous = figuresOf(all, refunds, prev, now);
    const sales = all.filter((o) => isSale(o) && within(o.paidAt, cur));
    const started = all.filter((o) => within(o.createdAt, cur));
    const refundedNow = refunds.filter((r) => within(r.paidAt, cur));

    // Per listing: sales, refunds, net, orders and the paid share of its checkouts.
    const byListing = new Map<string, ListingFigures>();
    const entry = (id: string, title: string | null, kind: ListingKind | null) => {
      let e = byListing.get(id);
      if (!e) byListing.set(id, (e = { listingId: id, title: title ?? "A listing", kind: kind ?? "course", salesPaise: 0, refundedPaise: 0, netPaise: 0, orders: 0, checkouts: 0, paidRate: null }));
      return e;
    };
    for (const o of sales) {
      if (!o.listingId) continue;
      const e = entry(o.listingId, o.title, o.kind);
      e.salesPaise += o.basePaise;
      e.orders++;
    }
    for (const r of refundedNow) entry(r.listingId, r.title, r.kind).refundedPaise += r.basePaise;
    const paidStarted = new Map<string, number>();
    for (const o of started) {
      if (!o.listingId) continue;
      entry(o.listingId, o.title, o.kind).checkouts++;
      if ((MONEY_IN as readonly string[]).includes(o.status)) paidStarted.set(o.listingId, (paidStarted.get(o.listingId) ?? 0) + 1);
    }
    for (const e of byListing.values()) {
      e.netPaise = e.salesPaise - e.refundedPaise;
      e.paidRate = e.checkouts ? (paidStarted.get(e.listingId) ?? 0) / e.checkouts : null;
    }
    const listings = [...byListing.values()].sort((a, b) => b.netPaise - a.netPaise || b.orders - a.orders || a.title.localeCompare(b.title));

    const byKind = KINDS.map((kind) => {
      const mine = listings.filter((l) => l.kind === kind);
      return { kind, salesPaise: mine.reduce((n, l) => n + l.salesPaise, 0), netPaise: mine.reduce((n, l) => n + l.netPaise, 0), orders: mine.reduce((n, l) => n + l.orders, 0) };
    });

    // Codes on paid orders in the period.
    const saleIds = sales.map((o) => o.id);
    const redemptions = saleIds.length
      ? await tx
          .select({ orderId: mktRedemptions.orderId, codeId: mktRedemptions.codeId, code: mktCodes.code, discountPaise: mktRedemptions.discountPaise })
          .from(mktRedemptions)
          .innerJoin(mktCodes, eq(mktCodes.id, mktRedemptions.codeId))
          .where(inArray(mktRedemptions.orderId, saleIds))
      : [];
    const baseOf = new Map(sales.map((o) => [o.id, o.basePaise]));
    const codeMap = new Map<string, CodeFigures>();
    for (const r of redemptions) {
      const c = codeMap.get(r.codeId) ?? { codeId: r.codeId, code: r.code, orders: 0, discountPaise: 0, salesPaise: 0 };
      c.orders++;
      c.discountPaise += r.discountPaise;
      c.salesPaise += baseOf.get(r.orderId) ?? 0;
      codeMap.set(r.codeId, c);
    }
    const codes = [...codeMap.values()].sort((a, b) => b.discountPaise - a.discountPaise);

    // Buyers: new to the marketplace here (no paid marketplace order before the period), or returning.
    const buyerIds = [...new Set(sales.map((o) => o.userId))];
    const before = buyerIds.length
      ? await tx
          .selectDistinct({ userId: orders.userId })
          .from(orders)
          .where(and(eq(orders.channel, "marketplace"), inArray(orders.userId, buyerIds), inArray(orders.status, [...MONEY_IN]), isNotNull(orders.gatewayPaymentId), lt(orders.paidAt, cur.start)))
      : [];
    const returning = new Set(before.map((b) => b.userId));
    const records = buyerIds.length
      ? await tx
          .select({ userId: students.userId })
          .from(students)
          .where(and(eq(students.source, "marketplace"), inArray(students.userId, buyerIds), gte(students.createdAt, cur.start), lt(students.createdAt, cur.end)))
      : [];

    const bucket = bucketFor(period.days);
    return {
      period,
      timezone,
      today,
      figures,
      previous,
      newToYou: new Set(records.map((r) => r.userId)).size,
      discountPaise: codes.reduce((n, c) => n + c.discountPaise, 0),
      series: seriesOf(all, refunds, period, timezone),
      bucket,
      currentKey: today >= period.from && today <= period.to ? bucketKey(today, bucket) : null,
      listings,
      byKind,
      codes,
      buyers: { new: buyerIds.filter((id) => !returning.has(id)).length, returning: returning.size },
      liveSeats: await liveSeatsTx(tx, scope),
    };
  });
}

/** For each listed live batch: seats sold through the marketplace, taken by the institute's own students, and free. */
async function liveSeatsTx(tx: Tx, scope: Scope): Promise<LiveSeats[]> {
  const rows = await tx.execute<{ id: string; title: string; department_id: string; batch_name: string; seat_limit: number; taken: number; sold: number }>(sql`
    select l.id, l.title, c.department_id, b.name as batch_name, b.seat_limit,
      (select count(*)::int from enrolments e where e.batch_id = b.id and (e.status in ('active', 'approved') or (e.status = 'held' and e.hold_expires_at > now()))) as taken,
      (select count(*)::int from mkt_seat_sales s join orders o on o.id = s.order_id join enrolments e on e.id = o.enrolment_id
        where s.listing_id = l.id and o.status = 'paid' and e.status in ('active', 'completed')) as sold
    from mkt_listings l
    join courses c on c.id = l.course_id
    join batches b on b.id = l.batch_id
    where l.kind = 'batch' and l.status <> 'removed'
    order by b.start_date, l.title`);
  return [...rows]
    .filter((r) => inScope(scope, r.department_id))
    .map((r) => ({
      listingId: r.id,
      title: r.title,
      batchName: r.batch_name,
      seatLimit: r.seat_limit,
      sold: r.sold,
      ownStudents: Math.max(0, r.taken - r.sold),
      free: Math.max(0, r.seat_limit - r.taken),
    }));
}

/**
 * One CSV cell. A spreadsheet runs text starting with = + - @ as a formula, so such text gets a
 * ' in front; numbers (-84.74 included) stay numbers.
 */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The analytics as CSV: one line per listing, then the totals. Money in rupees with paise. Logged. */
export async function analyticsCsv(actor: Actor, opts: { period?: string; from?: string; to?: string }): Promise<{ csv: string; filename: string }> {
  const a = await marketplaceAnalytics(actor, opts);
  const rupees = (p: number) => (p / 100).toFixed(2);
  const head = ["Listing", "Kind", "Orders", "Marketplace sales (INR)", "Refunds (INR)", "Net sales (INR)", "Checkouts started", "Paid (%)"];
  const lines = [head.map(csvCell).join(",")];
  for (const l of a.listings) {
    lines.push([l.title, SELL_LABEL[l.kind], l.orders, rupees(l.salesPaise), rupees(l.refundedPaise), rupees(l.netPaise), l.checkouts, l.paidRate === null ? "" : Math.round(l.paidRate * 100)].map(csvCell).join(","));
  }
  const f = a.figures;
  lines.push(["Total", "", f.orders, rupees(f.salesPaise), rupees(f.refundedPaise), rupees(f.netPaise), f.checkouts, f.checkouts ? Math.round((f.checkoutsPaid / f.checkouts) * 100) : ""].map(csvCell).join(","));
  await withTenant(actor, (tx) => audit(tx, actor, "marketplace.analytics_export", "mkt_listings", null, { from: a.period.from, to: a.period.to, rows: a.listings.length }));
  return { csv: `﻿${lines.join("\r\n")}\r\n`, filename: `marketplace-${a.period.from}-to-${a.period.to}.csv` };
}

/* ───────────────────────────── Zinny's Marketplace › Overview ───────────────────────────── */

/** The Zinny team works in India's time; an institute elsewhere is named with its zone on its own pages. */
export const ZINNY_TZ = "Asia/Kolkata";

/** Reading the figures: platform.marketplace, or platform.view_analytics (5.6). */
export function overviewAction(actor: Actor): "platform.marketplace" | "platform.view_analytics" | null {
  if (canPlatform(actor, "platform.marketplace")) return "platform.marketplace";
  if (canPlatform(actor, "platform.view_analytics")) return "platform.view_analytics";
  return null;
}

export type ZinnyOverview = {
  period: Period;
  today: string;
  figures: Figures;
  previous: Figures;
  series: SeriesPoint[];
  currentKey: string | null;
  topSellers: { universityId: string; name: string; slug: string; salesPaise: number; netPaise: number; orders: number }[];
  topListings: (ListingFigures & { institute: string; universityId: string })[];
  sellersByState: Record<"off" | "applied" | "approved" | "paused" | "declined", number>;
  waiting: { universityId: string; name: string; submittedAt: Date }[];
  applications: { sent: number; decided: number; medianHours: number | null; previousMedianHours: number | null };
  learners: { total: number; new: number };
};

/** The median of a list of numbers, or null for none. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Applying to a decision: each decision Zinny made on an application (approve or decline) in
 * the window, paired with the institute's latest "apply" before it, in hours.
 */
async function decisionHours(tx: Tx, start: Date, end: Date): Promise<number[]> {
  const rows = await tx.execute<{ hours: number | string }>(sql`
    select extract(epoch from (d.at - a.at)) / 3600 as hours
    from ${auditLog} d
    join lateral (
      select x.at from ${auditLog} x
      where x.university_id = d.university_id and x.action = 'marketplace.access' and x.data ->> 'action' = 'apply' and x.at <= d.at
      order by x.at desc limit 1
    ) a on true
    where d.action = 'marketplace.access' and d.data ->> 'action' in ('approve', 'decline')
      and d.at >= ${start.toISOString()}::timestamptz and d.at < ${end.toISOString()}::timestamptz`);
  return [...rows].map((r) => Number(r.hours)).filter((h) => Number.isFinite(h) && h >= 0);
}

/** Zinny's Marketplace › Overview: the same definitions as the institutes', summed across them. Read only. */
export async function zinnyMarketplaceOverview(actor: Actor, opts: { period?: string; from?: string; to?: string; now?: Date } = {}): Promise<ZinnyOverview> {
  const action = overviewAction(actor);
  if (!action) throw new ForbiddenError("Only people who decide on sellers or read Zinny's analytics can see the marketplace overview.");
  const now = opts.now ?? new Date();
  const today = todayIn(ZINNY_TZ, now);
  const period = periodFor(opts.period, today, { from: opts.from, to: opts.to });
  return withPlatformRead(actor, action, {}, async (tx) => {
    const cur = await bounds(tx, period, ZINNY_TZ);
    const prev = await bounds(tx, period.previous, ZINNY_TZ);
    const span = { start: prev.start < cur.start ? prev.start : cur.start, end: prev.end > cur.end ? prev.end : cur.end };
    const [all, refunds] = await Promise.all([ordersBetween(tx, span.start, span.end, "everywhere"), refundsBetween(tx, span.start, span.end, "everywhere")]);
    const figures = figuresOf(all, refunds, cur, now);
    const previous = figuresOf(all, refunds, prev, now);
    const sales = all.filter((o) => isSale(o) && within(o.paidAt, cur));
    const refundedNow = refunds.filter((r) => within(r.paidAt, cur));

    const unis = await tx.select({ id: universities.id, name: universities.name, slug: universities.slug }).from(universities);
    const uniOf = new Map(unis.map((u) => [u.id, u]));
    const sellers = new Map<string, { salesPaise: number; refundedPaise: number; orders: number }>();
    const seller = (id: string) => sellers.get(id) ?? (sellers.set(id, { salesPaise: 0, refundedPaise: 0, orders: 0 }), sellers.get(id)!);
    for (const o of sales) {
      seller(o.universityId).salesPaise += o.basePaise;
      seller(o.universityId).orders++;
    }
    for (const r of refundedNow) seller(r.universityId).refundedPaise += r.basePaise;
    const topSellers = [...sellers.entries()]
      .map(([id, s]) => ({ universityId: id, name: uniOf.get(id)?.name ?? "An institute", slug: uniOf.get(id)?.slug ?? "", salesPaise: s.salesPaise, netPaise: s.salesPaise - s.refundedPaise, orders: s.orders }))
      .sort((a, b) => b.netPaise - a.netPaise)
      .slice(0, 5);

    const listingMap = new Map<string, ZinnyOverview["topListings"][number]>();
    const listing = (id: string, title: string | null, kind: ListingKind | null, universityId: string) => {
      let e = listingMap.get(id);
      if (!e) {
        e = { listingId: id, title: title ?? "A listing", kind: kind ?? "course", salesPaise: 0, refundedPaise: 0, netPaise: 0, orders: 0, checkouts: 0, paidRate: null, universityId, institute: uniOf.get(universityId)?.name ?? "" };
        listingMap.set(id, e);
      }
      return e;
    };
    for (const o of sales) {
      if (!o.listingId) continue;
      const e = listing(o.listingId, o.title, o.kind, o.universityId);
      e.salesPaise += o.basePaise;
      e.orders++;
    }
    for (const r of refundedNow) listing(r.listingId, r.title, r.kind, r.universityId).refundedPaise += r.basePaise;
    for (const e of listingMap.values()) e.netPaise = e.salesPaise - e.refundedPaise;
    const topListings = [...listingMap.values()].sort((a, b) => b.netPaise - a.netPaise).slice(0, 5);

    const access = await tx.select({ universityId: sellerAccess.universityId, state: sellerAccess.state }).from(sellerAccess);
    const sellersByState = { off: 0, applied: 0, approved: 0, paused: 0, declined: 0 };
    const stateOf = new Map(access.map((a) => [a.universityId, a.state]));
    for (const u of unis) sellersByState[stateOf.get(u.id) ?? "off"]++;

    const waitingRows = await tx
      .select({ universityId: mktSellerApplications.universityId, submittedAt: mktSellerApplications.submittedAt })
      .from(mktSellerApplications)
      .innerJoin(sellerAccess, and(eq(sellerAccess.universityId, mktSellerApplications.universityId), eq(sellerAccess.state, "applied")))
      .where(eq(mktSellerApplications.status, "submitted"))
      .orderBy(mktSellerApplications.submittedAt);
    const [sent] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(auditLog)
      .where(and(eq(auditLog.action, "marketplace.access"), sql`${auditLog.data} ->> 'action' = 'apply'`, gte(auditLog.at, cur.start), lt(auditLog.at, cur.end)));
    const [hoursNow, hoursBefore] = await Promise.all([decisionHours(tx, cur.start, cur.end), decisionHours(tx, prev.start, prev.end)]);
    const [learners] = await tx
      .select({ total: sql<number>`count(*)::int`, recent: sql<number>`count(*) filter (where ${mktLearners.createdAt} >= ${cur.start.toISOString()}::timestamptz and ${mktLearners.createdAt} < ${cur.end.toISOString()}::timestamptz)::int` })
      .from(mktLearners)
      .innerJoin(users, eq(users.id, mktLearners.userId));

    const bucket = bucketFor(period.days);
    return {
      period,
      today,
      figures,
      previous,
      series: seriesOf(all, refunds, period, ZINNY_TZ),
      currentKey: today >= period.from && today <= period.to ? bucketKey(today, bucket) : null,
      topSellers,
      topListings,
      sellersByState,
      waiting: waitingRows.map((w) => ({ universityId: w.universityId, name: uniOf.get(w.universityId)?.name ?? "An institute", submittedAt: w.submittedAt })),
      applications: { sent: sent?.n ?? 0, decided: hoursNow.length, medianHours: median(hoursNow), previousMedianHours: median(hoursBefore) },
      learners: { total: learners?.total ?? 0, new: learners?.recent ?? 0 },
    };
  });
}

/** "3 h", "2 days 4 h", "Under an hour": a time to a decision. */
export function hoursText(hours: number | null): string {
  if (hours === null) return "No decisions yet";
  if (hours < 1) return "Under 1 h";
  if (hours < 48) return `${Math.round(hours)} h`;
  const days = Math.floor(hours / 24);
  const rest = Math.round(hours - days * 24);
  return rest ? `${days} days ${rest} h` : `${days} days`;
}
