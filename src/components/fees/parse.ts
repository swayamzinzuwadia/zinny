/**
 * Fee rule forms, read into the shapes src/server/services/fee-rules.ts checks. Amounts are
 * typed in rupees and percents as people write them; they leave here as paise and basis
 * points. Anything unreadable becomes a value the service refuses with a sentence.
 */
const text = (d: FormData, k: string) => String(d.get(k) ?? "").trim();
const on = (d: FormData, k: string) => d.get(k) === "on" || d.get(k) === "true";
/** A whole number, or NaN for the service to refuse. */
const whole = (d: FormData, k: string) => {
  const t = text(d, k).replace(/,/g, "");
  return t === "" ? 0 : /^\d+$/.test(t) ? Number(t) : Number.NaN;
};
/** Rupees (with paise) to paise. */
export const paiseOf = (v: string) => {
  const t = v.replace(/[,₹\s]/g, "");
  if (t === "") return 0;
  return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : Number.NaN;
};
/** "12.5" percent to 1250 basis points. */
export const bpOf = (v: string) => {
  const t = v.replace(/[%\s]/g, "");
  if (t === "") return 0;
  return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : Number.NaN;
};

export function remindersFrom(d: FormData) {
  const daysBefore = text(d, "daysBefore")
    .split(/[,\s]+/)
    .filter(Boolean)
    .map((x) => (/^\d+$/.test(x) ? Number(x) : Number.NaN));
  return { on: on(d, "remindersOn"), daysBefore, onDueDate: on(d, "onDueDate"), everyDaysAfter: whole(d, "everyDaysAfter"), maxAfter: whole(d, "maxAfter") };
}

export function lateFeesFrom(d: FormData) {
  const cap = text(d, "capRupees");
  return {
    on: on(d, "lateFeesOn"),
    graceDays: whole(d, "graceDays"),
    kind: text(d, "kind") === "percent" ? "percent" : "flat",
    flatPaise: paiseOf(text(d, "flatRupees")),
    percentBp: bpOf(text(d, "percent")),
    repeatDays: whole(d, "repeatDays"),
    capPaise: cap === "" ? null : paiseOf(cap),
  };
}

export function limitsFrom(d: FormData) {
  return { maxInstalments: whole(d, "maxInstalments"), minInstalmentPaise: paiseOf(text(d, "minInstalmentRupees")), maxConcessionBp: bpOf(text(d, "maxConcessionPercent")) };
}

/** Parts sent by the parts editor as JSON: [{ percent: "40", afterDays: "0" }, …]. */
export function partsFrom(d: FormData) {
  let raw: unknown;
  try {
    raw = JSON.parse(text(d, "parts") || "[]");
  } catch {
    raw = [];
  }
  return (Array.isArray(raw) ? raw : []).map((p: { percent?: unknown; afterDays?: unknown }) => ({
    shareBp: bpOf(String(p?.percent ?? "")),
    afterDays: /^\d+$/.test(String(p?.afterDays ?? "").trim()) ? Number(String(p.afterDays).trim()) : Number.NaN,
  }));
}

/** A concession's value: percent or rupees, by its kind. */
export function concessionFrom(d: FormData) {
  const kind = text(d, "kind") === "flat" ? "flat" : "percent";
  // The form has a pair of fields for each kind ("defaultValue-percent"); plain names also work.
  const field = (k: string) => (d.has(`${k}-${kind}`) ? text(d, `${k}-${kind}`) : text(d, k));
  const value = (k: string) => (kind === "percent" ? bpOf(field(k)) : paiseOf(field(k)));
  return { name: text(d, "name"), kind, defaultValue: value("defaultValue"), maxValue: value("maxValue") };
}

export type RuleGroup = "reminders" | "lateFees" | "limits";

/**
 * One group of an institute's own rules from its form: `group` names it, `mode` is
 * "zinny" (follow Zinny's default: null) or "own" (the values in the form).
 */
export function institutePatchFrom(d: FormData): Partial<Record<RuleGroup, unknown>> {
  const group = text(d, "group");
  const own = text(d, "mode") === "own";
  if (group === "reminders") return { reminders: own ? remindersFrom(d) : null };
  if (group === "lateFees") return { lateFees: own ? lateFeesFrom(d) : null };
  if (group === "limits") return { limits: own ? limitsFrom(d) : null };
  return {};
}

export const RULE_GROUP_NAME: Record<RuleGroup, string> = { reminders: "Reminders", lateFees: "Late fees", limits: "Limits" };
