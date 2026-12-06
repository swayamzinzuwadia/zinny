import type { DashboardCardProps, DashboardRow } from "@/contracts/module";
import { Card, CardTitle, ActionLink } from "@/components/ui";
import { financeAttention } from "../sales";

/** Compact: failed refunds as one "Needs you" row. */
export async function failedRefundRows({ uni, actor }: DashboardCardProps): Promise<DashboardRow[]> {
  const a = await financeAttention(actor);
  if (!a || a.failedRefunds === 0) return [];
  return [
    {
      key: "failed-refunds",
      text: `${a.failedRefunds === 1 ? "1 refund" : `${a.failedRefunds} refunds`} failed in the last 14 days`,
      detail: "Open the order and send it again.",
      href: `/${uni}/admin/finance/refunds`,
      link: "Open refunds",
      tone: "danger",
    },
  ];
}

/**
 * dashboardCards: refunds that failed and need sending again. Refunds still to send are listed
 * once, in the dashboard's "Needs you"; this card shows only when a refund went wrong.
 */
export async function RefundsDueCard({ uni, actor }: DashboardCardProps) {
  const a = await financeAttention(actor);
  if (!a || a.failedRefunds === 0) return null;
  return (
    <Card className="border-danger/30">
      <CardTitle
        hint={
          <ActionLink href={`/${uni}/admin/finance/refunds`}>
            Open refunds
          </ActionLink>
        }
      >
        Refunds that failed
      </CardTitle>
      <p className="text-body text-muted">
        {a.failedRefunds === 1 ? "One refund" : `${a.failedRefunds} refunds`} failed in the last 14 days. Open the order and send it again.
      </p>
    </Card>
  );
}
