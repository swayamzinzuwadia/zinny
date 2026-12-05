import { statusTone, type StateOf } from "@/components/status";
import { Badge } from "@/components/ui";
import { STATUS_LABEL, type SalesStatus } from "../sales";

/** A sale's state in statusTone()'s order tones: green is money in, warn a refund to send. */
const ORDER_STATE: Record<SalesStatus, StateOf<"order">> = {
  paid: "paid",
  partly_refunded: "part_refunded",
  refund_due: "refund_due",
  refunded: "refunded",
  pending: "pending",
  failed: "failed",
  expired: "expired",
};

/** The words stay the sales list's own (its filters and exports use them); the tone is statusTone()'s. */
export function SalesStatusBadge({ status }: { status: SalesStatus }) {
  return <Badge tone={statusTone("order", ORDER_STATE[status]).tone}>{STATUS_LABEL[status]}</Badge>;
}

const REFUND_TONE = { requested: "warn", pending: "warn", processed: "brand", failed: "danger" } as const;
const REFUND_LABEL = { requested: "Waiting for Razorpay", pending: "Processing", processed: "Refunded", failed: "Failed" } as const;

export function RefundStatusBadge({ status }: { status: keyof typeof REFUND_TONE }) {
  return <Badge tone={REFUND_TONE[status]}>{REFUND_LABEL[status]}</Badge>;
}

/** Invoices, in statusTone()'s fee words and tones: an unpaid invoice past its due date is Overdue, in danger. */
export function InvoiceStatusBadge({ status, overdue = false }: { status: "paid" | "unpaid" | "cancelled"; overdue?: boolean }) {
  const s = statusTone("fee", status === "unpaid" && overdue ? "overdue" : status);
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
