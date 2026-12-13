"use client";

import Form from "next/form";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { FormAction } from "@/components/forms";
import { formatDate, formatRange } from "@/components/format";
import { Sheet, SheetBody, SheetClose, SheetFooter, SheetForm } from "@/components/sheet";
import { ButtonLabel, DateField, Field, Input, Notice, actionClass, cx } from "@/components/ui";
import { SubmitButton } from "@/components/forms";
import { ADD_HOLIDAY } from "../links";

export type HolidayDraft = { from: string; to: string; reason: string; which: "all" | "departments" | "batches"; dept: string[]; batch: string[] };

export type HolidayPreviewView = {
  sentence: string;
  classes: number;
  batches: { batchId: string; label: string; classes: { date: string; startTime: string; endTime: string }[]; untouched: { date: string; why: string; oneOff?: true }[] }[];
};

/**
 * Add a holiday (admin redesign 4.4, part 8), in a sheet on Live classes › Changes and holidays
 * (also from Create): one date or a range, and a reason; which batches (every batch you manage,
 * chosen departments, or chosen batches); then a preview ("14 classes in 9 batches will be
 * cancelled. Students are told once per batch."); then Confirm. The first step is a form in the
 * address, so the server works out the preview with the same service that adds the holiday.
 */
export function HolidaySheet({
  uni,
  today,
  draft,
  preview,
  error,
  choices,
  action,
}: {
  uni: string;
  today: string;
  draft: HolidayDraft;
  preview: HolidayPreviewView | null;
  error: string | null;
  choices: { departments: { id: string; name: string }[]; batches: { id: string; label: string; departmentId: string }[] };
  action: FormAction;
}) {
  const pathname = usePathname() ?? "";
  const params = ["from", "to", "reason", "which", "dept", "batch", "step"];
  if (preview && !error)
    return (
      <Sheet id={ADD_HOLIDAY} params={params} title="Add a holiday" description="Check what it calls off, then confirm.">
        <SheetForm action={action} submitLabel="Confirm holiday" pendingText="Adding…">
          <input type="hidden" name="uni" value={uni} />
          <input type="hidden" name="from" value={draft.from} />
          <input type="hidden" name="to" value={draft.to || draft.from} />
          <input type="hidden" name="reason" value={draft.reason} />
          <input type="hidden" name="which" value={draft.which} />
          {draft.dept.map((d) => (
            <input key={d} type="hidden" name="dept" value={d} />
          ))}
          {draft.batch.map((b) => (
            <input key={b} type="hidden" name="batch" value={b} />
          ))}
          <div className="rounded-card border border-line bg-surface p-4">
            <p className="text-lead font-medium text-ink">{preview.sentence}</p>
            <p className="mt-1 text-meta text-muted">
              {draft.to && draft.to !== draft.from ? `${formatDate(draft.from)} to ${formatDate(draft.to)}` : formatDate(draft.from)} · {draft.reason}
            </p>
          </div>
          <ul className="divide-y divide-line rounded-control border border-line">
            {preview.batches.map((b) => (
              <li key={b.batchId} className="px-3 py-2.5 text-body">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate font-medium">{b.label}</span>
                  <span className="shrink-0 text-meta text-muted tabular-nums">{b.classes.length === 1 ? "1 class" : `${b.classes.length} classes`}</span>
                </div>
                {b.classes.length > 0 && (
                  <p className="text-meta text-muted">{b.classes.map((c) => `${formatDate(c.date)}, ${formatRange(c.startTime, c.endTime)}`).join("; ")}</p>
                )}
                {b.untouched.map((u, i) => (
                  <p key={`${u.date}-${i}`} className="text-meta text-muted">
                    {u.oneOff ? `${formatDate(u.date)}: ${u.why}.` : `${formatDate(u.date)} stays as it is: ${u.why.charAt(0).toLowerCase()}${u.why.slice(1)}.`}
                  </p>
                ))}
              </li>
            ))}
          </ul>
          <Link scroll={false} href={`${pathname}?${new URLSearchParams([["sheet", ADD_HOLIDAY], ["from", draft.from], ["to", draft.to], ["reason", draft.reason], ["which", draft.which], ...draft.dept.map((d) => ["dept", d]), ...draft.batch.map((b) => ["batch", b])]).toString()}`} className={actionClass("Back")}>
            <ButtonLabel icon="back">Change the days or batches</ButtonLabel>
          </Link>
        </SheetForm>
      </Sheet>
    );
  return (
    <Sheet id={ADD_HOLIDAY} params={params} title="Add a holiday" description="Calls off every usual class on those days in the batches you pick. Students are told once per batch.">
      <Form action={pathname} replace scroll={false} className="flex min-h-0 flex-1 flex-col">
        <input type="hidden" name="sheet" value={ADD_HOLIDAY} />
        <input type="hidden" name="step" value="preview" />
        <SheetBody>
          {error && (
            <div role="alert" className="mb-5">
              <Notice tone="danger">{error}</Notice>
            </div>
          )}
          <div className="space-y-4">
            <HolidayFields today={today} draft={draft} choices={choices} />
          </div>
        </SheetBody>
        <SheetFooter>
          <SheetClose />
          <SubmitButton icon="view" pendingText="Working it out…">
            Preview
          </SubmitButton>
        </SheetFooter>
      </Form>
    </Sheet>
  );
}

function HolidayFields({ today, draft, choices }: { today: string; draft: HolidayDraft; choices: { departments: { id: string; name: string }[]; batches: { id: string; label: string; departmentId: string }[] } }) {
  const [which, setWhich] = useState<HolidayDraft["which"]>(draft.which);
  const options: { value: HolidayDraft["which"]; label: string; hint: string }[] = [
    { value: "all", label: "Every batch you manage", hint: `${choices.batches.length} ${choices.batches.length === 1 ? "batch" : "batches"} running or to come` },
    ...(choices.departments.length > 1 ? [{ value: "departments" as const, label: "Chosen departments", hint: "Every batch in them" }] : []),
    { value: "batches", label: "Chosen batches", hint: "Pick them below" },
  ];
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From">
          <DateField name="from" defaultValue={draft.from || today} min={today} required />
        </Field>
        <Field label="To (optional)" hint="For more than one day.">
          <DateField name="to" defaultValue={draft.to} min={today} />
        </Field>
      </div>
      <Field label="Reason" hint="Students see it with the change.">
        <Input name="reason" defaultValue={draft.reason} required minLength={2} maxLength={200} placeholder="Diwali" autoComplete="off" />
      </Field>
      <fieldset>
        <legend className="mb-1.5 block text-meta font-medium">Which batches</legend>
        <ul className="divide-y divide-line rounded-control border border-line">
          {options.map((o) => (
            <li key={o.value}>
              <label className={cx("flex cursor-pointer items-start gap-2.5 px-3 py-2.5 text-body", which === o.value && "bg-brand-tint/50")}>
                <input type="radio" name="which" value={o.value} checked={which === o.value} onChange={() => setWhich(o.value)} className="mt-1 size-4 shrink-0 accent-brand" />
                <span>
                  {o.label}
                  <span className="block text-meta text-muted">{o.hint}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      {which === "departments" && (
        <fieldset>
          <legend className="mb-1.5 block text-meta font-medium">Departments</legend>
          <div className="space-y-1.5">
            {choices.departments.map((d) => (
              <label key={d.id} className="flex items-center gap-2 text-body">
                <input type="checkbox" name="dept" value={d.id} defaultChecked={draft.dept.includes(d.id)} className="size-4 accent-brand" />
                {d.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {which === "batches" && (
        <fieldset>
          <legend className="mb-1.5 block text-meta font-medium">Batches</legend>
          <div className="max-h-72 space-y-1.5 overflow-y-auto">
            {choices.batches.map((b) => (
              <label key={b.id} className="flex items-start gap-2 text-body">
                <input type="checkbox" name="batch" value={b.id} defaultChecked={draft.batch.includes(b.id)} className="mt-0.5 size-4 shrink-0 accent-brand" />
                <span className="min-w-0">{b.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </>
  );
}
