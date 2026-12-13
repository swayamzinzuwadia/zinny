import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { formatDate, formatMoney, formatRelative } from "@/components/format";
import { Section } from "@/components/section";
import { Sheet, SheetBody, SheetLink } from "@/components/sheet";
import { Empty, PageHeader } from "@/components/ui";
import { can } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { NotFoundError } from "@/server/errors";
import { hrefs } from "@/server/site/context";
import { OrderPanel } from "@/modules/payments/components/order-panel";
import { RefundStatusBadge } from "@/modules/payments/components/status-badge";
import { refundQueue, type RefundQueueOrder, type RefundQueueRow } from "@/modules/payments/refunds";
import { CHANNEL_LABEL, orderDetail } from "@/modules/payments/sales";

export const metadata = { title: "Refunds" };
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

/**
 * Finance › Refunds (admin redesign 4.7, part 12b): a queue of refunds due (orders paid for a seat
 * the student can't use), refunds that failed, those still with Razorpay, and the latest sent.
 * Retry and Open the order open the order sheet, whose refund form is the one Orders has: the same
 * `refundOrder`, the same `finance.refund` check. Needs `finance.view` across the institute.
 */
export default async function RefundsPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const admin = (await hrefs(uni)).app("/admin");
  if (!can(actor, "finance.view", { universityId: university.id })) {
    return (
      <>
        <PageHeader title="Refunds" />
        <Empty title="You don't have access to refunds">Only people who look after the institute&apos;s money see refunds. Ask your Institute Admin if you need them.</Empty>
      </>
    );
  }
  const selected = typeof sp.order === "string" ? sp.order : "";
  const [queue, detail] = await Promise.all([refundQueue(actor), selected ? orderDetail(actor, selected).catch((e) => (e instanceof NotFoundError ? null : Promise.reject(e))) : null]);
  const tz = university.timezone;
  const now = new Date();
  // An order opens in the sheet over the list, which keeps its place (SheetLink, scroll={false}).
  const sheet = (orderId: string) => ({ sheet: "order", params: { order: orderId } });
  const opens = (orderId: string, title: string, meta: string | null) => (
    <SheetLink {...sheet(orderId)} aria-label={`Open the order: ${title}`} className="dt-link flex min-w-0 flex-1 items-center">
      <RowTitle title={title} meta={meta} />
    </SheetLink>
  );

  const dueColumns: Column<RefundQueueOrder>[] = [
    { key: "student", header: "Student", priority: 1, width: "minmax(150px, 1.3fr)", render: (o) => opens(o.orderId, o.student, o.email) },
    { key: "course", header: "Course", priority: 2, width: "minmax(120px, 1.2fr)", render: (o) => o.course },
    { key: "channel", header: "Channel", priority: 3, width: 120, render: (o) => CHANNEL_LABEL[o.channel as keyof typeof CHANNEL_LABEL] ?? o.channel },
    { key: "paid", header: "Paid", priority: 3, width: 112, render: (o) => <span className="text-muted">{o.paidAt ? formatDate(o.paidAt, { timeZone: tz, year: "auto" }) : "Not yet"}</span> },
    { key: "left", header: "To refund", align: "right", priority: 1, width: 120, render: (o) => <span className="tabular-nums">{formatMoney(o.leftPaise)}</span> },
  ];
  const refundColumns = (withReason: boolean): Column<RefundQueueRow>[] => [
    { key: "student", header: "Student", priority: 1, width: "minmax(150px, 1.3fr)", render: (r) => opens(r.orderId, r.student, r.course) },
    {
      key: "why",
      header: withReason ? "What went wrong" : "Reason",
      priority: 2,
      width: "minmax(140px, 1.6fr)",
      render: (r) => {
        const text = withReason ? (r.failureReason ?? "The gateway refused it.") : r.reason;
        return (
          <span className="truncate" title={text}>
            {text}
          </span>
        );
      },
    },
    {
      key: "when",
      header: "When",
      priority: 3,
      width: 120,
      render: (r) => (
        <span className="text-muted" title={formatDate(r.at, { timeZone: tz })}>
          {formatRelative(r.at, { timeZone: tz, now })}
        </span>
      ),
    },
    { key: "amount", header: "Amount", align: "right", priority: 1, width: 112, render: (r) => <span className="tabular-nums">{formatMoney(r.amountPaise)}</span> },
    { key: "status", header: "Status", priority: 1, width: 168, stack: "status", render: (r) => <RefundStatusBadge status={r.status} /> },
  ];

  return (
    <>
      <PageHeader
        title="Refunds"
        facts={[
          queue.due.length === 0 ? "No refunds due" : `${queue.due.length} due, ${formatMoney(queue.due.reduce((n, o) => n + o.leftPaise, 0))} to send back`,
          queue.failed.length ? `${queue.failed.length} failed` : "None failed",
          queue.canRefund ? "You can send refunds" : "View only: Accounts and fees and Institute Admins send refunds",
        ]}
      />
      <div className="space-y-8">
        <Section title="Refunds due" description="These students paid for a seat they can't use: the batch filled first, or they paid twice. Each is owed the full amount.">
          <DataTable
            label="Refunds due"
            columns={dueColumns}
            rows={queue.due}
            rowKey={(o) => o.orderId}
            rowLabel={(o) => o.student}
            actions={queue.canRefund ? (o) => ({ primary: { label: "Send refund", sheet: sheet(o.orderId), icon: "money" } }) : (o) => ({ primary: { label: "Open the order", sheet: sheet(o.orderId) } })}
            empty={<p className="text-body text-muted">Nothing to refund right now.</p>}
          />
        </Section>
        <Section title="Failed" description="The last 30 days. A failed refund sent nothing back, so the amount can be sent again from the order.">
          <DataTable
            label="Failed refunds"
            columns={refundColumns(true)}
            rows={queue.failed}
            rowKey={(r) => r.refundId}
            rowLabel={(r) => r.student}
            actions={(r) => ({ primary: queue.canRefund && r.retryable ? { label: "Retry", sheet: sheet(r.orderId), icon: "resend" } : { label: "Open the order", sheet: sheet(r.orderId) } })}
            empty={<p className="text-body text-muted">No refund has failed in the last 30 days.</p>}
          />
        </Section>
        {queue.waiting.length > 0 && (
          <Section title="With Razorpay" description="Sent and not confirmed yet. Zinny checks with Razorpay every hour and tells the student when each one goes through.">
            <DataTable label="Refunds with Razorpay" columns={refundColumns(false)} rows={queue.waiting} rowKey={(r) => r.refundId} rowLabel={(r) => r.student} />
          </Section>
        )}
        <Section title="Recent" description="The latest refunds sent, whatever happened to them.">
          <DataTable
            label="Recent refunds"
            columns={refundColumns(false)}
            rows={queue.recent}
            rowKey={(r) => r.refundId}
            rowLabel={(r) => r.student}
            empty={<p className="text-body text-muted">No refunds in the last 90 days.</p>}
          />
        </Section>
      </div>
      {detail && (
        <Sheet id="order" params={["order"]} title={detail.order.studentName} size="wide">
          <SheetBody>
            <OrderPanel uni={uni} d={detail} base={admin} />
          </SheetBody>
        </Sheet>
      )}
    </>
  );
}
