import { formatMoney } from "@/components/format";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ActionLink, Empty, PageHeader, cx } from "@/components/ui";
import { canPlatform, type SellerState } from "@/server/core";
import { platformContext } from "@/server/context";
import { SellerBadge, dayText } from "@/modules/marketplace/components/seller";
import { SellerMorph, SellerRowMotion } from "@/modules/marketplace/components/seller-motion";
import { SellerSearch } from "@/modules/marketplace/components/seller-search";
import { SELLS_LABEL, filterSellerRows, sellerQueue, type SellerRow } from "@/modules/marketplace/seller";

export const metadata = { title: "Sellers" };

/** The Zinny team works in India's time. */
const TZ = "Asia/Kolkata";

const FILTERS: { key: SellerState | ""; label: string }[] = [
  { key: "", label: "All" },
  { key: "applied", label: "To review" },
  { key: "approved", label: "Selling" },
  { key: "paused", label: "Paused" },
  { key: "declined", label: "Not approved" },
  { key: "off", label: "Not selling" },
];

/** One grid for the header and every row, so the columns line up. Since and sales appear from 1024 px. */
const GRID = "grid items-center gap-x-4 px-5 grid-cols-[minmax(0,1fr)_128px_96px] lg:grid-cols-[minmax(0,1.6fr)_136px_112px_120px_150px_96px]";
const WIDE = "hidden lg:block";

/**
 * One grid for every application to review, so each column starts at the same place in every
 * card: the dot, the institute, its storefront (a column of its own from 1280 px, under the
 * name below that), when it applied, the badge and Review.
 */
// On a phone a row is the dot, the institute (with when it applied) and Review; the date and badge get columns from 640 px.
const REVIEW_GRID = "grid items-center gap-x-4 gap-y-1 grid-cols-[8px_minmax(0,1fr)_auto] sm:gap-x-5 sm:grid-cols-[8px_minmax(0,1fr)_140px_88px_88px] xl:grid-cols-[8px_minmax(0,1fr)_minmax(0,1fr)_140px_88px_88px]";

/** Whole rupees, Indian grouping (6.11). */
const rupees = (paise: number) => formatMoney(paise);

function href(state: string, q: string) {
  const p = new URLSearchParams();
  if (state) p.set("state", state);
  if (q) p.set("q", q);
  const s = p.toString();
  return `/platform/marketplace/sellers${s ? `?${s}` : ""}`;
}

/**
 * Marketplace › Sellers (admin redesign, part 1): the applications to review first, the oldest
 * first, then every institute's seller state, filtered by state and searched by name.
 */
export default async function SellersPage({ searchParams }: { searchParams: Promise<{ state?: string; q?: string }> }) {
  const actor = await platformContext();
  if (!canPlatform(actor, "platform.marketplace")) {
    return (
      <>
        <PageHeader title="Sellers" />
        <Empty title="Only people who decide on sellers can open this">Ask a Super Admin to give your team role &ldquo;Decide who sells on the marketplace&rdquo;.</Empty>
      </>
    );
  }
  const sp = await searchParams;
  const state = FILTERS.some((f) => f.key === sp.state) ? (sp.state as SellerState) : "";
  const q = (sp.q ?? "").trim().slice(0, 80);
  const { rows } = await sellerQueue(actor);
  const toReview = rows.filter((r) => r.state === "applied");
  // The chips count what matches the search, so each says what a click on it shows.
  const { shown, counts, matching } = filterSellerRows(rows, { state, q });

  return (
    <>
      <PageHeader title="Sellers" subtitle="Who may sell on the Zinny marketplace. Applications to review come first, the oldest first." />

      <section aria-labelledby="to-review" className="mb-10">
        <div className="mb-3 flex items-baseline gap-2">
          <h2 id="to-review" className="text-heading font-semibold">
            To review
          </h2>
          <span className="tabular text-meta text-muted">{toReview.length}</span>
        </div>
        {toReview.length === 0 ? (
          <p className="rounded-card border border-dashed border-line px-5 py-5 text-body text-muted">No applications to review. New ones show here first.</p>
        ) : (
          <ul className="space-y-3">
            {toReview.map((r) => {
              const applied = `Applied ${dayText(r.application?.submittedAt ?? r.changedAt ?? new Date(), TZ)}`;
              const storefront = r.application ? (
                <>
                  <div className="truncate text-ink">{r.application.storefrontName}</div>
                  <div className="truncate text-muted">{SELLS_LABEL[r.application.sells]}</div>
                </>
              ) : (
                <div className="text-muted">No answers yet</div>
              );
              return (
                <SellerRowMotion key={r.id} id={`review-${r.id}`}>
                  <li>
                    <SellerMorph id={r.id}>
                      <div
                        className={cx(
                          REVIEW_GRID,
                          "relative rounded-card border border-line bg-surface px-5 py-4 [transition-property:border-color,box-shadow] duration-150 hover:border-brand/40 hover:shadow-[0_4px_12px_-4px_rgb(20_38_31/0.12)] focus-within:border-brand/40",
                        )}
                      >
                        <span aria-hidden className="h-2 w-2 rounded-full bg-gold" />
                        <div className="min-w-0">
                          <Link
                            href={`/platform/marketplace/sellers/${r.id}`}
                            className="block truncate text-body font-medium text-ink after:absolute after:inset-0 after:rounded-card after:content-[''] hover:text-brand focus-visible:outline-none"
                          >
                            {r.name}
                          </Link>
                          <div className="truncate text-meta text-muted">
                            zinny.app/{r.slug}
                            {r.trial && " · Trial"}
                          </div>
                          {/* Below 1280 px the storefront has no column of its own; on a phone neither has the date. */}
                          <div className="mt-1 text-meta xl:hidden">{storefront}</div>
                          <div className="tabular mt-1 text-meta text-muted sm:hidden">{applied}</div>
                        </div>
                        <div className="hidden min-w-0 text-meta xl:block">{storefront}</div>
                        <div className="tabular hidden whitespace-nowrap text-meta text-muted sm:block">{applied}</div>
                        <div className="hidden sm:block">
                          <SellerBadge state="applied" forZinny />
                        </div>
                        <div className="flex justify-end">
                          <ActionLink href={`/platform/marketplace/sellers/${r.id}`} className="relative z-10">
                            Review
                          </ActionLink>
                        </div>
                      </div>
                    </SellerMorph>
                  </li>
                </SellerRowMotion>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="every">
        <h2 id="every" className="mb-3 text-heading font-semibold">
          Every institute
        </h2>
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
          <Suspense fallback={<div className="h-10 w-full rounded-control border border-line bg-surface sm:w-[288px]" />}>
            <SellerSearch initial={q} />
          </Suspense>
          <nav className="flex flex-wrap gap-1" aria-label="Filter by seller state">
            {FILTERS.map((f) => (
              <Chip key={f.key || "all"} href={href(f.key, q)} on={state === f.key} count={f.key ? counts[f.key] : matching} gold={f.key === "applied"}>
                {f.label}
              </Chip>
            ))}
          </nav>
        </div>
        <div className="mb-2 flex items-center justify-between gap-3 text-meta text-muted" aria-live="polite">
          <span className="tabular">{shown.length === rows.length ? `${rows.length} institutes` : `${shown.length} of ${rows.length} institutes`}</span>
          {(state || q) && (
            <ActionLink href="/platform/marketplace/sellers" icon="restore">
              Clear search and filters
            </ActionLink>
          )}
        </div>
        {shown.length === 0 ? (
          <Empty title="No institutes match">Nothing fits{q ? ` “${q}”` : " this filter"}. Check the spelling, or clear the filters.</Empty>
        ) : (
          // On a narrow phone the columns can be wider than the screen: the table scrolls inside its card, never the page.
          <div role="table" aria-label="Seller state of every institute" className="overflow-x-auto rounded-card border border-line bg-surface max-sm:[&>*]:min-w-[340px]">
            <div role="rowgroup" className="border-b border-line">
              <div role="row" className={cx(GRID, "py-3 text-meta text-muted")}>
                <div role="columnheader">Institute</div>
                <div role="columnheader">Seller state</div>
                <div role="columnheader" className={WIDE}>
                  Since
                </div>
                <div role="columnheader" className={cx(WIDE, "text-right")}>
                  Listings live
                </div>
                <div role="columnheader" className={cx(WIDE, "text-right")}>
                  Sales, 30 days
                </div>
                <div role="columnheader" className="sr-only">
                  Open
                </div>
              </div>
            </div>
            <div role="rowgroup" className="divide-y divide-line">
              {shown.map((r) => (
                <SellerRowMotion key={r.id} id={r.id}>
                  <div>{r.state === "applied" ? <Row r={r} /> : <SellerMorph id={r.id}>{<Row r={r} />}</SellerMorph>}</div>
                </SellerRowMotion>
              ))}
            </div>
          </div>
        )}
      </section>
    </>
  );
}

function Row({ r }: { r: SellerRow }) {
  return (
    <div role="row" className={cx(GRID, "relative py-3.5 [transition-property:background-color] duration-150 hover:bg-canvas/60 focus-within:bg-canvas/60")}>
      <div role="cell" className="min-w-0">
        <Link
          href={`/platform/marketplace/sellers/${r.id}`}
          className="block truncate text-body font-medium text-ink after:absolute after:inset-0 after:content-[''] hover:text-brand focus-visible:outline-none"
        >
          {r.name}
        </Link>
        <div className="truncate text-meta text-muted">
          zinny.app/{r.slug}
          {r.status !== "active" ? ` · ${r.status === "suspended" ? "Suspended" : "Frozen"}` : r.trial ? " · Trial" : ""}
        </div>
      </div>
      <div role="cell">
        <SellerBadge state={r.state} forZinny />
      </div>
      <div role="cell" className={cx(WIDE, "tabular text-meta text-muted")}>
        {r.changedAt ? dayText(r.changedAt, TZ) : "Never applied"}
      </div>
      <div role="cell" className={cx(WIDE, "tabular text-right text-body")}>
        {r.listings}
        {r.listings > 0 && r.state !== "approved" && <span className="block text-caption text-muted">off sale</span>}
      </div>
      <div role="cell" className={cx(WIDE, "tabular text-right text-body")}>
        {r.sales30Paise ? rupees(r.sales30Paise) : <span className="text-muted">None</span>}
      </div>
      <div role="cell" className="relative z-10 flex justify-end">
        <ActionLink href={`/platform/marketplace/sellers/${r.id}`} icon="forward">
          Open
        </ActionLink>
      </div>
    </div>
  );
}

function Chip({ href, on, count, gold, children }: { href: string; on: boolean; count: number; gold?: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={on ? "true" : undefined}
      className={cx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-meta [transition-property:background-color,color,border-color] duration-150",
        on ? "bg-brand font-medium text-canvas" : "border border-line bg-surface text-muted hover:border-faint hover:text-ink",
      )}
    >
      {children}
      <span className={cx("tabular", on ? "text-gold" : gold && count > 0 ? "font-medium text-gold-strong" : "text-muted")}>{count}</span>
    </Link>
  );
}
