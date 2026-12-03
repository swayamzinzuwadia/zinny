"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/forms";
import { paiseOf } from "@/components/fees/parse";
import { attempt, str } from "@/server/action";
import { spaceContext } from "@/server/context";
import { ValidationError } from "@/server/errors";
import { saveFeePlan, stopFeePlan } from "@/modules/payments/fee-plans";


type Posted = { id?: unknown; courseId?: unknown; batchId?: unknown; fee?: unknown; schedule?: unknown; templateId?: unknown; instalments?: unknown };

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const whole = (v: unknown) => (/^\d+$/.test(text(v)) ? Number(text(v)) : Number.NaN);

/** Adds or changes a fee plan from the plan form's one JSON field, then goes back to the plans. */
export async function saveFeePlanAction(uni: string, _: ActionState, d: FormData): Promise<ActionState> {
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    let posted: Posted;
    try {
      posted = JSON.parse(str(d, "plan") || "{}") as Posted;
    } catch {
      posted = null as unknown as Posted;
    }
    if (!posted || typeof posted !== "object") throw new ValidationError("The form didn't send the plan. Reload the page and try again.");
    const schedule = text(posted.schedule);
    const rows = Array.isArray(posted.instalments) ? (posted.instalments as { amount?: unknown; afterDays?: unknown; dueOn?: unknown }[]) : [];
    const plan = await saveFeePlan(actor, {
      id: text(posted.id) || null,
      courseId: text(posted.courseId),
      batchId: text(posted.batchId) || null,
      feePaise: paiseOf(text(posted.fee)),
      schedule,
      templateId: text(posted.templateId) || null,
      instalments: rows.map((r) => ({
        amountPaise: paiseOf(text(r?.amount)),
        afterDays: schedule === "after_seat" ? whole(r?.afterDays) : null,
        dueOn: schedule === "dates" ? text(r?.dueOn) : null,
      })),
    });
    revalidatePath(`/${uni}/admin/finance/fees`, "layout");
    revalidatePath(`/${uni}/admin/products/courses/${plan.courseId}`);
    redirect(`/${uni}/admin/finance/fees?saved=${plan.id}`);
  });
}

/** Stops a plan: students seated from now get no dues from it. */
export async function stopFeePlanAction(uni: string, _: ActionState, d: FormData): Promise<ActionState> {
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    const plan = await stopFeePlan(actor, str(d, "id"));
    revalidatePath(`/${uni}/admin/finance/fees`, "layout");
    return `The plan for ${plan.courseTitle}${plan.batchName ? `, ${plan.batchName}` : ""} is stopped. Dues already set stay.`;
  });
}
