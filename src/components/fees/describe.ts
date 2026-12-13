import type { ConcessionType, LateFees, Limits, Reminders, TemplatePart } from "@/server/core";

/** "₹18,000", "₹1,250.50". */
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
/** "12.5%" from basis points. */
export const percent = (bp: number) => `${(bp / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}%`;

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const listed = (words: string[]) => (words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

/** "40% at once, 30% after 30 days and 30% after 60 days" */
export function describeParts(parts: TemplatePart[]): string {
  if (parts.length === 1 && parts[0].afterDays === 0) return "The whole fee at once";
  return listed(parts.map((p) => `${percent(p.shareBp)} ${p.afterDays === 0 ? "at once" : `after ${days(p.afterDays)}`}`));
}

/** "3 days before, on the day, then every 7 days, at most 3 times" */
export function describeReminders(r: Reminders): string {
  if (!r.on) return "No reminders";
  const parts: string[] = [];
  if (r.daysBefore.length) parts.push(`${listed(r.daysBefore.map(String))} ${r.daysBefore.length === 1 && r.daysBefore[0] === 1 ? "day" : "days"} before`);
  if (r.onDueDate) parts.push("on the day");
  if (r.everyDaysAfter > 0 && r.maxAfter > 0) parts.push(`then every ${days(r.everyDaysAfter)}, at most ${r.maxAfter} ${r.maxAfter === 1 ? "time" : "times"}`);
  return parts.length ? parts.join(", ").replace(/^./, (c) => c.toUpperCase()) : "On, but no day is set";
}

/** "₹500 after 7 days of grace, once, up to ₹2,000" */
export function describeLateFees(l: LateFees): string {
  if (!l.on) return "No late fees";
  const what = l.kind === "flat" ? rupees(l.flatPaise) : `${percent(l.percentBp)} of what is overdue`;
  const when = l.graceDays > 0 ? ` after ${days(l.graceDays)} of grace` : " from the day after the due date";
  const again = l.repeatDays > 0 ? `, again every ${days(l.repeatDays)}` : ", once";
  const cap = l.capPaise != null ? `, up to ${rupees(l.capPaise)}` : "";
  return `${what}${when}${again}${cap}`;
}

/** "At most 12 instalments of at least ₹1,000; concessions up to 100%" */
export function describeLimits(l: Limits): string {
  return `At most ${l.maxInstalments} ${l.maxInstalments === 1 ? "instalment" : "instalments"}${l.minInstalmentPaise > 0 ? ` of at least ${rupees(l.minInstalmentPaise)}` : ""}; concessions up to ${percent(l.maxConcessionBp)} of a fee`;
}

/** "10% usually, at most 25% of the fee" or "₹2,000 usually, at most ₹5,000" */
export const describeConcession = (c: Pick<ConcessionType, "kind" | "defaultValue" | "maxValue">) =>
  c.kind === "percent" ? `${percent(c.defaultValue)} usually, at most ${percent(c.maxValue)} of the fee` : `${rupees(c.defaultValue)} usually, at most ${rupees(c.maxValue)}`;
