import { morphName } from "@/components/motion";
import { BarChart } from "@/components/charts";
import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { formatCount, formatDate, formatMoney, formatPercent } from "@/components/format";
import { Section } from "@/components/section";
import { StatStrip, type StatItem } from "@/components/stat-strip";
import { ActionAnchor, Card, PageHeader } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { METRICS, changeOf, marketplaceAnalytics, type ListingFigures, type MetricKey } from "@/modules/marketplace/analytics";
import { LockedAreaPage, MarketplaceAreaNav } from "@/modules/marketplace/components/area";
import { SELL_LABEL } from "@/modules/marketplace/components/listing-sheets";
import { MarketplaceNoAccess } from "@/modules/marketplace/components/no-access";
import { PeriodPicker, periodFromSearch } from "@/modules/marketplace/components/period-picker";
import { nullIfForbidden, sellerGate } from "@/modules/marketplace/gate";

export const metadata = { title: "Marketplace analytics" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const SORTS = { net: "Net sales", orders: "Orders", refunds: "Refunds", paid: "Paid" } as const;
type Sort = keyof typeof SORTS;

/** Every figure's name and definition, for "About these numbers". */
function Definitions() {
  return (
    <dl className="space-y-2">
      {(Object.keys(METRICS) as MetricKey[]).map((k) => (
        <div key={k}>
          <dt className="font-medium text-ink">{METRICS[k].label}</dt>
          <dd className="text-meta text-muted">{METRICS[k].definition}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Marketplace › Analytics (admin redesign 5.8): the figures for a period against the period
 * before, net sales over time, the top listings, sales by kind, codes and buyers, and the
 * seats in each listed live batch. For any period the figures agree with Finance › Orders
 * filtered to the Marketplace channel. A HOD sees their own department's.
 */
export default async function MarketplaceAnalytics({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams?: Promise<Search> }) {
  const { uni } = await params;
  const sp: Search = (await searchParams) ?? {};
  const { actor } = await spaceContext(uni);
  const gate = await sellerGate(actor).catch(nullIfForbidden);
  if (!gate) return <MarketplaceNoAccess title="Analytics" />;
  if (gate.locked) return <LockedAreaPage uni={uni} active="analytics" title="Analytics" gate={gate} />;
  const here = await hrefs(uni);
  const wanted = periodFromSearch(sp);
  const a = await marketplaceAnalytics(actor, wanted);
  const f = a.figures;
  const p = a.previous;
  const vs = a.period.previous.label;
  const base = here.app("/admin/marketplace/analytics");
  const exportQ = new URLSearchParams(a.period.key === "custom" ? { from: a.period.from, to: a.period.to } : { period: a.period.key }).toString();

  const stat = (key: MetricKey, value: number, before: number, kind: "money" | "count" | "share", better: "up" | "down" = "up"): StatItem => ({
    label: METRICS[key].label,
    definition: METRICS[key].definition,
    value: kind === "money" ? formatMoney(value) : kind === "share" ? (Number.isFinite(value) ? formatPercent(value) : "None yet") : formatCount(value),
    change: kind === "share" ? undefined : changeOf(value, before, vs, { money: kind === "money", better }),
  });
  const paidShare = f.checkouts ? f.checkoutsPaid / f.checkouts : Number.NaN;

  const sort: Sort = (Object.keys(SORTS) as Sort[]).includes(one(sp.sort) as Sort) ? (one(sp.sort) as Sort) : "net";
  const dir = one(sp.dir) === "asc" ? 1 : -1;
  const value = (l: ListingFigures) => (sort === "net" ? l.netPaise : sort === "orders" ? l.orders : sort === "refunds" ? l.refundedPaise : (l.paidRate ?? -1));
  const listings = [...a.listings].sort((x, y) => dir * (value(x) - value(y)) || x.title.localeCompare(y.title));

  const listingColumns: Column<ListingFigures>[] = [
    { key: "title", header: "Listing", priority: 1, width: "minmax(180px, 2fr)", render: (l) => <RowTitle title={l.title} meta={SELL_LABEL[l.kind]} /> },
    { key: "orders", header: "Orders", align: "right", priority: 2, width: 80, sortable: true, render: (l) => l.orders },
    { key: "sales", header: "Sales", align: "right", priority: 3, width: 112, render: (l) => formatMoney(l.salesPaise) },
    { key: "refunds", header: "Refunds", align: "right", priority: 3, width: 104, sortable: true, render: (l) => formatMoney(l.refundedPaise) },
    { key: "net", header: "Net sales", align: "right", priority: 1, width: 112, sortable: true, render: (l) => formatMoney(l.netPaise) },
    { key: "paid", header: "Paid", align: "right", priority: 2, width: 80, sortable: true, render: (l) => (l.paidRate === null ? "None" : formatPercent(l.paidRate)) },
  ];

  return (
    <>
      <MarketplaceAreaNav uni={uni} active="analytics" />
      <PageHeader
        title="Analytics"
        facts={[a.period.key === "custom" ? a.period.label : `${a.period.label}, ${formatDate(a.period.from, { year: "auto", timeZone: a.timezone })} to ${formatDate(a.period.to, { year: "auto", timeZone: a.timezone })}`, `Compared with ${vs}`, "Before GST"]}
        about={{ label: "About these numbers", content: <Definitions /> }}
        actions={
          <ActionAnchor href={`${here.app("/admin/marketplace/analytics/export")}?${exportQ}`} icon="download" size="md">
            Download CSV
          </ActionAnchor>
        }
      />
      <PeriodPicker basePath={base} active={a.period.key} />
      <div className="space-y-8">
        <StatStrip
          label={a.period.label}
          items={[stat("sales", f.salesPaise, p.salesPaise, "money"), stat("orders", f.orders, p.orders, "count"), stat("buyers", f.buyers, p.buyers, "count"), stat("refunded", f.refundedPaise, p.refundedPaise, "money", "down"), stat("net", f.netPaise, p.netPaise, "money")]}
        />
        <StatStrip
          label={`${a.period.label}, more`}
          items={[
            stat("gst", f.gstPaise, p.gstPaise, "money"),
            stat("average", f.averagePaise, p.averagePaise, "money"),
            stat("newToYou", a.newToYou, 0, "count"),
            { ...stat("paidRate", paidShare, 0, "share"), value: f.checkouts ? `${formatPercent(paidShare)} of ${formatCount(f.checkouts)}` : "No checkouts" },
            stat("abandoned", f.abandoned, p.abandoned, "count", "down"),
          ].map((s) => (s.label === METRICS.newToYou.label ? { ...s, change: undefined } : s))}
        />

        <BarChart
          title="Net sales"
          hint={`By ${a.bucket}, before GST. The dashed line is ${vs}.`}
          data={a.series.map((s) => ({ key: s.key, label: s.label, value: s.value, previous: s.previous }))}
          currentKey={a.currentKey ?? undefined}
          unit="money"
          valueLabel="Net sales"
          previousLabel={vs[0].toUpperCase() + vs.slice(1)}
          empty="No sales in this period yet"
        />

        <Section title="Top listings" description="Sorted by the column you choose. Paid is the share of checkouts started that were paid.">
          <DataTable
            label="Top listings"
            columns={listingColumns}
            rows={listings}
            rowKey={(l) => l.listingId}
            rowHref={(l) => here.app(`/admin/marketplace/listings/${l.listingId}`)}
            rowMorph={(l) => morphName("listing", l.listingId)}
            rowLabel={(l) => l.title}
            sort={{ key: sort, dir: dir === 1 ? "asc" : "desc" }}
            defaultSort={{ key: "net", dir: "desc" }}
            empty={<p className="py-6 text-center text-body text-muted">No listing sold or was started in this period.</p>}
          />
        </Section>

        <div className="grid gap-6 lg:grid-cols-3">
          <Section title="By kind">
            <Card>
              <ul className="divide-y divide-line">
                {a.byKind.map((k) => (
                  <li key={k.kind} className="flex items-baseline justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <span className="min-w-0 truncate text-body text-ink">{SELL_LABEL[k.kind]}</span>
                    <span className="shrink-0 text-right tabular-nums">
                      <span className="block text-body text-ink">{formatMoney(k.netPaise)}</span>
                      <span className="block text-meta text-muted">
                        {k.orders} {k.orders === 1 ? "order" : "orders"}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </Section>
          <Section title="Codes" description={`${METRICS.discount.label}: ${formatMoney(a.discountPaise)}`}>
            <Card>
              {a.codes.length ? (
                <ul className="divide-y divide-line">
                  {a.codes.map((c) => (
                    <li key={c.codeId} className="flex items-baseline justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                      <span className="min-w-0 truncate font-mono text-body text-ink">{c.code}</span>
                      <span className="shrink-0 text-right tabular-nums">
                        <span className="block text-body text-ink">{formatMoney(c.discountPaise)} off</span>
                        <span className="block text-meta text-muted">
                          {c.orders} {c.orders === 1 ? "order" : "orders"}, {formatMoney(c.salesPaise)} sales
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-body text-muted">No code was used on a paid order in this period.</p>
              )}
            </Card>
          </Section>
          <Section title="Buyers">
            <Card>
              <ul className="divide-y divide-line">
                {[
                  { label: "New", hint: "Their first paid marketplace order here", value: a.buyers.new },
                  { label: "Returning", hint: "Bought from you before this period", value: a.buyers.returning },
                  { label: METRICS.newToYou.label, hint: METRICS.newToYou.definition, value: a.newToYou },
                ].map((b) => (
                  <li key={b.label} className="flex items-baseline justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <span className="min-w-0">
                      <span className="block text-body text-ink">{b.label}</span>
                      <span className="block text-meta text-muted">{b.hint}</span>
                    </span>
                    <span className="shrink-0 text-body text-ink tabular-nums">{b.value}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </Section>
        </div>

        <Section title="Live seats" description="For each listed live batch: seats sold through the marketplace, taken by your own students, and free.">
          <DataTable
            label="Live seats"
            columns={[
              { key: "title", header: "Listing", priority: 1, width: "minmax(180px, 2fr)", render: (s) => <RowTitle title={s.title} meta={s.batchName} /> },
              { key: "sold", header: "Sold here", align: "right", priority: 1, width: 96, render: (s) => s.sold },
              { key: "own", header: "Your students", align: "right", priority: 2, width: 120, render: (s) => s.ownStudents },
              { key: "free", header: "Free", align: "right", priority: 1, width: 80, render: (s) => `${s.free} of ${s.seatLimit}` },
            ]}
            rows={a.liveSeats}
            rowKey={(s) => s.listingId}
            rowHref={(s) => here.app(`/admin/marketplace/listings/${s.listingId}`)}
            rowLabel={(s) => s.title}
            empty={<p className="py-6 text-center text-body text-muted">No live batch is listed. Seats you sell in your batches show here.</p>}
          />
        </Section>
      </div>
    </>
  );
}
