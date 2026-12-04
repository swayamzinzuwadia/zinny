"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/forms";
import { attempt, str } from "@/server/action";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { confirmPayment, orderForCheckout } from "@/server/core";
import { testPaymentsAllowed } from "@/server/payments/gateway";
import { cancelHold, cancelSwitch, holdSeat, requestSwitch, withdrawEnrolmentRequest } from "@/server/services/enrolment";
export type EnrolState = ActionState;

async function ctx(data: FormData) {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  return { uni, actor };
}

/** Pick a batch. One that clashes with the student's timetable can't be picked, and is refused here too with the batch named. */
export async function enrolAction(_: EnrolState, data: FormData): Promise<EnrolState> {
  const { uni, actor } = await ctx(data);
  const batchId = str(data, "batchId");
  let next: string | null = null;
  const res = await attempt(async () => {
    if (!batchId) throw new ValidationError("Pick a batch first.");
    const r = await holdSeat(actor, { batchId });
    if (r.status === "requested") {
      revalidatePath(`/${uni}/learn`, "layout");
      return "Request sent. The batch's faculty will accept or decline it, and we'll let you know.";
    }
    next = (await hrefs(uni)).app("/learn/timetable?enrolled=1");
  });
  if (next) redirect(next);
  return res;
}

/**
 * Test-mode payment: the mock gateway only, and only in development or with ZINNY_DEMO=1
 * (`testPaymentsAllowed`). With Razorpay keys set, the Razorpay checkout and webhook do this
 * instead. The payments checkout has its own test button; nothing in core renders one now.
 */
export async function payTestAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  const orderId = str(data, "orderId");
  let done = false;
  const res = await attempt(async () => {
    if (!testPaymentsAllowed()) throw new ForbiddenError("Test payments are off on this site. Use the real checkout.");
    const { order } = await orderForCheckout(actor, orderId);
    const out = await confirmPayment(order.universityId, { orderId, gatewayPaymentId: `mock_pay_${Date.now()}` });
    if (out.status === "refund_due") throw new ValidationError("The batch filled up before payment finished. Your money will be refunded.");
    done = true;
  });
  if (done) redirect((await hrefs(uni)).app("/learn/timetable?enrolled=1"));
  return res;
}

export async function cancelHoldAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  await cancelHold(actor, str(data, "enrolmentId"));
  redirect((await hrefs(uni)).app("/learn/courses"));
}

export async function requestSwitchAction(_: EnrolState, data: FormData): Promise<EnrolState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const toBatchId = str(data, "batchId");
    if (!toBatchId) throw new ValidationError("Pick the batch you want to move to.");
    await requestSwitch(actor, { enrolmentId: str(data, "enrolmentId"), toBatchId, reason: str(data, "reason") });
    revalidatePath(`/${uni}/learn`, "layout");
    return "Request sent to your Head of Department. You'll get a notification when they decide.";
  });
}

export async function cancelSwitchAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    await cancelSwitch(actor, str(data, "requestId"));
    revalidatePath(`/${uni}/learn`, "layout");
    return "Request withdrawn.";
  });
}

/** Withdraw a request for a seat, or give up an accepted seat that isn't paid for. */
export async function withdrawEnrolmentAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    await withdrawEnrolmentRequest(actor, str(data, "enrolmentId"));
    revalidatePath(`/${uni}/learn`, "layout");
    return "Request withdrawn. You can pick another batch.";
  });
}
