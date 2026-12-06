import Link from "next/link";
import { notFound } from "next/navigation";
import { Banner } from "@/components/banner";
import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { formatDate, formatMoney, formatPercent } from "@/components/format";
import { KeyValue } from "@/components/key-value";
import { Menu, type MenuEntry } from "@/components/menu";
import { Morph, morphName } from "@/components/motion";
import { Section } from "@/components/section";
import { StatStrip } from "@/components/stat-strip";
import { ButtonLink, Card, PageHeader, Tabs } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { can, reach } from "@/server/core";
import { NotFoundError } from "@/server/errors";
import { hrefs } from "@/server/site/context";
import { removeListingAction, setListingStatusAction } from "@/modules/marketplace/actions";
import { METRICS } from "@/modules/marketplace/analytics";
import { codeRows, listingBuyers, listingRecord, standOf, type CodeRow } from "@/modules/marketplace/area";
import { STATE_NOTE, batchLine, offSaleBecause, putOnSaleRefusal, whereListingStands } from "@/modules/marketplace/components/admin";
import { LockedButton } from "@/modules/marketplace/components/seller";
import { ActionForm, SubmitButton } from "@/components/forms";
import { ListingStatusBadge, LockedAreaPage, MarketplaceAreaNav, OrderStatusBadge } from "@/modules/marketplace/components/area";
import { codeTakesOff, codeWhen } from "@/modules/marketplace/components/codes";
import { EditListingSheet, NewCodeSheet, SELL_LABEL } from "@/modules/marketplace/components/listing-sheets";
import { MarketplaceNoAccess } from "@/modules/marketplace/components/no-access";
import { nullIfForbidden, sellerGate } from "@/modules/marketplace/gate";
import { marketplaceLinks } from "@/modules/marketplace/public-links";

export const metadata = { title: "Listing" };

type Search = Record<string, string | string[] | undefined>;
const TABS = [
  { key: "overview", label: "Overview" },
  { key: "buyers", label: "Buyers" },
  { key: "codes", label: "Codes" },
] as const;

/**
 * One listing of any kind (admin redesign 4.8): its sales, orders, buyers, refunds and the paid
 * share of its checkouts, where it stands and why, and for a live batch its seats. Edit listing
 * opens a sheet; More holds See it as buyers do, Pause or Put back on sale, and Remove (seats in
 * a live batch only). Buyers and Codes are tabs.
 */
export default async function ListingPage({ params, searchParams }: { params: Promise<{ uni: string; id: string }>; searchParams?: Promise<Search> }) {
  const { uni, id } = await params;
  const sp: Search = (await searchParams) ?? {};
  const { actor, university } = await spaceContext(uni);
  const gate = await sellerGate(actor).catch(nullIfForbidden);
  if (!gate) return <MarketplaceNoAccess title="Listing" />;
  if (gate.locked) return <LockedAreaPage uni={uni} active="listings" title="Listing" gate={gate} />;
  const here = await hrefs(uni);
  const market = await marketplaceLinks();
  const l = await listingRecord(actor, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "overview";
  const record = here.app(`/admin/marketplace/listings/${l.id}`);
  const stand = standOf(gate, l);
  const sells = gate.canSell && can(actor, "marketplace.manage", { universityId: university.id, departmentIds: [l.departmentId] });
  const removed = l.status === "removed";
  const batch = l.batch;
  const where = removed ? "Removed from the marketplace. People who bought a seat keep it." : whereListingStands(gate, l);

  // Paused: Put back on sale is the next thing to do, so it sits beside Edit listing (locked, with why, when Zinny's decision stops it).
  const toLive = l.status !== "live";
  const refusal = toLive ? putOnSaleRefusal(gate, l.kind) : null;
  const more: MenuEntry[] = [];
  if (stand.key === "live") more.push({ label: "See it as buyers do", icon: "view", href: market(`/marketplace/${l.id}`) });
  if (sells && !removed) {
    if (!toLive) more.push({ label: "Pause", icon: "pause", action: setListingStatusAction, fields: { uni, listingId: l.id, status: "paused" } });
    more.push({ label: "Make a code for it", icon: "add", href: `${record}?tab=codes&sheet=new-code&listing=${l.id}` });
    if (l.kind === "batch")
      more.push({
        label: "Remove",
        action: removeListingAction,
        fields: { uni, listingId: l.id },
        confirm: {
          title: `Remove ${l.title} from the marketplace?`,
          body: "New buyers can't get a seat in this batch any more. People who bought one keep it, and you can list the batch again later as a new listing.",
          confirmLabel: "Remove listing",
          destructive: true,
        },
      });
  }
  const putBack =
    sells && !removed && toLive ? (
      refusal ? (
        <LockedButton reason={refusal} variant="secondary" icon="resend">
          Put back on sale
        </LockedButton>
      ) : (
        <ActionForm action={setListingStatusAction} resetOnSuccess={false}>
          <input type="hidden" name="uni" value={uni} />
          <input type="hidden" name="listingId" value={l.id} />
          <input type="hidden" name="status" value="live" />
          <SubmitButton variant="secondary" icon="resend" pendingText="Putting it back…">
            Put back on sale
          </SubmitButton>
        </ActionForm>
      )
    ) : null;

  const [buyers, codes] = await Promise.all([
    tab === "buyers" ? listingBuyers(actor, l.id) : Promise.resolve([]),
    tab === "codes" ? codeRows(actor).then((c) => c.filter((x) => x.listingId === l.id)) : Promise.resolve([] as CodeRow[]),
  ]);
  const rate = l.checkouts ? formatPercent(l.checkoutsPaid / l.checkouts) : "None yet";

  return (
    <>
      <MarketplaceAreaNav uni={uni} active="listings" />
      <Morph name={morphName("listing", l.id)}>
        <PageHeader
          crumbs={[{ label: "Listings", href: here.app("/admin/marketplace/listings") }]}
          title={l.title}
          status={<ListingStatusBadge stand={stand} />}
          facts={[SELL_LABEL[l.kind], `${formatMoney(l.pricePaise)}${university.gstEnabled ? " + GST" : ""}`, l.kind === "batch" || l.kind === "course" ? l.courseTitle : null, l.includes.length ? l.includes.join(" + ") : null]}
          actions={
            <>
              {putBack}
              {sells && !removed && (
                <ButtonLink href={`${record}?${tab !== "overview" ? `tab=${tab}&` : ""}sheet=edit-listing`} icon="edit">
                  Edit listing
                </ButtonLink>
              )}
              {more.length > 0 && <Menu label={`More actions for ${l.title}`} items={more} align="end" />}
            </>
          }
          tabs={<Tabs active={tab} tabs={TABS.map((t) => ({ key: t.key, label: t.label, href: t.key === "overview" ? record : `${record}?tab=${t.key}`, count: t.key === "codes" && tab === "codes" ? codes.length : undefined }))} />}
        />
      </Morph>

      {tab === "overview" && (
        <div className="max-w-standard space-y-8">
          <StatStrip
            label="Since it went on sale"
            items={[
              { label: METRICS.sales.label, definition: METRICS.sales.definition, value: formatMoney(l.sales.salesPaise) },
              { label: METRICS.orders.label, definition: "Paid marketplace orders for this listing.", value: l.sales.orders },
              { label: "Buyers", definition: "People who hold what this listing sells now.", value: l.buyers, href: `${record}?tab=buyers` },
              { label: METRICS.refunded.label, definition: METRICS.refunded.definition, value: formatMoney(l.sales.refundedPaise) },
              { label: METRICS.paidRate.label, definition: "The share of checkouts started for this listing that were paid.", value: rate },
            ]}
          />
          <Banner tone={stand.key === "live" ? "brand" : stand.key === "off_sale" ? "warn" : "neutral"}>
            {where}
            {removed ? "" : batch ? " People who already bought a seat keep it." : " People who already bought it keep what they have."}
            {batch && !removed && !offSaleBecause(gate, l) && STATE_NOTE[batch.state] ? ` ${STATE_NOTE[batch.state]}` : ""}
          </Banner>
          <div className="grid gap-6 lg:grid-cols-12">
            <Section title="What buyers see" className="lg:col-span-7">
              <Card>
                <KeyValue
                  items={[
                    { label: "Title", value: l.title },
                    { label: "Description", value: l.description ? <span className="whitespace-pre-line">{l.description}</span> : "" },
                    { label: "Price before GST", value: <span className="tabular-nums">{formatMoney(l.pricePaise, { paise: l.pricePaise % 100 !== 0 })}</span> },
                    { label: "Compare-at price", value: l.compareAtPaise ? <span className="tabular-nums">{formatMoney(l.compareAtPaise)}</span> : "No deal" },
                    ...(l.kind === "batch" ? [{ label: "Late joining", value: l.lateJoin ? "People can join after the batch starts" : "Leaves the marketplace on the batch's first day" }] : []),
                    { label: "On the marketplace since", value: formatDate(l.createdAt, { timeZone: university.timezone }) },
                  ]}
                />
              </Card>
            </Section>
            {batch && (
              <Section
                title="Seats"
                className="lg:col-span-5"
                action={reach(actor, "batch.view", university.id).all || can(actor, "batch.view", { universityId: university.id, departmentIds: [l.departmentId] }) ? { href: here.app(`/admin/products/batches/${l.batchId}`), label: "Open the batch", icon: "forward" } : undefined}
              >
                <Card>
                  <KeyValue
                    items={[
                      { label: "Batch", value: batchLine(batch) },
                      { label: "Sold on the marketplace", value: <span className="tabular-nums">{l.buyers}</span> },
                      { label: "Taken in the batch", value: <span className="tabular-nums">{`${batch.seatsTaken} of ${batch.seatLimit}`}</span>, hint: "Your own students included" },
                      { label: "Free", value: <span className="tabular-nums">{Math.max(0, batch.seatLimit - batch.seatsTaken)}</span> },
                    ]}
                  />
                </Card>
              </Section>
            )}
          </div>
        </div>
      )}

      {tab === "buyers" && (
        <DataTable
          label={`Buyers of ${l.title}`}
          columns={
            [
              { key: "name", header: "Buyer", priority: 1, width: "minmax(200px, 2fr)", render: (b) => <RowTitle title={b.name} meta={b.email} /> },
              { key: "where", header: "Came from", priority: 2, width: 200, render: (b) => (b.newThroughMarketplace ? "New through the marketplace" : "Already your student") },
              { key: "paid", header: "Paid on", priority: 2, width: 112, render: (b) => formatDate(b.paidAt, { year: "auto", timeZone: university.timezone }) },
              { key: "amount", header: "Price", align: "right", priority: 1, width: 104, render: (b) => formatMoney(b.basePaise) },
              { key: "status", header: "Status", priority: 1, width: 128, stack: "status", render: (b) => <OrderStatusBadge state={b.state} /> },
            ] satisfies Column<(typeof buyers)[number]>[]
          }
          rows={buyers}
          rowKey={(b) => `${b.userId}-${b.paidAt.getTime()}`}
          rowHref={(b) => (b.studentId ? here.app(`/admin/users/students/${b.studentId}`) : null)}
          rowLabel={(b) => b.name}
          empty={<p className="py-6 text-center text-body text-muted">Nobody has bought this yet. Buyers show here once they pay.</p>}
        />
      )}

      {tab === "codes" && (
        <>
          {sells && !removed && (
            <div className="mb-4 flex justify-end">
              <ButtonLink href={`${record}?tab=codes&sheet=new-code&listing=${l.id}`} icon="add" variant="secondary">
                New code
              </ButtonLink>
            </div>
          )}
          <DataTable
            label={`Codes for ${l.title}`}
            columns={
              [
                { key: "code", header: "Code", priority: 1, width: "minmax(120px, 1fr)", render: (c) => <RowTitle title={<span className="font-mono">{c.code}</span>} meta={c.status === "paused" ? "Paused" : undefined} /> },
                { key: "off", header: "Takes off", priority: 1, width: 96, render: (c) => codeTakesOff(c) },
                { key: "when", header: "Dates", priority: 2, width: 200, render: (c) => codeWhen(c, university.timezone) },
                { key: "uses", header: "Uses", align: "right", priority: 2, width: 80, render: (c) => (c.maxUses !== null ? `${c.uses} of ${c.maxUses}` : c.uses) },
                { key: "given", header: "Discount given", align: "right", priority: 1, width: 128, render: (c) => formatMoney(c.discountPaise) },
              ] satisfies Column<CodeRow>[]
            }
            rows={codes}
            rowKey={(c) => c.id}
            empty={<p className="py-6 text-center text-body text-muted">No codes for this listing. A code takes something off its price for the buyers you share it with.</p>}
          />
          <p className="mt-3 text-meta text-muted">
            Codes for everything you sell are on{" "}
            <Link href={here.app("/admin/marketplace/codes")} className="font-medium text-ink underline underline-offset-2 hover:text-brand">
              Discount codes
            </Link>
            .
          </p>
        </>
      )}

      {sells && !removed && (
        <EditListingSheet uni={uni} listing={{ id: l.id, title: l.title, description: l.description, pricePaise: l.pricePaise, compareAtPaise: l.compareAtPaise, kind: l.kind, lateJoin: l.lateJoin }} />
      )}
      {sells && !removed && <NewCodeSheet uni={uni} listings={[{ id: l.id, title: l.title, batchName: batch?.batchName }]} everything={false} listingId={l.id} />}
    </>
  );
}
