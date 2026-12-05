import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Card, CardTitle, Field, Notice, Select, ActionLink } from "@/components/ui";
import type { CourseTabProps } from "@/contracts/module";
import { inr } from "@/modules/payments/money";
import { createListingAction, setListingStatusAction } from "../actions";
import { contactZinnyHref } from "../config";
import { courseMarketplace, listableBatches, type BatchListingInfo } from "../listings";
import type { ListingKind, ListingStatus } from "../schema";
import { sellerGate, type SellerGate } from "../gate";
import { ListBatchForm, ListingBadge, ListingFieldsInputs, OFF_SALE_NOTE, STATE_NOTE, batchLine, offSaleBecause, putOnSaleRefusal, seatsSoldLine } from "./admin";
import { LockedButton, PAUSED_REASON, PausedBanner, SellingLocked } from "./seller";

type Listed = {
  id: string;
  title: string;
  kind: ListingKind;
  status: ListingStatus;
  pricePaise: number;
  compareAtPaise: number | null;
  buyers: number;
  batch?: BatchListingInfo | null;
};

/**
 * One of this course's listings. "Off sale" when Zinny's decision keeps it off the marketplace
 * whatever it says (the banner above the tab says why while paused); otherwise its batch's
 * state and why, for a live batch.
 */
function ListedRow({ uni, l, gate }: { uni: string; l: Listed; gate: SellerGate }) {
  const offSale = offSaleBecause(gate, l);
  const note = offSale ? (offSale === "paused" ? undefined : OFF_SALE_NOTE[offSale]) : l.batch ? STATE_NOTE[l.batch.state] : undefined;
  const locked = l.status !== "live" ? putOnSaleRefusal(gate, l.kind) : null;
  return (
    <div className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/${uni}/admin/marketplace/${l.id}`} className="font-medium hover:text-brand">
            {l.batch ? l.batch.batchName : l.title}
          </Link>
          {l.batch && <div className="mt-0.5 text-[13px] text-muted">{batchLine(l.batch).split(" · ").slice(1).join(" · ")}</div>}
          <div className="mt-0.5 text-[13px] text-muted">
            {inr(l.pricePaise)} before GST
            {l.compareAtPaise && (
              <>
                {" "}
                · usually <s>{inr(l.compareAtPaise)}</s>
              </>
            )}{" "}
            · {l.batch ? seatsSoldLine(l.buyers, l.batch) : `${l.buyers} ${l.buyers === 1 ? "buyer" : "buyers"}`}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ListingBadge offSale={!!offSale} status={l.status} batch={l.batch} />
          {locked ? (
            <LockedButton reason={locked} variant="ghost" size="sm" icon="resend">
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
          )}
          <ActionLink href={`/${uni}/admin/marketplace/${l.id}`} icon="edit">
            {l.batch ? "Edit or remove" : "Edit price"}
          </ActionLink>
        </div>
      </div>
      {note && <p className="mt-1.5 text-[13px] text-muted">{note}</p>}
    </div>
  );
}

/** Course editor → Marketplace (adminCourseTabs.marketplace): sell this course's recordings, single lectures from it, or seats in its live batches, to anyone on Zinny. */
export async function MarketplaceCourseTab({ uni, actor, course, href, university }: CourseTabProps) {
  // Selling needs Zinny's approval first (admin redesign, part 1): until then the tab says so, and where to apply.
  // The tab is only offered with "Sell on the marketplace" on the course, so the gate lets its people in.
  const gate = await sellerGate(actor);
  if (gate.locked) {
    return <SellingLocked sellerHref={href("/admin/marketplace/seller")} state={gate.locked} note={gate.access.note} ended={gate.access.ended} canApply={gate.canApply} />;
  }
  const paused = gate.paused;
  const [m, batches] = await Promise.all([courseMarketplace(actor, course.id), listableBatches(actor, course.id)]);
  const admin = `/${uni}/admin/marketplace`;

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      {/* The same banner as every marketplace page: why nothing here is on sale, and how to reach Zinny. */}
      {paused && <PausedBanner note={gate.access.note} contactHref={contactZinnyHref(university.name)} className="xl:col-span-2" />}
      <Card className="xl:col-span-2">
        <CardTitle hint="Seats in this course's real batches">Live batches</CardTitle>
        {m.batches.length > 0 && (
          <div className="mb-5 divide-y divide-line border-b border-line">
            {m.batches.map((l) => (
              <ListedRow key={l.id} uni={uni} l={l} gate={gate} />
            ))}
          </div>
        )}
        <div className="max-w-2xl">
          <h4 className="mb-3 text-[15px] font-medium">List a live batch</h4>
          {paused ? (
            <LockedButton reason={PAUSED_REASON} variant="secondary" icon="add">
              List this batch
            </LockedButton>
          ) : (
            <ListBatchForm uni={uni} batches={batches} showCourse={false} liveAllowed={gate.access.liveAllowed} />
          )}
        </div>
      </Card>

      {m.videos === 0 ? (
        <div className="xl:col-span-2">
          <Notice tone="neutral">
            No recordings can be sold yet. Upload a video lesson in{" "}
            <Link href={`/${uni}/admin/products/courses/${course.id}?tab=curriculum`} className="font-medium underline underline-offset-2">
              Curriculum
            </Link>
            , then come back to put this course or single lectures from it on the marketplace.
          </Notice>
        </div>
      ) : (
        <>
          <Card>
            <CardTitle hint="Every recorded lesson in it">The whole course, recorded</CardTitle>
            {m.whole ? (
              <ListedRow uni={uni} l={m.whole} gate={gate} />
            ) : paused ? (
              <LockedButton reason={PAUSED_REASON} variant="secondary">
                Publish on the marketplace
              </LockedButton>
            ) : (
              <ActionForm action={createListingAction} className="space-y-4">
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="source" value={`course:${course.id}`} />
                <p className="text-[14px] text-muted">Sell the recordings of this course to anyone on Zinny. Your own students keep learning in their batches as before.</p>
                <ListingFieldsInputs title={`${m.course.title}: the full recordings`} description={m.course.description} />
                <SubmitButton pendingText="Listing…">Publish on the marketplace</SubmitButton>
              </ActionForm>
            )}
          </Card>

          <Card>
            <CardTitle hint={`${m.videos} video ${m.videos === 1 ? "lesson" : "lessons"}`}>Single lectures</CardTitle>
            {m.lectures.length > 0 && (
              <div className="mb-4 divide-y divide-line">
                {m.lectures.map((l) => (
                  <ListedRow key={l.id} uni={uni} l={l} gate={gate} />
                ))}
              </div>
            )}
            {m.unlistedLectures.length > 0 && paused ? (
              <LockedButton reason={PAUSED_REASON} variant="secondary">
                Publish the lecture
              </LockedButton>
            ) : m.unlistedLectures.length > 0 ? (
              <ActionForm action={createListingAction} className="space-y-4">
                <input type="hidden" name="uni" value={uni} />
                <Field label="Lecture to sell" hint="Buyers get this one video lesson and nothing else.">
                  <Select name="source" required defaultValue="">
                    <option value="" disabled>
                      Choose a video lesson
                    </option>
                    {m.unlistedLectures.map((l) => (
                      <option key={l.id} value={`lecture:${l.id}`}>
                        {l.title}
                      </option>
                    ))}
                  </Select>
                </Field>
                <ListingFieldsInputs titlePlaceholder="A lecture title buyers will understand" />
                <SubmitButton pendingText="Listing…">Publish the lecture</SubmitButton>
              </ActionForm>
            ) : (
              <p className="text-[14px] text-muted">Every video lesson in this course is listed on its own.</p>
            )}
          </Card>
        </>
      )}

      <Card className="xl:col-span-2">
        <CardTitle>Combos and deals</CardTitle>
        {m.combos.length > 0 ? (
          <ul className="mb-3 space-y-1 text-[14px]">
            {m.combos.map((c) => (
              <li key={c.id}>
                <Link href={`${admin}/${c.id}`} className="font-medium hover:text-brand">
                  {c.title}
                </Link>{" "}
                <span className="text-muted">{c.status !== "live" ? "paused" : paused ? "off sale" : "on sale"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mb-3 text-[14px] text-muted">This course isn&apos;t in a combo yet.</p>
        )}
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-[14px]">
          <ActionLink href={`${admin}/combos`} icon="add">
            Make a combo
          </ActionLink>
          <ActionLink href={`${admin}/codes`} icon="add">
            Make a discount code
          </ActionLink>
          <Link href={admin} className="text-muted hover:text-ink">
            All marketplace listings
          </Link>
        </div>
      </Card>
    </div>
  );
}
