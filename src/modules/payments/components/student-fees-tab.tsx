import { formatDate, formatMoney } from "@/components/format";
import { ActionAnchor, ActionLink, Card, CardTitle } from "@/components/ui";
import type { StudentTabProps } from "@/contracts/module";
import { giveConcessionAction, payDueAction, remindDueAction, setUpFeesAction, undoDuePaymentAction, waiveDueAction, waiveLateFeeAction } from "../due-actions";
import { studentFees } from "../fee-dues";
import { studentFeeStates, studentInvoices, studentOrders } from "../fees";
import { CHANNEL_LABEL } from "../sales";
import { FeeNotice } from "./due-parts";
import { StudentDues } from "./student-dues";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * The student page's "Fees and invoices" tab (adminStudentTabs.fees, admin redesign 4.5): what
 * they paid (orders on every channel, invoices raised to them), what they owe, and the
 * instalments of each seat with the desk's actions (record a payment, waive, remind, a
 * concession). For finance.view; the actions check finance.manage themselves.
 */
export async function StudentFeesTab({ uni, href, actor, student, university, searchParams }: StudentTabProps) {
  const userId = student.userId;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: university.timezone }).format(new Date());
  const [orders, raised, states, seats] = await Promise.all([studentOrders(actor, userId), studentInvoices(actor, userId), studentFeeStates(actor, [userId]), studentFees(actor, userId)]);
  const fee = states.get(userId);
  const admin = href("/admin");
  const fn = one(searchParams.fee);
  return (
    <div className="space-y-6">
      {fn && <FeeNotice uni={uni} fee={fn} receipt={one(searchParams.receipt)} no={one(searchParams.no)} />}
      <Card>
        <CardTitle hint={fee && fee.duePaise > 0 ? <span className="text-warn">{`${formatMoney(fee.duePaise)} due`}</span> : fee && fee.upcomingPaise > 0 ? `${formatMoney(fee.upcomingPaise)} to come` : undefined}>Paid and owed</CardTitle>
        {orders.length === 0 && raised.length === 0 ? (
          <p className="text-body text-muted">Nothing paid yet.</p>
        ) : (
          <ul className="divide-y divide-line text-body">
            {orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                <span className="min-w-0">
                  <span className="block">
                    <span className="font-medium tabular-nums">{formatMoney(o.totalPaise)}</span> {CHANNEL_LABEL[o.channel as keyof typeof CHANNEL_LABEL]?.toLowerCase() ?? o.channel}
                    {o.paidAt ? `, ${formatDate(o.paidAt, { timeZone: university.timezone, year: "auto" })}` : ""}
                    {o.status !== "paid" && <span className="text-muted"> · {o.status === "refunded" ? "refunded" : "refund due"}</span>}
                  </span>
                  <span className="block text-meta text-muted">
                    {o.course}
                    {o.batch ? `, ${o.batch}` : " · No batch yet"}
                  </span>
                </span>
                <span className="flex gap-1">
                  {o.invoiceId && o.invoiceNumber && <ActionAnchor href={`${admin}/finance/sales/invoices/${o.invoiceId}`}>{`Download invoice ${o.invoiceNumber}`}</ActionAnchor>}
                  <ActionLink href={`${admin}/finance/sales?sheet=order&order=${o.id}`}>Open order</ActionLink>
                </span>
              </li>
            ))}
            {raised.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                <span>
                  <span className="font-medium tabular-nums">{formatMoney(i.totalPaise)}</span>{" "}
                  {i.status === "paid" ? `paid${i.paidOn ? ` ${formatDate(i.paidOn, { year: "auto", timeZone: university.timezone })}` : ""}` : `due${i.dueDate ? ` ${formatDate(i.dueDate, { year: "auto", timeZone: university.timezone })}` : ""}`}
                </span>
                <ActionLink href={`${admin}/finance/invoices/${i.id}`}>{`Open invoice ${i.number}`}</ActionLink>
              </li>
            ))}
          </ul>
        )}
        <StudentDues
          uni={uni}
          actor={actor}
          seats={seats}
          today={today}
          back={`${admin}/users/students/${student.id}?tab=fees`}
          actions={{
            pay: payDueAction.bind(null, uni),
            waive: waiveDueAction.bind(null, uni),
            remind: remindDueAction.bind(null, uni),
            setUp: setUpFeesAction.bind(null, uni),
            give: giveConcessionAction.bind(null, uni),
            waiveLate: waiveLateFeeAction.bind(null, uni),
            undo: undoDuePaymentAction.bind(null, uni),
          }}
        />
      </Card>
    </div>
  );
}
