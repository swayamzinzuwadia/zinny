import { morphName } from "@/components/motion";
import { redirect } from "next/navigation";
import { ActionIcon } from "@/components/action-icons";
import { AttentionList, AttentionRow } from "@/components/attention-row";
import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { formatDate, formatMoney } from "@/components/format";
import { Section } from "@/components/section";
import { StatStrip, type StatItem } from "@/components/stat-strip";
import { ActionLink, ButtonLink, Card, PageHeader } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { METRICS, changeOf, marketplaceAnalytics } from "@/modules/marketplace/analytics";
import { listingRows, needsYou, standOf, type ListingRow } from "@/modules/marketplace/area";
import { ListingStatusBadge, MarketplaceAreaNav } from "@/modules/marketplace/components/area";
import { SELL_LABEL } from "@/modules/marketplace/components/listing-sheets";
import { MarketplaceNoAccess } from "@/modules/marketplace/components/no-access";
import { nullIfForbidden, sellerGate } from "@/modules/marketplace/gate";
import { marketplaceLinks } from "@/modules/marketplace/public-links";

export const metadata = { title: "Marketplace" };

/**
 * Marketplace › Overview, the area's home (admin redesign 4.8): this month's figures against
 * last month, what needs the institute, and the listings that sell best. Until Zinny lets the
 * institute sell, the area opens on Seller status instead (5.5).
 */
export default async function MarketplaceOverview({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  const gate = await sellerGate(actor).catch(nullIfForbidden);
  if (!gate) return <MarketplaceNoAccess title="Marketplace" />;
  const here = await hrefs(uni);
  const market = await marketplaceLinks();
  if (gate.locked) redirect(here.app("/admin/marketplace/seller"));

  const [month, needs, rows] = await Promise.all([marketplaceAnalytics(actor, { period: "month" }), needsYou(actor), listingRows(actor)]);
  const f = month.figures;
  const p = month.previous;
  const analytics = here.app("/admin/marketplace/analytics?period=month");
  const figure = (key: "sales" | "orders" | "buyers" | "refunded" | "net", value: number, before: number, money: boolean, better: "up" | "down" = "up"): StatItem => ({
    label: METRICS[key].label,
    definition: METRICS[key].definition,
    value: money ? formatMoney(value) : value,
    change: changeOf(value, before, "last month", { money, better }),
    href: analytics,
  });
  const listing = (id: string) => here.app(`/admin/marketplace/listings/${id}`);
  const net = (r: ListingRow) => r.salesPaise - r.refundedPaise;
  const top = rows
    .filter((r) => r.status !== "removed" && r.orders > 0)
    .sort((a, b) => net(b) - net(a) || b.orders - a.orders)
    .slice(0, 5);
  const attention = [
    ...needs.offSale.map((o) => (
      <AttentionRow
        key={`off-${o.listingId}`}
        tone="warn"
        icon={<ActionIcon name="pause" className="size-4" />}
        title={`${o.title} left the marketplace`}
        detail={`${o.reason}. ${o.batchName}.`}
        href={listing(o.listingId)}
        action={{ href: here.app(`/admin/products/batches/${o.batchId}`), label: "Open the batch", icon: "forward" }}
      />
    )),
    ...needs.full.map((o) => (
      <AttentionRow
        key={`full-${o.listingId}`}
        tone="neutral"
        icon={<ActionIcon name="view" className="size-4" />}
        title={`${o.title} is full`}
        detail={`${o.batchName}: buyers see it as full until a seat frees up or you raise the seat limit.`}
        href={listing(o.listingId)}
        action={{ href: here.app(`/admin/products/batches/${o.batchId}`), label: "Open the batch", icon: "forward" }}
      />
    )),
    ...needs.codesEnding.map((c) => (
      <AttentionRow
        key={`code-${c.id}`}
        tone="info"
        icon={<ActionIcon name="money" className="size-4" />}
        title={`Code ${c.code} stops working after ${formatDate(c.endsOn, { year: "auto", timeZone: month.timezone })}`}
        detail="Make a new code if the deal should carry on."
        href={here.app("/admin/marketplace/codes")}
      />
    )),
    ...(needs.refundsDue
      ? [
          <AttentionRow
            key="refunds"
            tone="warn"
            icon={<ActionIcon name="money" className="size-4" />}
            title={`${needs.refundsDue} marketplace ${needs.refundsDue === 1 ? "order needs" : "orders need"} a refund`}
            detail="The buyer paid for a seat they can't use."
            href={here.app("/admin/marketplace/orders?state=refund_due")}
          />,
        ]
      : []),
  ];

  const columns: Column<ListingRow>[] = [
    { key: "title", header: "Listing", priority: 1, width: "minmax(180px, 2fr)", render: (r) => <RowTitle title={r.title} meta={SELL_LABEL[r.kind]} /> },
    { key: "orders", header: "Sold", align: "right", priority: 2, width: 72, render: (r) => r.orders },
    { key: "net", header: "Net sales", align: "right", priority: 1, width: 112, render: (r) => formatMoney(net(r)) },
    { key: "status", header: "Status", priority: 1, width: 176, stack: "status", render: (r) => <ListingStatusBadge stand={standOf(gate, r)} /> },
  ];

  return (
    <>
      <MarketplaceAreaNav uni={uni} active="overview" />
      <PageHeader
        title="Marketplace"
        width="standard"
        facts={[university.name, `This month to ${formatDate(month.today, { year: false })}, against last month`]}
        about={{ label: "About these numbers", content: "Figures are before GST and count orders paid through the marketplace, by the day in your institute's time zone. Each one opens Analytics for this month." }}
        actions={
          <>
            {!gate.paused && (
              <ActionLink href={market(`/marketplace/institutes/${university.slug}`)} icon="view" size="md">
                See your storefront
              </ActionLink>
            )}
            {gate.canSell && !gate.paused && (
              <ButtonLink href={here.app("/admin/marketplace/listings?sheet=new-listing")} icon="add">
                New listing
              </ButtonLink>
            )}
          </>
        }
      />
      <div className="max-w-standard space-y-8">
        <StatStrip
          label="This month"
          items={[
            figure("sales", f.salesPaise, p.salesPaise, true),
            figure("orders", f.orders, p.orders, false),
            figure("buyers", f.buyers, p.buyers, false),
            figure("refunded", f.refundedPaise, p.refundedPaise, true, "down"),
            figure("net", f.netPaise, p.netPaise, true),
          ]}
        />

        <Section title="Needs you">
          <Card>{attention.length ? <AttentionList label="Needs you">{attention}</AttentionList> : <p className="text-body text-muted">Nothing needs you right now.</p>}</Card>
        </Section>

        <Section title="Top listings" description="By net sales since you started selling, before GST." action={{ href: here.app("/admin/marketplace/listings"), label: "See all listings", icon: "forward" }}>
          <DataTable
            label="Top listings"
            columns={columns}
            rows={top}
            rowKey={(r) => r.id}
            rowHref={(r) => listing(r.id)}
            rowMorph={(r) => morphName("listing", r.id)}
            rowLabel={(r) => r.title}
            empty={
              <div className="py-6 text-center">
                <p className="text-lead font-medium text-ink">Nothing sold yet</p>
                <p className="mt-1 text-body text-muted">Your best sellers show here once buyers start paying for your listings.</p>
              </div>
            }
          />
        </Section>
      </div>
    </>
  );
}
