import type { DashboardCardProps, DashboardRow } from "@/contracts/module";
import { overdueDues } from "../fee-dues";
import { inr } from "../money";

/** dashboardCards "fees-overdue": a row in "Needs you" when fee instalments are overdue. */
export async function overdueFeeRows({ uni, actor }: DashboardCardProps): Promise<DashboardRow[]> {
  const o = await overdueDues(actor);
  if (!o || o.count === 0) return [];
  return [
    {
      key: "fees-overdue",
      text: `${o.count === 1 ? "1 fee instalment" : `${o.count} fee instalments`} overdue`,
      detail: `${inr(o.totalPaise)} with GST, from ${o.students === 1 ? "1 student" : `${o.students} students`}.`,
      href: `/${uni}/admin/finance/fees/dues?when=overdue`,
      link: "Open dues",
      tone: "warn",
    },
  ];
}

/** Shown only as its "Needs you" row. */
export function FeesOverdueCard() {
  return null;
}
