import { ActionForm, SubmitButton, type FormAction } from "@/components/forms";
import { formatDate } from "@/components/format";
import { statusTone } from "@/components/status";
import { ActionLink, Badge, DateField, Field, Input, Notice, Select } from "@/components/ui";
import type { DueRow } from "../fee-dues";
import { MODE_LABEL } from "../manual-invoices";
import { inr } from "../money";
import { PAYMENT_MODES } from "../schema";

/** "5 Jan 2027", as format.ts writes a date. */
export const shortDate = (d: string) => formatDate(d);

/** Where a due stands, as a badge, in statusTone()'s fee tones: overdue is danger. */
export function DueBadge({ due }: { due: DueRow }) {
  if (due.status === "paid") return <Badge tone={statusTone("fee", "paid").tone}>{statusTone("fee", "paid").label}</Badge>;
  if (due.status === "waived") return <Badge>Waived</Badge>;
  if (due.overdue) return <Badge tone={statusTone("fee", "overdue").tone}>{statusTone("fee", "overdue").label}</Badge>;
  return <Badge tone={statusTone("fee", "unpaid").tone}>Open</Badge>;
}

/** "Instalment 2 of 3 · ₹3,540 · due 5 Jan 2027", with what came off and what was added. */
export function DueLine({ due }: { due: DueRow }) {
  const extra = [due.concessionPaise > 0 ? `${inr(due.concessionPaise)} off` : "", due.lateFeePaise > 0 ? `${inr(due.lateFeePaise)} late fee` : ""].filter(Boolean).join(", ");
  return (
    <span className="text-meta text-muted">
      Instalment {due.position} of {due.ofCount} · <span className="tabular text-ink">{inr(due.payablePaise)}</span>
      {due.gstRateBp > 0 ? " with GST" : ""}
      {extra ? ` (${extra})` : ""} ·{" "}
      {due.status === "paid" ? `paid ${shortDate(due.paidOn!)}${due.invoiceNumber ? `, receipt ${due.invoiceNumber}` : ""}` : due.status === "waived" ? `waived: ${due.waivedReason}` : `due ${shortDate(due.dueOn)}`}
    </span>
  );
}

/** Record a payment, waive, remind: the forms for one open due. Actions are bound to the institute. */
export function DueActions({
  due,
  today,
  pay,
  waive,
  remind,
  waiveLate,
  back,
}: {
  due: DueRow;
  today: string;
  pay: FormAction;
  waive: FormAction;
  remind: FormAction;
  waiveLate: FormAction;
  /** The page to come back to, with what happened. */
  back: string;
}) {
  return (
    <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
      <ActionForm action={pay} resetOnSuccess={false} className="space-y-3">
        <input type="hidden" name="dueId" value={due.id} />
        <input type="hidden" name="back" value={back} />
        <h3 className="text-body font-medium">Record a payment of {inr(due.payablePaise)}</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Paid by">
            <Select name="mode" defaultValue="cash">
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {MODE_LABEL[m]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reference" hint="UPI id, cheque or UTR">
            <Input name="reference" maxLength={80} />
          </Field>
          <Field label="Paid on">
            <DateField name="paidOn" defaultValue={today} max={today} />
          </Field>
        </div>
        <SubmitButton size="sm" pendingText="Recording…">
          Record payment
        </SubmitButton>
      </ActionForm>
      <div className="space-y-4">
        <ActionForm action={waive} resetOnSuccess={false} className="space-y-3">
          <input type="hidden" name="dueId" value={due.id} />
          <input type="hidden" name="back" value={back} />
          <Field label="Waive it, because">
            <Input name="reason" maxLength={300} required placeholder="Hardship, agreed with the principal" />
          </Field>
          <SubmitButton size="sm" variant="secondary" icon="close" pendingText="Waiving…">
            Waive instalment
          </SubmitButton>
        </ActionForm>
        {due.lateFeePaise > 0 && (
          <ActionForm action={waiveLate} resetOnSuccess={false} className="space-y-3">
            <input type="hidden" name="dueId" value={due.id} />
            <Field label={`Waive the ${inr(due.lateFeePaise)} late fee, because`}>
              <Input name="reason" maxLength={300} required placeholder="Paid on time at the bank" />
            </Field>
            <SubmitButton size="sm" variant="secondary" icon="close" pendingText="Waiving…">
              Waive late fee
            </SubmitButton>
          </ActionForm>
        )}
        {due.lastRemindedOn === today ? (
          <p className="text-meta text-muted">Reminded today. The next reminder can go tomorrow.</p>
        ) : (
          <ActionForm action={remind}>
            <input type="hidden" name="dueId" value={due.id} />
            <SubmitButton size="sm" variant="quiet" pendingText="Sending…">
              Send reminder now
            </SubmitButton>
          </ActionForm>
        )}
      </div>
    </div>
  );
}

/** For a paid due: its receipt, and undoing the payment (a cheque that bounced). */
export function PaidDueActions({ uni, due, undo, back }: { uni: string; due: DueRow; undo: FormAction; back: string }) {
  return (
    <div className="space-y-4">
      {due.invoiceId && (
        <ActionLink href={`/${uni}/admin/finance/invoices/${due.invoiceId}`} icon="open">
          {`Open receipt ${due.invoiceNumber ?? ""}`.trim()}
        </ActionLink>
      )}
      {due.invoiceId ? (
        <ActionForm action={undo} resetOnSuccess={false} className="space-y-3">
          <input type="hidden" name="dueId" value={due.id} />
          <input type="hidden" name="back" value={back} />
          <Field label="Undo the payment, because" hint="The receipt is cancelled and the instalment is owed again.">
            <Input name="reason" maxLength={300} required placeholder="The cheque bounced" />
          </Field>
          <SubmitButton size="sm" variant="secondary" pendingText="Undoing…">
            Undo payment
          </SubmitButton>
        </ActionForm>
      ) : (
        <p className="text-meta text-muted">An order paid this instalment. Refund the order in Finance, Sales if it needs undoing.</p>
      )}
    </div>
  );
}

/** What just happened to a due, after the page came back from an action (`?fee=`). It settles in, like a dropdown. */
export function FeeNotice(props: { uni: string; fee?: string; receipt?: string; no?: string }) {
  const said = <FeeNoticeText {...props} />;
  return props.fee === "paid" || props.fee === "waived" || props.fee === "undone" ? <div className="pop-in">{said}</div> : null;
}

function FeeNoticeText({ uni, fee, receipt, no }: { uni: string; fee?: string; receipt?: string; no?: string }) {
  if (fee === "paid")
    return (
      <Notice>
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span>Payment recorded{no ? `. Receipt ${no} is ready.` : "."}</span>
          {receipt && /^[0-9a-f-]{36}$/i.test(receipt) && (
            <ActionLink href={`/${uni}/admin/finance/invoices/${receipt}`} icon="open">
              Open receipt
            </ActionLink>
          )}
        </span>
      </Notice>
    );
  if (fee === "waived") return <Notice>Instalment waived.</Notice>;
  if (fee === "undone") return <Notice>Payment undone. The receipt is cancelled and the instalment is owed again.</Notice>;
  return null;
}
