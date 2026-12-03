"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/forms";
import { RULE_GROUP_NAME, institutePatchFrom, type RuleGroup } from "@/components/fees/parse";
import { attempt } from "@/server/action";
import { spaceContext } from "@/server/context";
import { saveInstituteFeeRules } from "@/server/core";

/** Saves one group of the institute's own fee rules, or puts it back to Zinny's default. The service checks what Zinny allows. */
export async function saveOwnFeeRulesAction(uni: string, _: ActionState, d: FormData): Promise<ActionState> {
  const { actor, university } = await spaceContext(uni);
  return attempt(async () => {
    const patch = institutePatchFrom(d);
    const group = Object.keys(patch)[0] as RuleGroup | undefined;
    if (!group) return "Nothing to save.";
    await saveInstituteFeeRules(actor, university.id, patch);
    revalidatePath(`/${uni}/admin/finance/fees`, "layout");
    return patch[group] === null ? `${RULE_GROUP_NAME[group]}: you follow Zinny's default now.` : `${RULE_GROUP_NAME[group]} saved. They apply from now.`;
  });
}
