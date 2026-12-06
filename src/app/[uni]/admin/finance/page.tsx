import { AreaIcon } from "@/components/app-shell/icons";
import { AttentionList, AttentionRow } from "@/components/attention-row";
import { BarChart } from "@/components/charts";
import { formatMoney, formatPercent } from "@/components/format";
import { Section } from "@/components/section";
import { StatStrip, type StatChange } from "@/components/stat-strip";
import { ActionLink, ButtonLink, Card, CardTitle, Empty, PageHeader } from "@/components/ui";
import { can } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { CHANNEL_LABEL, OVERVIEW_CHANNELS, financeOverview } from "@/modules/payments/sales";

export const metadata = { title: "Finance" };
export const dynamic = "force-dynamic";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "12% more than this time last month": the change against the same days of last month, worked out when the page renders. */
function changeOn(now: number, before: number): StatChange | undefined {
  if (before === 0) return now > 0 ? { text: "Nothing last month", direction: "up", better: "up" } : undefined;
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return { text: "Same as last month so far", direction: "flat" };
  return { text: `${Math.abs(pct)}% ${pct > 0 ? "more" : "less"} than this time last month`, direction: pct > 0 ? "up" : "down", better: "up" };
}

/**
 * Finance › Overview (admin redesign 4.7, part 12b): this month's money first (collected with
 * GST, revenue before it, fees outstanding, refunds due), collected per day, the split by channel
 * (portal, desk, marketplace, website; the channels add up to Collected), and what needs you:
 * overdue fees, refunds due or failed. Needs `finance.view` across the institute.
 */
export default async function FinanceOverviewPage({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  const base = (await hrefs(uni)).app("/admin");
  if (!can(actor, "finance.view", { universityId: university.id })) {
    return (
      <>
        <PageHeader title="Finance" />
        <Empty title="You don't have access to Finance">Only people who look after the institute&apos;s money see it. Ask your Institute Admin if you need it.</Empty>
      </>
    );
  }
  const o = await financeOverview(actor);
  const monthName = `${MONTHS[Number(o.month.slice(5, 7)) - 1]} ${o.month.slice(0, 4)}`;
  const chart = o.days.map((d) => ({ key: d.day, label: String(Number(d.day.slice(8))), value: d.totalPaise, display: formatMoney(d.totalPaise) }));
  const needs: { key: string; tone: "danger" | "warn"; icon: "money" | "invoice"; title: string; detail: string; href: string; label: string }[] = [];
  if (o.refundsFailed > 0)
    needs.push({ key: "failed", tone: "danger", icon: "money", title: `${o.refundsFailed} ${o.refundsFailed === 1 ? "refund" : "refunds"} failed in the last 14 days`, detail: "Open each order and send it again.", href: `${base}/finance/refunds`, label: "Open refunds" });
  if (o.refundsDue.count > 0)
    needs.push({ key: "due", tone: "warn", icon: "money", title: `${o.refundsDue.count} ${o.refundsDue.count === 1 ? "order is" : "orders are"} owed a refund`, detail: `${formatMoney(o.refundsDue.paise)} to send back. They paid for a seat they can't use.`, href: `${base}/finance/refunds`, label: "Open refunds" });
  if (o.outstanding.overdueItems > 0)
    needs.push({ key: "overdue", tone: "warn", icon: "invoice", title: `${o.outstanding.overdueItems} ${o.outstanding.overdueItems === 1 ? "fee is" : "fees are"} overdue`, detail: "Instalments and invoices past their date.", href: `${base}/finance/fees/dues?when=overdue`, label: "Open dues" });

  return (
    <>
      <PageHeader
        title="Finance"
        facts={[monthName, "Whole rupees", `Times in ${university.timezone}`]}
        about={
          <dl className="space-y-2">
            <div>
              <dt className="font-medium">Collected</dt>
              <dd className="text-muted">Money received, including GST, before refunds.</dd>
            </div>
            <div>
              <dt className="font-medium">Revenue</dt>
              <dd className="text-muted">Collected minus GST.</dd>
            </div>
            <div>
              <dt className="font-medium">Outstanding fees</dt>
              <dd className="text-muted">Fee instalments that have fallen due and invoices past their date, not yet paid, with GST.</dd>
            </div>
            <div>
              <dt className="font-medium">Refunds due</dt>
              <dd className="text-muted">What is still to be sent back to students who paid for a seat they can&apos;t use.</dd>
            </div>
          </dl>
        }
        actions={
          o.can.manage ? (
            <ButtonLink href={`${base}?quick=fee`} icon="money">
              Record a payment
            </ButtonLink>
          ) : undefined
        }
      />
      <div className="space-y-8">
        <StatStrip
          label={monthName}
          items={[
            { label: "Collected this month", value: formatMoney(o.collectedPaise), change: changeOn(o.collectedPaise, o.lastMonthPaise), definition: "Money received, including GST, before refunds.", href: `${base}/finance/sales?from=${o.month}-01&to=${o.today}` },
            { label: "Revenue", value: formatMoney(o.revenuePaise), definition: "Collected minus GST." },
            { label: "Outstanding fees", value: formatMoney(o.outstanding.paise), definition: "Instalments fallen due and invoices past their date, unpaid, with GST.", href: `${base}/finance/fees/dues` },
            { label: "Refunds due", value: formatMoney(o.refundsDue.paise), definition: "Still to send back to students owed a refund.", href: `${base}/finance/refunds` },
          ]}
        />

        {needs.length > 0 && (
          <Section title="Needs you">
            <Card className="py-1">
              <AttentionList label="Needs you">
                {needs.map((n) => (
                  <AttentionRow key={n.key} tone={n.tone} icon={<AreaIcon name={n.icon} />} title={n.title} detail={n.detail} action={{ href: n.href, label: n.label }} stack />
                ))}
              </AttentionList>
            </Card>
          </Section>
        )}

        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
          <div className="min-w-0 xl:col-span-8">
            <BarChart title="Collected per day" data={chart} currentKey={o.today} unit="money" valueLabel="Collected" empty="Nothing collected this month yet" />
          </div>
          <Card className="xl:col-span-4">
            <CardTitle action={{ href: `${base}/finance/sales`, label: "Open orders" }}>By channel</CardTitle>
            <ul className="space-y-4" aria-label="Collected this month by channel">
              {OVERVIEW_CHANNELS.map((c) => {
                const v = o.byChannel[c];
                return (
                  <li key={c}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3 text-body">
                      <span>{CHANNEL_LABEL[c]}</span>
                      <span className="tabular-nums font-medium">{formatMoney(v)}</span>
                    </div>
<div role="meter" aria-label={`${CHANNEL_LABEL[c]}: ${o.collectedPaise ? formatPercent(v / o.collectedPaise) : "0%"} of collected`} aria-valuemin={0} aria-valuemax={o.collectedPaise} aria-valuenow={v} className="h-1.5 overflow-hidden rounded-full bg-sunken">
                      <div className="h-full rounded-full bg-brand" style={{ width: `${o.collectedPaise ? Math.round((v / o.collectedPaise) * 100) : 0}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 flex items-baseline justify-between border-t border-line pt-3 text-body">
              <span className="font-medium">Collected</span>
              <span className="tabular-nums font-semibold">{formatMoney(o.collectedPaise)}</span>
            </div>
            <p className="mt-3 text-meta text-muted">At the desk counts fees recorded there as well as orders placed there.</p>
            <ActionLink href={`${base}/insights/reports`} className="mt-2" icon="forward">
              Open money reports
            </ActionLink>
          </Card>
        </div>
      </div>
    </>
  );
}
