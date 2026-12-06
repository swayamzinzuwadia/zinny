import Link from "next/link";
import { SubmitButton } from "@/components/forms";
import { ActionAnchor, ButtonLink, Card, DateField, Empty, Field, Input, Notice, PageHeader, Select, Stat, Table, Td, cx } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { can } from "@/server/core";
import { NotFoundError } from "@/server/errors";
import { OrderPanel } from "@/modules/payments/components/order-panel";
import { SalesStatusBadge } from "@/modules/payments/components/status-badge";
import { inr } from "@/modules/payments/money";
import { invoiceDate } from "@/modules/payments/pdf/invoice-pdf";
import { CHANNEL_LABEL, SALES_CHANNELS, SALES_STATUSES, STATUS_LABEL, orderDetail, parseFilters, salesOverview, type SalesFilters } from "@/modules/payments/sales";
import { batchLabel } from "@/server/lib/recorded-batch";
import { OrderPanelFrame, OrderRow } from "./order-row";

export const metadata = { title: "Sales" };
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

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

export default async function SalesPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const base = `/${uni}/admin/finance/sales`;

  if (!can(actor, "finance.view", { universityId: university.id })) {
    return (
      <>
        <PageHeader title="Sales" />
        <Empty title="You don't have access to Sales">Your role doesn&apos;t include Sales. Ask an Institute Admin if you need it.</Empty>
      </>
    );
  }

  const f = parseFilters(sp);
  const data = await salesOverview(actor, f);
  const selected = typeof sp.order === "string" ? sp.order : "";
  const detail = selected ? await orderDetail(actor, selected).catch((e) => (e instanceof NotFoundError ? null : Promise.reject(e))) : null;
  const pageQ = data.page > 1 ? data.page : undefined;
  const filtered = Boolean(f.from || f.to || f.status || f.channel || f.courseId || f.batchId || f.q);
  const t = data.totals;
  // With GST off, the GST figure only shows while earlier orders in view still carry some.
  const showGst = university.gstEnabled || t.gstPaise > 0;

  return (
    <>
      <PageHeader
        title="Sales"
        subtitle="Every order with its payment, invoice and refunds."
        actions={
          <>
            <ButtonLink href={`/${uni}/admin/finance/invoices`} variant="secondary" size="sm" icon="forward">
              All invoices
            </ButtonLink>
            <ButtonLink href={`${base}/settings`} variant="secondary" size="sm" icon="settings">
              Invoice settings
            </ButtonLink>
            {/* Plain link: it downloads a file. */}
            <ActionAnchor href={`${base}/export${query(f)}`} icon="download">
              Export CSV
            </ActionAnchor>
          </>
        }
      />

      <form method="get" className="mb-6 grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="From">
          <DateField name="from" defaultValue={f.from ?? ""} />
        </Field>
        <Field label="To">
          <DateField name="to" defaultValue={f.to ?? ""} />
        </Field>
        <Field label="Status">
          <Select name="status" defaultValue={f.status ?? ""}>
            <option value="">All statuses</option>
            {SALES_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Channel" hint="Where the order was placed.">
          <Select name="channel" defaultValue={f.channel ?? ""}>
            <option value="">Every channel</option>
            {SALES_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {CHANNEL_LABEL[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Course">
          <Select name="course" defaultValue={f.courseId ?? ""}>
            <option value="">All courses</option>
            {data.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Batch">
          <Select name="batch" defaultValue={f.batchId ?? ""}>
            <option value="">All batches</option>
            {data.courses.map((c) => {
              const bs = data.batches.filter((b) => b.courseId === c.id);
              return bs.length ? (
                <optgroup key={c.id} label={c.title}>
                  {bs.map((b) => (
                    <option key={b.id} value={b.id}>
                      {c.title} · {batchLabel(b)}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </Select>
        </Field>
        <Field label="Student">
          <Input type="search" name="q" defaultValue={f.q ?? ""} placeholder="Name, email or invoice" />
        </Field>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-2">
          <SubmitButton icon="check" pendingText="Showing…">
            Show orders
          </SubmitButton>
          {filtered && (
            <ButtonLink href={base} variant="ghost" icon="close">
              Clear filters
            </ButtonLink>
          )}
        </div>
      </form>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Gross collected" value={inr(t.grossPaise)} hint={`${showGst ? "Including GST, " : ""}${t.paidOrders} paid ${t.paidOrders === 1 ? "order" : "orders"}`} />
        {showGst ? (
          <Stat label="GST" value={inr(t.gstPaise)} hint={university.gstEnabled ? "Part of gross collected" : "From orders placed while GST was on"} />
        ) : (
          <Stat label="Paid orders" value={t.paidOrders} hint="GST is off: fees carry no tax" />
        )}
        <Stat label="Refunds" value={inr(t.refundsPaise)} hint="Sent back to students" />
        <Stat label="After refunds" value={inr(t.netPaise)} hint={showGst ? "Gross minus refunds, including GST" : "Gross minus refunds"} />
      </div>

      {t.refundDue > 0 && f.status !== "refund_due" && (
        <div className="mb-6">
          <Notice tone="warn">
            {t.refundDue === 1 ? "One order needs" : `${t.refundDue} orders need`} a full refund: the student paid for a seat they can&apos;t use.{" "}
            <Link href={`${base}${query({ ...f, status: "refund_due" })}`} className="font-medium underline underline-offset-2">
              Show them
            </Link>
          </Notice>
        </div>
      )}

      <div className={cx("grid gap-6", detail && "xl:grid-cols-[minmax(0,1fr)_400px]")}>
        {detail && (
          <div className="xl:order-2">
            <OrderPanelFrame orderId={detail.order.id}>
              <OrderPanel uni={uni} d={detail} closeHref={`${base}${query(f, { page: pageQ })}`} />
            </OrderPanelFrame>
          </div>
        )}
        <div className="min-w-0 xl:order-1">
          {selected && !detail && (
            <div className="mb-4">
              <Notice tone="warn">That order wasn&apos;t found.</Notice>
            </div>
          )}
          {data.rows.length === 0 ? (
            <Empty title={filtered ? "No orders match these filters" : "No orders yet"}>{filtered ? "Change or clear the filters to see more." : "Orders appear here when students pick a paid batch."}</Empty>
          ) : (
            <>
              <Table head={["Student", "Course", "Date", { label: "Amount", align: "right" }, "Status"]}>
                {data.rows.map((r) => {
                  const href = `${base}${query(f, { page: pageQ, order: r.id })}`;
                  return (
                    <OrderRow key={r.id} selected={r.id === selected}>
                      <Td>
                        <Link href={href} scroll={false} className="font-medium hover:text-brand">
                          {r.studentName}
                        </Link>
                        <div className="text-meta text-muted">{r.studentEmail}</div>
                      </Td>
                      <Td>
                        <div>{r.course}</div>
                        <div className="text-meta text-muted">{r.batch ? batchLabel({ name: r.batch, recorded: r.batchRecorded }) : "No batch yet"}</div>
                      </Td>
                      <Td className="whitespace-nowrap text-muted">{invoiceDate(r.day)}</Td>
                      <Td align="right" className="whitespace-nowrap">
                        <span className="tabular">{inr(r.totalPaise)}</span>
                        {r.refundedPaise > 0 && <div className="tabular text-meta text-muted">−{inr(r.refundedPaise)} refunded</div>}
                      </Td>
                      <Td className="whitespace-nowrap">
                        <SalesStatusBadge status={r.display} />
                        {r.invoiceNumber && <div className="mt-1 font-mono text-caption text-muted">{r.invoiceNumber}</div>}
                      </Td>
                    </OrderRow>
                  );
                })}
              </Table>
              <div className="mt-4 flex items-center justify-between text-body text-muted">
                <span>
                  {t.matched} {t.matched === 1 ? "order" : "orders"}
                  {data.pages > 1 && ` · page ${data.page} of ${data.pages}`}
                </span>
                {data.pages > 1 && (
                  <span className="flex gap-2">
                    {data.page > 1 && (
                      <ButtonLink href={`${base}${query(f, { page: data.page - 1 > 1 ? data.page - 1 : undefined })}`} variant="secondary" size="sm" icon="back">
                        Previous page
                      </ButtonLink>
                    )}
                    {data.page < data.pages && (
                      <ButtonLink href={`${base}${query(f, { page: data.page + 1 })}`} variant="secondary" size="sm" icon="forward">
                        Next page
                      </ButtonLink>
                    )}
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {!detail && data.rows.length > 0 && (
        <Card className="mt-6 p-4 text-meta text-muted">Select an order to see the payment ids, the invoice and refunds{data.can.refund ? ", and to send a refund" : ""}.</Card>
      )}
    </>
  );
}
