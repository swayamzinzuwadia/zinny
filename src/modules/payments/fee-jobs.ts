/**
 * The daily fee job (v2 fees, part 4), run once per institute as its system actor. It follows
 * the rules in force at the institute that day (`feeRulesFor`), so a change in /platform/fees
 * or in the institute's own Fee rules applies from the next run.
 *
 *  - Reminders: on each of the days before a due date, on the day, and every so many days
 *    after it, at most the number allowed. One notification per due per day, only to a
 *    student who still belongs here.
 *  - Late fees: once a due is past its days of grace, a fixed amount or a percent of what is
 *    overdue, charged once or again every so many days, never above the most allowed. A late
 *    fee staff waived stops further charges on that due. Every charge is audited.
 *
 * Only students who still belong here (a live student or alumni role) are reminded or charged:
 * someone marked as left keeps what they owed, and nothing more is added.
 *
 * Missed days catch up: a reminder that was due while the job didn't run is sent on the next
 * run, and late fees owed for the days missed are charged then (still within the most).
 */
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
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

/** The late fee a due should carry by today, by the rules: how many charges, and the total (never above the most). */
export function lateFeeOwed(due: Pick<Due, "dueOn" | "amountPaise" | "concessionPaise">, today: string, l: LateFees): { charges: number; totalPaise: number } {
  if (!l.on) return { charges: 0, totalPaise: 0 };
  const late = daysBetween(due.dueOn, today);
  if (late <= l.graceDays) return { charges: 0, totalPaise: 0 };
  const charges = l.repeatDays > 0 ? 1 + Math.floor((late - l.graceDays - 1) / l.repeatDays) : 1;
  const each = l.kind === "flat" ? l.flatPaise : Math.round(((due.amountPaise - due.concessionPaise) * l.percentBp) / 10_000);
  const total = charges * each;
  return { charges, totalPaise: l.capPaise == null ? total : Math.min(total, l.capPaise) };
}

export type FeeDayResult = { reminded: number; charged: number; lateFeePaise: number };

/** One day's reminders and late fees at this institute. */
export async function runFeeDuesDaily(actor: Actor, now = new Date()): Promise<FeeDayResult> {
  const rules = await feeRulesFor(uni(actor));
  if (!rules.reminders.on && !rules.lateFees.on) return { reminded: 0, charged: 0, lateFeePaise: 0 };
  return withTenant(actor, async (tx) => {
    const today = todayIn((await universityRow(tx)).timezone, now);
    // Locked, so staff recording a payment meanwhile wait for this run and see its late fee.
    const open = await tx.select().from(payFeeDues).where(eq(payFeeDues.status, "open")).for("update");
    const members = new Set(
      (
        await tx
          .select({ userId: roleAssignments.userId })
          .from(roleAssignments)
          .where(
            and(
              eq(roleAssignments.universityId, uni(actor)),
              isNull(roleAssignments.revokedAt),
              or(isNull(roleAssignments.endsAt), sql`${roleAssignments.endsAt} > now()`),
              inArray(roleAssignments.role, ["student", "alumni"]),
            ),
          )
      ).map((r) => r.userId),
    );
    const out: FeeDayResult = { reminded: 0, charged: 0, lateFeePaise: 0 };
    for (let due of open) {
      if (!members.has(due.userId)) continue;
      // Late fees first, so a reminder sent today says the amount with them.
      if (!due.lateFeeWaivedAt) {
        const owed = lateFeeOwed(due, today, rules.lateFees);
        const add = owed.totalPaise - due.lateFeePaise;
        if (owed.charges > due.lateFeesCharged && add > 0) {
          const [after] = await tx
            .update(payFeeDues)
            .set({ lateFeePaise: owed.totalPaise, lateFeesCharged: owed.charges, lastLateFeeOn: today, updatedAt: new Date() })
            .where(eq(payFeeDues.id, due.id))
            .returning();
          await audit(tx, actor, "fees.late_fee", "pay_fee_due", due.id, {
            userId: due.userId,
            before: { lateFeePaise: due.lateFeePaise, charges: due.lateFeesCharged },
            after: { lateFeePaise: owed.totalPaise, charges: owed.charges },
            rules: rules.lateFees,
            source: rules.source.lateFees,
          });
          out.charged++;
          out.lateFeePaise += add;
          due = after;
        }
      }
      const kind = reminderToday(due, today, rules.reminders);
      if (kind) {
        await sendDueReminderTx(tx, actor, due, today, { afterDueDate: kind === "after" });
        out.reminded++;
      }
    }
    return out;
  });
}
