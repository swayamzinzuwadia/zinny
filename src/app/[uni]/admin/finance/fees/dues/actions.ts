"use server";

/**
 * Actions on dues (v2 fees, part 3), from the dues list and the student page. Each is bound
 * to the address's institute; the services check `finance.manage` and log every change.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/forms";
import { bpOf, paiseOf } from "@/components/fees/parse";
import { attempt, str } from "@/server/action";
import { spaceContext } from "@/server/context";
import { listConcessionTypes } from "@/server/core";
import { giveConcession, recordDuePayment, remindDue, setUpFees, undoDuePayment, waiveDue, waiveLateFee } from "@/modules/payments/fee-dues";
import { inr } from "@/modules/payments/money";

const refresh = (uni: string) => {
  revalidatePath(`/${uni}/admin/finance`, "layout");
  revalidatePath(`/${uni}/admin/users/students`, "layout");
};

/**
 * Back to the page the form was on, saying what happened (the row it was on has moved or
 * changed, so a message inside it would be lost). Only pages of this institute's admin.
 */
function backWith(uni: string, d: FormData, said: Record<string, string>) {
  const back = str(d, "back");
  let url: URL;
  try {
    url = new URL(back, "http://x");
  } catch {
    return;
  }
  // Checked after parsing, so "..", "%2e%2e" and the like can't lead out of this institute's admin.
  if (url.origin !== "http://x" || !url.pathname.startsWith(`/${uni}/admin/`)) return;
  for (const k of ["fee", "receipt", "no"]) url.searchParams.delete(k);
  for (const [k, v] of Object.entries(said)) url.searchParams.set(k, v);
  redirect(`${url.pathname}?${url.searchParams.toString()}`);
}

export async function payDueAction(uni: string, _: ActionState, d: FormData): Promise<ActionState> {
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    const r = await recordDuePayment(actor, str(d, "dueId"), { mode: str(d, "mode"), reference: str(d, "reference"), paidOn: str(d, "paidOn") });
    refresh(uni);
    backWith(uni, d, { fee: "paid", receipt: r.invoiceId, no: r.number });
    return `Payment of ${inr(r.totalPaise)} recorded. Receipt ${r.number} is ready.`;
  });
}

export async function waiveDueAction(uni: string, _: ActionState, d: FormData): Promise<ActionState> {
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    await waiveDue(actor, str(d, "dueId"), str(d, "reason"));
    refresh(uni);
    backWith(uni, d, { fee: "waived" });
    return "Instalment waived.";
  });
}

export async function remindDueAction(uni: string, _: ActionState, d: FormData): Promise<ActionState> {
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    await remindDue(actor, str(d, "dueId"));
    refresh(uni);
    return "Reminder sent.";
  });
}

export async function setUpFeesAction(uni: string, _: ActionState, d: FormData): Promise<ActionState> {
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    const made = await setUpFees(actor, str(d, "enrolmentId"));
    refresh(uni);
    return `${made} ${made === 1 ? "instalment" : "instalments"} set up from the fee plan.`;
  });
}

export async function giveConcessionAction(uni: string, _: ActionState, d: FormData): Promise<ActionState> {
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    const typeId = str(d, "typeId");
    const type = (await listConcessionTypes()).find((t) => t.id === typeId);
    const raw = str(d, "value");
    // Empty: the type's usual value. Percent types are typed in percent, fixed ones in rupees.
    const value = raw === "" ? null : type?.kind === "flat" ? paiseOf(raw) : bpOf(raw);
    const r = await giveConcession(actor, { enrolmentId: str(d, "enrolmentId"), typeId, value, reason: str(d, "reason") });
    refresh(uni);
    return `Concession of ${inr(r.amountPaise)} given, before GST.`;
  });
}

export async function waiveLateFeeAction(uni: string, _: ActionState, d: FormData): Promise<ActionState> {
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    await waiveLateFee(actor, str(d, "dueId"), str(d, "reason"));
    refresh(uni);
    return "Late fee waived. No more is charged on this instalment.";
  });
}

export async function undoDuePaymentAction(uni: string, _: ActionState, d: FormData): Promise<ActionState> {
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    await undoDuePayment(actor, str(d, "dueId"), str(d, "reason"));
    refresh(uni);
    backWith(uni, d, { fee: "undone" });
    return "Payment undone. The receipt is cancelled and the instalment is owed again.";
  });
}
