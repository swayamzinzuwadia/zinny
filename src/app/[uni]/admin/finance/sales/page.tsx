import { redirect } from "next/navigation";
import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar, type FilterDef } from "@/components/filter-bar";
import { formatDate, formatMoney } from "@/components/format";
import { Pagination } from "@/components/pagination";
import { Sheet, SheetBody, SheetLink } from "@/components/sheet";
import { StatStrip } from "@/components/stat-strip";
import { ActionAnchor, ActionLink, Empty, Notice, PageHeader } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { can } from "@/server/core";
import { NotFoundError } from "@/server/errors";
import { batchLabel } from "@/server/lib/recorded-batch";
import { hrefs } from "@/server/site/context";
import { OrderPanel } from "@/modules/payments/components/order-panel";
import { SalesStatusBadge } from "@/modules/payments/components/status-badge";
import { CHANNEL_LABEL, PAGE_SIZE, SALES_CHANNELS, SALES_STATUSES, STATUS_LABEL, orderDetail, parseFilters, salesOverview, type SalesFilters, type SalesRow } from "@/modules/payments/sales";

export const metadata = { title: "Orders" };
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

/** The address for these filters, with extra parameters (a page, an open order). */
function query(f: SalesFilters, extra: Record<string, string | number | undefined> = {}) {
  const q = new URLSearchParams();
  if (f.from) q.set("from", f.from);
  if (f.to) q.set("to", f.to);
  if (f.status) q.set("status", f.status);
  if (f.channel) q.set("channel", f.channel);
  if (f.courseId) q.set("course", f.courseId);
  if (f.batchId) q.set("batch", f.batchId);
  if (f.q) q.set("q", f.q);
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

/**
 * Finance › Orders (was Sales; admin redesign 4.7, part 12b): every order with its payment,
 * invoice and refunds. Filters apply as they are chosen (status, channel, course, batch, dates,
 * a student search); an order opens in a side sheet with its payment ids, invoice, refund history
 * and the refund form, which behaves exactly as before (finance.refund). Export CSV downloads what
 * the filters match. Needs `finance.view` across the institute.
 */
export default async function OrdersPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const admin = (await hrefs(uni)).app("/admin");
  const base = `${admin}/finance/sales`;

  if (!can(actor, "finance.view", { universityId: university.id })) {
    return (
      <>
        <PageHeader title="Orders" />
        <Empty title="You don't have access to orders">Only people who look after the institute&apos;s money see orders. Ask your Institute Admin if you need them.</Empty>
      </>
    );
  }

  const f = parseFilters(sp);
  // An order opens in the sheet (?sheet=order&order=…); an older link with only ?order=… gets the sheet too.
  const selected = typeof sp.order === "string" ? sp.order : "";
  if (selected && sp.sheet !== "order") redirect(`${base}${query(f, { page: f.page, sheet: "order", order: selected })}`);
  const data = await salesOverview(actor, f);
  const detail = selected ? await orderDetail(actor, selected).catch((e) => (e instanceof NotFoundError ? null : Promise.reject(e))) : null;
  const filtered = Boolean(f.from || f.to || f.status || f.channel || f.courseId || f.batchId || f.q);
  const t = data.totals;
  // With GST off, the GST figure only shows while earlier orders in view still carry some.
  const showGst = university.gstEnabled || t.gstPaise > 0;
  const tz = university.timezone;

  const filters: FilterDef[] = [
    { key: "status", label: "Status", anyLabel: "Any status", options: SALES_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] })) },
    { key: "channel", label: "Channel", anyLabel: "Every channel", options: SALES_CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABEL[c] })) },
    ...(data.courses.length > 0 ? [{ key: "course", label: "Course", anyLabel: "Every course", options: data.courses.map((c) => ({ value: c.id, label: c.title })) }] : []),
    { kind: "dates", label: "Date", fromKey: "from", toKey: "to" },
    ...(data.batches.length > 0
      ? [{ key: "batch", label: "Batch", anyLabel: "Every batch", more: true, options: data.batches.map((b) => ({ value: b.id, label: `${data.courses.find((c) => c.id === b.courseId)?.title ?? "Course"} · ${batchLabel(b)}` })) }]
      : []),
  ];

  const columns: Column<SalesRow>[] = [
    {
      key: "student",
      header: "Student",
      priority: 1,
      width: "minmax(150px, 1.3fr)",
      // The order opens in the sheet over the list, which keeps its place (scroll={false}).
      render: (r) => (
        <SheetLink sheet="order" params={{ order: r.id }} aria-label={`${r.studentName}, ${r.course}`} className="dt-link flex min-w-0 flex-1 items-center">
          <RowTitle title={r.studentName} meta={r.studentEmail} />
        </SheetLink>
      ),
    },
    {
      key: "course",
      header: "Course",
      priority: 2,
      width: "minmax(140px, 1.3fr)",
      render: (r) => (
        <span className="min-w-0">
          <span className="block truncate">{r.course}</span>
          <span className="block truncate text-meta text-muted">{r.batch ? batchLabel({ name: r.batch, recorded: r.batchRecorded }) : "No batch yet"}</span>
        </span>
      ),
    },
    { key: "channel", header: "Channel", priority: 3, width: 120, render: (r) => CHANNEL_LABEL[r.channel as keyof typeof CHANNEL_LABEL] ?? r.channel },
    { key: "date", header: "Date", priority: 3, width: 112, render: (r) => <span className="text-muted">{formatDate(r.day, { year: "auto", timeZone: tz })}</span> },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      priority: 1,
      width: 120,
      render: (r) => (
        <span className="text-right">
          <span className="block tabular-nums">{formatMoney(r.totalPaise)}</span>
          {r.refundedPaise > 0 && <span className="block text-meta text-muted tabular-nums">−{formatMoney(r.refundedPaise)} refunded</span>}
        </span>
      ),
    },
    { key: "status", header: "Status", priority: 1, width: 136, stack: "status", render: (r) => <SalesStatusBadge status={r.display} /> },
  ];

  return (
    <>
      <PageHeader
        title="Orders"
        facts={[
          `${t.matched} ${t.matched === 1 ? "order" : "orders"}${filtered ? " match" : ""}`,
          // The channel line follows the filter.
          f.channel ? `Channel: ${CHANNEL_LABEL[f.channel]}` : "Every channel: student app, desk, marketplace and your website",
        ]}
        actions={
          <>
            <ActionLink href={`${admin}/finance/invoices`} icon="forward">
              Open invoices
            </ActionLink>
            {/* Plain link: it downloads a file. */}
            <ActionAnchor href={`${base}/export${query(f)}`} icon="download">
              Export CSV
            </ActionAnchor>
          </>
        }
      />
      <div className="space-y-6">
        <StatStrip
          label="Orders matching the filters"
          items={[
            { label: "Gross collected", value: formatMoney(t.grossPaise), definition: `${showGst ? "Including GST, " : ""}${t.paidOrders} paid ${t.paidOrders === 1 ? "order" : "orders"}` },
            showGst
              ? { label: "GST", value: formatMoney(t.gstPaise), definition: university.gstEnabled ? "Part of gross collected" : "From orders placed while GST was on" }
              : { label: "Paid orders", value: String(t.paidOrders), definition: "GST is off: fees carry no tax" },
            { label: "Refunds", value: formatMoney(t.refundsPaise), definition: "Sent back to students" },
            { label: "After refunds", value: formatMoney(t.netPaise), definition: showGst ? "Gross minus refunds, including GST" : "Gross minus refunds" },
          ]}
        />
        {t.refundDue > 0 && f.status !== "refund_due" && (
          <Notice tone="warn">
            {t.refundDue === 1 ? "One order needs" : `${t.refundDue} orders need`} a full refund: the student paid for a seat they can&apos;t use.{" "}
            <ActionLink href={`${admin}/finance/refunds`}>Open refunds</ActionLink>
          </Notice>
        )}
        {selected && !detail && <Notice tone="warn">That order wasn&apos;t found. It may belong to another institute, or the link is wrong.</Notice>}
        <div>
          <FilterBar search={{ label: "Search orders", placeholder: "Student, email or invoice" }} filters={filters} count={t.matched} noun={["order", "orders"]} />
          <DataTable
            label="Orders"
            columns={columns}
            rows={data.rows}
            rowKey={(r) => r.id}
            rowLabel={(r) => `${r.studentName}, ${r.course}`}
            empty={
              filtered ? (
                <Empty title="No orders match these filters">Change or clear the filters to see more.</Empty>
              ) : (
                <Empty title="No orders yet">Orders appear here when students pay for a course, on any channel.</Empty>
              )
            }
          />
          <Pagination page={data.page} pageSize={PAGE_SIZE} total={t.matched} defaultSize={PAGE_SIZE} sizes={[PAGE_SIZE]} noun={["order", "orders"]} />
        </div>
      </div>
      {detail && (
        <Sheet id="order" params={["order"]} title={detail.order.studentName} size="wide">
          <SheetBody>
            <OrderPanel uni={uni} d={detail} base={admin} />
            <p className="mt-4 text-meta text-muted">Times are in {tz}.</p>
          </SheetBody>
        </Sheet>
      )}
    </>
  );
}
