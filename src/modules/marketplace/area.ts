/**
 * The Marketplace area's reads (admin redesign, part 7): the Listings table, a listing's
 * record, the area's Overview (Needs you), Orders, Buyers and Discount codes, and what the New
 * listing sheet can offer. Every read needs the marketplace area (marketplace.view or
 * marketplace.manage) and is cut by reach, so a HOD sees their own department's listings and
 * the orders, buyers and codes made through them.
 *
 * Money follows analytics.ts: a sale is a marketplace order with a gateway payment id, paid,
 * refund due or refunded, and amounts are before GST unless a column says otherwise.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { courses, invoices, orders, universities } from "@/db/schema";
import { todayIn } from "@/components/format";
import { addDays } from "@/server/lib/dates";
import { can, reach, withTenant, type Actor } from "@/server/core";
import { NotFoundError } from "@/server/errors";
import { assertMarketplaceScope, isAbandoned, isCalendarDay, type Scope } from "./analytics";
import { comboSources, getListing, listableBatches, listableSources, listCodes, listListings, type BatchListingInfo, type BatchListingState } from "./listings";
import { mktCodes, mktListings, mktRedemptions, mktRefunds, type ListingKind, type ListingStatus } from "./schema";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The listing a marketplace order was for: the seat sold, or the recorded listing of its hidden batch. */
const LISTING_OF = sql.raw(`coalesce(
  (select s.listing_id from mkt_seat_sales s where s.order_id = o.id),
  (select ml.id from mkt_listings ml where ml.batch_id = o.batch_id and ml.kind <> 'batch' order by ml.created_at desc limit 1))`);

const SALE = sql.raw(`o.status in ('paid', 'refund_due', 'refunded') and o.gateway_payment_id is not null and o.paid_at is not null`);

/** Departments as a SQL condition on a course's department column, or true for the whole institute. */
const inDepartments = (scope: Scope, column: string) =>
  scope.all ? sql`true` : scope.departmentIds.length ? sql`${sql.raw(column)} in (${sql.join(scope.departmentIds.map((d) => sql`${d}::uuid`), sql`, `)})` : sql`false`;

async function timezoneOf(tx: Tx, universityId: string) {
  const [u] = await tx.select({ timezone: universities.timezone }).from(universities).where(eq(universities.id, universityId));
  return u?.timezone ?? "Asia/Kolkata";
}

/* ───────────────────────────── Where a listing stands ───────────────────────────── */

/** The listing's status word (statusTone's "listing" kind) and, when it is off sale, why. */
export type StandKey = "live" | "paused" | "off_sale" | "removed" | "in_review" | "changes_needed" | "taken_down";
export type Stand = { key: StandKey; reason: string | null; batchState: BatchListingState | null };

/** What the page knows of the institute's seller state (sellerGate). */
type Selling = { paused: boolean; access: { liveAllowed: boolean } };

const OFF_BY_ITSELF: Partial<Record<BatchListingState, string>> = {
  ended: "the batch has ended",
  closed: "the batch is closed",
  started: "the batch started and late joining is off",
  needs_approval: "faculty accept each student",
};

/**
 * Where a listing stands for its institute: Removed, Paused (by the institute), Off sale with
 * the reason (Zinny paused selling, live seats not allowed, or the batch left by itself), or
 * On sale. A full batch stays on sale: buyers see it as full.
 */
export function standOf(selling: Selling, l: { kind: ListingKind; status: ListingStatus | string; batch?: Pick<BatchListingInfo, "state"> | null }): Stand {
  const batchState = l.batch?.state ?? null;
  if (l.status === "removed") return { key: "removed", reason: null, batchState };
  if (l.status === "paused") return { key: "paused", reason: null, batchState };
  if (l.status === "in_review" || l.status === "changes_needed" || l.status === "taken_down") return { key: l.status, reason: null, batchState };
  if (selling.paused) return { key: "off_sale", reason: "Zinny paused your selling", batchState };
  if (l.kind === "batch" && !selling.access.liveAllowed) return { key: "off_sale", reason: "live seats not allowed", batchState };
  if (batchState && OFF_BY_ITSELF[batchState]) return { key: "off_sale", reason: OFF_BY_ITSELF[batchState]!, batchState };
  return { key: "live", reason: null, batchState };
}

/* ───────────────────────────── Listings ───────────────────────────── */

export type ListingSales = { salesPaise: number; orders: number; refundedPaise: number };

/** Sales before GST, paid orders and refunds before GST, per listing, over all time. */
async function salesByListing(tx: Tx, ids: string[]): Promise<Map<string, ListingSales>> {
  const out = new Map<string, ListingSales>();
  if (ids.length === 0) return out;
  const idList = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
  const rows = await tx.execute<{ listing_id: string; sales: number; n: number }>(sql`
    select x.listing_id, coalesce(sum(x.base_paise), 0)::bigint as sales, count(*)::int as n
    from (select ${LISTING_OF} as listing_id, o.base_paise from orders o where o.channel = 'marketplace' and ${SALE}) x
    where x.listing_id in (${idList})
    group by x.listing_id`);
  const refunds = await tx
    .select({ listingId: mktRefunds.listingId, base: sql<number>`coalesce(sum(${mktRefunds.basePaise}), 0)::bigint` })
    .from(mktRefunds)
    .where(inArray(mktRefunds.listingId, ids))
    .groupBy(mktRefunds.listingId);
  for (const r of rows) out.set(r.listing_id, { salesPaise: Number(r.sales), orders: r.n, refundedPaise: 0 });
  for (const r of refunds) out.set(r.listingId, { ...(out.get(r.listingId) ?? { salesPaise: 0, orders: 0 }), refundedPaise: Number(r.base) });
  return out;
}

export type ListingRow = Awaited<ReturnType<typeof listListings>>[number] & ListingSales & { departmentId: string };

/** Every listing this person may see, removed ones too, with its sales: Marketplace › Listings. */
export async function listingRows(actor: Actor): Promise<ListingRow[]> {
  assertMarketplaceScope(actor);
  const listings = await listListings(actor, { removed: true });
  return withTenant(actor, async (tx) => {
    const sales = await salesByListing(tx, listings.map((l) => l.id));
    const depts = new Map(
      listings.length
        ? (await tx.select({ id: mktListings.id, departmentId: courses.departmentId }).from(mktListings).innerJoin(courses, eq(courses.id, mktListings.courseId)).where(inArray(mktListings.id, listings.map((l) => l.id)))).map((r) => [r.id, r.departmentId])
        : [],
    );
    return listings.map((l) => ({ ...l, ...(sales.get(l.id) ?? { salesPaise: 0, orders: 0, refundedPaise: 0 }), departmentId: depts.get(l.id) ?? "" }));
  });
}

/* ───────────────────────────── One listing ───────────────────────────── */

export type ListingRecord = Awaited<ReturnType<typeof getListing>> & {
  sales: ListingSales;
  netPaise: number;
  checkouts: number;
  checkoutsPaid: number;
  refunds: number;
  courseTitle: string;
};

/** One listing for its record page: the listing, its sales, refunds and the paid share of its checkouts. */
export async function listingRecord(actor: Actor, listingId: string): Promise<ListingRecord> {
  assertMarketplaceScope(actor);
  if (!UUID.test(listingId)) throw new NotFoundError("Listing");
  const listing = await getListing(actor, listingId, { removed: true });
  return withTenant(actor, async (tx) => {
    const sales = (await salesByListing(tx, [listing.id])).get(listing.id) ?? { salesPaise: 0, orders: 0, refundedPaise: 0 };
    const [started] = await tx.execute<{ n: number; paid: number }>(sql`
      select count(*)::int as n, count(*) filter (where o.status in ('paid', 'refund_due', 'refunded'))::int as paid
      from orders o where o.channel = 'marketplace' and ${LISTING_OF} = ${listing.id}::uuid`);
    const [refunds] = await tx.select({ n: sql<number>`count(*)::int` }).from(mktRefunds).where(eq(mktRefunds.listingId, listing.id));
    const [course] = await tx.select({ title: courses.title }).from(courses).where(eq(courses.id, listing.courseId));
    return {
      ...listing,
      sales,
      netPaise: sales.salesPaise - sales.refundedPaise,
      checkouts: started?.n ?? 0,
      checkoutsPaid: started?.paid ?? 0,
      refunds: refunds?.n ?? 0,
      courseTitle: course?.title ?? listing.title,
    };
  });
}

/* ───────────────────────────── Orders ───────────────────────────── */

/** Each order's one status word. Abandoned is a checkout still waiting for payment after 1 hour. */
export const ORDER_STATES = ["pending", "abandoned", "paid", "part_refunded", "refund_due", "refunded", "failed", "expired"] as const;
export type OrderState = (typeof ORDER_STATES)[number];

export type MarketOrderRow = {
  id: string;
  day: string;
  createdAt: Date;
  paidAt: Date | null;
  buyerName: string;
  buyerEmail: string;
  userId: string;
  listingId: string | null;
  listingTitle: string | null;
  kind: ListingKind | null;
  basePaise: number;
  gstPaise: number;
  totalPaise: number;
  refundedPaise: number;
  state: OrderState;
  /** Waiting for payment after 1 hour, expired or failed (5.8). */
  abandoned: boolean;
};

export type OrderFilters = { q?: string; state?: string; from?: string; to?: string; listing?: string; page?: number; size?: number };

/**
 * The order's status word: a paid order with money sent back is part refunded, and a checkout
 * still waiting for payment after 1 hour is abandoned (with expired and failed ones, the
 * Abandoned figure in Analytics).
 */
export function orderState(status: string, refundedPaise: number, totalPaise: number, started?: { createdAt: Date; now: Date }): OrderState {
  if (status === "paid" && refundedPaise > 0) return refundedPaise >= totalPaise ? "refunded" : "part_refunded";
  if (status === "pending" && started && isAbandoned({ status, createdAt: started.createdAt }, started.now)) return "abandoned";
  return status !== "abandoned" && (ORDER_STATES as readonly string[]).includes(status) ? (status as OrderState) : "pending";
}

/** The SQL condition for a status filter on `orders o` left joined to `mkt_refunds r`. */
export function orderStateCond(state: OrderState | null) {
  switch (state) {
    case null:
      return sql`true`;
    case "part_refunded":
      return sql`o.status = 'paid' and coalesce(r.amount_paise, 0) > 0 and r.amount_paise < o.total_paise`;
    case "paid":
      return sql`o.status = 'paid' and coalesce(r.amount_paise, 0) = 0`;
    case "refunded":
      return sql`(o.status = 'refunded' or (o.status = 'paid' and r.amount_paise >= o.total_paise))`;
    case "pending":
      return sql`o.status = 'pending' and o.created_at >= now() - interval '1 hour'`;
    case "abandoned":
      return sql`o.status = 'pending' and o.created_at < now() - interval '1 hour'`;
    default:
      return sql`o.status = ${state}`;
  }
}

/**
 * Marketplace orders only, newest first, by the day they were paid (or started, if never
 * paid) in the institute's time zone: the same day Finance › Orders files them under.
 */
export async function marketplaceOrders(actor: Actor, f: OrderFilters = {}): Promise<{ rows: MarketOrderRow[]; total: number; page: number; size: number; timezone: string }> {
  const scope = assertMarketplaceScope(actor);
  const size = f.size && [25, 50, 100].includes(f.size) ? f.size : 50;
  return withTenant(actor, async (tx) => {
    const timezone = await timezoneOf(tx, actor.universityId!);
    const day = sql`(coalesce(o.paid_at, o.created_at) at time zone ${timezone})::date`;
    const like = f.q?.trim() ? `%${f.q.trim().slice(0, 80).replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const state = f.state && (ORDER_STATES as readonly string[]).includes(f.state) ? (f.state as OrderState) : null;
    const stateCond = orderStateCond(state);
    const where = sql`o.channel = 'marketplace'
      and ${inDepartments(scope, "c.department_id")}
      and ${isCalendarDay(f.from) ? sql`${day} >= ${f.from}::date` : sql`true`}
      and ${isCalendarDay(f.to) ? sql`${day} <= ${f.to}::date` : sql`true`}
      and ${f.listing && UUID.test(f.listing) ? sql`x.listing_id = ${f.listing}::uuid` : sql`true`}
      and ${like ? sql`(u.name ilike ${like} or u.email ilike ${like} or l.title ilike ${like})` : sql`true`}
      and ${stateCond}`;
    const from = sql`orders o
      join users u on u.id = o.user_id
      left join lateral (select ${LISTING_OF} as listing_id) x on true
      left join mkt_listings l on l.id = x.listing_id
      left join courses c on c.id = l.course_id
      left join mkt_refunds r on r.order_id = o.id`;
    const [{ n }] = await tx.execute<{ n: number }>(sql`select count(*)::int as n from ${from} where ${where}`);
    const pages = Math.max(1, Math.ceil(n / size));
    const page = Math.min(Math.max(1, f.page ?? 1), pages);
    const rows = await tx.execute<{
      id: string;
      created_at: string | Date;
      paid_at: string | Date | null;
      name: string;
      email: string;
      user_id: string;
      listing_id: string | null;
      title: string | null;
      kind: ListingKind | null;
      base_paise: number;
      gst_paise: number;
      total_paise: number;
      status: string;
      refunded: number;
    }>(sql`select o.id, o.created_at, o.paid_at, u.name, u.email, o.user_id, x.listing_id, l.title, l.kind, o.base_paise, o.gst_paise, o.total_paise, o.status, coalesce(r.amount_paise, 0)::int as refunded
      from ${from} where ${where}
      order by coalesce(o.paid_at, o.created_at) desc, o.id desc
      limit ${size} offset ${(page - 1) * size}`);
    const now = new Date();
    return {
      rows: [...rows].map((r) => {
        const createdAt = new Date(r.created_at);
        const paidAt = r.paid_at ? new Date(r.paid_at) : null;
        return {
          id: r.id,
          day: todayIn(timezone, paidAt ?? createdAt),
          createdAt,
          paidAt,
          buyerName: r.name,
          buyerEmail: r.email,
          userId: r.user_id,
          listingId: r.listing_id,
          listingTitle: r.title,
          kind: r.kind,
          basePaise: r.base_paise,
          gstPaise: r.gst_paise,
          totalPaise: r.total_paise,
          refundedPaise: r.refunded,
          state: orderState(r.status, r.refunded, r.total_paise, { createdAt, now }),
          abandoned: isAbandoned({ status: r.status, createdAt }, now),
        };
      }),
      total: n,
      page,
      size,
      timezone,
    };
  });
}

export type MarketOrderDetail = MarketOrderRow & {
  invoiceNumber: string | null;
  gatewayPaymentId: string | null;
  code: { code: string; discountPaise: number } | null;
  refundedAt: Date | null;
  refundedBasePaise: number;
  timezone: string;
  /** Holds finance.refund: the order's Send a refund is in Finance › Orders. */
  canRefund: boolean;
};

/** One marketplace order, for its sheet. Refused (not found) outside this person's reach. */
export async function marketplaceOrder(actor: Actor, orderId: string): Promise<MarketOrderDetail> {
  const scope = assertMarketplaceScope(actor);
  if (!UUID.test(orderId)) throw new NotFoundError("Order");
  return withTenant(actor, async (tx) => {
    const timezone = await timezoneOf(tx, actor.universityId!);
    const [r] = await tx.execute<{
      id: string;
      created_at: string | Date;
      paid_at: string | Date | null;
      name: string;
      email: string;
      user_id: string;
      listing_id: string | null;
      title: string | null;
      kind: ListingKind | null;
      department_id: string | null;
      base_paise: number;
      gst_paise: number;
      total_paise: number;
      status: string;
      gateway_payment_id: string | null;
    }>(sql`select o.id, o.created_at, o.paid_at, u.name, u.email, o.user_id, x.listing_id, l.title, l.kind, c.department_id, o.base_paise, o.gst_paise, o.total_paise, o.status, o.gateway_payment_id
      from orders o join users u on u.id = o.user_id
      left join lateral (select ${LISTING_OF} as listing_id) x on true
      left join mkt_listings l on l.id = x.listing_id
      left join courses c on c.id = l.course_id
      where o.id = ${orderId}::uuid and o.channel = 'marketplace'`);
    if (!r || !(scope.all || (r.department_id && scope.departmentIds.includes(r.department_id)))) throw new NotFoundError("Order");
    const [[inv], [refund], [code]] = await Promise.all([
      tx.select({ number: invoices.number }).from(invoices).where(eq(invoices.orderId, orderId)),
      tx.select().from(mktRefunds).where(eq(mktRefunds.orderId, orderId)),
      tx.select({ code: mktCodes.code, discountPaise: mktRedemptions.discountPaise }).from(mktRedemptions).innerJoin(mktCodes, eq(mktCodes.id, mktRedemptions.codeId)).where(eq(mktRedemptions.orderId, orderId)),
    ]);
    const createdAt = new Date(r.created_at);
    const paidAt = r.paid_at ? new Date(r.paid_at) : null;
    const refunded = refund?.amountPaise ?? 0;
    return {
      id: r.id,
      day: todayIn(timezone, paidAt ?? createdAt),
      createdAt,
      paidAt,
      buyerName: r.name,
      buyerEmail: r.email,
      userId: r.user_id,
      listingId: r.listing_id,
      listingTitle: r.title,
      kind: r.kind,
      basePaise: r.base_paise,
      gstPaise: r.gst_paise,
      totalPaise: r.total_paise,
      refundedPaise: refunded,
      state: orderState(r.status, refunded, r.total_paise, { createdAt, now: new Date() }),
      abandoned: isAbandoned({ status: r.status, createdAt }, new Date()),
      invoiceNumber: inv?.number ?? null,
      gatewayPaymentId: r.gateway_payment_id,
      code: code ?? null,
      refundedAt: refund?.refundedAt ?? null,
      refundedBasePaise: refund?.basePaise ?? 0,
      timezone,
      canRefund: can(actor, "finance.refund", { universityId: actor.universityId! }),
    };
  });
}

/* ───────────────────────────── Buyers ───────────────────────────── */

export type BuyerRow = {
  userId: string;
  name: string;
  email: string;
  /** The institute's student record of them, to open. */
  studentId: string | null;
  /** "marketplace": their record here came from the marketplace; otherwise they were already a student. */
  newThroughMarketplace: boolean;
  bought: string[];
  orders: number;
  spendPaise: number;
  firstAt: Date;
  lastAt: Date;
  /** Their average progress across what they bought, 0 to 100; null when nothing they bought tracks progress. */
  progress: number | null;
};

/** One row per buyer: what they bought, what they spent before GST, when, and how far they are. */
export async function marketplaceBuyers(actor: Actor, f: { q?: string; kind?: "new" | "existing"; page?: number; size?: number } = {}) {
  const scope = assertMarketplaceScope(actor);
  const size = f.size && [25, 50, 100].includes(f.size) ? f.size : 50;
  return withTenant(actor, async (tx) => {
    const like = f.q?.trim() ? `%${f.q.trim().slice(0, 80).replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const rows = await tx.execute<{
      user_id: string;
      name: string;
      email: string;
      student_id: string | null;
      source: string | null;
      bought: string[];
      n: number;
      spend: number;
      first_at: string | Date;
      last_at: string | Date;
      progress: number | null;
    }>(sql`
      select o.user_id, u.name, u.email, s.id as student_id, s.source,
        array_agg(distinct l.title) filter (where l.title is not null) as bought,
        count(*)::int as n, coalesce(sum(o.base_paise), 0)::bigint as spend,
        min(o.paid_at) as first_at, max(o.paid_at) as last_at,
        (select round(avg(p.percent))::int from content_course_progress p
          where p.enrolment_id in (select o2.enrolment_id from orders o2 where o2.user_id = o.user_id and o2.channel = 'marketplace' and o2.enrolment_id is not null)) as progress
      from orders o
      join users u on u.id = o.user_id
      left join lateral (select ${LISTING_OF} as listing_id) x on true
      left join mkt_listings l on l.id = x.listing_id
      left join courses c on c.id = l.course_id
      left join students s on s.user_id = o.user_id
      where o.channel = 'marketplace' and ${SALE} and ${inDepartments(scope, "c.department_id")}
        and ${like ? sql`(u.name ilike ${like} or u.email ilike ${like})` : sql`true`}
      group by o.user_id, u.name, u.email, s.id, s.source
      order by max(o.paid_at) desc`);
    const all: BuyerRow[] = [...rows].map((r) => ({
      userId: r.user_id,
      name: r.name,
      email: r.email,
      studentId: r.student_id,
      newThroughMarketplace: r.source === "marketplace",
      bought: r.bought ?? [],
      orders: r.n,
      spendPaise: Number(r.spend),
      firstAt: new Date(r.first_at),
      lastAt: new Date(r.last_at),
      progress: r.progress === null ? null : Number(r.progress),
    }));
    const shown = f.kind === "new" ? all.filter((b) => b.newThroughMarketplace) : f.kind === "existing" ? all.filter((b) => !b.newThroughMarketplace) : all;
    const pages = Math.max(1, Math.ceil(shown.length / size));
    const page = Math.min(Math.max(1, f.page ?? 1), pages);
    return {
      rows: shown.slice((page - 1) * size, page * size),
      total: shown.length,
      counts: { all: all.length, new: all.filter((b) => b.newThroughMarketplace).length, existing: all.filter((b) => !b.newThroughMarketplace).length },
      page,
      size,
      canOpen: can(actor, "user.view", { universityId: actor.universityId! }) || scope.departmentIds.length > 0,
    };
  });
}

/** The buyers of one listing, for its record's Buyers tab. */
export async function listingBuyers(actor: Actor, listingId: string) {
  assertMarketplaceScope(actor);
  if (!UUID.test(listingId)) throw new NotFoundError("Listing");
  await getListing(actor, listingId, { removed: true });
  return withTenant(actor, async (tx) => {
    const rows = await tx.execute<{ user_id: string; name: string; email: string; student_id: string | null; source: string | null; paid_at: string | Date; base_paise: number; refunded: number; total_paise: number; status: string }>(sql`
      select o.user_id, u.name, u.email, s.id as student_id, s.source, o.paid_at, o.base_paise, o.total_paise, o.status, coalesce(r.amount_paise, 0)::int as refunded
      from orders o join users u on u.id = o.user_id
      left join students s on s.user_id = o.user_id
      left join mkt_refunds r on r.order_id = o.id
      where o.channel = 'marketplace' and ${SALE} and ${LISTING_OF} = ${listingId}::uuid
      order by o.paid_at desc`);
    return [...rows].map((r) => ({
      userId: r.user_id,
      name: r.name,
      email: r.email,
      studentId: r.student_id,
      newThroughMarketplace: r.source === "marketplace",
      paidAt: new Date(r.paid_at),
      basePaise: r.base_paise,
      state: orderState(r.status, r.refunded, r.total_paise),
    }));
  });
}

/* ───────────────────────────── Discount codes ───────────────────────────── */

export type CodeRow = Awaited<ReturnType<typeof listCodes>>[number] & { discountPaise: number; orders: number; salesPaise: number };

/** Codes with what they gave away and the paid orders they were used on. */
export async function codeRows(actor: Actor): Promise<CodeRow[]> {
  assertMarketplaceScope(actor);
  const codes = await listCodes(actor);
  if (codes.length === 0) return [];
  return withTenant(actor, async (tx) => {
    const used = await tx
      .select({
        codeId: mktRedemptions.codeId,
        discount: sql<number>`coalesce(sum(${mktRedemptions.discountPaise}), 0)::bigint`,
        n: sql<number>`count(*)::int`,
        sales: sql<number>`coalesce(sum(${orders.basePaise}), 0)::bigint`,
      })
      .from(mktRedemptions)
      .innerJoin(orders, eq(orders.id, mktRedemptions.orderId))
      .where(and(inArray(mktRedemptions.codeId, codes.map((c) => c.id)), inArray(orders.status, ["paid", "refund_due", "refunded"]), sql`${orders.gatewayPaymentId} is not null`))
      .groupBy(mktRedemptions.codeId);
    const by = new Map(used.map((u) => [u.codeId, u]));
    return codes.map((c) => ({ ...c, discountPaise: Number(by.get(c.id)?.discount ?? 0), orders: by.get(c.id)?.n ?? 0, salesPaise: Number(by.get(c.id)?.sales ?? 0) }));
  });
}

/* ───────────────────────────── The Overview's Needs you ───────────────────────────── */

export type NeedsYou = {
  /** Live batches that left the marketplace on their own, with why. */
  offSale: { listingId: string; title: string; batchName: string; batchId: string; reason: string; canOpenBatch: boolean }[];
  /** `canOpenBatch`: whether this person may open the batch's page (`batch.view` on its department). */
  full: { listingId: string; title: string; batchName: string; batchId: string; canOpenBatch: boolean }[];
  /** Codes that stop working within 7 days. */
  codesEnding: { id: string; code: string; endsOn: string }[];
  /** Marketplace orders waiting for a refund. */
  refundsDue: number;
};

const LEFT_BECAUSE: Partial<Record<BatchListingState, string>> = {
  ended: "The batch has ended",
  closed: "The batch is closed or archived",
  started: "The batch started and late joining is off",
  needs_approval: "Faculty now accept each student",
};

export async function needsYou(actor: Actor): Promise<NeedsYou> {
  const scope = assertMarketplaceScope(actor);
  const [listings, codes] = await Promise.all([listListings(actor), listCodes(actor)]);
  return withTenant(actor, async (tx) => {
    const timezone = await timezoneOf(tx, actor.universityId!);
    const today = todayIn(timezone);
    const week = addDays(today, 7);
    const live = listings.filter((l) => l.kind === "batch" && l.batch && l.status === "live");
    const [due] = await tx.execute<{ n: number }>(sql`
      select count(*)::int as n from orders o
      left join lateral (select ${LISTING_OF} as listing_id) x on true
      left join mkt_listings l on l.id = x.listing_id
      left join courses c on c.id = l.course_id
      left join mkt_refunds r on r.order_id = o.id
      where o.channel = 'marketplace' and o.status = 'refund_due' and coalesce(r.amount_paise, 0) < o.total_paise
        and ${inDepartments(scope, "c.department_id")}`);
    // Seeing a listing (marketplace.view) is not the right to open its batch (batch.view):
    // Accounts & Fees and Board / Owner see these rows without it.
    const asked = live.filter((l) => LEFT_BECAUSE[l.batch!.state] || l.batch!.state === "full");
    const departments = new Map(
      asked.length
        ? (await tx.select({ id: mktListings.id, departmentId: courses.departmentId }).from(mktListings).innerJoin(courses, eq(courses.id, mktListings.courseId)).where(inArray(mktListings.id, asked.map((l) => l.id)))).map((r) => [r.id, r.departmentId] as const)
        : [],
    );
    const everyBatch = reach(actor, "batch.view", actor.universityId!).all;
    const canOpenBatch = (listingId: string) => {
      const departmentId = departments.get(listingId);
      return everyBatch || (!!departmentId && can(actor, "batch.view", { universityId: actor.universityId!, departmentIds: [departmentId] }));
    };
    return {
      offSale: live
        .filter((l) => LEFT_BECAUSE[l.batch!.state])
        .map((l) => ({ listingId: l.id, title: l.title, batchName: l.batch!.batchName, batchId: l.batchId, reason: LEFT_BECAUSE[l.batch!.state]!, canOpenBatch: canOpenBatch(l.id) })),
      full: live.filter((l) => l.batch!.state === "full").map((l) => ({ listingId: l.id, title: l.title, batchName: l.batch!.batchName, batchId: l.batchId, canOpenBatch: canOpenBatch(l.id) })),
      codesEnding: codes.filter((c) => c.status === "active" && c.endsOn && c.endsOn >= today && c.endsOn <= week).map((c) => ({ id: c.id, code: c.code, endsOn: c.endsOn! })),
      refundsDue: due?.n ?? 0,
    };
  });
}

/* ───────────────────────────── New listing: what each kind can sell ───────────────────────────── */

export type NewListingOptions = {
  sources: Awaited<ReturnType<typeof listableSources>>;
  comboCourses: Awaited<ReturnType<typeof comboSources>>;
  batches: Awaited<ReturnType<typeof listableBatches>>;
  /** There are courses with a ready video lesson, and every one is already listed as a recorded course. */
  allCoursesListed: boolean;
};

/** Everything this person could put on sale, of one course (`courseId`) or of all theirs. */
export async function newListingOptions(actor: Actor, courseId?: string): Promise<NewListingOptions> {
  const course = courseId && UUID.test(courseId) ? courseId : undefined;
  const [sources, comboCourses, batches] = await Promise.all([listableSources(actor), comboSources(actor), listableBatches(actor, course)]);
  const mine = course ? sources.filter((s) => s.id === course) : sources;
  // comboSources is every course in reach with a ready video lesson, listed or not.
  const withVideo = course ? comboCourses.filter((c) => c.id === course) : comboCourses;
  return {
    sources: mine,
    comboCourses,
    batches,
    allCoursesListed: withVideo.length > 0 && !mine.some((s) => s.canSellWhole),
  };
}

/** The GST a buyer pays on top of a course's price, in percent: 0 when the institute doesn't charge GST. */
export async function gstPercentOf(actor: Actor, courseId: string | null): Promise<number> {
  if (!courseId || !UUID.test(courseId)) return 0;
  assertMarketplaceScope(actor);
  return withTenant(actor, async (tx) => {
    const [row] = await tx
      .select({ rate: courses.gstRateBp, on: universities.gstEnabled })
      .from(courses)
      .innerJoin(universities, eq(universities.id, courses.universityId))
      .where(eq(courses.id, courseId));
    return row && row.on ? row.rate / 100 : 0;
  });
}

/** One course on the marketplace, for the course page's summary line: its listings (combos it is in too) and their sales. */
export async function courseListingSummary(actor: Actor, courseId: string) {
  const scope = assertMarketplaceScope(actor);
  if (!UUID.test(courseId)) throw new NotFoundError("Course");
  return withTenant(actor, async (tx) => {
    const [course] = await tx.select({ departmentId: courses.departmentId }).from(courses).where(eq(courses.id, courseId));
    if (!course || !(scope.all || scope.departmentIds.includes(course.departmentId))) throw new NotFoundError("Course");
    const rows = await tx.execute<{ id: string; status: string }>(sql`
      select l.id, l.status from mkt_listings l
      where l.status <> 'removed' and (l.course_id = ${courseId}::uuid
        or exists (select 1 from mkt_combo_courses cc where cc.listing_id = l.id and cc.course_id = ${courseId}::uuid)
        or (l.kind = 'lecture' and exists (select 1 from content_lessons cl where cl.id = l.source_lesson_id and cl.course_id = ${courseId}::uuid)))`);
    const ids = [...rows].map((r) => r.id);
    const sales = await salesByListing(tx, ids);
    let salesPaise = 0;
    let orders = 0;
    for (const s of sales.values()) {
      salesPaise += s.salesPaise - s.refundedPaise;
      orders += s.orders;
    }
    return { listings: ids.length, onSale: [...rows].filter((r) => r.status === "live").length, netPaise: salesPaise, orders };
  });
}
