/**
 * Collected and Revenue, one definition everywhere (admin redesign 6.11, the metric dictionary).
 * Home, Insights and Finance › Overview read these figures here, so the same name always shows the
 * same number. The payments module provides them (`ZinnyModule.moneyIn`: paid orders on every
 * channel and fees recorded at the desk); without it there is no money to show.
 */
import type { MonthMoney } from "@/contracts/module";
import { universities } from "@/db/schema";
import { eq } from "drizzle-orm";
import { assertCan, type Actor } from "../authz/engine";
import { todayIn } from "../lib/dates";
import { moneyInProvider } from "../registry";
import { withTenant } from "../tenant";

export type { MonthMoney };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const empty = (month: string): MonthMoney => ({ month, collectedPaise: 0, revenuePaise: 0, orders: 0, ordersPaise: 0 });

/** "2026-12" and "2026-03" → every month from the first to the second. */
function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while ((y < ty || (y === ty && m <= tm)) && out.length < 120) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (m === 12) {
      y += 1;
      m = 1;
    } else m += 1;
  }
  return out;
}

/** Money in for each month from `from` to `to` ("YYYY-MM", the institute's time zone), every month listed. Needs `finance.view` across the institute. */
export async function moneyByMonth(actor: Actor, months: { from: string; to: string }): Promise<MonthMoney[]> {
  assertCan(actor, "finance.view", { universityId: actor.universityId! });
  if (!MONTH.test(months.from) || !MONTH.test(months.to)) throw new Error("moneyByMonth takes months as YYYY-MM.");
  const provider = moneyInProvider();
  const got = provider ? await provider(actor, months) : [];
  const byMonth = new Map(got.map((m) => [m.month, m]));
  return monthsBetween(months.from, months.to).map((m) => byMonth.get(m) ?? empty(m));
}

/** This month's Collected and Revenue, in the institute's time zone. Needs `finance.view` across the institute. */
export async function moneyThisMonth(actor: Actor, now = new Date()): Promise<MonthMoney> {
  assertCan(actor, "finance.view", { universityId: actor.universityId! });
  const tz = await withTenant(actor, async (tx) => (await tx.select({ tz: universities.timezone }).from(universities).where(eq(universities.id, actor.universityId!)))[0]?.tz ?? "Asia/Kolkata");
  const month = todayIn(tz, now).slice(0, 7);
  return (await moneyByMonth(actor, { from: month, to: month }))[0];
}
