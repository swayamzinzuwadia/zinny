import { ActionForm, SubmitButton } from "@/components/forms";
import { formatMoney } from "@/components/format";
import { ActionLink, ButtonLink, Card, Empty, PageHeader, Stat } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { ForbiddenError } from "@/server/errors";
import { todayIn } from "@/server/lib/dates";
import { withdrawApplicationAction } from "@/modules/marketplace/actions";
import {
  ApplicationAnswers,
  ApplicationForm,
  ContactZinny,
  ReadinessList,
  SellerBadge,
  SellerHeader,
  SellerHistory,
  dayText,
} from "@/modules/marketplace/components/seller";
import { OpenInPlace, Toast } from "@/modules/marketplace/components/seller-motion";
import { contactZinnyHref, sellerTermsUrl } from "@/modules/marketplace/config";
import { salesSummary } from "@/modules/marketplace/listings";
import { METRICS, marketplaceAnalytics } from "@/modules/marketplace/analytics";
import { MarketplaceAreaNav } from "@/modules/marketplace/components/area";
import { sellerStatus, type SellerApplication } from "@/modules/marketplace/seller";
import { marketplaceLinks } from "@/modules/marketplace/public-links";

export const metadata = { title: "Seller status" };

/** What just happened, after a change brought the person back here. */
const DONE: Record<string, string> = {
  sent: "Application sent. Zinny will review it.",
  saved: "Application saved. Zinny sees your new answers.",
  withdrawn: "Application withdrawn. You can apply again any time.",
};


/**
 * Marketplace › Seller status, the area's home (admin redesign, part 1): whether the institute
 * may sell on the Zinny marketplace, in each of its five states, with the one thing to do next.
 */
export default async function SellerStatusPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams?: Promise<{ done?: string }> }) {
  const { uni } = await params;
  const { done } = (await searchParams) ?? {};
  const { actor, university } = await spaceContext(uni);
  const market = await marketplaceLinks();
  const status = await sellerStatus(actor).catch((e) => {
    if (e instanceof ForbiddenError) return null;
    throw e;
  });
  if (!status) {
    return (
      <>
        <PageHeader title="Seller status" />
        <Empty title="You don't have access to the marketplace">Only people who sell or see sales on the marketplace can open it. Ask your Institute Admin.</Empty>
      </>
    );
  }

  const { access, application, readiness, history, canApply, ended } = status;
  const nav = <MarketplaceAreaNav uni={uni} active="seller" />;
  const tz = university.timezone;
  const contact = contactZinnyHref(university.name);
  const terms = sellerTermsUrl();
  const here = await hrefs(uni);
  const base = here.app("/admin");
  const toast = done && DONE[done] ? <Toast message={DONE[done]} /> : null;
  // Fill a new application in from the last one, or from the person applying.
  const prefill = application ?? { contactName: actor.name, contactEmail: actor.email };
  const fix = { courses: `${base}/products/courses`, profile: here.app("/profile"), contact };
  const historyCard = <SellerHistory entries={history} timezone={tz} />;
  // Once Zinny has decided, the answers it decided on and the seller terms they agreed to stay here to read.
  const applicationCard = application ? <YourApplication app={application} timezone={tz} /> : null;
  // The Zinny team inside the institute (support mode, signed in as its admin) never applies for it.
  const zinnyTeam = !!actor.supportSessionId || !!actor.impersonatedBy;
  const institutesOwn = "The institute's Institute Admin applies from their own account, because applying accepts the Zinny seller terms.";

  if (access.state === "off") {
    return (
      <>
        {nav}
        <SellerHeader eyebrow="Seller status" title="Sell on the Zinny marketplace" badge={<SellerBadge state="off" />}>
          Learners across Zinny can buy your recorded courses, single lectures, combos and seats in your live batches. Zinny reviews each institute before it can sell.
        </SellerHeader>
        <div className="max-w-3xl space-y-6">
          <Card>
            <h2 className="mb-4 text-lead font-medium">Before you apply</h2>
            <ReadinessList readiness={readiness} fix={canApply ? fix : undefined} />
          </Card>
          {canApply ? (
            <OpenInPlace
              label="Apply to sell"
              icon="send"
              panel={<ApplicationForm uni={uni} mode="apply" initial={prefill} termsUrl={terms} institute={university.name} />}
            />
          ) : (
            <p className="text-body text-muted">{zinnyTeam ? institutesOwn : "Only an Institute Admin can apply to sell. Ask yours when you're ready."}</p>
          )}
          {historyCard}
        </div>
        {toast}
      </>
    );
  }

  if (access.state === "applied") {
    const answers = (
      <Card className="mt-6">
        <h2 className="mb-4 text-lead font-medium">Your answers</h2>
        {application ? <ApplicationAnswers app={application} /> : <p className="text-body text-muted">Zinny has no answers from you yet. Edit your application to add them.</p>}
      </Card>
    );
    return (
      <>
        {nav}
        <SellerHeader
          eyebrow="Seller status"
          title="Your application is with Zinny"
          badge={<SellerBadge state="applied" />}
          meta={application ? `Sent ${dayText(application.submittedAt, tz)} by ${application.submittedByName ?? "your institute"}` : undefined}
        >
          You&apos;ll get an email and a note here when Zinny decides. You can change your answers until then.
        </SellerHeader>
        <div className="max-w-3xl space-y-6">
          {canApply ? (
            <OpenInPlace
              label="Edit application"
              icon="edit"
              variant="secondary"
              actions={
                <ActionForm action={withdrawApplicationAction} resetOnSuccess={false} confirm="Withdraw your application? Zinny stops reviewing it, and you can apply again any time.">
                  <input type="hidden" name="uni" value={uni} />
                  <SubmitButton variant="secondary" pendingText="Withdrawing…">
                    Withdraw application
                  </SubmitButton>
                </ActionForm>
              }
              panel={<ApplicationForm uni={uni} mode="edit" initial={prefill} termsUrl={terms} institute={university.name} />}
            >
              {answers}
            </OpenInPlace>
          ) : (
            answers
          )}
          {historyCard}
        </div>
        {toast}
      </>
    );
  }

  if (access.state === "declined") {
    return (
      <>
        {nav}
        <SellerHeader
          eyebrow="Seller status"
          title={ended ? "Zinny ended your selling" : "Zinny didn't approve your application"}
          badge={<SellerBadge state="declined" />}
          meta={access.changedAt ? `${ended ? "Ended" : "Decided"} ${dayText(access.changedAt, tz)}` : undefined}
        />
        <div className="max-w-3xl space-y-6">
          {access.note && (
            <div className="rounded-card border border-line bg-surface px-5 py-4">
              <div className="text-meta text-muted">Zinny&apos;s reason</div>
              <p className="mt-1 whitespace-pre-line text-body leading-relaxed text-ink">{access.note}</p>
            </div>
          )}
          {!access.mayReapply ? (
            <div className="space-y-3">
              <p className="text-body text-muted">Zinny didn&apos;t allow applying again. Write to Zinny to talk about it.</p>
              <ContactZinny href={contact} variant="primary" />
            </div>
          ) : canApply ? (
            // Applying again starts from these answers: they fold away while the form is open.
            <OpenInPlace label="Apply again" icon="send" panel={<ApplicationForm uni={uni} mode="again" initial={prefill} termsUrl={terms} institute={university.name} />}>
              {applicationCard && <div className="mt-6">{applicationCard}</div>}
            </OpenInPlace>
          ) : (
            <p className="text-body text-muted">{zinnyTeam ? institutesOwn : "An Institute Admin can apply again."}</p>
          )}
          {(!access.mayReapply || !canApply) && applicationCard}
          {historyCard}
        </div>
        {toast}
      </>
    );
  }

  // Selling, or paused by Zinny: what is there today. While paused, the banner above is the one
  // place that says what the pause means and why; the header only says since when.
  const paused = access.state === "paused";
  const [s, month] = await Promise.all([salesSummary(actor, todayIn(tz)), marketplaceAnalytics(actor, { period: "month" })]);
  const since = dayText(access.changedAt ?? new Date(), tz, { year: true });
  // Seats in live batches Zinny hasn't allowed are off the marketplace, whatever their listings say.
  const hiddenSeats = access.liveAllowed ? 0 : s.liveBatches;
  const onSaleHint = [s.paused ? `${s.paused} paused by you` : null, hiddenSeats ? `${hiddenSeats} live ${hiddenSeats === 1 ? "batch" : "batches"} off sale` : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      {nav}
      <SellerHeader
        eyebrow="Seller status"
        title={paused ? `Paused since ${since}` : `Selling since ${since}`}
        badge={<SellerBadge state={access.state} />}
        meta={access.liveAllowed ? "Seats in live batches allowed" : "Recordings only: Zinny hasn't allowed seats in live batches"}
      >
        {/* Listing review isn't on yet, so every new listing goes on sale straight away (final plan, part 14). */}
        {!paused && "Your listings go on sale straight away."}
      </SellerHeader>
      <div className="mb-6 flex flex-wrap gap-2">
        <ButtonLink href={`${base}/marketplace`} icon="forward">
          Open the overview
        </ButtonLink>
        {!paused && (
          <ButtonLink href={market(`/marketplace/institutes/${university.slug}`)} variant="secondary" icon="view">
            See it as buyers do
          </ButtonLink>
        )}
      </div>
      <section aria-label="Your marketplace in numbers" className="mb-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {paused ? (
            <Stat label="Listings, off sale" value={s.live} hint={s.paused ? `${s.paused} paused by you` : "Listings"} />
          ) : (
            <Stat label="On sale" value={s.live - hiddenSeats} hint={onSaleHint || "Listings"} />
          )}
          <Stat label="Buyers" value={s.buyers} hint="People with access now" />
          <Stat label={`${METRICS.sales.label}, this month`} value={formatMoney(month.figures.salesPaise)} hint="Before GST" />
          <Stat label={`${METRICS.net.label}, this month`} value={formatMoney(month.figures.netPaise)} hint="After refunds, before GST" />
        </div>
        <p className="mt-2 text-meta text-muted">From payments the gateway confirmed, by your institute&apos;s own days. Analytics has every period.</p>
      </section>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <Card className="p-0!">
            <h2 className="px-5 pt-4 text-lead font-medium">Your marketplace pages</h2>
            <ul className="mt-2 divide-y divide-line">
              {[
                { href: `${base}/marketplace/listings`, label: "Listings", hint: "What's on sale, at what price, and how many bought it, combos included." },
                { href: `${base}/marketplace/codes`, label: "Discount codes", hint: "Codes buyers type before they pay." },
                { href: `${base}/marketplace/analytics`, label: "Analytics", hint: "Sales, refunds and buyers over any period." },
              ].map((p) => (
                <li key={p.href} className="flex items-center gap-4 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-body font-medium">{p.label}</div>
                    <div className="text-meta text-muted">{p.hint}</div>
                  </div>
                  <ActionLink href={p.href} icon="forward">
                    Open
                  </ActionLink>
                </li>
              ))}
            </ul>
          </Card>
          {historyCard}
        </div>
        {applicationCard}
      </div>
      {toast}
    </>
  );
}

/** The answers Zinny decided on, with the seller terms they agreed to: kept to read once Zinny has decided. */
function YourApplication({ app, timezone }: { app: SellerApplication; timezone: string }) {
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lead font-medium">Your application</h2>
        <span className="text-meta text-muted">
          Sent {dayText(app.submittedAt, timezone)}
          {app.submittedByName ? ` by ${app.submittedByName}` : ""}
        </span>
      </div>
      <ApplicationAnswers app={app} />
    </Card>
  );
}
