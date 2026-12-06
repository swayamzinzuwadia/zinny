/**
 * People › Admissions' queues (admin redesign 4.5): the modules' (admissionsQueues: Paid, no seat
 * yet; Asked to join; Enquiries) and core's own two (Asked for a seat; Asked to switch batch), in
 * one list in their order, each with its count for this person. The admin layout adds the counts
 * up for the People rail badge, so the badge always equals the queues.
 */
import type { AdmissionsQueue, SlotContext } from "@/contracts/module";
import { reach, type Actor } from "@/server/authz/engine";
import { admissionsInReach, areaCtx } from "@/server/authz/menu";
import { admissionsQueues } from "@/server/registry";
import { listEnrolmentRequests, listSwitchRequests } from "@/server/services/enrolment";

export type QueueKey = "paid" | "join" | "seat" | "switch" | "enquiries" | (string & {});

export type QueueInfo = { key: QueueKey; label: string; order: number; count: number; module: AdmissionsQueue | null };

/**
 * Core's queues: whoever accepts seat requests (enrolment.approve) or decides batch switches
 * (batch.switch.decide), across a department or more, the same level as the menu's
 * `admissionsInReach`. A teacher accepts seat requests for their own batches on the batch's page.
 */
export function coreQueuesFor(actor: Actor, universityId: string) {
  const seat = reach(actor, "enrolment.approve", universityId);
  const sw = reach(actor, "batch.switch.decide", universityId);
  return {
    seat: seat.all || seat.departmentIds.size > 0,
    switch: sw.all || sw.departmentIds.size > 0,
  };
}

/**
 * Every queue this person works in, with how many wait in each: none unless the menu shows them
 * Admissions (`admissionsInReach`), so the People badge (their sum) always equals the queues. A
 * queue whose count fails shows 0 rather than block the page, and the failure is logged.
 */
export async function queuesFor(ctx: SlotContext): Promise<QueueInfo[]> {
  const { actor, university } = ctx;
  if (!admissionsInReach(areaCtx(actor, university.id))) return [];
  const core = coreQueuesFor(actor, university.id);
  const mods = admissionsQueues(actor, university.id).filter((q) => {
    const r = reach(actor, q.action, university.id);
    return r.all || r.departmentIds.size > 0;
  });
  const safe = (p: Promise<number>) =>
    p.catch((e) => {
      console.error("An Admissions queue count failed", e);
      return 0;
    });
  const [modCounts, seat, sw] = await Promise.all([
    Promise.all(mods.map((q) => safe(q.count(ctx)))),
    core.seat ? safe(listEnrolmentRequests(actor).then((r) => r.length)) : null,
    core.switch ? safe(listSwitchRequests(actor).then((r) => r.length)) : null,
  ]);
  const out: QueueInfo[] = mods.map((q, i) => ({ key: q.key, label: q.label, order: q.order, count: modCounts[i], module: q }));
  if (seat !== null) out.push({ key: "seat", label: "Asked for a seat", order: 300, count: seat, module: null });
  if (sw !== null) out.push({ key: "switch", label: "Asked to switch batch", order: 400, count: sw, module: null });
  return out.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
}

/** How many wait across every queue this person sees: the People rail badge. */
export async function admissionsWaiting(ctx: SlotContext): Promise<number> {
  return (await queuesFor(ctx)).reduce((n, q) => n + q.count, 0);
}
