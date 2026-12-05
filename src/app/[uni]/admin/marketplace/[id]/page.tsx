import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Card, CardTitle, Notice, PageHeader, Stat, ActionLink } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { NotFoundError } from "@/server/errors";
import { removeListingAction, setListingStatusAction, updateListingAction } from "@/modules/marketplace/actions";
import {
  LateJoinInput,
  ListingBadge,
  ListingFieldsInputs,
  STATE_NOTE,
  batchLine,
  offSaleBecause,
  putOnSaleRefusal,
  whereListingStands,
} from "@/modules/marketplace/components/admin";
import { LockedButton, SellingLocked } from "@/modules/marketplace/components/seller";
import { MarketplaceNoAccess } from "@/modules/marketplace/components/no-access";
import { nullIfForbidden, sellerGate } from "@/modules/marketplace/gate";
import { getListing } from "@/modules/marketplace/listings";
import { can } from "@/server/core";

export const metadata = { title: "Edit listing" };

export default async function EditListing({ params }: { params: Promise<{ uni: string; id: string }> }) {
  const { uni, id } = await params;
  const { actor, university } = await spaceContext(uni);
  // Until Zinny lets the institute sell, the page is there but locked, saying why (admin redesign, part 1).
  const gate = await sellerGate(actor).catch(nullIfForbidden);
  if (!gate) return <MarketplaceNoAccess title="Listing" />;
  if (gate.locked) {
    return (
      <>
        <PageHeader title="Listing" />
        <SellingLocked
          sellerHref={(await hrefs(uni)).app("/admin/marketplace/seller")}
          state={gate.locked}
          note={gate.access.note}
          ended={gate.access.ended}
          canApply={gate.canApply}
        />
      </>
    );
  }
  const listing = await getListing(actor, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const batch = listing.batch;
  // Paused by Zinny, or a seat in a live batch Zinny hasn't allowed: off the marketplace, whatever the listing says.
  const offSale = offSaleBecause(gate, listing);
  const offered = !offSale && (batch ? batch.state === "on_sale" || batch.state === "full" : listing.status === "live");
  // People who only see marketplace sales read the listing; selling it needs "Sell on the marketplace" on its course.
  const sells = gate.canSell && can(actor, "marketplace.manage", { universityId: university.id, departmentIds: [listing.departmentId] });
  const relistLocked = listing.status !== "live" ? putOnSaleRefusal(gate, listing.kind) : null;
  // Changes show "straight away" only while buyers can see the listing; otherwise it says why not, and until when.
  const where = whereListingStands(gate, listing);

  return (
    <>
      {/* The trail above leads back to Listings. */}
      <PageHeader
        title={listing.title}
        subtitle={
          batch
            ? `Live batch: ${batchLine(batch)}. ${where} People who already bought a seat keep it.`
            : `${where} People who already bought it keep what they have.`
        }
        actions={<ListingBadge offSale={!!offSale} status={listing.status} batch={batch} />}
      />
      {batch && (
        <div className="mb-6 grid max-w-3xl gap-4 sm:grid-cols-3">
          <Stat label="Sold on the marketplace" value={listing.buyers} hint={listing.buyers === 1 ? "seat" : "seats"} />
          <Stat label="Seats taken in the batch" value={`${batch.seatsTaken} of ${batch.seatLimit}`} hint="Your own students included" />
          <Stat label="Seats free" value={Math.max(0, batch.seatLimit - batch.seatsTaken)} />
        </div>
      )}
      {batch && !offSale && STATE_NOTE[batch.state] && (
        <div className="mb-6 max-w-xl">
          <Notice tone="gold">{STATE_NOTE[batch.state]}</Notice>
        </div>
      )}
      {sells && (
      <Card className="max-w-xl">
        <ActionForm action={updateListingAction} className="space-y-4" resetOnSuccess={false}>
          <input type="hidden" name="uni" value={uni} />
          <input type="hidden" name="listingId" value={listing.id} />
          <ListingFieldsInputs title={listing.title} description={listing.description} pricePaise={listing.pricePaise} compareAtPaise={listing.compareAtPaise} />
          {batch && <LateJoinInput checked={listing.lateJoin} />}
          <SubmitButton icon="check">Save listing</SubmitButton>
        </ActionForm>
      </Card>
      )}

      {sells && batch && (
        <Card className="mt-6 max-w-xl">
          <CardTitle>Take it off the marketplace</CardTitle>
          <p className="text-[14px] text-muted">
            Pause it to stop new sales for now; relist it whenever you like. Remove it to take it off for good: buyers keep their seats, and the batch can be listed again later as a new listing.
          </p>
          <div className="mt-4 flex flex-wrap items-start gap-3">
            {relistLocked ? (
              <LockedButton reason={relistLocked} variant="secondary" icon="resend">
                Relist on the marketplace
              </LockedButton>
            ) : (
              <ActionForm action={setListingStatusAction} resetOnSuccess={false}>
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="listingId" value={listing.id} />
                <input type="hidden" name="status" value={listing.status === "live" ? "paused" : "live"} />
                <SubmitButton variant="secondary" pendingText="Saving…" icon={listing.status === "live" ? "hide" : "resend"}>
                  {listing.status === "live" ? "Pause listing" : "Relist on the marketplace"}
                </SubmitButton>
              </ActionForm>
            )}
            <ActionForm action={removeListingAction} resetOnSuccess={false} confirm="Remove this batch from the marketplace? People who bought a seat keep it.">
              <input type="hidden" name="uni" value={uni} />
              <input type="hidden" name="listingId" value={listing.id} />
              <SubmitButton variant="danger" pendingText="Removing…">
                Remove from the marketplace
              </SubmitButton>
            </ActionForm>
          </div>
        </Card>
      )}

      {offered && (
        <p className="mt-4 max-w-xl text-[13px]">
          <ActionLink href={`/marketplace/${listing.id}`} icon="forward">
            See this listing on the marketplace
          </ActionLink>
        </p>
      )}
    </>
  );
}
