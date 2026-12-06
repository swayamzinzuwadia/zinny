import "server-only";
/**
 * Zinny's Marketplace › Orders and Buyers (admin redesign, part 7): marketplace orders and
 * learners across every institute, read only, through withPlatformRead. Orders need
 * platform.marketplace or platform.finance; buyers need platform.marketplace. The Overview's
 * figures are in analytics.ts, from the same definitions as the institutes'.
 */
import { sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { canPlatform, withPlatformRead, type Actor } from "@/server/core";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { ZINNY_TZ, isAbandoned } from "./analytics";
import { ORDER_STATES, orderState, type OrderState } from "./area";
import type { ListingKind } from "./schema";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Reading marketplace orders across institutes: platform.marketplace, or platform.finance (3.2). */
export function ordersAction(actor: Actor): "platform.marketplace" | "platform.finance" | null {
  if (canPlatform(actor, "platform.marketplace")) return "platform.marketplace";
  if (canPlatform(actor, "platform.finance")) return "platform.finance";
  return null;
}

/** Each marketplace order with its buyer, institute, listing (the seat sold, or the recorded listing of its batch) and refund. */
const FROM = sql.raw(`orders o
  join users u on u.id = o.user_id
  join universities un on un.id = o.university_id
  left join lateral (select coalesce(
    (select s.listing_id from mkt_seat_sales s where s.order_id = o.id),
    (select ml.id from mkt_listings ml where ml.batch_id = o.batch_id and ml.kind <> 'batch' order by ml.created_at desc limit 1)) as listing_id) x on true
  left join mkt_listings l on l.id = x.listing_id
  left join mkt_refunds r on r.order_id = o.id`);

export type ZinnyOrderRow = {
  id: string;
  day: string;
  createdAt: Date;
  paidAt: Date | null;
  buyerName: string;
  buyerEmail: string;
  universityId: string;
  institute: string;
  slug: string;
  listingId: string | null;
  listingTitle: string | null;
  kind: ListingKind | null;
  basePaise: number;
  gstPaise: number;
  totalPaise: number;
  refundedPaise: number;
  state: OrderState;
  abandoned: boolean;
  gatewayPaymentId: string | null;
};

type Raw = {
  id: string;
  created_at: string | Date;
  paid_at: string | Date | null;
  name: string;
  email: string;
  university_id: string;
  institute: string;
  slug: string;
  listing_id: string | null;
  title: string | null;
  kind: ListingKind | null;
  base_paise: number;
  gst_paise: number;
  total_paise: number;
  status: string;
  refunded: number;
  gateway_payment_id: string | null;
};

const COLUMNS = sql.raw(`o.id, o.created_at, o.paid_at, u.name, u.email, o.university_id, un.name as institute, un.slug, x.listing_id, l.title, l.kind,
  o.base_paise, o.gst_paise, o.total_paise, o.status, coalesce(r.amount_paise, 0)::int as refunded, o.gateway_payment_id`);

function rowOf(r: Raw, now: Date): ZinnyOrderRow {
  const createdAt = new Date(r.created_at);
  const paidAt = r.paid_at ? new Date(r.paid_at) : null;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: ZINNY_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(paidAt ?? createdAt);
  return {
    id: r.id,
    day,
    createdAt,
    paidAt,
    buyerName: r.name,
    buyerEmail: r.email,
    universityId: r.university_id,
    institute: r.institute,
    slug: r.slug,
    listingId: r.listing_id,
    listingTitle: r.title,
    kind: r.kind,
    basePaise: r.base_paise,
    gstPaise: r.gst_paise,
    totalPaise: r.total_paise,
    refundedPaise: r.refunded,
    state: orderState(r.status, r.refunded, r.total_paise),
    abandoned: isAbandoned({ status: r.status, createdAt }, now),
    gatewayPaymentId: r.gateway_payment_id,
  };
}

export type ZinnyOrderFilters = { q?: string; state?: string; institute?: string; from?: string; to?: string; page?: number; size?: number };

/** Marketplace orders across institutes, newest first, by the day (India time) they were paid or started. */
export async function zinnyMarketplaceOrders(actor: Actor, f: ZinnyOrderFilters = {}) {
  const action = ordersAction(actor);
  if (!action) throw new ForbiddenError("Only people who decide on sellers or look after Zinny's money can see marketplace orders.");
  const size = f.size && [25, 50, 100].includes(f.size) ? f.size : 50;
  return withPlatformRead(actor, action, {}, async (tx) => {
    const day = sql`(coalesce(o.paid_at, o.created_at) at time zone ${ZINNY_TZ})::date`;
    const like = f.q?.trim() ? `%${f.q.trim().slice(0, 80).replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const state = f.state && (ORDER_STATES as readonly string[]).includes(f.state) ? (f.state as OrderState) : null;
    const where = sql`o.channel = 'marketplace'
      and ${f.institute && UUID.test(f.institute) ? sql`o.university_id = ${f.institute}::uuid` : sql`true`}
      and ${f.from && DATE.test(f.from) ? sql`${day} >= ${f.from}::date` : sql`true`}
      and ${f.to && DATE.test(f.to) ? sql`${day} <= ${f.to}::date` : sql`true`}
      and ${like ? sql`(u.name ilike ${like} or u.email ilike ${like} or l.title ilike ${like} or un.name ilike ${like})` : sql`true`}
      and ${
        state === "part_refunded"
          ? sql`o.status = 'paid' and coalesce(r.amount_paise, 0) > 0 and r.amount_paise < o.total_paise`
          : state === "paid"
            ? sql`o.status = 'paid' and coalesce(r.amount_paise, 0) = 0`
            : state === "refunded"
              ? sql`(o.status = 'refunded' or (o.status = 'paid' and r.amount_paise >= o.total_paise))`
              : state
                ? sql`o.status = ${state}`
                : sql`true`
      }`;
    const [{ n }] = await tx.execute<{ n: number }>(sql`select count(*)::int as n from ${FROM} where ${where}`);
    const pages = Math.max(1, Math.ceil(n / size));
    const page = Math.min(Math.max(1, f.page ?? 1), pages);
    const rows = await tx.execute<Raw>(sql`select ${COLUMNS} from ${FROM} where ${where}
      order by coalesce(o.paid_at, o.created_at) desc, o.id desc limit ${size} offset ${(page - 1) * size}`);
    const institutes = await tx.execute<{ id: string; name: string }>(sql`
      select distinct un.id, un.name from orders o join universities un on un.id = o.university_id where o.channel = 'marketplace' order by un.name`);
    const now = new Date();
    return { rows: [...rows].map((r) => rowOf(r, now)), total: n, page, size, institutes: [...institutes] };
  });
}

/** One marketplace order, read only, for its sheet. */
export async function zinnyMarketplaceOrder(actor: Actor, orderId: string): Promise<ZinnyOrderRow & { invoiceNumber: string | null }> {
  const action = ordersAction(actor);
  if (!action) throw new ForbiddenError();
  if (!UUID.test(orderId)) throw new NotFoundError("Order");
  return withPlatformRead(actor, action, {}, async (tx: Tx) => {
    const [r] = await tx.execute<Raw & { invoice: string | null }>(sql`select ${COLUMNS}, (select i.number from invoices i where i.order_id = o.id) as invoice
      from ${FROM} where o.id = ${orderId}::uuid and o.channel = 'marketplace'`);
    if (!r) throw new NotFoundError("Order");
    return { ...rowOf(r, new Date()), invoiceNumber: r.invoice };
  });
}

export type ZinnyBuyerRow = {
  userId: string;
  name: string;
  email: string;
  orders: number;
  spendPaise: number;
  institutes: string[];
  firstAt: Date;
  lastAt: Date;
  /** Signed up for the marketplace on their own, rather than as an institute's student. */
  independent: boolean;
};

/** Marketplace learners: everyone with a paid marketplace order, with what they spent before GST and where. */
export async function zinnyMarketplaceBuyers(actor: Actor, f: { q?: string; page?: number; size?: number } = {}) {
  const size = f.size && [25, 50, 100].includes(f.size) ? f.size : 50;
  return withPlatformRead(actor, "platform.marketplace", {}, async (tx) => {
    const like = f.q?.trim() ? `%${f.q.trim().slice(0, 80).replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const where = sql`o.channel = 'marketplace' and o.status in ('paid', 'refund_due', 'refunded') and o.gateway_payment_id is not null
      and ${like ? sql`(u.name ilike ${like} or u.email ilike ${like})` : sql`true`}`;
    const [{ n }] = await tx.execute<{ n: number }>(sql`select count(distinct o.user_id)::int as n from orders o join users u on u.id = o.user_id where ${where}`);
    const pages = Math.max(1, Math.ceil(n / size));
    const page = Math.min(Math.max(1, f.page ?? 1), pages);
    const rows = await tx.execute<{ user_id: string; name: string; email: string; n: number; spend: number; institutes: string[]; first_at: string | Date; last_at: string | Date; independent: boolean }>(sql`
      select o.user_id, u.name, u.email, count(*)::int as n, coalesce(sum(o.base_paise), 0)::bigint as spend,
        array_agg(distinct un.name) as institutes, min(o.paid_at) as first_at, max(o.paid_at) as last_at,
        exists (select 1 from mkt_learners ml where ml.user_id = o.user_id) as independent
      from orders o join users u on u.id = o.user_id join universities un on un.id = o.university_id
      where ${where}
      group by o.user_id, u.name, u.email
      order by max(o.paid_at) desc
      limit ${size} offset ${(page - 1) * size}`);
    return {
      rows: [...rows].map((r) => ({
        userId: r.user_id,
        name: r.name,
        email: r.email,
        orders: r.n,
        spendPaise: Number(r.spend),
        institutes: r.institutes ?? [],
        firstAt: new Date(r.first_at),
        lastAt: new Date(r.last_at),
        independent: !!r.independent,
      })) as ZinnyBuyerRow[],
      total: n,
      page,
      size,
    };
  });
}
