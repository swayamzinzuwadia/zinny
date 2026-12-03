/**
 * Event handlers (contracts.md section 2). Idempotent: rendering stores the PDF once, and
 * the email is claimed with a row update, so a redelivery never sends it twice.
 */
import { defineHandler, type EventHandler } from "@/contracts/events";
import { createDuesForSeatTx, endSeatDuesTx, seatOf } from "./fee-dues";
import { renderAndEmailInvoice } from "./invoices";

export const handlers: EventHandler[] = [
  defineHandler({
    id: "payments.invoice-ready",
    on: ["payment.confirmed"],
    async handle({ tx, actor, event }) {
      if (!event.universityId) return;
      await renderAndEmailInvoice(tx, actor, event.payload.orderId);
    },
  }),
  // v2 fees: a seat in a course with a fee plan owes its instalments. Idempotent: a seat with dues gets none again.
  defineHandler({
    id: "payments.fee-dues",
    on: ["enrolment.confirmed"],
    async handle({ tx, actor, event }) {
      if (!event.universityId) return;
      const seat = await seatOf(tx, event.payload.enrolmentId);
      if (seat.status !== "active") return;
      await createDuesForSeatTx(tx, actor, seat);
    },
  }),
  // v2 fees: a seat removed (not finished) owes nothing that hadn't fallen due yet.
  defineHandler({
    id: "payments.fee-dues-end",
    on: ["enrolment.ended"],
    async handle({ tx, actor, event }) {
      if (!event.universityId || event.payload.reason !== "cancelled") return;
      await endSeatDuesTx(tx, actor, event.payload.enrolmentId, event.occurredAt);
    },
  }),
];
