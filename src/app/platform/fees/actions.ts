"use server";

/**
 * Server actions for /platform/fees: Zinny's own fee rules, its instalment templates and
 * concession types, and one institute's own rules. The core service checks who may do each.
 */
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/forms";
import { RULE_GROUP_NAME, concessionFrom, institutePatchFrom, lateFeesFrom, limitsFrom, partsFrom, remindersFrom, type RuleGroup } from "@/components/fees/parse";
import { attempt, str } from "@/server/action";
import { platformContext } from "@/server/context";
import {
  createConcessionType,
  createFeeTemplate,
  moveFeeListItem,
  saveFeeDefaults,
  saveInstituteFeeRules,
  setConcessionTypeArchived,
  setFeeTemplateArchived,
  updateConcessionType,
  updateFeeTemplate,
} from "@/server/core";

const done = (message: string) => {
  revalidatePath("/platform/fees", "layout");
  return message;
};

export async function saveRemindersAction(_: ActionState, d: FormData): Promise<ActionState> {
  const actor = await platformContext();
  return attempt(async () => {
    await saveFeeDefaults(actor, { reminders: remindersFrom(d) });
    return done("Reminders saved. Every institute that follows Zinny's default uses them from now.");
  });
}

export async function saveLateFeesAction(_: ActionState, d: FormData): Promise<ActionState> {
  const actor = await platformContext();
  return attempt(async () => {
    await saveFeeDefaults(actor, { lateFees: lateFeesFrom(d) });
    return done("Late fees saved. Every institute that follows Zinny's default uses them from now.");
  });
}

export async function saveLimitsAction(_: ActionState, d: FormData): Promise<ActionState> {
  const actor = await platformContext();
  return attempt(async () => {
    await saveFeeDefaults(actor, { limits: limitsFrom(d) });
    return done("Limits saved. New plans and concessions are checked against them.");
  });
}

export async function saveInstitutesMayAction(_: ActionState, d: FormData): Promise<ActionState> {
  const actor = await platformContext();
  return attempt(async () => {
    await saveFeeDefaults(actor, { institutesMay: { reminders: d.get("mayReminders") === "on", lateFees: d.get("mayLateFees") === "on" } });
    return done("Saved. Institutes now change only what is ticked.");
  });
}

/* ── Instalment templates ── */

export async function addTemplateAction(_: ActionState, d: FormData): Promise<ActionState> {
  const actor = await platformContext();
  return attempt(async () => {
    const t = await createFeeTemplate(actor, { name: str(d, "name"), parts: partsFrom(d) });
    return done(`${t.name} added.`);
  });
}

export async function updateTemplateAction(_: ActionState, d: FormData): Promise<ActionState> {
  const actor = await platformContext();
  return attempt(async () => {
    const t = await updateFeeTemplate(actor, str(d, "id"), { name: str(d, "name"), parts: partsFrom(d) });
    return done(`${t.name} saved. Plans made from it before keep their instalments.`);
  });
}

export async function archiveTemplateAction(_: ActionState, d: FormData): Promise<ActionState> {
  const actor = await platformContext();
  return attempt(async () => {
    const archive = str(d, "archive") === "1";
    const t = await setFeeTemplateArchived(actor, str(d, "id"), archive);
    return done(archive ? `${t.name} archived. New plans can't start from it.` : `${t.name} restored.`);
  });
}

/* ── Concession types ── */

export async function addConcessionAction(_: ActionState, d: FormData): Promise<ActionState> {
  const actor = await platformContext();
  return attempt(async () => {
    const c = await createConcessionType(actor, concessionFrom(d));
    return done(`${c.name} added.`);
  });
}

export async function updateConcessionAction(_: ActionState, d: FormData): Promise<ActionState> {
  const actor = await platformContext();
  return attempt(async () => {
    const c = await updateConcessionType(actor, str(d, "id"), concessionFrom(d));
    return done(`${c.name} saved. Concessions already given keep their amount.`);
  });
}

export async function archiveConcessionAction(_: ActionState, d: FormData): Promise<ActionState> {
  const actor = await platformContext();
  return attempt(async () => {
    const archive = str(d, "archive") === "1";
    const c = await setConcessionTypeArchived(actor, str(d, "id"), archive);
    return done(archive ? `${c.name} archived. Staff can't give it now.` : `${c.name} restored.`);
  });
}

/** Moves a template or a concession type one place up or down. */
export async function moveItemAction(_: ActionState, d: FormData): Promise<ActionState> {
  const actor = await platformContext();
  const r = await attempt(async () => {
    await moveFeeListItem(actor, str(d, "list") === "concessions" ? "concessions" : "templates", str(d, "id"), str(d, "direction") === "up" ? "up" : "down");
    return done("Moved.");
  });
  // The row gliding to its place says it moved; only a problem needs words.
  return r?.error ? r : null;
}

/* ── One institute's own rules ── */

export async function saveInstituteGroupAction(_: ActionState, d: FormData): Promise<ActionState> {
  const actor = await platformContext();
  return attempt(async () => {
    const patch = institutePatchFrom(d);
    const group = Object.keys(patch)[0] as RuleGroup | undefined;
    if (!group) return "Nothing to save.";
    await saveInstituteFeeRules(actor, str(d, "universityId"), patch);
    return done(patch[group] === null ? `${RULE_GROUP_NAME[group]}: the institute follows Zinny's default now.` : `${RULE_GROUP_NAME[group]} saved for this institute.`);
  });
}
