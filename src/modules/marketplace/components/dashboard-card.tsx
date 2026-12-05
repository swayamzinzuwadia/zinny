import Link from "next/link";
import { Card, CardTitle, ActionLink } from "@/components/ui";
import type { DashboardCardProps, DashboardLine } from "@/contracts/module";
import { inr } from "@/modules/payments/money";
import { marketplaceAccessOf, reach } from "@/server/core";
import { salesSummary } from "../listings";

/** Marketplace sales show while the institute sells, or is paused and still earning from past sales (admin redesign, part 1). */
async function earning(universityId: string | null) {
  if (!universityId) return false;
  const { state } = await marketplaceAccessOf(universityId);
  return state === "approved" || state === "paused";
}

/**
 * Compact: the "This month" line on the dashboard, in whole rupees before GST. Its link says
 * what the person can do there: people who sell manage their listings, or list something while
 * the institute is Selling; people who only see sales (Board / Owner, Accounts & Fees) see them.
 */
export async function marketplaceMonthLines({ actor, today, href }: DashboardCardProps): Promise<DashboardLine[]> {
  const universityId = actor.universityId;
  if (!universityId || !(await earning(universityId))) return [];
  const [s, { state }] = await Promise.all([salesSummary(actor, today), marketplaceAccessOf(universityId)]);
  const listed = s.live + s.paused > 0;
  const sells = reach(actor, "marketplace.manage", universityId);
  const seller = sells.all || sells.departmentIds.size > 0;
  const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
  return [
    {
      key: "sales",
      label: "Marketplace sales",
      value: listed ? rupees(s.earnedThisMonthPaise) : "None",
      hint: listed
        ? `${rupees(s.earnedPaise)} in all, ${s.buyers} ${s.buyers === 1 ? "buyer" : "buyers"}, before GST`
        : state === "paused"
          ? "Zinny has paused your selling"
          : "Nothing on sale yet",
      href: href("/admin/marketplace"),
      link: !seller ? "See listings" : listed ? "Manage listings" : state === "paused" ? "See listings" : "List something",
    },
  ];
}

/** Admin dashboard → Marketplace (dashboardCards.marketplace-sales), for the listings this person manages. */
export async function MarketplaceDashboardCard({ uni, actor, today }: DashboardCardProps) {
  if (!(await earning(actor.universityId))) return null;
  const s = await salesSummary(actor, today);
  const base = `/${uni}/admin/marketplace`;
  const listed = s.live + s.paused > 0;
  return (
    <Card>
      <CardTitle hint={listed ? "Before GST" : undefined}>Marketplace sales</CardTitle>
      {listed ? (
        <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
          <div className="tabular text-[28px] font-medium leading-none">{inr(s.earnedPaise)}</div>
          <div className="pb-1 text-[13px] text-muted">
            {inr(s.earnedThisMonthPaise)} this month
            <span className="block">
              {s.buyers} {s.buyers === 1 ? "buyer" : "buyers"} · {s.live} on sale{s.paused > 0 && `, ${s.paused} paused`}
            </span>
          </div>
        </div>
      ) : (
        <p className="text-[14px] text-muted">Nothing on sale yet. List a recorded course or a single lecture and anyone on Zinny can buy it.</p>
      )}
      <div className="mt-4 flex gap-4 text-[14px]">
        <ActionLink href={base} icon="settings">
          {listed ? "Manage listings" : "List something"}
        </ActionLink>
        {s.live > 0 && (
          <Link href={`/marketplace?institute=${uni}`} className="text-muted hover:text-ink">
            See it as buyers do
          </Link>
        )}
      </div>
    </Card>
  );
}
