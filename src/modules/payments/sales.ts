/**
 * Finance → Sales (PRD page 8: orders, payments, GST invoices; page 2: finance reports).
 *
 *  - Filters: date (the day the order was paid, or created if never paid, in the
 *    university's time zone), status, channel (portal, desk, marketplace, website: admin
 *    redesign, part 7), course, batch, and a student search.
 *  - Totals over everything the filters match: gross collected, GST, refunds, net.
 *  - Order detail: amounts, gateway ids, invoice, refund history, webhook log.
 *  - CSV export of the filtered orders.
 *
 * Viewing needs `finance.view` (Admin, Board or owner, Accounts and fees). Refunding needs
 * `finance.refund`; editing invoice settings needs `finance.manage`.
 */
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { batches, courses, enrolments, invoices, orders, universities, users } from "@/db/schema";
import type { MonthMoney } from "@/contracts/module";
import type { Tx } from "@/db/client";
import { assertCan, audit, can, withTenant, type Actor } from "@/server/core";
import { NotFoundError } from "@/server/errors";
import { dayIn, MONEY_IN, refundTotals, uni } from "./internal";
import { decimal } from "./money";
import { refundableNow } from "./refunds";
import { duePayable } from "./fee-dues";
import { payFeeDues, payManualInvoices, payRefunds } from "./schema";
import { webhookLog } from "./webhooks";

export const SALES_STATUSES = ["paid", "partly_refunded", "refund_due", "refunded", "pending", "failed", "expired"] as const;
export type SalesStatus = (typeof SALES_STATUSES)[number];

export const STATUS_LABEL: Record<SalesStatus, string> = {
  paid: "Paid",
  partly_refunded: "Partly refunded",
  refund_due: "Refund due",
  refunded: "Refunded",
  pending: "Awaiting payment",
  failed: "Failed",
  expired: "Expired",
};

/** Where an order was placed (core's order_channel). */
export const SALES_CHANNELS = ["portal", "desk", "marketplace", "website"] as const;
export type SalesChannel = (typeof SALES_CHANNELS)[number];

export const CHANNEL_LABEL: Record<SalesChannel, string> = { portal: "Student app", desk: "At the desk", marketplace: "Marketplace", website: "Your website" };

export type SalesFilters = {
  from?: string;
  to?: string;
  status?: SalesStatus;
  channel?: SalesChannel;
  courseId?: string;
  batchId?: string;
  q?: string;
  page?: number;
};

export const PAGE_SIZE = 50;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[0-9a-f-]{36}$/i;

/** Accepts URL search params and keeps only valid values. */
export function parseFilters(sp: Record<string, string | string[] | undefined>): SalesFilters {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
  };
  const f: SalesFilters = {};
  if (DATE.test(one("from"))) f.from = one("from");
  if (DATE.test(one("to"))) f.to = one("to");
  if ((SALES_STATUSES as readonly string[]).includes(one("status"))) f.status = one("status") as SalesStatus;
  if ((SALES_CHANNELS as readonly string[]).includes(one("channel"))) f.channel = one("channel") as SalesChannel;
  if (ID.test(one("course"))) f.courseId = one("course");
  if (ID.test(one("batch"))) f.batchId = one("batch");
  if (one("q")) f.q = one("q").slice(0, 80);
  const page = Number(one("page"));
  if (Number.isInteger(page) && page > 1) f.page = Math.min(page, 10_000);
  return f;
}

/** Per order: money refunded (processed) and on its way (requested or pending). */
function refundAgg() {
  return sql`(select ${payRefunds.orderId} as order_id,
      coalesce(sum(${payRefunds.amountPaise}) filter (where ${payRefunds.status} = 'processed'), 0)::int as refunded,
      coalesce(sum(${payRefunds.amountPaise}) filter (where ${payRefunds.status} in ('requested', 'pending')), 0)::int as in_flight
    from ${payRefunds} group by ${payRefunds.orderId})`;
}

const refunded = sql<number>`coalesce(r.refunded, 0)`;
const inFlight = sql<number>`coalesce(r.in_flight, 0)`;

function where(f: SalesFilters, timezone: string): SQL | undefined {
  const day = sql`(coalesce(${orders.paidAt}, ${orders.createdAt}) at time zone ${timezone})::date`;
  const conds: (SQL | undefined)[] = [
    f.from ? sql`${day} >= ${f.from}::date` : undefined,
    f.to ? sql`${day} <= ${f.to}::date` : undefined,
    f.channel ? eq(orders.channel, f.channel) : undefined,
    f.courseId ? eq(orders.courseId, f.courseId) : undefined,
    f.batchId ? eq(orders.batchId, f.batchId) : undefined,
  ];
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conds.push(or(ilike(users.name, like), ilike(users.email, like), ilike(invoices.number, like), ilike(orders.gatewayPaymentId, like)));
  }
  switch (f.status) {
    case "paid":
      conds.push(and(eq(orders.status, "paid"), sql`${refunded} = 0`));
      break;
    case "partly_refunded":
      conds.push(and(inArray(orders.status, ["paid", "refund_due"]), sql`${refunded} > 0`));
      break;
    case "refund_due":
      conds.push(eq(orders.status, "refund_due"));
      break;
    case "refunded":
    case "pending":
    case "failed":
    case "expired":
      conds.push(eq(orders.status, f.status));
      break;
  }
  return and(...conds);
}

/** The status shown for an order, with partial refunds made visible. */
export function displayStatus(status: string, refundedPaise: number): SalesStatus {
  if (status === "paid" && refundedPaise > 0) return "partly_refunded";
  return (SALES_STATUSES as readonly string[]).includes(status) ? (status as SalesStatus) : "pending";
}

function base(tx: Parameters<Parameters<typeof withTenant>[1]>[0]) {
  return tx
    .select({
      id: orders.id,
      status: orders.status,
      basePaise: orders.basePaise,
      gstPaise: orders.gstPaise,
      totalPaise: orders.totalPaise,
      createdAt: orders.createdAt,
      paidAt: orders.paidAt,
      channel: orders.channel,
      gateway: orders.gateway,
      gatewayOrderId: orders.gatewayOrderId,
      gatewayPaymentId: orders.gatewayPaymentId,
      studentName: users.name,
      studentEmail: users.email,
      courseId: courses.id,
      course: courses.title,
      batchId: batches.id,
      batch: batches.name,
      batchRecorded: batches.recorded,
      invoiceId: invoices.id,
      invoiceNumber: invoices.number,
      refundedPaise: refunded,
      refundInFlightPaise: inFlight,
      /** The student already has a seat in this course, so this payment was a second one (why a refund is due). */
      paidTwice: sql<boolean>`exists (select 1 from ${enrolments} e where e.user_id = ${orders.userId} and e.course_id = ${orders.courseId} and e.status in ('active', 'completed') and e.id is distinct from ${orders.enrolmentId})`,
    })
    .from(orders)
    .innerJoin(users, eq(users.id, orders.userId))
    .innerJoin(courses, eq(courses.id, orders.courseId))
    // Left join: an order paid on the institute's website can still be waiting for its seat, with no batch.
    .leftJoin(batches, eq(batches.id, orders.batchId))
    .leftJoin(invoices, eq(invoices.orderId, orders.id))
    .leftJoin(sql`${refundAgg()} r`, sql`r.order_id = ${orders.id}`);
}

export type SalesRow = Awaited<ReturnType<ReturnType<typeof base>["execute"]>>[number] & { display: SalesStatus; day: string };

export type SalesOverview = {
  rows: SalesRow[];
  totals: { grossPaise: number; gstPaise: number; refundsPaise: number; netPaise: number; paidOrders: number; refundDue: number; matched: number };
  page: number;
  pages: number;
  courses: { id: string; title: string }[];
  batches: { id: string; courseId: string; name: string; recorded: boolean }[];
  timezone: string;
  can: { refund: boolean; manage: boolean };
};

async function timezoneOf(tx: Parameters<Parameters<typeof withTenant>[1]>[0], universityId: string) {
  const [u] = await tx.select({ timezone: universities.timezone }).from(universities).where(eq(universities.id, universityId));
  return u?.timezone ?? "Asia/Kolkata";
}

export async function salesOverview(actor: Actor, f: SalesFilters): Promise<SalesOverview> {
  assertCan(actor, "finance.view", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const timezone = await timezoneOf(tx, uni(actor));
    const w = where(f, timezone);
    const [t] = await tx
      .select({
        matched: sql<number>`count(*)::int`,
        gross: sql<number>`coalesce(sum(${orders.totalPaise}) filter (where ${inArray(orders.status, [...MONEY_IN])}), 0)::bigint`,
        gst: sql<number>`coalesce(sum(${orders.gstPaise}) filter (where ${inArray(orders.status, [...MONEY_IN])}), 0)::bigint`,
        refunds: sql<number>`coalesce(sum(${refunded}), 0)::bigint`,
        paidOrders: sql<number>`count(*) filter (where ${inArray(orders.status, [...MONEY_IN])})::int`,
        refundDue: sql<number>`count(*) filter (where ${orders.status} = 'refund_due' and ${refunded} + ${inFlight} < ${orders.totalPaise})::int`,
      })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.userId))
      .leftJoin(invoices, eq(invoices.orderId, orders.id))
      .leftJoin(sql`${refundAgg()} r`, sql`r.order_id = ${orders.id}`)
      .where(w);
    const pages = Math.max(1, Math.ceil(t.matched / PAGE_SIZE));
    const page = Math.min(f.page ?? 1, pages);
    const rows = await base(tx)
      .where(w)
      .orderBy(desc(sql`coalesce(${orders.paidAt}, ${orders.createdAt})`), desc(orders.id))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE);
    const cs = await tx.select({ id: courses.id, title: courses.title }).from(courses).where(sql`exists (select 1 from ${orders} o where o.course_id = ${courses.id})`).orderBy(asc(courses.title));
    const bs = await tx
      .select({ id: batches.id, courseId: batches.courseId, name: batches.name, recorded: batches.recorded })
      .from(batches)
      .where(sql`exists (select 1 from ${orders} o where o.batch_id = ${batches.id})`)
      .orderBy(asc(batches.name));
    const gross = Number(t.gross);
    const refunds = Number(t.refunds);
    return {
      rows: rows.map((r) => ({ ...r, display: displayStatus(r.status, r.refundedPaise), day: dayIn(timezone, r.paidAt ?? r.createdAt) })),
      totals: { grossPaise: gross, gstPaise: Number(t.gst), refundsPaise: refunds, netPaise: gross - refunds, paidOrders: t.paidOrders, refundDue: t.refundDue, matched: t.matched },
      page,
      pages,
      courses: cs,
      batches: bs,
      timezone,
      can: { refund: can(actor, "finance.refund", { universityId: uni(actor) }), manage: can(actor, "finance.manage", { universityId: uni(actor) }) },
    };
  });
}

const requester = alias(users, "requester");

export async function orderDetail(actor: Actor, orderId: string) {
  assertCan(actor, "finance.view", { universityId: uni(actor) });
  if (!ID.test(orderId)) throw new NotFoundError("Order");
  return withTenant(actor, async (tx) => {
    const timezone = await timezoneOf(tx, uni(actor));
    const [row] = await base(tx).where(eq(orders.id, orderId));
    if (!row) throw new NotFoundError("Order");
    const [inv] = row.invoiceId ? await tx.select().from(invoices).where(eq(invoices.id, row.invoiceId)) : [];
    const refunds = await tx
      .select({ refund: payRefunds, requestedBy: requester.name })
      .from(payRefunds)
      .leftJoin(requester, eq(requester.id, payRefunds.requestedBy))
      .where(eq(payRefunds.orderId, orderId))
      .orderBy(desc(payRefunds.createdAt));
    const totals = await refundTotals(tx, orderId);
    const log = await webhookLog(tx, orderId);
    const refundable = refundableNow(row, totals.reservedPaise);
    return {
      order: { ...row, display: displayStatus(row.status, row.refundedPaise), day: dayIn(timezone, row.paidAt ?? row.createdAt) },
      invoice: inv ?? null,
      refunds: refunds.map((r) => ({ ...r.refund, requestedByName: r.requestedBy })),
      webhooks: log,
      totals,
      refundablePaise: refundable,
      timezone,
      can: {
        /** Holds finance.refund and something is left to refund. */
        refund: can(actor, "finance.refund", { universityId: uni(actor) }) && refundable > 0,
        /** Holds finance.refund at all (the refund box stays, so its last message stays visible). */
        refundAccess: can(actor, "finance.refund", { universityId: uni(actor) }),
        manage: can(actor, "finance.manage", { universityId: uni(actor) }),
      },
    };
  });
}

/** CSV cell: quoted, and prefixed when it would start a spreadsheet formula. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CSV_LIMIT = 20_000;

/** Every order the filters match (up to 20,000), as CSV with money in rupees. Needs `finance.view`; logged. */
export async function salesCsv(actor: Actor, f: SalesFilters): Promise<{ csv: string; rows: number; truncated: boolean }> {
  assertCan(actor, "finance.view", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const timezone = await timezoneOf(tx, uni(actor));
    const rows = await base(tx)
      .where(where(f, timezone))
      .orderBy(desc(sql`coalesce(${orders.paidAt}, ${orders.createdAt})`), desc(orders.id))
      .limit(CSV_LIMIT + 1);
    const truncated = rows.length > CSV_LIMIT;
    const head = [
      "Date",
      "Order id",
      "Student",
      "Email",
      "Course",
      "Batch",
      "Channel",
      "Status",
      "Taxable value (INR)",
      "GST (INR)",
      "Total (INR)",
      "Refunded (INR)",
      "Net (INR)",
      "GST invoice",
      "Gateway",
      "Gateway order id",
      "Gateway payment id",
    ];
    const lines = [head.map(csvCell).join(",")];
    for (const r of rows.slice(0, CSV_LIMIT)) {
      const money = (MONEY_IN as readonly string[]).includes(r.status);
      lines.push(
        [
          dayIn(timezone, r.paidAt ?? r.createdAt),
          r.id,
          r.studentName,
          r.studentEmail,
          r.course,
          r.batch ?? "",
          CHANNEL_LABEL[r.channel as SalesChannel] ?? r.channel,
          STATUS_LABEL[displayStatus(r.status, r.refundedPaise)],
          decimal(r.basePaise),
          decimal(r.gstPaise),
          decimal(r.totalPaise),
          decimal(r.refundedPaise),
          decimal(money ? r.totalPaise - r.refundedPaise : 0),
          r.invoiceNumber ?? "",
          r.gateway,
          r.gatewayOrderId ?? "",
          r.gatewayPaymentId ?? "",
        ]
          .map(csvCell)
          .join(","),
      );
    }
    await audit(tx, actor, "sales.export", "orders", null, { filters: f, rows: Math.min(rows.length, CSV_LIMIT) });
    return { csv: `﻿${lines.join("\r\n")}\r\n`, rows: Math.min(rows.length, CSV_LIMIT), truncated };
  });
}

/**
 * What needs the accounts team's attention: refund_due orders not yet refunded, and
 * refunds that failed or that Razorpay hasn't confirmed. Needs `finance.view` across the
 * university; returns null for anyone else (the dashboard card then shows nothing).
 */
export async function financeAttention(actor: Actor) {
  if (!can(actor, "finance.view", { universityId: uni(actor) })) return null;
  return withTenant(actor, async (tx) => {
    const due = await base(tx)
      .where(and(eq(orders.status, "refund_due"), sql`${refunded} + ${inFlight} < ${orders.totalPaise}`))
      .orderBy(asc(orders.paidAt))
      .limit(5);
    const [{ dueCount }] = await tx
      .select({ dueCount: sql<number>`count(*)::int` })
      .from(orders)
      .leftJoin(sql`${refundAgg()} r`, sql`r.order_id = ${orders.id}`)
      .where(and(eq(orders.status, "refund_due"), sql`${refunded} + ${inFlight} < ${orders.totalPaise}`));
    const [{ failed, waiting }] = await tx
      .select({
        failed: sql<number>`count(*) filter (where ${payRefunds.status} = 'failed' and ${payRefunds.createdAt} > now() - interval '30 days')::int`,
        waiting: sql<number>`count(*) filter (where ${payRefunds.status} in ('requested', 'pending'))::int`,
      })
      .from(payRefunds);
    return { due, dueCount, failedRefunds: failed, refundsInProgress: waiting };
  });
}

/* ─────────────── Collected and Revenue, one definition (admin redesign 6.11) ─────────────── */

const firstOfNext = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
};

/**
 * Money received per month from `from` to `to` ("YYYY-MM", in `timezone`): Collected (orders paid
 * on every channel, whatever became of them since, and fees recorded at the desk; including GST,
 * before refunds) and Revenue (the same before GST). The one definition behind Home, Insights and
 * Finance › Overview (core's `moneyByMonth`, from this module's `moneyIn`). Months with nothing
 * are left out.
 */
export async function monthMoneyTx(tx: Tx, timezone: string, from: string, to: string): Promise<MonthMoney[]> {
  const start = `${from}-01`;
  const end = firstOfNext(to);
  const paidDay = sql`(${orders.paidAt} at time zone ${timezone})::date`;
  const orderRows = await tx
    .select({
      month: sql<string>`to_char(${paidDay}, 'YYYY-MM')`,
      n: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${orders.totalPaise}), 0)::bigint`,
      base: sql<number>`coalesce(sum(${orders.basePaise}), 0)::bigint`,
    })
    .from(orders)
    .where(and(inArray(orders.status, [...MONEY_IN]), sql`${orders.paidAt} is not null`, sql`${paidDay} >= ${start}::date`, sql`${paidDay} < ${end}::date`))
    .groupBy(sql`1`);
  const deskRows = await tx
    .select({
      month: sql<string>`to_char(${payManualInvoices.paidOn}, 'YYYY-MM')`,
      total: sql<number>`coalesce(sum(${payManualInvoices.totalPaise}), 0)::bigint`,
      base: sql<number>`coalesce(sum(${payManualInvoices.taxablePaise}), 0)::bigint`,
    })
    .from(payManualInvoices)
    .where(and(eq(payManualInvoices.status, "paid"), sql`${payManualInvoices.paidOn} >= ${start}::date`, sql`${payManualInvoices.paidOn} < ${end}::date`))
    .groupBy(sql`1`);
  const out = new Map<string, MonthMoney>();
  const at = (month: string) => out.get(month) ?? out.set(month, { month, collectedPaise: 0, revenuePaise: 0, orders: 0, ordersPaise: 0 }).get(month)!;
  for (const r of orderRows) {
    const m = at(r.month);
    m.collectedPaise += Number(r.total);
    m.revenuePaise += Number(r.base);
    m.orders += r.n;
    m.ordersPaise += Number(r.total);
  }
  for (const r of deskRows) {
    const m = at(r.month);
    m.collectedPaise += Number(r.total);
    m.revenuePaise += Number(r.base);
  }
  return [...out.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** `ZinnyModule.moneyIn`: the months' money for this institute. Needs `finance.view` across the institute. */
export async function moneyIn(actor: Actor, months: { from: string; to: string }): Promise<MonthMoney[]> {
  assertCan(actor, "finance.view", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const [u] = await tx.select({ timezone: universities.timezone }).from(universities).where(eq(universities.id, uni(actor)));
    return monthMoneyTx(tx, u?.timezone ?? "Asia/Kolkata", months.from, months.to);
  });
}

/* ─────────────── Finance › Overview (admin redesign 4.7, part 12b) ─────────────── */

/** The four ways money comes in. Desk payments are orders placed at the desk and fees recorded there (receipts). */
export const OVERVIEW_CHANNELS = SALES_CHANNELS;

export type ChannelMoney = Record<SalesChannel, number>;

export type FinanceOverview = {
  /** "YYYY-MM", in the institute's time zone. */
  month: string;
  today: string;
  timezone: string;
  /** Collected: money received this month, including GST, before refunds (6.11). */
  collectedPaise: number;
  /** Revenue: collected minus GST. */
  revenuePaise: number;
  /** Collected last month up to the same day of the month (all of it, for a past month), for the change. */
  lastMonthPaise: number;
  /** Collected this month, by channel. The channels add up to `collectedPaise`. */
  byChannel: ChannelMoney;
  /** Each day of the month so far: collected, by channel. */
  days: { day: string; byChannel: ChannelMoney; totalPaise: number }[];
  /** Fee instalments fallen due and unpaid, and unpaid invoices past their due date, with GST. */
  outstanding: { paise: number; items: number; overdueItems: number };
  /** Orders owed a refund (paid for a seat they can't use) and what is left to send back. */
  refundsDue: { count: number; paise: number };
  /** Refunds that failed in the last 30 days (the same window as Finance › Refunds). */
  refundsFailed: number;
  can: { refund: boolean; manage: boolean };
};

const emptyChannels = (): ChannelMoney => ({ portal: 0, desk: 0, marketplace: 0, website: 0 });

/**
 * Finance › Overview: this month's money in, by channel and by day, what is owed, and refunds
 * to send. Needs `finance.view` across the institute. Orders count on the day they were paid
 * (status paid, refund due or refunded: money that came in); fees recorded at the desk count on
 * their paid date, as desk money.
 */
export async function financeOverview(actor: Actor, opts: { month?: string } = {}): Promise<FinanceOverview> {
  assertCan(actor, "finance.view", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const [u] = await tx.select({ timezone: universities.timezone, gstEnabled: universities.gstEnabled }).from(universities).where(eq(universities.id, uni(actor)));
    const timezone = u?.timezone ?? "Asia/Kolkata";
    const today = dayIn(timezone, new Date());
    const month = opts.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(opts.month) ? opts.month : today.slice(0, 7);
    const first = `${month}-01`;
    const [y, m] = month.split("-").map(Number);
    const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    const prev = m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
    const paidDay = sql`(${orders.paidAt} at time zone ${timezone})::date`;
    const orderRows = await tx
      .select({
        day: sql<string>`to_char(${paidDay}, 'YYYY-MM-DD')`,
        channel: orders.channel,
        total: sql<number>`coalesce(sum(${orders.totalPaise}), 0)::bigint`,
        base: sql<number>`coalesce(sum(${orders.basePaise}), 0)::bigint`,
      })
      .from(orders)
      .where(and(inArray(orders.status, [...MONEY_IN]), sql`${orders.paidAt} is not null`, sql`${paidDay} >= ${prev}::date`, sql`${paidDay} < ${next}::date`))
      .groupBy(sql`1`, orders.channel);
    const deskRows = await tx
      .select({
        day: sql<string>`to_char(${payManualInvoices.paidOn}, 'YYYY-MM-DD')`,
        total: sql<number>`coalesce(sum(${payManualInvoices.totalPaise}), 0)::bigint`,
        base: sql<number>`coalesce(sum(${payManualInvoices.taxablePaise}), 0)::bigint`,
      })
      .from(payManualInvoices)
      .where(and(eq(payManualInvoices.status, "paid"), sql`${payManualInvoices.paidOn} >= ${prev}::date`, sql`${payManualInvoices.paidOn} < ${next}::date`))
      .groupBy(sql`1`);

    const byDay = new Map<string, ChannelMoney>();
    const byChannel = emptyChannels();
    let collected = 0;
    let revenue = 0;
    let lastMonth = 0;
    const add = (day: string, channel: SalesChannel, total: number, base: number) => {
      if (day < first) {
        // Like for like: last month's first days, as many as this month has had so far.
        if (month !== today.slice(0, 7) || Number(day.slice(8)) <= Number(today.slice(8))) lastMonth += total;
        return;
      }
      const d = byDay.get(day) ?? emptyChannels();
      d[channel] += total;
      byDay.set(day, d);
      byChannel[channel] += total;
      collected += total;
      revenue += base;
    };
    for (const r of orderRows) add(r.day, r.channel as SalesChannel, Number(r.total), Number(r.base));
    for (const r of deskRows) add(r.day, "desk", Number(r.total), Number(r.base));
    // Collected and Revenue themselves come from the one definition Home and Insights read too.
    const [thisMonth] = await monthMoneyTx(tx, timezone, month, month);
    collected = thisMonth?.collectedPaise ?? 0;
    revenue = thisMonth?.revenuePaise ?? 0;

    // Every day of the month up to today (or the whole month, for a past one).
    const last = month === today.slice(0, 7) ? today : dayIn("UTC", new Date(Date.parse(`${next}T00:00:00Z`) - 86_400_000));
    const days: FinanceOverview["days"] = [];
    for (let t = Date.parse(`${first}T00:00:00Z`); t <= Date.parse(`${last}T00:00:00Z`); t += 86_400_000) {
      const day = new Date(t).toISOString().slice(0, 10);
      const c = byDay.get(day) ?? emptyChannels();
      days.push({ day, byChannel: c, totalPaise: c.portal + c.desk + c.marketplace + c.website });
    }

    // What is owed: instalments fallen due, and invoices past their due date.
    const dues = await tx
      .select({ amountPaise: payFeeDues.amountPaise, concessionPaise: payFeeDues.concessionPaise, lateFeePaise: payFeeDues.lateFeePaise, gstRateBp: payFeeDues.gstRateBp, dueOn: payFeeDues.dueOn })
      .from(payFeeDues)
      .where(and(eq(payFeeDues.status, "open"), sql`${payFeeDues.dueOn} <= ${today}::date`));
    const [inv] = await tx
      .select({ n: sql<number>`count(*)::int`, paise: sql<number>`coalesce(sum(${payManualInvoices.totalPaise}), 0)::bigint` })
      .from(payManualInvoices)
      .where(and(eq(payManualInvoices.status, "unpaid"), sql`${payManualInvoices.dueDate} < ${today}::date`));
    const duesPaise = dues.reduce((n, d) => n + duePayable(d, u?.gstEnabled ?? true).totalPaise, 0);
    const overdueDuesCount = dues.filter((d) => d.dueOn < today).length;

    const [due] = await tx
      .select({
        count: sql<number>`count(*)::int`,
        paise: sql<number>`coalesce(sum(${orders.totalPaise} - ${refunded} - ${inFlight}), 0)::bigint`,
      })
      .from(orders)
      .leftJoin(sql`${refundAgg()} r`, sql`r.order_id = ${orders.id}`)
      .where(and(eq(orders.status, "refund_due"), sql`${refunded} + ${inFlight} < ${orders.totalPaise}`));
    const [{ failed }] = await tx
      .select({ failed: sql<number>`count(*) filter (where ${payRefunds.status} = 'failed' and ${payRefunds.createdAt} > now() - interval '30 days')::int` })
      .from(payRefunds);

    return {
      month,
      today,
      timezone,
      collectedPaise: collected,
      revenuePaise: revenue,
      lastMonthPaise: lastMonth,
      byChannel,
      days,
      outstanding: { paise: duesPaise + Number(inv.paise), items: dues.length + inv.n, overdueItems: overdueDuesCount + inv.n },
      refundsDue: { count: due.count, paise: Number(due.paise) },
      refundsFailed: failed,
      can: { refund: can(actor, "finance.refund", { universityId: uni(actor) }), manage: can(actor, "finance.manage", { universityId: uni(actor) }) },
    };
  });
}
