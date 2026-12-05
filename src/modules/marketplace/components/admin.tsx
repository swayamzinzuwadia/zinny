import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Badge, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { formatDate } from "@/server/lib/dates";
import { createBatchListingAction } from "../actions";
import type { BatchListingInfo, BatchListingState, ListableBatch } from "../listings";
import type { ListingKind, ListingStatus } from "../schema";
import { PAUSED_REASON } from "./seller";
export { KIND_LABEL } from "./price";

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
    <label className="flex items-start gap-3 text-[14px]">
      <input type="hidden" name="hasLateJoin" value="1" />
      <input type="checkbox" name="lateJoin" defaultChecked={checked} className="mt-0.5 size-4 shrink-0 accent-brand" />
      <span>
        <span className="font-medium">Let people join after the batch has started</span>
        <span className="block text-[13px] text-muted">Left off, the listing leaves the marketplace on the batch&apos;s first day. Either way it leaves on the last day.</span>
      </span>
    </label>
  );
}

const STATE: Record<BatchListingState, { label: string; tone: "brand" | "neutral" | "gold" }> = {
  on_sale: { label: "On sale", tone: "brand" },
  full: { label: "Batch full", tone: "gold" },
  paused: { label: "Paused", tone: "neutral" },
  ended: { label: "Batch ended", tone: "neutral" },
  closed: { label: "Batch closed", tone: "neutral" },
  started: { label: "Joining closed", tone: "neutral" },
  needs_approval: { label: "Needs approval off", tone: "gold" },
};

/** Why a live batch's listing isn't being offered though nobody paused it, for the admin. */
export const STATE_NOTE: Partial<Record<BatchListingState, string>> = {
  full: "Every seat is taken, so the marketplace shows it as full. It goes back on sale when a seat frees up or you raise the seat limit.",
  ended: "The batch has passed its last day, so it left the marketplace on its own.",
  closed: "The batch is closed or archived, so it left the marketplace on its own. Reopen the batch to offer it again.",
  started: "The batch has started and late joining is off, so it left the marketplace. Tick late joining to offer it again.",
  needs_approval: "Faculty now accept each student in this batch, so it can't be bought. Switch that off on the batch to offer it again.",
};

export function BatchStateBadge({ state }: { state: BatchListingState }) {
  return <Badge tone={STATE[state].tone}>{STATE[state].label}</Badge>;
}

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

/**
 * A listing's status in its words: "Off sale" when Zinny's decision keeps it off the
 * marketplace, otherwise its batch's state (a live batch) or its own (On sale, Paused).
 */
export function ListingBadge({ offSale, status, batch }: { offSale: boolean; status: ListingStatus; batch?: Pick<BatchListingInfo, "state"> | null }) {
  if (offSale) return <Badge>Off sale</Badge>;
  if (batch) return <BatchStateBadge state={batch.state} />;
  return <Badge tone={status === "live" ? "brand" : "neutral"}>{status === "live" ? "On sale" : "Paused"}</Badge>;
}

/** "Weekday morning · 4 Nov 2026 to 31 Jan 2027 · Mon to Fri, 9 am to 11 am". */
export function batchLine(b: Pick<BatchListingInfo, "batchName" | "startDate" | "endDate" | "timings">) {
  return `${b.batchName} · ${formatDate(b.startDate)} to ${formatDate(b.endDate)} · ${b.timings}`;
}

/** "3 sold here · 12 of 20 seats taken": marketplace seats, then the whole batch. */
export function seatsSoldLine(buyers: number, b: Pick<BatchListingInfo, "seatsTaken" | "seatLimit">) {
  return `${buyers} sold on the marketplace · ${b.seatsTaken} of ${b.seatLimit} seats taken`;
}

/**
 * "List a live batch": choose one of the batches that can be sold, set its marketplace price
 * and say whether people may join late. Batches that can't be listed are shown with the reason.
 */
export function ListBatchForm({
  uni,
  batches,
  showCourse = true,
  liveAllowed = true,
}: {
  uni: string;
  batches: ListableBatch[];
  showCourse?: boolean;
  /** Off when Zinny hasn't allowed this institute to sell seats in live batches. */
  liveAllowed?: boolean;
}) {
  const ready = batches.filter((b) => !b.problem);
  const blocked = batches.filter((b) => b.problem);
  const name = (b: ListableBatch) => (showCourse ? `${b.courseTitle}: ${b.name}` : b.name);
  if (!liveAllowed) {
    return <p className="text-[14px] text-muted">Zinny hasn&apos;t allowed seats in live batches for your institute. You can still list recordings.</p>;
  }
  return (
    <div className="space-y-5">
      {ready.length > 0 ? (
        <ActionForm action={createBatchListingAction} className="space-y-4">
          <input type="hidden" name="uni" value={uni} />
          <Field label="Batch to sell seats in" hint="Buyers join this very batch, within its seat limit. Your own students keep joining it as before.">
            <Select name="batchId" required defaultValue={ready.length === 1 ? ready[0].id : ""}>
              <option value="" disabled>
                Choose a batch
              </option>
              {ready.map((b) => (
                <option key={b.id} value={b.id}>
                  {name(b)} · starts {formatDate(b.startDate)} · {b.seatLimit - b.seatsTaken} of {b.seatLimit} seats free
                </option>
              ))}
            </Select>
          </Field>
          <PriceInputs />
          <Field label="Description" hint="Who this batch is for and what they'll be able to do by the end. The course's own description shows too.">
            <Textarea name="description" maxLength={2000} />
          </Field>
          <LateJoinInput />
          <SubmitButton pendingText="Listing…" icon="add">
            List this batch
          </SubmitButton>
        </ActionForm>
      ) : (
        <p className="text-[14px] text-muted">
          {blocked.length > 0 ? "None of your batches can be listed right now. The reasons are below." : "There are no open batches left to list. Every open batch is already on the marketplace, or none has been created yet."}
        </p>
      )}
      {blocked.length > 0 && (
        <div>
          <h4 className="mb-2 text-[13px] font-medium text-muted">Can&apos;t be listed yet</h4>
          <ul className="space-y-2">
            {blocked.map((b) => (
              <li key={b.id}>
                <Notice tone="neutral">
                  <Link href={`/${uni}/admin/products/batches/${b.id}`} className="font-medium text-ink hover:text-brand">
                    {name(b)}
                  </Link>
                  <span className="block">{b.problem}</span>
                </Notice>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
