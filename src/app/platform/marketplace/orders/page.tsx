import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { formatDate, formatDateTime, formatMoney } from "@/components/format";
import { KeyValue } from "@/components/key-value";
import { Pagination, pageSizeFrom } from "@/components/pagination";
import { Sheet, SheetBody, SheetClose, SheetFooter } from "@/components/sheet";
import { statusTone } from "@/components/status";
import { ActionLink, Notice, PageHeader } from "@/components/ui";
import { canPlatform } from "@/server/core";
import { platformContext } from "@/server/context";
import { NotFoundError } from "@/server/errors";
import { ZINNY_TZ } from "@/modules/marketplace/analytics";
import { ORDER_STATES } from "@/modules/marketplace/area";
import { OrderStatusBadge } from "@/modules/marketplace/components/area";
import { SELL_LABEL } from "@/modules/marketplace/components/listing-sheets";
import { ZinnyMarketplaceNav, ZinnyNoAccess } from "@/modules/marketplace/components/zinny-nav";
import { ordersAction, zinnyMarketplaceOrder, zinnyMarketplaceOrders, type ZinnyOrderRow } from "@/modules/marketplace/zinny";

export const metadata = { title: "Marketplace orders" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * Zinny's Marketplace › Orders (admin redesign 3.2): marketplace orders across institutes, with
 * the buyer, institute, listing, amount, GST, status and refund. An order opens read only;
 * "Open in institute" goes to the institute's page. For platform.marketplace or platform.finance.
 */
export default async function ZinnyMarketplaceOrders({ searchParams }: { searchParams?: Promise<Search> }) {
  const actor = await platformContext();
  if (!ordersAction(actor)) return <ZinnyNoAccess title="Marketplace orders" who="people who decide on sellers or look after Zinny's money" />;
  const sp: Search = (await searchParams) ?? {};
  const data = await zinnyMarketplaceOrders(actor, {
    q: one(sp.q),
    state: one(sp.state),
    institute: one(sp.institute),
    from: one(sp.from),
    to: one(sp.to),
    page: Number(one(sp.page)) || 1,
    size: pageSizeFrom(one(sp.size), 50),
  });
  const withSheet = (id: string) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "sheet" && k !== "order") p.set(k, v);
    p.set("sheet", "order");
    p.set("order", id);
    return `/platform/marketplace/orders?${p.toString()}`;
  };
  const selected = one(sp.sheet) === "order" ? one(sp.order) : "";
  const detail = selected ? await zinnyMarketplaceOrder(actor, selected).catch((e) => (e instanceof NotFoundError ? null : Promise.reject(e))) : undefined;
  const opensInstitutes = canPlatform(actor, "platform.manage_universities");
  const filtered = !!(one(sp.q) || one(sp.state) || one(sp.institute) || one(sp.from) || one(sp.to));

  const columns: Column<ZinnyOrderRow>[] = [
    { key: "buyer", header: "Buyer", priority: 1, width: "minmax(170px, 1.4fr)", render: (o) => <RowTitle title={o.buyerName} meta={o.buyerEmail} /> },
    { key: "institute", header: "Institute", priority: 2, width: "minmax(140px, 1.2fr)", render: (o) => o.institute },
    { key: "listing", header: "Listing", priority: 3, width: "minmax(150px, 1.4fr)", render: (o) => o.listingTitle ?? "A listing no longer on record" },
    { key: "date", header: "Date", priority: 1, width: 96, render: (o) => <span className="tabular-nums">{formatDate(o.day, { year: "auto", timeZone: ZINNY_TZ })}</span> },
    { key: "amount", header: "Amount", align: "right", priority: 1, width: 104, render: (o) => formatMoney(o.totalPaise) },
    { key: "gst", header: "GST", align: "right", priority: 3, width: 88, render: (o) => formatMoney(o.gstPaise) },
    { key: "refund", header: "Refund", align: "right", priority: 3, width: 96, render: (o) => (o.refundedPaise ? formatMoney(o.refundedPaise) : <span className="text-muted">None</span>) },
    { key: "status", header: "Status", priority: 1, width: 172, stack: "status", render: (o) => <OrderStatusBadge state={o.state} /> },
  ];

  return (
    <>
      <ZinnyMarketplaceNav actor={actor} active="orders" />
      <PageHeader
        title="Orders"
        subtitle="Marketplace orders at every institute, by the day they were paid, or started if never paid, in India time."
        about={{ label: "About these orders", content: "Read only: refunds are sent by the institute, from its own Finance, Orders. Amounts include GST; refunds include GST." }}
      />
      <FilterBar
        search={{ label: "Search orders", placeholder: "Buyer, institute or listing" }}
        filters={[
          { key: "institute", label: "Institute", anyLabel: "Every institute", options: data.institutes.map((u) => ({ value: u.id, label: u.name })) },
          { key: "state", label: "Status", anyLabel: "Any status", options: ORDER_STATES.map((s) => ({ value: s, label: statusTone("order", s).word })) },
          { kind: "dates", label: "Date", fromKey: "from", toKey: "to" },
        ]}
        count={data.total}
        noun={["order", "orders"]}
      />
      <DataTable
        label="Marketplace orders across institutes"
        columns={columns}
        rows={data.rows}
        rowKey={(o) => o.id}
        rowHref={(o) => withSheet(o.id)}
        rowLabel={(o) => `${o.buyerName}, ${o.institute}`}
        empty={
          <div className="py-6 text-center">
            <p className="text-lead font-medium text-ink">{filtered ? "No orders match" : "No marketplace orders yet"}</p>
            <p className="mt-1 text-body text-muted">{filtered ? "Change or clear the filters to see more." : "Orders show here once learners buy from any institute."}</p>
          </div>
        }
      />
      {data.total > 0 && (
        <div className="mt-4">
          <Pagination page={data.page} pageSize={data.size} total={data.total} noun={["order", "orders"]} />
        </div>
      )}
      {detail !== undefined && (
        <Sheet id="order" params={["order"]} title={detail?.listingTitle ?? "Order"} description={detail ? `${detail.buyerName} · ${detail.buyerEmail}` : undefined}>
          <SheetBody>
            {detail ? (
              <>
                <div className="mb-5">
                  <OrderStatusBadge state={detail.state} />
                </div>
                <KeyValue
                  layout="inline"
                  items={[
                    { label: "Institute", value: detail.institute },
                    { label: "Kind", value: detail.kind ? SELL_LABEL[detail.kind] : "Not known" },
                    { label: "Started", value: formatDateTime(detail.createdAt, { timeZone: ZINNY_TZ }) },
                    { label: "Paid", value: detail.paidAt ? formatDateTime(detail.paidAt, { timeZone: ZINNY_TZ }) : detail.abandoned ? "Not paid: abandoned" : "Not paid yet" },
                    { label: "Price before GST", value: <span className="tabular-nums">{formatMoney(detail.basePaise, { paise: true })}</span> },
                    { label: "GST", value: <span className="tabular-nums">{formatMoney(detail.gstPaise, { paise: true })}</span> },
                    { label: "Total", value: <span className="tabular-nums">{formatMoney(detail.totalPaise, { paise: true })}</span> },
                    { label: "Refunded", value: detail.refundedPaise ? <span className="tabular-nums">{formatMoney(detail.refundedPaise, { paise: true })}</span> : "None" },
                    { label: "GST invoice", value: detail.invoiceNumber ?? "" },
                    { label: "Payment id", value: detail.gatewayPaymentId ? <span className="font-mono text-meta">{detail.gatewayPaymentId}</span> : "" },
                  ]}
                />
              </>
            ) : (
              <Notice tone="warn">That order wasn&apos;t found.</Notice>
            )}
          </SheetBody>
          <SheetFooter>
            {detail && opensInstitutes && (
              <ActionLink href={`/platform/institutes/${detail.universityId}`} icon="forward" size="md">
                Open in institute
              </ActionLink>
            )}
            {detail?.listingId && (
              <ActionLink href={`/marketplace/${detail.listingId}`} icon="view" size="md">
                See the listing
              </ActionLink>
            )}
            <SheetClose>Close</SheetClose>
          </SheetFooter>
        </Sheet>
      )}
    </>
  );
}
