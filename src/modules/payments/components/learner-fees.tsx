import type { HomeCardProps, HubSectionProps } from "@/contracts/module";
import { Card, CardTitle } from "@/components/ui";
import { todayIn } from "@/server/core";
import { myDues, type DueRow } from "../fee-dues";
import { inr } from "../money";
import { shortDate } from "./due-parts";

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

function DueItem({ d, today }: { d: DueRow; today: string }) {
  const when = d.status === "paid" ? `Paid ${shortDate(d.paidOn!)}` : d.overdue ? `Was due ${shortDate(d.dueOn)}` : d.dueOn === today ? "Due today" : `Due ${shortDate(d.dueOn)}`;
  return (
    <li className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <div className="truncate text-[15px] font-medium">{d.courseTitle}</div>
        <div className="text-[13px] text-muted">
          Instalment {d.position} of {d.ofCount} · <span className={d.overdue ? "font-medium text-gold-strong" : undefined}>{when}</span>
        </div>
      </div>
      <div className="tabular shrink-0 text-right text-[15px] font-medium">{inr(d.payablePaise)}</div>
    </li>
  );
}

/**
 * learnerHomeCards "fees-due": instalments overdue or falling due in the next two weeks, so
 * the learner can pay at the office in time. Nothing when none are.
 */
export async function FeesDueCard({ actor, today }: HomeCardProps) {
  const soon = (await myDues(actor)).filter((d) => d.status === "open" && d.dueOn <= addDays(today, 14));
  if (soon.length === 0) return null;
  const overdue = soon.some((d) => d.overdue);
  return (
    <Card className={overdue ? "border-gold/60" : undefined}>
      <CardTitle hint={inr(soon.reduce((n, d) => n + d.payablePaise, 0))}>Fees due</CardTitle>
      <ul className="divide-y divide-line">
        {soon.map((d) => (
          <DueItem key={d.id} d={d} today={today} />
        ))}
      </ul>
      <p className="mt-3 text-[13px] text-muted">Pay at the office. You get a receipt under Invoices.</p>
    </Card>
  );
}

/** learnerHubSections "fees": every instalment the learner owes or has paid, on My learning. */
export async function FeesHubSection({ actor, university }: HubSectionProps) {
  const all = await myDues(actor);
  if (all.length === 0) return null;
  const today = todayIn(university.timezone);
  const open = all.filter((d) => d.status === "open");
  return (
    <Card>
      <CardTitle hint={open.length ? `${inr(open.reduce((n, d) => n + d.payablePaise, 0))} still to pay` : "All paid"}>Fees</CardTitle>
      <ul className="divide-y divide-line">
        {all.map((d) => (
          <DueItem key={d.id} d={d} today={today} />
        ))}
      </ul>
    </Card>
  );
}
