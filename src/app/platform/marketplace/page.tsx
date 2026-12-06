import { BarChart } from "@/components/charts";
import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { formatCount, formatDate, formatMoney, formatPercent } from "@/components/format";
import { Section } from "@/components/section";
import { StatStrip, type StatItem } from "@/components/stat-strip";
import { statusTone } from "@/components/status";
import { Badge, Card, PageHeader } from "@/components/ui";
import { canPlatform } from "@/server/core";
import { platformContext } from "@/server/context";
import { METRICS, ZINNY_TZ, changeOf, hoursText, overviewAction, zinnyMarketplaceOverview, type MetricKey, type ZinnyOverview } from "@/modules/marketplace/analytics";
import { SELL_LABEL } from "@/modules/marketplace/components/listing-sheets";
import { PeriodPicker, periodFromSearch } from "@/modules/marketplace/components/period-picker";
import { ZinnyMarketplaceNav, ZinnyNoAccess } from "@/modules/marketplace/components/zinny-nav";

export const metadata = { title: "Marketplace" };

type Search = Record<string, string | string[] | undefined>;
type Seller = ZinnyOverview["topSellers"][number];
type TopListing = ZinnyOverview["topListings"][number];

/**
 * Zinny's Marketplace › Overview (admin redesign 3.2 and 5.8): the institutes' figures summed,
 * with the same definitions, for a period against the one before; checkout conversion; net
 * sales over time; top sellers and listings; sellers by state; applications waiting and the
 * median time from applying to a decision; marketplace learners. For platform.marketplace, or
 * platform.view_analytics to read the figures.
 */
export default async function ZinnyMarketplaceOverview({ searchParams }: { searchParams?: Promise<Search> }) {
  const actor = await platformContext();
  if (!overviewAction(actor)) return <ZinnyNoAccess title="Marketplace" who="people who decide on sellers or read Zinny's analytics" />;
  const sp: Search = (await searchParams) ?? {};
  const o = await zinnyMarketplaceOverview(actor, periodFromSearch(sp));
  const f = o.figures;
  const p = o.previous;
  const vs = o.period.previous.label;
  const decides = canPlatform(actor, "platform.marketplace");
  const stat = (key: MetricKey, value: number, before: number, money: boolean, better: "up" | "down" = "up"): StatItem => ({
    label: METRICS[key].label,
    definition: `${METRICS[key].definition} Summed across institutes.`,
    value: money ? formatMoney(value) : formatCount(value),
    change: changeOf(value, before, vs, { money, better }),
  });
  const paid = f.checkouts ? f.checkoutsPaid / f.checkouts : null;
  const paidBefore = p.checkouts ? p.checkoutsPaid / p.checkouts : null;

  const sellerColumns: Column<Seller>[] = [
    { key: "name", header: "Institute", priority: 1, width: "minmax(160px, 2fr)", render: (s) => <RowTitle title={s.name} meta={`zinny.app/${s.slug}`} /> },
    { key: "orders", header: "Orders", align: "right", priority: 2, width: 80, render: (s) => s.orders },
    { key: "net", header: "Net sales", align: "right", priority: 1, width: 112, render: (s) => formatMoney(s.netPaise) },
  ];
  const listingColumns: Column<TopListing>[] = [
    { key: "title", header: "Listing", priority: 1, width: "minmax(160px, 2fr)", render: (l) => <RowTitle title={l.title} meta={`${SELL_LABEL[l.kind]} · ${l.institute}`} /> },
    { key: "orders", header: "Orders", align: "right", priority: 2, width: 80, render: (l) => l.orders },
    { key: "net", header: "Net sales", align: "right", priority: 1, width: 112, render: (l) => formatMoney(l.netPaise) },
  ];
  const states = (["applied", "approved", "paused", "declined", "off"] as const).map((s) => ({ state: s, word: statusTone("seller", s, { side: "zinny" }), n: o.sellersByState[s] }));

  return (
    <>
      <ZinnyMarketplaceNav actor={actor} active="overview" />
      <PageHeader
        title="Marketplace"
        facts={[`${o.period.label}, ${formatDate(o.period.from, { year: "auto", timeZone: ZINNY_TZ })} to ${formatDate(o.period.to, { year: "auto", timeZone: ZINNY_TZ })}`, `Compared with ${vs}`, "India time", "Before GST"]}
        about={{ label: "About these numbers", content: "The institutes' own marketplace figures, with the same definitions, summed across every institute. Days are India's. Zinny's share appears with commission in a later stage." }}
      />
      <PeriodPicker basePath="/platform/marketplace" active={o.period.key} />
      <div className="space-y-8">
        <StatStrip label={o.period.label} items={[stat("sales", f.salesPaise, p.salesPaise, true), stat("orders", f.orders, p.orders, false), stat("buyers", f.buyers, p.buyers, false), stat("refunded", f.refundedPaise, p.refundedPaise, true, "down"), stat("net", f.netPaise, p.netPaise, true)]} />
        <StatStrip
          label="Checkouts and sellers"
          items={[
            {
              label: "Checkout conversion",
              definition: `${METRICS.paidRate.definition} ${METRICS.abandoned.label}: ${METRICS.abandoned.definition}`,
              value: paid === null ? "No checkouts" : formatPercent(paid),
              change: paid !== null && paidBefore !== null ? changeOf(Math.round(paid * 1000), Math.round(paidBefore * 1000), vs) : undefined,
            },
            { label: METRICS.abandoned.label, definition: METRICS.abandoned.definition, value: formatCount(f.abandoned) },
            { label: "Applications sent", definition: "Institutes that applied to sell in the period.", value: formatCount(o.applications.sent) },
            {
              label: "Time to a decision",
              definition: "The median time from an institute applying to Zinny approving or declining it, for decisions made in the period.",
              value: hoursText(o.applications.medianHours),
              change:
                o.applications.medianHours !== null && o.applications.previousMedianHours !== null
                  ? changeOf(Math.round(o.applications.medianHours), Math.round(o.applications.previousMedianHours), vs, { better: "down" })
                  : undefined,
            },
            { label: "Marketplace learners", definition: "People who signed up for the marketplace on their own, with the new ones in the period.", value: formatCount(o.learners.total), change: { text: `${o.learners.new} new`, direction: o.learners.new ? "up" : "flat" } },
          ]}
        />

        <BarChart
          title="Net sales"
          hint={`Across institutes, before GST. The dashed line is ${vs}.`}
          data={o.series.map((s) => ({ key: s.key, label: s.label, value: s.value, previous: s.previous }))}
          currentKey={o.currentKey ?? undefined}
          unit="money"
          valueLabel="Net sales"
          previousLabel={vs[0].toUpperCase() + vs.slice(1)}
          empty="No sales in this period yet"
        />

        <div className="grid gap-6 xl:grid-cols-2">
          <Section title="Top sellers" action={decides ? { href: "/platform/marketplace/sellers", label: "See every seller", icon: "forward" } : undefined}>
            <DataTable
              label="Top sellers"
              columns={sellerColumns}
              rows={o.topSellers}
              rowKey={(s) => s.universityId}
              rowHref={decides ? (s) => `/platform/marketplace/sellers/${s.universityId}` : undefined}
              rowLabel={(s) => s.name}
              empty={<p className="py-6 text-center text-body text-muted">No institute sold anything in this period.</p>}
            />
          </Section>
          <Section title="Top listings">
            <DataTable
              label="Top listings"
              columns={listingColumns}
              rows={o.topListings}
              rowKey={(l) => l.listingId}
              rowHref={(l) => `/marketplace/${l.listingId}`}
              rowLabel={(l) => l.title}
              empty={<p className="py-6 text-center text-body text-muted">No listing sold in this period.</p>}
            />
          </Section>
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <Section title="Sellers by state">
            <Card>
              <ul className="divide-y divide-line">
                {states.map((s) => (
                  <li key={s.state} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <Badge tone={s.state === "applied" && s.n === 0 ? "neutral" : s.word.tone}>{s.word.word}</Badge>
                    <span className="text-body text-ink tabular-nums">{s.n}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </Section>
          <Section title="Applications waiting" action={decides && o.waiting.length ? { href: "/platform/marketplace/sellers?state=applied", label: "Review them", icon: "forward" } : undefined}>
            <Card>
              {o.waiting.length ? (
                <ul className="divide-y divide-line">
                  {o.waiting.map((w) => (
                    <li key={w.universityId} className="flex items-baseline justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                      <span className="min-w-0 truncate text-body text-ink">{w.name}</span>
                      <span className="shrink-0 text-meta text-muted tabular-nums">Applied {formatDate(w.submittedAt, { year: "auto", timeZone: ZINNY_TZ })}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-body text-muted">No applications wait for a decision.</p>
              )}
            </Card>
          </Section>
        </div>
      </div>
    </>
  );
}
