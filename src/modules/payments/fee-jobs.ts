/**
 * The daily fee job (v2 fees, part 4), run once per institute as its system actor. It follows
 * the rules in force at the institute that day (`feeRulesFor`), so a change in /platform/fees
 * or in the institute's own Fee rules applies from the next run.
 *
 *  - Reminders: on each of the days before a due date, on the day, and every so many days
 *    after it, at most the number allowed. One notification per due per day, only to a
 *    student who still belongs here.
 *  - Late fees: once a due is past its days of grace, a fixed amount or a percent of what is
 *    overdue, charged once, or again each time the set number of days has passed since the
 *    last charge. One charge per run at most, at the rate in force that day: turning late fees
 *    on or changing them never charges for days already past, and charges already made keep
 *    their amount. A charge never takes the late fee above the most in force then. A late fee
 *    staff waived stops further charges on that due, and so does a concession that covers the
 *    instalment's amount. Every charge is audited with the rules it followed.
 *
 * Only students who still belong here (a live student or alumni role) are reminded or charged:
 * someone marked as left keeps what they owed, and nothing more is added.
 *
 * Each due is handled in its own short transaction, skipping one staff are changing right
 * then (the next run gets it), so a problem with one never holds back the rest. Reminders
 * before and on the due date go on those days only; one missed then is not sent late.
 * Reminders after the due date catch up on the next run.
 */
import { and, eq, sql } from "drizzle-orm";
import { roleAssignments } from "@/db/schema";
import { audit, feeRulesFor, todayIn, withTenant, type Actor, type LateFees, type Reminders } from "@/server/core";
import { sendDueReminderTx } from "./fee-dues";
import { uni, universityRow } from "./internal";
import { payFeeDues } from "./schema";

type Due = typeof payFeeDues.$inferSelect;

/** Whole days from `a` to `b` ("YYYY-MM-DD"): positive when b is later. */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Whether a reminder is due today for this due, by the rules. Returns "before", "on", "after" or null. */
export function reminderToday(due: Pick<Due, "dueOn" | "lastRemindedOn" | "remindersAfter">, today: string, r: Reminders): "before" | "on" | "after" | null {
  if (!r.on || due.lastRemindedOn === today) return null;
  const until = daysBetween(today, due.dueOn);
  if (until > 0) return r.daysBefore.includes(until) ? "before" : null;
  if (until === 0) return r.onDueDate ? "on" : null;
  if (r.everyDaysAfter <= 0 || due.remindersAfter >= r.maxAfter) return null;
  const late = -until;
  if (late < r.everyDaysAfter) return null;
  // Every so many days after: the next one is due that many days after the last one sent after the due date.
  const since = due.lastRemindedOn && due.lastRemindedOn > due.dueOn ? daysBetween(due.lastRemindedOn, today) : late;
  return since >= r.everyDaysAfter ? "after" : null;
}

/**
 * The late fee to add to a due today, by the rules in force: nothing before the grace days
 * are over; the first charge then; another only when the set number of days has passed since
 * the last one. Never above the most (a lower most later doesn't take back what was charged).
 */
export function nextLateFee(
  due: Pick<Due, "dueOn" | "amountPaise" | "concessionPaise" | "lateFeePaise" | "lateFeesCharged" | "lastLateFeeOn">,
  today: string,
  l: LateFees,
): number {
  if (!l.on) return 0;
  const owed = due.amountPaise - due.concessionPaise;
  if (owed <= 0) return 0;
  if (daysBetween(due.dueOn, today) <= l.graceDays) return 0;
  if (due.lateFeesCharged > 0) {
    if (l.repeatDays <= 0 || !due.lastLateFeeOn || daysBetween(due.lastLateFeeOn, today) < l.repeatDays) return 0;
  }
  const each = l.kind === "flat" ? l.flatPaise : Math.round((owed * l.percentBp) / 10_000);
  const room = l.capPaise == null ? each : Math.max(0, l.capPaise - due.lateFeePaise);
  return Math.min(each, room);
}

export type FeeDayResult = { reminded: number; charged: number; lateFeePaise: number };

/** One day's reminders and late fees at this institute. */
export async function runFeeDuesDaily(actor: Actor, now = new Date()): Promise<FeeDayResult> {
  const rules = await feeRulesFor(uni(actor));
  const out: FeeDayResult = { reminded: 0, charged: 0, lateFeePaise: 0 };
  if (!rules.reminders.on && !rules.lateFees.on) return out;
  const { today, ids } = await withTenant(actor, async (tx) => {
    const day = todayIn((await universityRow(tx)).timezone, now);
    // Students who still belong here: a live student or alumni role.
    const open = await tx
      .select({ id: payFeeDues.id })
      .from(payFeeDues)
      .where(
        and(
          eq(payFeeDues.status, "open"),
          sql`exists (select 1 from ${roleAssignments} r where r.user_id = ${payFeeDues.userId} and r.university_id = ${payFeeDues.universityId}
                and r.revoked_at is null and (r.ends_at is null or r.ends_at > now()) and r.role in ('student', 'alumni'))`,
        ),
      );
    return { today: day, ids: open.map((d) => d.id) };
  });
  for (const id of ids) {
    try {
      await withTenant(actor, async (tx) => {
        // Skip one staff are changing right now; the next run gets it.
        const [locked] = await tx.select().from(payFeeDues).where(and(eq(payFeeDues.id, id), eq(payFeeDues.status, "open"))).for("update", { skipLocked: true });
        if (!locked) return;
        let due = locked;
        // Late fees first, so a reminder sent today says the amount with them.
        const add = due.lateFeeWaivedAt ? 0 : nextLateFee(due, today, rules.lateFees);
        if (add > 0) {
          const [after] = await tx
            .update(payFeeDues)
            .set({ lateFeePaise: due.lateFeePaise + add, lateFeesCharged: due.lateFeesCharged + 1, lastLateFeeOn: today, updatedAt: new Date() })
            .where(eq(payFeeDues.id, due.id))
            .returning();
          await audit(tx, actor, "fees.late_fee", "pay_fee_due", due.id, {
            userId: due.userId,
            before: { lateFeePaise: due.lateFeePaise, charges: due.lateFeesCharged },
            after: { lateFeePaise: after.lateFeePaise, charges: after.lateFeesCharged },
            rules: rules.lateFees,
            source: rules.source.lateFees,
          });
          out.charged++;
          out.lateFeePaise += add;
          due = after;
        }
        const kind = reminderToday(due, today, rules.reminders);
        if (kind) {
          await sendDueReminderTx(tx, actor, due, today, { afterDueDate: kind === "after" });
          out.reminded++;
        }
      });
    } catch (e) {
      // One due's problem doesn't hold back the others; the job's log says which.
      console.error(`payments.fee-dues: due ${id} at ${uni(actor)} failed`, e);
    }
  }
  return out;
}
