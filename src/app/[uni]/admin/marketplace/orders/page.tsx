import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { formatDate, formatMoney } from "@/components/format";
import { Pagination, pageSizeFrom } from "@/components/pagination";
import { statusTone } from "@/components/status";
import { PageHeader } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { NotFoundError } from "@/server/errors";
import { hrefs } from "@/server/site/context";
import { ORDER_STATES, marketplaceOrder, marketplaceOrders, type MarketOrderRow } from "@/modules/marketplace/area";
import { LockedAreaPage, MarketplaceAreaNav, OrderStatusBadge } from "@/modules/marketplace/components/area";
import { OrderSheet, SELL_LABEL } from "@/modules/marketplace/components/listing-sheets";
import { MarketplaceNoAccess } from "@/modules/marketplace/components/no-access";
import { nullIfForbidden, sellerGate } from "@/modules/marketplace/gate";

export const metadata = { title: "Marketplace orders" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const SUBTITLE = "Orders placed on the marketplace, by the day they were paid, or started if never paid.";

/**
 * Marketplace › Orders (admin redesign 4.8): marketplace orders only, with the date, buyer,
 * listing, amount, GST and status. An order opens in a sheet; sending a refund needs
 * finance.refund and happens in Finance › Orders, which holds the refund form.
 */
export default async function MarketplaceOrders({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams?: Promise<Search> }) {
  const { uni } = await params;
  const sp: Search = (await searchParams) ?? {};
  const { actor } = await spaceContext(uni);
  const gate = await sellerGate(actor).catch(nullIfForbidden);
  if (!gate) return <MarketplaceNoAccess title="Orders" />;
  if (gate.locked) return <LockedAreaPage uni={uni} active="orders" title="Orders" subtitle={SUBTITLE} gate={gate} />;
  const here = await hrefs(uni);
  const size = pageSizeFrom(one(sp.size), 50);
  const data = await marketplaceOrders(actor, { q: one(sp.q), state: one(sp.state), from: one(sp.from), to: one(sp.to), listing: one(sp.listing), page: Number(one(sp.page)) || 1, size });
  const ordersHref = here.app("/admin/marketplace/orders");
  const withSheet = (orderId: string) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "sheet" && k !== "order") p.set(k, v);
    p.set("sheet", "order");
    p.set("order", orderId);
    return `${ordersHref}?${p.toString()}`;
  };
  const selected = one(sp.sheet) === "order" ? one(sp.order) : "";
  const detail = selected ? await marketplaceOrder(actor, selected).catch((e) => (e instanceof NotFoundError ? null : Promise.reject(e))) : undefined;
  const filtered = !!(one(sp.q) || one(sp.state) || one(sp.from) || one(sp.to) || one(sp.listing));
  const tz = data.timezone;

  const columns: Column<MarketOrderRow>[] = [
    { key: "buyer", header: "Buyer", priority: 1, width: "minmax(180px, 1.6fr)", render: (o) => <RowTitle title={o.buyerName} meta={o.buyerEmail} /> },
    {
      key: "listing",
      header: "Listing",
      priority: 2,
      width: "minmax(160px, 1.6fr)",
      render: (o) => (
        <span className="min-w-0">
          <span className="block truncate" title={o.listingTitle ?? undefined}>
            {o.listingTitle ?? "A listing no longer on record"}
          </span>
          {o.kind && <span className="block truncate text-meta text-muted">{SELL_LABEL[o.kind]}</span>}
        </span>
      ),
    },
    { key: "date", header: "Date", priority: 1, width: 104, render: (o) => <span className="tabular-nums">{formatDate(o.day, { year: "auto", timeZone: tz })}</span> },
    { key: "amount", header: "Amount", align: "right", priority: 1, width: 104, render: (o) => formatMoney(o.totalPaise) },
    { key: "gst", header: "GST", align: "right", priority: 3, width: 88, render: (o) => formatMoney(o.gstPaise) },
    { key: "status", header: "Status", priority: 1, width: 172, stack: "status", render: (o) => <OrderStatusBadge state={o.state} /> },
  ];

  return (
    <>
      <MarketplaceAreaNav uni={uni} active="orders" />
      <PageHeader
        title="Orders"
        subtitle={SUBTITLE}
        about={{ label: "About these orders", content: "Amounts include GST. A checkout still waiting for payment after an hour shows as Abandoned; with expired and failed ones, these make up Abandoned in Analytics. Every marketplace order is also in Finance, Orders, filtered to the Marketplace channel." }}
      />
      <FilterBar
        search={{ label: "Search orders", placeholder: "Buyer's name or email, or a listing" }}
        filters={[
          { key: "state", label: "Status", anyLabel: "Any status", options: ORDER_STATES.map((s) => ({ value: s, label: statusTone("order", s).word })) },
          { kind: "dates", label: "Date", fromKey: "from", toKey: "to" },
        ]}
        count={data.total}
        noun={["order", "orders"]}
      />
      <DataTable
        label="Marketplace orders"
        columns={columns}
        rows={data.rows}
        rowKey={(o) => o.id}
        rowHref={(o) => withSheet(o.id)}
        rowLabel={(o) => `${o.buyerName}, ${o.listingTitle ?? "order"}`}
        empty={
          <div className="py-6 text-center">
            <p className="text-lead font-medium text-ink">{filtered ? "No orders match" : "No marketplace orders yet"}</p>
            <p className="mt-1 text-body text-muted">{filtered ? "Change or clear the filters to see more." : "Orders show here once buyers start checking out your listings."}</p>
          </div>
        }
      />
      {data.total > 0 && (
        <div className="mt-4">
          <Pagination page={data.page} pageSize={data.size} total={data.total} noun={["order", "orders"]} />
        </div>
      )}
      {detail !== undefined && (
        <OrderSheet
          order={detail}
          financeHref={here.app(`/admin/finance/sales?channel=marketplace&order=${selected}`)}
          listingHref={detail?.listingId ? here.app(`/admin/marketplace/listings/${detail.listingId}`) : null}
        />
      )}
    </>
  );
}
