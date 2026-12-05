import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Badge, Card, CardTitle, Empty, Field, PageHeader, Select, ActionLink } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { formatINR } from "@/server/services/finance";
import { createListingAction, setListingStatusAction } from "@/modules/marketplace/actions";
import { BatchStateBadge, KIND_LABEL, ListBatchForm, ListingFieldsInputs, STATE_NOTE, batchLine } from "@/modules/marketplace/components/admin";
import { LockedButton, PAUSED_REASON, SellingLocked } from "@/modules/marketplace/components/seller";
import { MarketplaceNoAccess } from "@/modules/marketplace/components/no-access";
import { nullIfForbidden, sellerGate } from "@/modules/marketplace/gate";
import { listableBatches, listableSources, listListings } from "@/modules/marketplace/listings";

export const metadata = { title: "Listings" };

const SUBTITLE =
  "Sell recorded courses, single lectures and combos, and seats in your live batches, to anyone on Zinny: your own students, other institutes' students and alumni, and independent learners.";

export default async function MarketplaceListings({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor } = await spaceContext(uni);
  // Until Zinny lets the institute sell, the page is there but locked, saying why (admin redesign, part 1).
  const gate = await sellerGate(actor).catch(nullIfForbidden);
  if (!gate) return <MarketplaceNoAccess title="Listings" />;
  if (gate.locked) {
    return (
      <>
        <PageHeader title="Listings" subtitle={SUBTITLE} />
        <SellingLocked sellerHref={(await hrefs(uni)).app("/admin/marketplace/seller")} state={gate.locked} note={gate.access.note} canApply={gate.canApply} />
      </>
    );
  }
  const [listings, sources, batches] = await Promise.all([listListings(actor), gate.canSell ? listableSources(actor) : [], gate.canSell ? listableBatches(actor) : []]);
  const base = `/${uni}/admin/marketplace`;

  return (
    <>
      <PageHeader
        title="Listings"
        subtitle={SUBTITLE}
        actions={
          gate.paused ? undefined : (
            <ActionLink href={`/marketplace/institutes/${uni}`} icon="view">
              See it as buyers do
            </ActionLink>
          )
        }
      />
      <div className="space-y-6">
        <div>
          {listings.length > 0 && <p className="mb-3 text-[13px] text-muted">{listings.length} listing{listings.length === 1 ? "" : "s"}. Prices are before GST.</p>}
          {listings.length === 0 ? (
            <Empty title="Nothing on sale yet">
              {!gate.canSell
                ? "Listings your institute puts on sale show here."
                : sources.length > 0 || batches.length > 0
                  ? "List your first recording or live batch below, or from a course's Marketplace tab."
                  : "Upload a video lesson to a course or open a batch, and you can list it here."}
            </Empty>
          ) : (
            <Card className="p-0!">
              <ul className="divide-y divide-line">
                {listings.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-start gap-x-6 gap-y-2 px-5 py-3">
                    <div className="min-w-0 flex-1 basis-64 text-[14px]">
                      <div>
                        <Link href={`${base}/${l.id}`} className="font-medium text-ink hover:text-brand">
                          {l.title}
                        </Link>
                        <span className="text-[13px] text-muted"> · {KIND_LABEL[l.kind]}</span>
                      </div>
                      <div className="mt-0.5 text-[13px] text-muted">
                        {[
                          l.includes.length > 0 ? l.includes.join(" + ") : null,
                          l.batch ? batchLine(l.batch) : null,
                          l.batch ? `${l.batch.seatsTaken} of ${l.batch.seatLimit} seats taken` : null,
                          `${l.buyers} sold${l.batch ? " here" : ""}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                      {l.batch && STATE_NOTE[l.batch.state] && <div className="mt-0.5 max-w-xl text-[13px] text-muted">{STATE_NOTE[l.batch.state]}</div>}
                    </div>
                    <div className="flex shrink-0 items-center gap-4">
                      <span className="tabular whitespace-nowrap text-[14px]" title="Price before GST">
                        {formatINR(l.pricePaise)}
                        {l.compareAtPaise && <s className="ml-2 text-[13px] text-muted">{formatINR(l.compareAtPaise)}</s>}
                      </span>
                      {gate.paused && l.status === "live" ? (
                        <Badge>Off sale</Badge>
                      ) : l.batch ? (
                        <BatchStateBadge state={l.batch.state} />
                      ) : (
                        <Badge tone={l.status === "live" ? "brand" : "neutral"}>{l.status === "live" ? "On sale" : "Paused"}</Badge>
                      )}
                      {gate.canSell &&
                        (gate.paused && l.status !== "live" ? (
                          <LockedButton reason={PAUSED_REASON} variant="ghost" size="sm">
                            {l.batch ? "Relist" : "Put back on sale"}
                          </LockedButton>
                        ) : (
                          <ActionForm action={setListingStatusAction} resetOnSuccess={false}>
                            <input type="hidden" name="uni" value={uni} />
                            <input type="hidden" name="listingId" value={l.id} />
                            <input type="hidden" name="status" value={l.status === "live" ? "paused" : "live"} />
                            <SubmitButton variant="ghost" size="sm" pendingText="Saving…" icon={l.status === "live" ? "hide" : "resend"}>
                              {l.status === "live" ? "Pause" : l.batch ? "Relist" : "Put back on sale"}
                            </SubmitButton>
                          </ActionForm>
                        ))}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        {gate.canSell && gate.paused && (
          <Card>
            <CardTitle hint="Off while Zinny has paused your selling">Put something new on sale</CardTitle>
            <div className="flex flex-wrap gap-2">
              <LockedButton reason={PAUSED_REASON} variant="secondary">
                List a live batch
              </LockedButton>
              <LockedButton reason={PAUSED_REASON} variant="secondary">
                List a recording
              </LockedButton>
            </div>
          </Card>
        )}

        {gate.canSell && !gate.paused && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <Card>
            <CardTitle hint="A seat in a real batch">List a live batch</CardTitle>
            <ListBatchForm uni={uni} batches={batches} liveAllowed={gate.access.liveAllowed} />
          </Card>

          {sources.length > 0 && (
            <Card>
              <CardTitle hint="Watch any time">List a recording</CardTitle>
              <ActionForm action={createListingAction} className="space-y-4">
                <input type="hidden" name="uni" value={uni} />
                <Field label="What to sell" hint="Only ready video lessons can be sold. A whole course includes everything in it.">
                  <Select name="source" required defaultValue="">
                    <option value="" disabled>
                      Choose a course or lecture
                    </option>
                    {sources.map((s) => (
                      <optgroup key={s.id} label={s.title}>
                        {s.canSellWhole && <option value={`course:${s.id}`}>Whole course: {s.title}</option>}
                        {s.lectures.map((l) => (
                          <option key={l.id} value={`lecture:${l.id}`}>
                            Lecture: {l.title}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </Select>
                </Field>
                <ListingFieldsInputs titlePlaceholder="Data analytics, recorded" />
                <SubmitButton pendingText="Listing…">List on the marketplace</SubmitButton>
              </ActionForm>
            </Card>
          )}
        </div>
        )}
      </div>
    </>
  );
}
