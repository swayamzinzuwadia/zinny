import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionLink, Card, Empty, PageHeader } from "@/components/ui";
import { SELLER_STATE_LABEL, canPlatform } from "@/server/core";
import { platformContext } from "@/server/context";
import { NotFoundError } from "@/server/errors";
import { SellerDecisions } from "@/modules/marketplace/components/decisions";
import { ApplicationAnswers, Facts, REVIEW_TEXT, ReadinessList, SellerBadge, SellerHeader, SellerHistory, dayText } from "@/modules/marketplace/components/seller";
import { SellerMorph, Toast } from "@/modules/marketplace/components/seller-motion";
import { sellerDetail } from "@/modules/marketplace/seller";

export const metadata = { title: "Seller" };

/** The Zinny team works in India's time. */
const TZ = "Asia/Kolkata";

const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

/** What just happened, after a decision brought Zinny back here. */
const DONE: Record<string, string> = {
  approve: "Seller approved. Their admins are told by email and in Zinny.",
  decline: "Application declined. Their admins see your reason.",
  pause: "Selling paused. Their listings are off the marketplace.",
  resume: "Selling resumed. Their listings are back on sale.",
  end: "Selling ended. Their listings are off the marketplace.",
  turn_on: "Selling turned on. Their admins are told by email and in Zinny.",
};

const APPLICATION_STATUS: Record<string, string> = { submitted: "Waiting for Zinny", approved: "Approved", declined: "Declined", withdrawn: "Withdrawn" };

/**
 * Marketplace › Sellers › one institute (admin redesign, part 1): the decision with who made it,
 * when and why, the application, whether it is ready to sell, its numbers and the history, with
 * the decisions Zinny can make from where it stands.
 */
export default async function SellerPage({ params, searchParams }: { params: Promise<{ universityId: string }>; searchParams: Promise<{ done?: string }> }) {
  const actor = await platformContext();
  if (!canPlatform(actor, "platform.marketplace")) {
    return (
      <>
        <PageHeader title="Seller" />
        <Empty title="Only a Super Admin decides who sells">Sellers on the marketplace are approved, paused and ended by a Super Admin.</Empty>
      </>
    );
  }
  const { universityId } = await params;
  const { done } = await searchParams;
  const d = await sellerDetail(actor, universityId).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const { university: u, access, application, readiness, numbers, history, decidedBy } = d;
  const waiting = access.state === "applied";
  const since = access.changedAt ? dayText(access.changedAt, TZ, { year: true }) : null;
  const meta = [
    `zinny.app/${u.slug}`,
    waiting && application ? `Applied ${dayText(application.submittedAt, TZ)}${application.submittedByName ? ` by ${application.submittedByName}` : ""}` : null,
    !waiting && since ? `${SELLER_STATE_LABEL[access.state]} since ${since}${decidedBy ? `, by ${decidedBy}` : ""}` : null,
    u.status !== "active" ? (u.status === "suspended" ? "Institute suspended" : "Institute frozen") : u.trial ? "On a trial" : null,
  ].filter(Boolean);

  return (
    <>
      <Link href="/platform/marketplace/sellers" className="mb-3 inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-brand">
        <svg aria-hidden viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 3.5 5.5 8l4.5 4.5" />
        </svg>
        All sellers
      </Link>
      <SellerMorph id={u.id}>
        <SellerHeader eyebrow="Seller" title={u.name} badge={<SellerBadge state={access.state} forZinny />} meta={meta.join(" · ")} />
      </SellerMorph>
      <div className="mb-8">
        <SellerDecisions
          universityId={u.id}
          slug={u.slug}
          state={access.state}
          waiting={application?.status === "submitted" ? { id: application.id, updatedAt: application.updatedAt } : null}
        />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[16px] font-medium">Application</h2>
              {application && (
                <span className="text-[13px] text-muted">
                  {APPLICATION_STATUS[application.status]} · sent {dayText(application.submittedAt, TZ)}
                </span>
              )}
            </div>
            {application ? (
              <ApplicationAnswers app={application} />
            ) : (
              <p className="text-[14px] text-muted">No application. Zinny can turn on selling without one.</p>
            )}
          </Card>
          <SellerHistory entries={history} timezone={TZ} forZinny />
        </div>

        <aside className="min-w-0 space-y-6">
          <Card>
            <h2 className="mb-4 text-[16px] font-medium">Decision</h2>
            <Facts
              rows={[
                { label: "Seller state", value: SELLER_STATE_LABEL[access.state] },
                ...(access.note ? [{ label: access.state === "approved" ? "Note" : "Reason", value: <p className="whitespace-pre-line">{access.note}</p> }] : []),
                ...(access.state === "approved" || access.state === "paused"
                  ? [
                      { label: "New listings", value: REVIEW_TEXT[access.review] },
                      { label: "Live seats", value: access.liveAllowed ? "Allowed" : "Not allowed" },
                    ]
                  : []),
                ...(access.state === "declined" ? [{ label: "May apply again", value: access.mayReapply ? "Yes" : "No" }] : []),
              ]}
              stacked
            />
          </Card>
          <Card>
            <h2 className="mb-4 text-[16px] font-medium">Ready to sell</h2>
            <ReadinessList readiness={readiness} />
          </Card>
          <Card>
            <h2 className="mb-4 text-[16px] font-medium">On the marketplace</h2>
            <Facts
              rows={[
                { label: "Listings live", value: <span className="tabular">{numbers.live}{numbers.live > 0 && access.state !== "approved" ? ", off sale" : ""}</span> },
                { label: "Paused by them", value: <span className="tabular">{numbers.paused}</span> },
                { label: "Buyers", value: <span className="tabular">{numbers.buyers}</span> },
                { label: "Sales, 30 days", value: <span className="tabular">{rupees(numbers.sales30Paise)}</span> },
                { label: "Sales to date", value: <span className="tabular">{rupees(numbers.salesPaise)}</span> },
              ]}
              stacked
            />
            <p className="mt-3 text-[12px] text-muted">Before GST, from payments the gateway confirmed.</p>
            <div className="mt-4 flex flex-wrap gap-x-2 gap-y-1 border-t border-line pt-3">
              {access.state === "approved" && (
                <ActionLink href={`/marketplace/institutes/${u.slug}`} icon="view">
                  See the storefront
                </ActionLink>
              )}
              <ActionLink href={`/platform/institutes/${u.id}`} icon="forward">
                Open institute
              </ActionLink>
            </div>
          </Card>
        </aside>
      </div>
      {done && DONE[done] && <Toast message={DONE[done]} />}
    </>
  );
}
