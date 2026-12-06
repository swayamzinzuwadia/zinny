/**
 * The Marketplace area's sheets (admin redesign, part 7), each driven by the address:
 *  - New listing (`?sheet=new-listing&sell=<kind>&source=<id>`), in 4 steps, for every kind. It
 *    replaces the two inline forms on Listings and the combo form. `course=<id>` fills in the
 *    course (the course's "Sell on the marketplace").
 *  - Edit listing (`?sheet=edit-listing`), New code (`?sheet=new-code&listing=<id>`), Edit
 *    storefront (`?sheet=storefront`) and an order (`?sheet=order&order=<id>`).
 * Server components: the sheet frame and the details step are the kit's and ./new-listing-form.
 */
import Form from "next/form";
import Link from "next/link";
import type { ReactNode } from "react";
import { DateField } from "@/components/date-time-fields";
import { formatDate, formatDateTime, formatMoney } from "@/components/format";
import { KeyValue } from "@/components/key-value";
import { Sheet, SheetBody, SheetClose, SheetFooter, SheetForm } from "@/components/sheet";
import { ActionLink, ButtonLabel, Field, Input, Notice, Select, actionClass } from "@/components/ui";
import { SubmitButton } from "@/components/forms";
import { createCodeAction, newListingAction, updateListingAction, updateStorefrontAction } from "../actions";
import type { MarketOrderDetail, NewListingOptions } from "../area";
import { SELL_LABEL } from "../kinds";
import type { ListingKind } from "../schema";
import { LateJoinInput, ListingFieldsInputs, NO_LIVE_SEATS_REASON } from "./admin";
import { OrderStatusBadge } from "./area";
import { NewListingForm } from "./new-listing-form";
import { PAUSED_REASON } from "./seller";
import { CountedTextarea } from "./seller-fields";

export const NEW_LISTING = "new-listing";
const NEW_LISTING_PARAMS = ["sell", "source", "course"];

/** The kinds in the order the sheet offers them, in the words of 4.14. */
export const SELL_KINDS: { kind: ListingKind; label: string; what: string }[] = [
  { kind: "course", label: SELL_LABEL.course, what: "Every recorded lesson of one course" },
  { kind: "lecture", label: SELL_LABEL.lecture, what: "One video lesson on its own" },
  { kind: "combo", label: SELL_LABEL.combo, what: "Two or more courses' recordings at one price" },
  { kind: "batch", label: SELL_LABEL.batch, what: "A seat in one of your real batches" },
];

export { SELL_LABEL };

/** What each kind can sell now, or why not: step 1 says it for each. */
export function kindReadiness(o: NewListingOptions, liveAllowed: boolean): Record<ListingKind, { ready: boolean; text: string }> {
  const whole = o.sources.filter((s) => s.canSellWhole).length;
  const lectures = o.sources.reduce((n, s) => n + s.lectures.length, 0);
  const batches = o.batches.filter((b) => !b.problem).length;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return {
    course: whole
      ? { ready: true, text: `${plural(whole, "course is", "courses are")} ready to sell` }
      : o.allCoursesListed
        ? { ready: false, text: "Every course with a ready video lesson is already listed." }
        : { ready: false, text: "No course with a ready video lesson is left to list. Upload a video lesson to a course first." },
    lecture: lectures
      ? { ready: true, text: lectures === 1 ? "1 video lesson is ready to sell on its own" : `${lectures} video lessons are ready to sell on their own` }
      : { ready: false, text: "No video lesson is left to list. Upload one to a course first." },
    combo:
      o.comboCourses.length >= 2
        ? { ready: true, text: `Choose 2 to 10 of ${plural(o.comboCourses.length, "course", "courses")} with recordings` }
        : { ready: false, text: "A combo needs at least two courses with recorded video lessons." },
    batch: !liveAllowed
      ? { ready: false, text: NO_LIVE_SEATS_REASON }
      : batches
        ? { ready: true, text: `${plural(batches, "batch", "batches")} can be listed` }
        : { ready: false, text: o.batches.length ? "None of your batches can be listed right now. Choose this to see why." : "No open batch with class times is left to list." },
  };
}

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const many = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? v.split(",") : []).filter(Boolean);

function StepLine({ step, text }: { step: number; text: string }) {
  return (
    <p className="mb-4 text-meta text-muted">
      Step {step} of 4 · {text}
    </p>
  );
}

/** A choice in step 2: a radio or a checkbox row, with its detail under it. */
function ChoiceRow({ type, name, value, label, detail, checked }: { type: "radio" | "checkbox"; name: string; value: string; label: string; detail?: ReactNode; checked?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-chip px-3 py-2.5 transition-colors duration-150 hover:bg-canvas has-checked:bg-brand-tint">
      <input type={type} name={name} value={value} defaultChecked={checked} required={type === "radio"} className="mt-0.5 size-4 shrink-0 accent-brand" />
      <span className="min-w-0">
        <span className="block text-body font-medium text-ink">{label}</span>
        {detail && <span className="block text-meta text-muted">{detail}</span>}
      </span>
    </label>
  );
}

/**
 * New listing, in 4 steps: what to sell (each kind says what is ready, or why not), the
 * source, the details, and a preview with Put on sale. Steps 1 and 2 are in the address.
 */
export function NewListingSheet({
  uni,
  listingsHref,
  batchesHref,
  search,
  options,
  liveAllowed,
  paused,
  institute,
  gstRatePercent,
  timeZone,
}: {
  uni: string;
  /** This page's address (Listings), for the steps' links and forms. */
  listingsHref: string;
  /** Admin › Batches on this address (`hrefs(uni).app(...)`), for each batch's Open the batch. */
  batchesHref: string;
  search: Search;
  options: NewListingOptions;
  liveAllowed: boolean;
  paused: boolean;
  institute: string;
  /** GST on the chosen source's course, in percent (0 when the institute doesn't charge it). */
  gstRatePercent: number;
  /** The institute's, for "this year" in the batches' start dates. */
  timeZone: string;
}) {
  const sell = one(search.sell) as ListingKind | "";
  const course = one(search.course);
  const sources = many(search.source);
  const base = (extra: Record<string, string> = {}) => {
    const p = new URLSearchParams({ sheet: NEW_LISTING, ...(course ? { course } : {}), ...extra });
    return `${listingsHref}?${p.toString()}`;
  };
  const ready = kindReadiness(options, liveAllowed);
  const kind = SELL_KINDS.find((k) => k.kind === sell)?.kind ?? null;

  let content: ReactNode;
  if (paused) {
    content = (
      <SheetBody>
        <Notice tone="danger">{PAUSED_REASON}</Notice>
      </SheetBody>
    );
  } else if (!kind) {
    content = (
      <>
        <SheetBody>
          <StepLine step={1} text="What to sell" />
          <ul className="divide-y divide-line rounded-card border border-line">
            {SELL_KINDS.map((k) => {
              const r = ready[k.kind];
              const showsWhy = k.kind === "batch" && !r.ready && options.batches.length > 0 && liveAllowed;
              return (
                <li key={k.kind}>
                  {r.ready || showsWhy ? (
                    <Link href={base({ sell: k.kind })} replace scroll={false} className="flex items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-canvas">
                      <span className="min-w-0 flex-1">
                        <span className="block text-body font-medium text-ink">{k.label}</span>
                        <span className="block text-meta text-muted">
                          {k.what}. {r.text}.
                        </span>
                      </span>
                      <span aria-hidden className="text-faint">
                        ›
                      </span>
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 px-4 py-3" aria-disabled>
                      <span className="min-w-0 flex-1">
                        <span className="block text-body font-medium text-muted">{k.label}</span>
                        <span className="block text-meta text-muted">{r.text}</span>
                      </span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </SheetBody>
        <SheetFooter>
          <SheetClose />
        </SheetFooter>
      </>
    );
  } else if (sources.length === 0 || (kind === "combo" && sources.length < 2)) {
    const back = base();
    content = (
      <Form action={listingsHref} replace scroll={false} className="flex min-h-0 flex-1 flex-col">
        <input type="hidden" name="sheet" value={NEW_LISTING} />
        <input type="hidden" name="sell" value={kind} />
        {course && <input type="hidden" name="course" value={course} />}
        <SheetBody>
          <StepLine step={2} text={kind === "combo" ? "Choose the courses" : kind === "batch" ? "Choose the batch" : kind === "lecture" ? "Choose the lecture" : "Choose the course"} />
          {kind === "combo" && sources.length === 1 && (
            <div className="mb-4">
              <Notice tone="warn">Choose at least two courses for a combo.</Notice>
            </div>
          )}
          <div className="space-y-1">
            {kind === "course" &&
              options.sources.filter((s) => s.canSellWhole).map((s) => <ChoiceRow key={s.id} type="radio" name="source" value={s.id} label={s.title} detail="Every recorded lesson in it" checked={s.id === course} />)}
            {kind === "lecture" &&
              options.sources
                .filter((s) => s.lectures.length > 0)
                .map((s) => (
                  <fieldset key={s.id} className="pb-2">
                    <legend className="px-3 pb-1 text-meta font-medium text-muted">{s.title}</legend>
                    {s.lectures.map((l) => (
                      <ChoiceRow key={l.id} type="radio" name="source" value={l.id} label={l.title} />
                    ))}
                  </fieldset>
                ))}
            {kind === "combo" && options.comboCourses.map((c) => <ChoiceRow key={c.id} type="checkbox" name="source" value={c.id} label={c.title} checked={sources.includes(c.id) || c.id === course} />)}
            {kind === "batch" &&
              options.batches
                .filter((b) => !b.problem)
                .map((b) => (
                  <ChoiceRow
                    key={b.id}
                    type="radio"
                    name="source"
                    value={b.id}
                    label={`${b.courseTitle}: ${b.name}`}
                    detail={`Starts ${formatDate(b.startDate, { year: "auto", timeZone })} · ${b.timings} · ${b.seatLimit - b.seatsTaken} of ${b.seatLimit} seats free`}
                  />
                ))}
          </div>
          {kind === "batch" && options.batches.some((b) => b.problem) && (
            <div className="mt-6">
              <h3 className="mb-2 text-meta font-medium text-muted">Can&apos;t be listed yet</h3>
              <ul className="space-y-2">
                {options.batches
                  .filter((b) => b.problem)
                  .map((b) => (
                    <li key={b.id}>
                      <Notice tone="neutral">
                        <span className="block font-medium text-ink">
                          {b.courseTitle}: {b.name}
                        </span>
                        <span className="block">{b.problem}</span>
                        <span className="mt-1 block">
                          <ActionLink href={`${batchesHref}/${b.id}`} icon="forward">
                            Open the batch
                          </ActionLink>
                        </span>
                      </Notice>
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </SheetBody>
        <SheetFooter>
          <Link href={back} replace scroll={false} className={actionClass("Back", "md")}>
            <ButtonLabel icon="back">Back</ButtonLabel>
          </Link>
          <SheetClose />
          <SubmitButton icon="forward">Continue</SubmitButton>
        </SheetFooter>
      </Form>
    );
  } else {
    // Step 3 and 4: the details and the preview, with the source fixed.
    const back = base({ sell: kind });
    const hidden: Record<string, string | string[]> = { uni, kind };
    let defaults: { title?: string; description?: string } = {};
    let summary = "";
    if (kind === "course") {
      const s = options.sources.find((x) => x.id === sources[0]);
      hidden.source = sources[0];
      defaults = { title: s ? `${s.title}: the full recordings` : "" };
      summary = s ? `Recorded course · every recorded lesson of ${s.title}` : "Recorded course";
    } else if (kind === "lecture") {
      const l = options.sources.flatMap((s) => s.lectures.map((x) => ({ ...x, course: s.title }))).find((x) => x.id === sources[0]);
      hidden.source = sources[0];
      defaults = { title: l?.title ?? "" };
      summary = l ? `Recorded lecture · from ${l.course}` : "Recorded lecture";
    } else if (kind === "combo") {
      const chosen = sources.map((id) => options.comboCourses.find((c) => c.id === id)).filter((c): c is { id: string; title: string } => !!c);
      hidden.courseIds = chosen.map((c) => c.id);
      defaults = { title: chosen.map((c) => c.title).join(" + ") };
      summary = `Combo · ${chosen.map((c) => c.title).join(" + ")}`;
    } else {
      const b = options.batches.find((x) => x.id === sources[0]);
      hidden.batchId = sources[0];
      defaults = { title: "" };
      summary = b ? `${b.name} · starts ${formatDate(b.startDate, { year: "auto", timeZone })} · ${b.timings}` : "Seat in a live batch";
    }
    content = (
      <NewListingForm
        action={newListingAction}
        hidden={hidden}
        defaults={defaults}
        live={kind === "batch"}
        titleRequired={kind !== "batch"}
        titleHint={kind === "batch" ? "Leave it empty to use the course's own title." : undefined}
        institute={institute}
        kindLabel={SELL_LABEL[kind]}
        gstRatePercent={gstRatePercent}
        summary={summary}
        backHref={back}
      />
    );
  }

  return (
    <Sheet id={NEW_LISTING} params={NEW_LISTING_PARAMS} title="New listing" size="wide">
      {content}
    </Sheet>
  );
}

/** The course a New listing's source belongs to, for its GST rate: the course itself, a lecture's course, a combo's first, a batch's. */
export function sourceCourseId(options: NewListingOptions, search: Search): string | null {
  const sell = one(search.sell);
  const sources = many(search.source);
  if (!sources[0]) return null;
  if (sell === "course" || sell === "combo") return sources[0];
  if (sell === "lecture") return options.sources.find((s) => s.lectures.some((l) => l.id === sources[0]))?.id ?? null;
  if (sell === "batch") return options.batches.find((b) => b.id === sources[0])?.courseId ?? null;
  return null;
}

/** Edit listing: the details every kind has, and late joining for a live batch. */
export function EditListingSheet({
  uni,
  listing,
}: {
  uni: string;
  listing: { id: string; title: string; description: string; pricePaise: number; compareAtPaise: number | null; kind: ListingKind; lateJoin: boolean };
}) {
  return (
    <Sheet id="edit-listing" title="Edit listing" description="New buyers see these details and this price straight away. People who already bought keep what they have.">
      <SheetForm action={updateListingAction} submitLabel="Save listing">
        <input type="hidden" name="uni" value={uni} />
        <input type="hidden" name="listingId" value={listing.id} />
        <ListingFieldsInputs title={listing.title} description={listing.description} pricePaise={listing.pricePaise} compareAtPaise={listing.compareAtPaise} />
        {listing.kind === "batch" && <LateJoinInput checked={listing.lateJoin} />}
      </SheetForm>
    </Sheet>
  );
}

/** New code: what it takes off, what it works on, when and how often. */
export function NewCodeSheet({
  uni,
  listings,
  everything,
  listingId,
}: {
  uni: string;
  listings: { id: string; title: string; batchName?: string | null }[];
  /** May make a code for everything the institute sells (marketplace.manage across it). */
  everything: boolean;
  listingId?: string;
}) {
  const chosen = listingId && listings.some((l) => l.id === listingId) ? listingId : everything ? "" : listings[0]?.id;
  return (
    <Sheet id="new-code" params={["listing"]} title="New code" size="simple" description="Buyers type the code on a listing before they pay. It comes off the price before GST, and the price never drops below ₹1.">
      <SheetForm action={createCodeAction} submitLabel="Make the code" pendingText="Making the code…">
        <input type="hidden" name="uni" value={uni} />
        <Field label="Code" hint="Letters, numbers, - or _. Buyers can type it in any case.">
          <Input name="code" required minLength={3} maxLength={24} placeholder="DIWALI20" className="uppercase" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Takes off">
            <Select name="kind" defaultValue="percent">
              <option value="percent">A percentage</option>
              <option value="amount">An amount in ₹</option>
            </Select>
          </Field>
          <Field label="How much" hint="Up to 90%, or rupees.">
            <Input name="value" required inputMode="decimal" placeholder="20" />
          </Field>
        </div>
        <Field label="Works on">
          <Select name="listingId" defaultValue={chosen}>
            {everything && <option value="">Everything you sell</option>}
            {listings.map((l) => (
              <option key={l.id} value={l.id}>
                {l.batchName ? `${l.title}, ${l.batchName}` : l.title}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First day" hint="Optional.">
            <DateField name="startsOn" />
          </Field>
          <Field label="Last day" hint="Optional.">
            <DateField name="endsOn" />
          </Field>
        </div>
        <Field label="Limit" hint="Optional. How many purchases can use it.">
          <Input name="maxUses" inputMode="numeric" placeholder="100" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

/** Edit storefront: the name and the words buyers see on the marketplace. */
export function StorefrontSheet({ uni, name, about }: { uni: string; name: string; about: string }) {
  return (
    <Sheet id="storefront" title="Edit storefront" description="How your institute appears on the marketplace. Your website's profile stays as it is.">
      <SheetForm action={updateStorefrontAction} submitLabel="Save storefront">
        <input type="hidden" name="uni" value={uni} />
        <Field label="Storefront name" hint="3 to 60 characters. Usually your institute's name.">
          <Input name="name" required minLength={3} maxLength={60} defaultValue={name} />
        </Field>
        <CountedTextarea name="about" label="About your institute" hint="120 to 600 characters: what you teach, who to, and what makes your classes worth it." min={120} max={600} defaultValue={about} />
      </SheetForm>
    </Sheet>
  );
}

/** One marketplace order, read in a sheet: what was bought, by whom, the money and any refund. */
export function OrderSheet({ order, financeHref, listingHref }: { order: MarketOrderDetail | null; financeHref: string; listingHref: string | null }) {
  if (!order) {
    return (
      <Sheet id="order" params={["order"]} title="Order" size="simple">
        <SheetBody>
          <Notice tone="warn">That order wasn&apos;t found. It may be another department&apos;s, or the link is wrong.</Notice>
        </SheetBody>
        <SheetFooter>
          <SheetClose>Close</SheetClose>
        </SheetFooter>
      </Sheet>
    );
  }
  const tz = order.timezone;
  return (
    <Sheet id="order" params={["order"]} title={order.listingTitle ?? "Order"} description={`${order.buyerName} · ${order.buyerEmail}`}>
      <SheetBody>
        <div className="mb-5">
          <OrderStatusBadge state={order.state} />
        </div>
        <KeyValue
          layout="inline"
          items={[
            { label: "Kind", value: order.kind ? SELL_LABEL[order.kind] : "Not known" },
            { label: "Started", value: formatDateTime(order.createdAt, { timeZone: tz }) },
            { label: "Paid", value: order.paidAt ? formatDateTime(order.paidAt, { timeZone: tz }) : order.abandoned ? "Not paid: abandoned" : "Not paid yet" },
            { label: "Price before GST", value: <span className="tabular-nums">{formatMoney(order.basePaise, { paise: true })}</span> },
            { label: "GST", value: <span className="tabular-nums">{formatMoney(order.gstPaise, { paise: true })}</span> },
            { label: "Total", value: <span className="tabular-nums">{formatMoney(order.totalPaise, { paise: true })}</span> },
            ...(order.code ? [{ label: "Code", value: `${order.code.code}, ${formatMoney(order.code.discountPaise, { paise: true })} off` }] : []),
            ...(order.refundedPaise
              ? [
                  {
                    label: "Refunded",
                    value: <span className="tabular-nums">{formatMoney(order.refundedPaise, { paise: true })}</span>,
                    hint: `${formatMoney(order.refundedBasePaise, { paise: true })} before GST${order.refundedAt ? `, ${formatDate(order.refundedAt, { timeZone: tz })}` : ""}`,
                  },
                ]
              : []),
            { label: "GST invoice", value: order.invoiceNumber ?? "" },
            { label: "Payment id", value: order.gatewayPaymentId ? <span className="font-mono text-meta">{order.gatewayPaymentId}</span> : "" },
          ]}
        />
      </SheetBody>
      <SheetFooter>
        {listingHref && (
          <ActionLink href={listingHref} icon="forward" size="md">
            Open the listing
          </ActionLink>
        )}
        {order.canRefund && order.paidAt && order.refundedPaise < order.totalPaise && (
          <ActionLink href={financeHref} icon="money" size="md">
            Send a refund
          </ActionLink>
        )}
        <SheetClose>Close</SheetClose>
      </SheetFooter>
    </Sheet>
  );
}
