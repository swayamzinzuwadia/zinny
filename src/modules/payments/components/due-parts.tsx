import { ActionForm, SubmitButton, type FormAction } from "@/components/forms";
import { Badge, Field, Input, Select } from "@/components/ui";
import type { DueRow } from "../fee-dues";
import { MODE_LABEL } from "../manual-invoices";
import { inr } from "../money";
import { PAYMENT_MODES } from "../schema";

export const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Where a due stands, as a badge: gold when it needs attention (overdue). */
export function DueBadge({ due }: { due: DueRow }) {
  if (due.status === "paid") return <Badge tone="brand">Paid</Badge>;
  if (due.status === "waived") return <Badge>Waived</Badge>;
  if (due.overdue) return <Badge tone="gold">Overdue</Badge>;
  return <Badge>Open</Badge>;
}

/** "Instalment 2 of 3 · ₹3,540 · due 5 Jan 2027", with what came off and what was added. */
export function DueLine({ due }: { due: DueRow }) {
  const extra = [due.concessionPaise > 0 ? `${inr(due.concessionPaise)} off` : "", due.lateFeePaise > 0 ? `${inr(due.lateFeePaise)} late fee` : ""].filter(Boolean).join(", ");
  return (
    <span className="text-[13px] text-muted">
      Instalment {due.position} of {due.ofCount} · <span className="tabular text-ink">{inr(due.payablePaise)}</span>
      {due.gstRateBp > 0 ? " with GST" : ""}
      {extra ? ` (${extra})` : ""} ·{" "}
      {due.status === "paid" ? `paid ${shortDate(due.paidOn!)}${due.invoiceNumber ? `, receipt ${due.invoiceNumber}` : ""}` : due.status === "waived" ? `waived: ${due.waivedReason}` : `due ${shortDate(due.dueOn)}`}
    </span>
  );
}

/** Record a payment, waive, remind: the forms for one open due. Actions are bound to the institute. */
export function DueActions({ due, today, pay, waive, remind }: { due: DueRow; today: string; pay: FormAction; waive: FormAction; remind: FormAction }) {
  return (
    <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
      <ActionForm action={pay} resetOnSuccess={false} className="space-y-3">
        <input type="hidden" name="dueId" value={due.id} />
        <h3 className="text-[14px] font-medium">Record a payment of {inr(due.payablePaise)}</h3>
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
            <Input type="date" name="paidOn" defaultValue={today} max={today} />
          </Field>
        </div>
        <SubmitButton size="sm" pendingText="Recording…">
          Record payment
        </SubmitButton>
      </ActionForm>
      <div className="space-y-4">
        <ActionForm action={waive} resetOnSuccess={false} className="space-y-3">
          <input type="hidden" name="dueId" value={due.id} />
          <Field label="Waive it, because">
            <Input name="reason" maxLength={300} required placeholder="Hardship, agreed with the principal" />
          </Field>
          <SubmitButton size="sm" variant="secondary" icon="close" pendingText="Waiving…">
            Waive instalment
          </SubmitButton>
        </ActionForm>
        <ActionForm action={remind}>
          <input type="hidden" name="dueId" value={due.id} />
          <SubmitButton size="sm" variant="quiet" pendingText="Sending…">
            {due.lastRemindedOn === today ? "Send reminder (one went today)" : "Send reminder now"}
          </SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}
