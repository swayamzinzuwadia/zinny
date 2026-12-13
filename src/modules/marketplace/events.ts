/** Event handlers (contracts.md section 2). Idempotent: a redelivery finds the seat already cancelled, or the admins already told. */
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { defineHandler, type EventHandler } from "@/contracts/events";
import type { Tx } from "@/db/client";
import { batches, enrolments, notifications, orders, roleAssignments, type SellerState } from "@/db/schema";
import { payRefunds } from "@/modules/payments/schema";
import { audit, notify } from "@/server/core";
import { mktListings, mktRefunds, mktSeatSales, mktSellerApplications, mktStorefronts } from "./schema";

/** The notification kind (notifications-delivery's catalogue) for Zinny's decisions on selling. */
export const SELLER_ACCESS_KIND = "marketplace.access_changed";

/**
 * What the institute's admins are told when Zinny decides (admin redesign, part 1). The
 * institute's own moves, applying and withdrawing, need no message: its admins made them.
 */
export function sellerAccessMessage(from: SellerState, to: SellerState, note: string | null): { title: string; body: string } | null {
  const offSale = "Your listings are off the marketplace, and buyers keep what they bought.";
  if (to === "approved" && from === "applied")
    return { title: "Zinny approved your institute to sell on the marketplace", body: note ?? "You can put your courses on sale from Marketplace, Listings." };
  if (to === "approved" && from === "paused") return { title: "Zinny resumed your selling on the marketplace", body: note ?? "Your listings are back on sale." };
  if (to === "approved") return { title: "Zinny turned on selling for your institute", body: note ?? "You can put your courses on sale from Marketplace, Listings." };
  if (to === "paused") return { title: "Zinny paused your selling on the marketplace", body: `${note ?? "Zinny gave no reason."} ${offSale}` };
  if (to === "declined" && from === "applied") return { title: "Zinny didn't approve your application to sell", body: note ?? "Zinny gave no reason." };
  if (to === "declined") return { title: "Zinny ended your selling on the marketplace", body: `${note ?? "Zinny gave no reason."} ${offSale}` };
  return null;
}

/** The part of a refund that was before GST: amount × base ÷ total, rounded down, in exact integer arithmetic. */
export function refundBasePaise(amountPaise: number, order: { basePaise: number; totalPaise: number }): number {
  if (order.totalPaise <= 0) return 0;
  return Number((BigInt(amountPaise) * BigInt(order.basePaise)) / BigInt(order.totalPaise));
}

/** The listing a marketplace order was for: its seat sale (a live batch), or the recorded listing of its hidden batch. */
export async function listingOfOrder(tx: Tx, order: { id: string; batchId: string | null }): Promise<string | null> {
  const [sale] = await tx.select({ listingId: mktSeatSales.listingId }).from(mktSeatSales).where(eq(mktSeatSales.orderId, order.id));
  if (sale) return sale.listingId;
  if (!order.batchId) return null;
  const [recorded] = await tx
    .select({ id: mktListings.id })
    .from(mktListings)
    .where(and(eq(mktListings.batchId, order.batchId), ne(mktListings.kind, "batch")))
    .orderBy(desc(mktListings.createdAt))
    .limit(1);
  return recorded?.id ?? null;
}

/**
 * Records what has been refunded on a marketplace order (admin redesign, part 7): every processed
 * refund so far, its part before GST, and when the latest was processed. One row per order,
 * written again in full each time, so a redelivered event changes nothing. Other channels'
 * orders are left alone.
 */
export async function recordMarketplaceRefund(tx: Tx, orderId: string) {
  const [order] = await tx
    .select({ id: orders.id, universityId: orders.universityId, channel: orders.channel, batchId: orders.batchId, basePaise: orders.basePaise, totalPaise: orders.totalPaise })
    .from(orders)
    .where(eq(orders.id, orderId));
  if (!order || order.channel !== "marketplace") return null;
  const listingId = await listingOfOrder(tx, order);
  if (!listingId) return null;
  const [done] = await tx
    .select({ amount: sql<number>`coalesce(sum(${payRefunds.amountPaise}), 0)::bigint`, at: sql<Date | null>`max(${payRefunds.processedAt})` })
    .from(payRefunds)
    .where(and(eq(payRefunds.orderId, orderId), eq(payRefunds.status, "processed")));
  if (!done || Number(done.amount) <= 0) return null;
  const amountPaise = Math.min(Number(done.amount), order.totalPaise);
  const row = {
    universityId: order.universityId,
    listingId,
    orderId,
    amountPaise,
    basePaise: refundBasePaise(amountPaise, order),
    refundedAt: done.at ? new Date(done.at) : new Date(),
  };
  await tx
    .insert(mktRefunds)
    .values(row)
    .onConflictDoUpdate({ target: mktRefunds.orderId, set: { amountPaise: row.amountPaise, basePaise: row.basePaise, refundedAt: row.refundedAt, listingId } });
  return row;
}

export const handlers: EventHandler[] = [
  defineHandler({
    id: "marketplace.refund-ends-access",
    on: ["payment.refunded"],
    async handle({ tx, actor, event }) {
      if (!event.universityId) return;
      const { orderId } = event.payload;
      // Net sales before GST come from this row (analytics.ts), never from the payments module's refunds.
      await recordMarketplaceRefund(tx, orderId);
      const [order] = await tx
        .select({ totalPaise: orders.totalPaise, enrolmentId: orders.enrolmentId, recorded: batches.recorded })
        .from(orders)
        .innerJoin(batches, eq(batches.id, orders.batchId))
        .where(eq(orders.id, orderId));
      if (!order?.enrolmentId) return;
      // Institute students keep their seat after a refund until an admin removes it. A marketplace
      // seat exists only because of the sale, so a full refund ends it; a partial one doesn't.
      // In a live batch, only the seats sold through the marketplace are marketplace seats.
      if (!order.recorded) {
        const [sale] = await tx.select({ id: mktSeatSales.id }).from(mktSeatSales).where(eq(mktSeatSales.orderId, orderId));
        if (!sale) return;
      }
      const [{ refunded }] = await tx
        .select({ refunded: sql<number>`coalesce(sum(${payRefunds.amountPaise}), 0)::bigint` })
        .from(payRefunds)
        .where(and(eq(payRefunds.orderId, orderId), eq(payRefunds.status, "processed")));
      if (Number(refunded) < order.totalPaise) return;
      await tx
        .update(enrolments)
        .set({ status: "cancelled" })
        .where(and(eq(enrolments.id, order.enrolmentId), inArray(enrolments.status, ["active", "completed"])));
      await audit(tx, actor, "marketplace.access_ended", "enrolment", order.enrolmentId, { orderId });
    },
  }),
  defineHandler({
    id: "marketplace.tell-admins-seller-access",
    on: ["marketplace.access_changed"],
    async handle({ tx, event }) {
      if (!event.universityId) return;
      const { from, to, note } = event.payload;
      const message = sellerAccessMessage(from, to, note);
      if (!message) return;
      const [told] = await tx
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.kind, SELLER_ACCESS_KIND), sql`${notifications.data} ->> 'eventId' = ${event.id}`))
        .limit(1);
      if (told) return;
      const now = new Date();
      const admins = (
        await tx
          .select({ userId: roleAssignments.userId, endsAt: roleAssignments.endsAt })
          .from(roleAssignments)
          .where(and(eq(roleAssignments.role, "institute_admin"), eq(roleAssignments.scopeType, "university"), isNull(roleAssignments.revokedAt)))
      ).filter((a) => !a.endsAt || a.endsAt > now);
      await notify(
        tx,
        event.universityId,
        admins.map((a) => a.userId),
        { kind: SELLER_ACCESS_KIND, ...message, data: { eventId: event.id, from, to } },
      );
    },
  }),
  defineHandler({
    id: "marketplace.make-storefront",
    on: ["marketplace.access_changed"],
    // The first time Zinny lets the institute sell, its storefront starts from the application's name and about.
    async handle({ tx, event }) {
      if (!event.universityId || event.payload.to !== "approved") return;
      const [app] = await tx
        .select({ name: mktSellerApplications.storefrontName, about: mktSellerApplications.about })
        .from(mktSellerApplications)
        .orderBy(desc(mktSellerApplications.submittedAt))
        .limit(1);
      if (!app) return;
      await tx.insert(mktStorefronts).values({ universityId: event.universityId, name: app.name, about: app.about }).onConflictDoNothing();
    },
  }),
];
