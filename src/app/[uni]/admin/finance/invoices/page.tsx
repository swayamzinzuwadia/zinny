import Link from "next/link";
import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { formatDate, formatMoney } from "@/components/format";
import { Pagination } from "@/components/pagination";
import { StatStrip } from "@/components/stat-strip";
import { ActionAnchor, Badge, ButtonLink, Card, CardTitle, Empty, PageHeader } from "@/components/ui";
import { InvoiceTabs } from "@/modules/payments/components/invoice-tabs";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { can } from "@/server/core";
import { InvoiceStatusBadge } from "@/modules/payments/components/status-badge";
import { REGISTER_PAGE_SIZE, REGISTER_STATUSES, REGISTER_STATUS_LABEL, invoiceRegister, parseRegisterFilters, type RegisterFilters, type RegisterRow } from "@/modules/payments/invoice-register";

export const metadata = { title: "Invoices" };
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

function query(f: RegisterFilters, extra: Record<string, string | number | undefined> = {}) {
  const q = new URLSearchParams();
  if (f.category) q.set("category", f.category);
  if (f.status) q.set("status", f.status);
  if (f.from) q.set("from", f.from);
  if (f.to) q.set("to", f.to);
  if (f.q) q.set("q", f.q);
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

/**
 * Finance › Invoices (admin redesign 4.7): every invoice, filtered in the address, in the one
 * table with its pages, and the figures for the filters on top. Money in whole rupees here; the
 * invoice itself (its page and PDF) keeps the paise.
 */
export default async function InvoicesPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const admin = (await hrefs(uni)).app("/admin");
  const base = `${admin}/finance/invoices`;

  if (!can(actor, "finance.view", { universityId: university.id })) {
    return (
      <>
        <PageHeader title="Invoices" />
        <Empty title="You don't have access to Invoices">Your role doesn&apos;t include Finance. Ask an Institute Admin if you need it.</Empty>
      </>
    );
  }

  const f = parseRegisterFilters(sp);
  const data = await invoiceRegister(actor, f);
  const t = data.totals;
  const filtered = Boolean(f.category || f.status || f.from || f.to || f.q);
  const live = data.categories.filter((c) => !c.archived);
  const archived = data.categories.filter((c) => c.archived);
  const tz = university.timezone;
  const day = (d: string) => formatDate(d, { year: "auto", timeZone: tz });

  const columns: Column<RegisterRow>[] = [
    {
      key: "invoice",
      header: "Invoice",
      priority: 1,
      width: "minmax(180px, 1.4fr)",
      render: (r) => <RowTitle title={<span className="font-mono text-meta">{r.number}</span>} meta={r.description} />,
    },
    { key: "buyer", header: "Billed to", priority: 1, width: "minmax(140px, 1.1fr)", stack: "value", render: (r) => <RowTitle title={r.buyerName} meta={r.buyerEmail} /> },
    {
      key: "category",
      header: "Category",
      priority: 3,
      width: "minmax(110px, 1fr)",
      stack: false,
      render: (r) => (
        <span className="min-w-0">
          <span className="block truncate">{r.category}</span>
          <span className="block text-meta text-muted">{r.source === "order" ? "Order" : "Raised here"}</span>
        </span>
      ),
    },
    {
      key: "date",
      header: "Invoiced",
      priority: 2,
      width: 116,
      stack: false,
      render: (r) => (
        <span className="min-w-0">
          <span className="block">{day(r.issueDate)}</span>
          {r.dueDate && r.status === "unpaid" && <span className={r.overdue ? "block text-meta text-ink" : "block text-meta text-muted"}>Due {day(r.dueDate)}</span>}
          {r.status === "paid" && r.paidOn && r.source === "manual" && <span className="block text-meta text-muted">Paid {day(r.paidOn)}</span>}
        </span>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      priority: 1,
      width: 120,
      stack: "value",
      render: (r) => (
        <span className="text-right">
          <span className={r.status === "cancelled" ? "block tabular-nums text-muted line-through" : "block tabular-nums"}>{formatMoney(r.totalPaise)}</span>
          {r.refundedPaise > 0 && <span className="block text-meta text-muted tabular-nums">−{formatMoney(r.refundedPaise)} refunded</span>}
        </span>
      ),
    },
    { key: "status", header: "Status", priority: 1, width: 112, stack: "status", render: (r) => <InvoiceStatusBadge status={r.status} overdue={r.overdue} /> },
    {
      key: "pdf",
      header: "PDF",
      priority: 2,
      width: 92,
      stack: false,
      // Plain link: it opens a file.
      render: (r) => (
        <ActionAnchor href={`${base}/${r.id}/pdf`} target="_blank" rel="noreferrer" icon="download" aria-label={`Download ${r.number} as a PDF`}>
          PDF
        </ActionAnchor>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Invoices"
        facts={[`${t.count} ${t.count === 1 ? "invoice" : "invoices"}${filtered ? " match" : ""}`, "Course and marketplace orders, and the invoices you raise yourself"]}
        actions={
          <>
            {/* Plain link: it downloads a file. */}
            <ActionAnchor href={`${base}/export${query(f)}`} icon="download">
              Export CSV
            </ActionAnchor>
            {data.can.manage && (
              <ButtonLink href={`${base}/new`} icon="add">
                Create invoice
              </ButtonLink>
            )}
          </>
        }
        tabs={<InvoiceTabs base={base} active="invoices" />}
      />

      <div className="space-y-6">
        <StatStrip
          label={filtered ? "Invoices matching the filters" : "Every invoice"}
          items={[
            { label: "Billed", value: formatMoney(t.billedPaise), definition: `${t.count - t.cancelled} ${t.count - t.cancelled === 1 ? "invoice" : "invoices"}, including GST${t.cancelled ? `; ${t.cancelled} cancelled left out` : ""}` },
            { label: "Paid", value: formatMoney(t.collectedPaise), definition: "Invoices marked paid, including GST" },
            { label: "Outstanding", value: formatMoney(t.outstandingPaise), definition: t.unpaid === 0 ? "Nothing waiting" : `${t.unpaid} unpaid ${t.unpaid === 1 ? "invoice" : "invoices"}` },
            {
              label: "Overdue",
              value: formatMoney(t.overduePaise),
              definition: t.overdue === 0 ? "Nothing past its due date" : `${t.overdue} past ${t.overdue === 1 ? "its" : "their"} due date`,
              href: t.overdue > 0 && f.status !== "overdue" ? `${base}${query({ ...f, status: "overdue", page: undefined })}` : undefined,
            },
          ]}
        />

        <Card>
          <CardTitle hint={filtered ? "For these filters" : undefined}>By category</CardTitle>
          {data.byCategory.length === 0 ? (
            <p className="text-body text-muted">Nothing to add up yet.</p>
          ) : (
            <ul className="grid gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
              {data.byCategory.map((c) => {
                const share = t.billedPaise > 0 ? Math.round((c.billedPaise / t.billedPaise) * 100) : 0;
                return (
                  <li key={c.id} className="min-w-0">
                    <div className="flex items-baseline justify-between gap-3">
                      <Link href={`${base}${query({ ...f, category: c.id, page: undefined })}`} className="min-w-0 truncate text-body font-medium hover:text-brand">
                        {c.name}
                      </Link>
                      <span className="tabular shrink-0 text-body font-medium">{formatMoney(c.billedPaise)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-canvas ring-1 ring-line" aria-hidden>
                      <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(share, c.billedPaise > 0 ? 2 : 0)}%` }} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-meta text-muted">
                      <span>
                        {c.count} {c.count === 1 ? "invoice" : "invoices"}
                      </span>
                      <span className="tabular">{formatMoney(c.collectedPaise)} paid</span>
                      {c.outstandingPaise > 0 && <span className="tabular">{formatMoney(c.outstandingPaise)} outstanding</span>}
                      {c.archived && <Badge>Archived</Badge>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {!data.gstEnabled && (
            <p className="mt-4 border-t border-line pt-3 text-meta text-muted">
              GST is turned off, so new invoices carry no tax.{" "}
              <Link href={`${admin}/settings/invoices`} className="font-medium text-brand hover:underline">
                Invoice settings
              </Link>
            </p>
          )}
        </Card>

        <div>
          <FilterBar
            search={{ label: "Search invoices", placeholder: "Number, name or email" }}
            filters={[
              {
                key: "category",
                label: "Category",
                anyLabel: "Every category",
                options: [...live, ...archived].map((c) => ({ value: c.id, label: c.archived ? `${c.name} (archived)` : c.name })),
              },
              { key: "status", label: "Status", anyLabel: "Any status", options: REGISTER_STATUSES.map((s) => ({ value: s, label: REGISTER_STATUS_LABEL[s] })) },
              { kind: "dates", label: "Invoiced", fromKey: "from", toKey: "to" },
            ]}
            count={t.count}
            noun={["invoice", "invoices"]}
          />
          <DataTable
            label="Invoices"
            columns={columns}
            rows={data.rows}
            rowKey={(r) => `${r.source}:${r.id}`}
            rowLabel={(r) => `${r.number}, ${r.buyerName}`}
            // A raised invoice opens its page; an order's invoice opens the order on Orders.
            rowHref={(r) => (r.source === "manual" ? `${base}/${r.id}` : r.orderId ? `${admin}/finance/sales?sheet=order&order=${r.orderId}` : null)}
            empty={
              <Empty title={filtered ? "No invoices match these filters" : "No invoices yet"}>
                {filtered
                  ? "Change or clear the filters to see more."
                  : data.can.manage
                    ? "Invoices for paid orders appear here on their own. Use Create invoice to bill anything else."
                    : "Invoices for paid orders appear here on their own."}
              </Empty>
            }
          />
          <Pagination page={data.page} pageSize={REGISTER_PAGE_SIZE} total={t.count} defaultSize={REGISTER_PAGE_SIZE} sizes={[REGISTER_PAGE_SIZE]} noun={["invoice", "invoices"]} />
        </div>
      </div>
    </>
  );
}
