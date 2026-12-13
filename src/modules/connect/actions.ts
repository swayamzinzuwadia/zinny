"use server";
/** People › Admissions › Paid, no seat yet: give a student who paid on the website their seat, one at a time or all at once. */
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/forms";
import { attempt, str } from "@/server/action";
import { spaceContext } from "@/server/context";
import { ValidationError } from "@/server/errors";
import { placeAllSuggested, placeArrival } from "./arrivals";

async function ctx(data: FormData) {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  return { actor, uni };
}

function refresh(uni: string) {
  // The page, the count in the menu, and the dashboard's "Needs you".
  revalidatePath(`/${uni}/admin`, "layout");
}

export async function placeAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor, uni } = await ctx(data);
  return attempt(async () => {
    const batchId = str(data, "batchId");
    if (!batchId) throw new ValidationError("Choose a batch first.");
    const p = await placeArrival(actor, str(data, "key"), batchId);
    refresh(uni);
    return `${p.student} is placed in ${p.course}, ${p.batch}.`;
  });
}

export async function placeAllAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor, uni } = await ctx(data);
  return attempt(async () => {
    const r = await placeAllSuggested(actor);
    refresh(uni);
    const placed = r.placed.length === 0 ? "Nobody was placed." : `Placed ${r.placed.length} ${r.placed.length === 1 ? "student" : "students"}.`;
    if (r.left.length === 0) return placed;
    return `${placed} ${r.left.length} still ${r.left.length === 1 ? "waits" : "wait"}: ${r.left.map((l) => `${l.student} (${l.why})`).join(" ")}`;
  });
}
