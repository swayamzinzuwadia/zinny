"use client";

import { useMemo, useRef, useState } from "react";
import { ActionForm, SubmitButton, type FormAction } from "@/components/forms";
import { formatMoney } from "@/components/format";
import { ButtonLabel, DateField, Field, Input, Select, actionClass, cx, inputClass } from "@/components/ui";
import { useLeaving } from "@/components/fees/use-leaving";
import "@/components/fees/fees-motion.css";

type Template = { id: string; name: string; parts: { shareBp: number; afterDays: number }[] };
type CourseChoice = { id: string; title: string; pricePaise: number; gstRateBp: number; batches: { id: string; name: string; startDate: string }[] };
type Limits = { maxInstalments: number; minInstalmentPaise: number };
type Row = { key: number; amount: string; afterDays: string; dueOn: string };

export type PlanEditorProps = {
  action: FormAction;
  courses: CourseChoice[];
  templates: Template[];
  limits: Limits;
  gstEnabled: boolean;
  /** Changing an existing plan: its course and batch stay. */
  plan?: { id: string; courseId: string; batchId: string | null; feePaise: number; schedule: "after_seat" | "dates"; instalments: { amountPaise: number; afterDays: number | null; dueOn: string | null }[] };
  /** A new plan started from a course or batch page. */
  preset?: { courseId?: string; batchId?: string };
};

const rupeesText = (paise: number) => String(paise / 100);
const toPaise = (v: string) => {
  const t = v.replace(/[,₹\s]/g, "");
  return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : Number.NaN;
};
/** A payment form: paise when there are some ("₹3,540.50"), as format.ts writes money. */
const inr = (paise: number) => formatMoney(paise, { paise: paise % 100 !== 0 });

/** Splits a fee by a template's shares; rounding goes on the first instalment (as the server does). */
function split(feePaise: number, parts: Template["parts"]) {
  const amounts = parts.map((p) => Math.floor((feePaise * p.shareBp) / 10_000));
  if (amounts.length) amounts[0] += feePaise - amounts.reduce((n, a) => n + a, 0);
  return amounts;
}

/**
 * The fee plan form: course and batch, the fee, and its instalments, started from a
 * template or set by hand. The total and the limits show as they are typed; the server
 * checks everything again. Posts one JSON field, `plan`.
 */
export function FeePlanEditor({ action, courses, templates, limits, gstEnabled, plan, preset }: PlanEditorProps) {
  const editing = !!plan;
  const [courseId, setCourseId] = useState(plan?.courseId ?? preset?.courseId ?? "");
  const [batchId, setBatchId] = useState(plan?.batchId ?? preset?.batchId ?? "");
  const course = courses.find((c) => c.id === courseId);
  const [fee, setFee] = useState(plan ? rupeesText(plan.feePaise) : course && course.pricePaise > 0 ? rupeesText(course.pricePaise) : "");
  const [feeTouched, setFeeTouched] = useState(editing);
  const [schedule, setSchedule] = useState<"after_seat" | "dates">(plan?.schedule ?? "after_seat");
  const [templateId, setTemplateId] = useState<string>("");
  const [usedTemplate, setUsedTemplate] = useState<string | null>(null);
  const next = useRef(1000);
  const [rows, setRows] = useState<Row[]>(() =>
    plan
      ? plan.instalments.map((x, i) => ({ key: i, amount: rupeesText(x.amountPaise), afterDays: x.afterDays == null ? "" : String(x.afterDays), dueOn: x.dueOn ?? "" }))
      : [{ key: 0, amount: course && course.pricePaise > 0 ? rupeesText(course.pricePaise) : "", afterDays: "0", dueOn: "" }],
  );
  // Rows that just arrived (an added one, or a template's) settle in.
  const [arrived, setArrived] = useState<number[]>([]);
  const { leaving, leave } = useLeaving((key) => setRows((rs) => rs.filter((x) => x.key !== key)));
  const live = rows.filter((r) => !leaving.includes(r.key));

  const feePaise = toPaise(fee);
  const total = live.reduce((n, r) => n + (Number.isFinite(toPaise(r.amount)) ? toPaise(r.amount) : 0), 0);
  const problems = useMemo(() => {
    const out: string[] = [];
    if (live.length > limits.maxInstalments) out.push(`At most ${limits.maxInstalments} ${limits.maxInstalments === 1 ? "instalment" : "instalments"}.`);
    if (live.length > 1 && limits.minInstalmentPaise > 0 && live.some((r) => toPaise(r.amount) < limits.minInstalmentPaise)) out.push(`Each instalment at least ${inr(limits.minInstalmentPaise)}.`);
    return out;
  }, [live, limits]);

  function pickCourse(id: string) {
    setCourseId(id);
    setBatchId("");
    if (schedule === "dates") setSchedule("after_seat");
    const c = courses.find((x) => x.id === id);
    if (c && !feeTouched && c.pricePaise > 0) {
      setFee(rupeesText(c.pricePaise));
      if (rows.length === 1) setRows([{ ...rows[0], amount: rupeesText(c.pricePaise) }]);
    }
  }
  function useTemplate() {
    const t = templates.find((x) => x.id === templateId);
    if (!t || !Number.isFinite(feePaise) || feePaise <= 0) return;
    const amounts = split(feePaise, t.parts);
    setSchedule("after_seat");
    const fresh = t.parts.map((p, i) => ({ key: next.current++, amount: rupeesText(amounts[i]), afterDays: String(p.afterDays), dueOn: "" }));
    setRows(fresh);
    setArrived(fresh.map((r) => r.key));
    setUsedTemplate(t.id);
  }
  function addRow() {
    const last = live[live.length - 1];
    const left = Number.isFinite(feePaise) ? Math.max(0, feePaise - total) : 0;
    const key = next.current++;
    const lastDays = last ? Number(last.afterDays) : Number.NaN;
    setRows((rs) => [...rs, { key, amount: left > 0 ? rupeesText(left) : "", afterDays: last && last.afterDays !== "" && Number.isFinite(lastDays) ? String(lastDays + 30) : "", dueOn: "" }]);
    setArrived([key]);
  }
  const set = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const payload = JSON.stringify({
    id: plan?.id ?? null,
    courseId,
    batchId: batchId || null,
    fee,
    schedule,
    templateId: usedTemplate,
    instalments: live.map((r) => ({ amount: r.amount, afterDays: r.afterDays, dueOn: r.dueOn })),
  });
  const matches = Number.isFinite(feePaise) && feePaise > 0 && total === feePaise;

  return (
    <ActionForm action={action} resetOnSuccess={false} className="space-y-6">
      <input type="hidden" name="plan" value={payload} />
      <section className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Course">
            <Select value={courseId} onChange={(e) => pickCourse(e.target.value)} disabled={editing} required>
              <option value="" disabled>
                Choose a course
              </option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="For" hint="A batch's own plan wins over the course's">
            <Select
              value={batchId}
              onChange={(e) => {
                setBatchId(e.target.value);
                if (!e.target.value && schedule === "dates") setSchedule("after_seat");
              }}
              disabled={editing || !course}
            >
              <option value="">Every batch of the course</option>
              {(course?.batches ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Fee before GST (₹)"
            hint={course ? (course.gstRateBp > 0 ? `Plus ${course.gstRateBp / 100}% GST, the course's rate` : gstEnabled ? "The course has no GST" : "Your institute doesn't charge GST") : undefined}
          >
            <Input
              inputMode="decimal"
              value={fee}
              onChange={(e) => {
                setFee(e.target.value);
                setFeeTouched(true);
              }}
              required
            />
          </Field>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lead font-medium">Instalments</h2>
        {templates.length > 0 && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1 sm:max-w-sm">
              <Field label="Start from a template">
                <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                  <option value="" disabled>
                    Choose a template
                  </option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <button type="button" onClick={useTemplate} disabled={!templateId || !matchesFee(feePaise)} className={actionClass("Use template", "md")}>
              <ButtonLabel icon="copy">Use template</ButtonLabel>
            </button>
          </div>
        )}
        <div role="radiogroup" aria-label="When instalments fall due" className="flex flex-wrap gap-2">
          {(
            [
              ["after_seat", "Days after the student's seat"],
              ["dates", "On fixed dates"],
            ] as const
          ).map(([value, label]) => {
            // Fixed dates are for one batch: a whole course's later batches would owe everything on day one.
            const off = value === "dates" && !batchId;
            return (
              <label
                key={value}
                className={cx(
                  "flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-body transition-colors",
                  off ? "cursor-not-allowed border-line opacity-60" : "cursor-pointer",
                  schedule === value ? "border-brand bg-brand-soft/50 font-medium" : !off && "border-line hover:border-brand/40",
                )}
              >
                <input type="radio" name="scheduleChoice" checked={schedule === value} disabled={off} onChange={() => setSchedule(value)} className="h-4 w-4 accent-brand" />
                {label}
              </label>
            );
          })}
        </div>
        {!batchId && <p className="-mt-2 text-caption text-muted">Fixed dates are for one batch. Pick a batch above to use them.</p>}
        <ol className="space-y-2">
          {rows.map((r, i) => (
            <li key={r.key} className={cx("grid grid-cols-[2rem_1fr] items-end gap-3 sm:grid-cols-[2rem_1fr_1fr_auto]", arrived.includes(r.key) && "pop-in", leaving.includes(r.key) && "fee-row-leave")}>
              <span className="tabular pb-2.5 text-body text-muted">{i + 1}</span>
              <Field label="Amount (₹)">
                <input aria-label={`Instalment ${i + 1}: amount in rupees`} inputMode="decimal" value={r.amount} onChange={(e) => set(r.key, { amount: e.target.value })} className={inputClass} />
              </Field>
              <div className="col-start-2 sm:col-start-auto">
                {schedule === "after_seat" ? (
                  <Field label="Days after the seat">
                    <input aria-label={`Instalment ${i + 1}: days after the seat`} inputMode="numeric" value={r.afterDays} onChange={(e) => set(r.key, { afterDays: e.target.value })} className={inputClass} />
                  </Field>
                ) : (
                  <Field label="Falls due on">
                    <DateField aria-label={`Instalment ${i + 1}: due date`} value={r.dueOn} onChange={(e) => set(r.key, { dueOn: e.target.value })} />
                  </Field>
                )}
              </div>
              <button
                type="button"
                disabled={live.length === 1}
                onClick={() => leave(r.key)}
                className={cx(actionClass("Remove"), "col-start-2 justify-self-start sm:col-start-auto sm:mb-1")}
              >
                <ButtonLabel>Remove</ButtonLabel>
              </button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={addRow} disabled={live.length >= limits.maxInstalments} className={actionClass("Add an instalment")}>
            <ButtonLabel>Add an instalment</ButtonLabel>
          </button>
          <span aria-live="polite" className={cx("rounded-full px-2.5 py-0.5 text-meta font-medium", matches ? "bg-brand-soft text-brand-strong" : "bg-warn-soft text-warn")}>
            {matches ? `Adds up to the fee, ${inr(total)}` : `Adds up to ${inr(total)}${Number.isFinite(feePaise) && feePaise > 0 ? `; the fee is ${inr(feePaise)}` : ""}`}
          </span>
        </div>
        <p className="text-meta text-muted">
          Zinny&apos;s limits for your institute: at most {limits.maxInstalments} {limits.maxInstalments === 1 ? "instalment" : "instalments"}
          {limits.minInstalmentPaise > 0 ? `, each at least ${inr(limits.minInstalmentPaise)}` : ""}.
          {schedule === "dates" ? " A student who gets a seat after a date pays that instalment on their first day." : " The first instalment usually falls due on the day of the seat (0 days)."}
        </p>
        {problems.length > 0 && <p className="rounded-xl bg-warn-soft px-3 py-2 text-meta text-warn">{problems.join(" ")}</p>}
      </section>

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
        <SubmitButton pendingText="Saving…">{editing ? "Save fee plan" : "Add fee plan"}</SubmitButton>
        {editing && <span className="text-meta text-muted">Students already on this plan keep their dues as they are.</span>}
      </div>
    </ActionForm>
  );
}

const matchesFee = (feePaise: number) => Number.isFinite(feePaise) && feePaise > 0;
