import { formatDate } from "@/components/format";
import { Field, Input, Textarea } from "@/components/ui";
import type { BatchListingInfo, BatchListingState } from "../listings";
import type { ListingKind, ListingStatus } from "../schema";
import { PAUSED_REASON } from "./seller";

/** Title, description, price and compare-at price: the same fields for every kind of listing. */
export function ListingFieldsInputs({
  title,
  description,
  pricePaise,
  compareAtPaise,
  titlePlaceholder,
}: {
  title?: string;
  description?: string;
  pricePaise?: number;
  compareAtPaise?: number | null;
  titlePlaceholder?: string;
}) {
  return (
    <>
      <Field label="Title on the marketplace">
        <Input name="title" required minLength={3} maxLength={120} defaultValue={title} placeholder={titlePlaceholder} />
      </Field>
      <Field label="Description" hint="What buyers will learn, and who it's for.">
        <Textarea name="description" maxLength={2000} defaultValue={description} />
      </Field>
      <PriceInputs pricePaise={pricePaise} compareAtPaise={compareAtPaise} />
    </>
  );
}

function PriceInputs({ pricePaise, compareAtPaise }: { pricePaise?: number; compareAtPaise?: number | null }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Price before GST (₹)" hint="If your institute charges GST, it is added at the course's rate.">
        <Input name="price" required inputMode="decimal" placeholder="1499" defaultValue={pricePaise ? String(pricePaise / 100) : undefined} />
      </Field>
      <Field label="Compare-at price (₹)" hint="Optional. The usual price, shown struck through.">
        <Input name="compareAt" inputMode="decimal" placeholder="2999" defaultValue={compareAtPaise ? String(compareAtPaise / 100) : undefined} />
      </Field>
    </div>
  );
}

/** The late-joining tick, for a live batch. `hasLateJoin` tells the action the box was on the form at all. */
export function LateJoinInput({ checked = false }: { checked?: boolean }) {
  return (
    <label className="flex items-start gap-3 text-body">
      <input type="hidden" name="hasLateJoin" value="1" />
      <input type="checkbox" name="lateJoin" defaultChecked={checked} className="mt-0.5 size-4 shrink-0 accent-brand" />
      <span>
        <span className="font-medium">Let people join after the batch has started</span>
        <span className="block text-meta text-muted">Left off, the listing leaves the marketplace on the batch&apos;s first day. Either way it leaves on the last day.</span>
      </span>
    </label>
  );
}

/** Why a live batch's listing isn't being offered though nobody paused it, for the admin. */
export const STATE_NOTE: Partial<Record<BatchListingState, string>> = {
  full: "Every seat is taken, so the marketplace shows it as full. It goes back on sale when a seat frees up or you raise the seat limit.",
  ended: "The batch has passed its last day, so it left the marketplace on its own.",
  closed: "The batch is closed or archived, so it left the marketplace on its own. Reopen the batch to offer it again.",
  started: "The batch has started and late joining is off, so it left the marketplace. Tick late joining to offer it again.",
  needs_approval: "Faculty now accept each student in this batch, so it can't be bought. Switch that off on the batch to offer it again.",
};

/** Why a seat in a live batch can't go on sale: Zinny hasn't allowed them for this institute. */
export const NO_LIVE_SEATS_REASON = "Zinny hasn't allowed seats in live batches for your institute. You can still list recordings.";

/** The institute's seller state as a page has it (sellerGate). */
type Selling = { paused: boolean; access: { liveAllowed: boolean } };

/**
 * Why a listing that says it is on sale is off the marketplace all the same (admin redesign,
 * part 1): Zinny paused the institute's selling, or hasn't allowed seats in live batches. Buyers
 * see neither (service.ts SELLING). Null when the listing's own status, or its batch's, holds.
 */
export function offSaleBecause(selling: Selling, l: { kind: ListingKind; status: ListingStatus }): "paused" | "no_live_seats" | null {
  if (l.status !== "live") return null;
  if (selling.paused) return "paused";
  if (l.kind === "batch" && !selling.access.liveAllowed) return "no_live_seats";
  return null;
}

/** The line under a listing that is off sale because of Zinny's decision. */
export const OFF_SALE_NOTE: Record<"paused" | "no_live_seats", string> = {
  paused: "Off the marketplace while Zinny has paused your selling. Your changes show when selling resumes.",
  no_live_seats: "Off the marketplace: Zinny hasn't allowed seats in live batches for your institute.",
};

/** Why this can't go (back) on sale right now, for a locked button; null when it can. */
export function putOnSaleRefusal(selling: Selling, kind: ListingKind): string | null {
  if (selling.paused) return PAUSED_REASON;
  if (kind === "batch" && !selling.access.liveAllowed) return NO_LIVE_SEATS_REASON;
  return null;
}

/**
 * Where a listing stands, for the line under its title on its page: changes show straight
 * away only while buyers can see it. Off sale because of Zinny's decision, it says why; paused
 * by the institute, it says when it can go back on sale, as its Relist button does. A live
 * batch that left the marketplace on its own has the reason in its note (STATE_NOTE).
 */
export function whereListingStands(
  selling: Selling,
  l: { kind: ListingKind; status: ListingStatus; batch?: Pick<BatchListingInfo, "state"> | null },
): string {
  const offSale = offSaleBecause(selling, l);
  if (offSale) return OFF_SALE_NOTE[offSale];
  const seen = l.batch ? l.batch.state === "on_sale" || l.batch.state === "full" : l.status === "live";
  if (seen) return "Changes show on the marketplace straight away.";
  if (l.status === "live") return "Changes show on the marketplace once it's back on sale.";
  if (selling.paused) return "Paused by you. It can go back on sale once Zinny resumes your selling.";
  if (l.kind === "batch" && !selling.access.liveAllowed) return "Paused by you. It can't go back on sale: Zinny hasn't allowed seats in live batches for your institute.";
  return "Paused by you, so buyers can't see it. Changes show on the marketplace once it's back on sale.";
}

/** "Weekday morning · 4 Nov 2026 to 31 Jan 2027 · Mon to Fri, 9 am to 11 am". */
export function batchLine(b: Pick<BatchListingInfo, "batchName" | "startDate" | "endDate" | "timings">) {
  return `${b.batchName} · ${formatDate(b.startDate)} to ${formatDate(b.endDate)} · ${b.timings}`;
}
