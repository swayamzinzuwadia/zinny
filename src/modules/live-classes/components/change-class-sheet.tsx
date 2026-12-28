"use client";

import { useState } from "react";
import type { FormAction } from "@/components/forms";
import { formatRange } from "@/components/format";
import { dayLabel } from "../day-label";
import { Sheet, SheetForm } from "@/components/sheet";
import { DateField, Field, Input, Notice, TimeField, cx } from "@/components/ui";
import { CHANGE_CLASS } from "../links";

/** A standing change of the batch, as the sheet needs it: what it did to which date, and what can still be undone. */
export type SheetChange = {
  id: string;
  date: string;
  kind: "cancelled" | "rescheduled" | "extra";
  newDate: string | null;
  startTime: string | null;
  endTime: string | null;
  note: string | null;
  takeBack: boolean;
  cancelMoved: boolean;
  whyItStays: string | null;
};

export type ChangeClassBatch = {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  /** Weekly timings (weekday 1 = Monday). */
  slots: { weekday: number; startTime: string; endTime: string }[];
  /** Timings the batch had before a change from a day: in force up to and including `until`, oldest first. */
  earlier?: { until: string; slots: { weekday: number; startTime: string; endTime: string }[] }[];
  changes: SheetChange[];
};

type Kind = "cancelled" | "rescheduled" | "extra" | "takeback" | "cancelmoved";

const hhmm = (t: string | null) => (t ?? "").slice(0, 5);
function isoWeekday(d: string) {
  const w = new Date(`${d}T00:00:00Z`).getUTCDay();
  return w === 0 ? 7 : w;
}
const day = (d: string) => dayLabel(d);

/** The batch's usual classes on a date, earliest first (none outside its dates). */
function usualOn(b: ChangeClassBatch, date: string) {
  if (!date || date < b.startDate || date > b.endDate) return [];
  const wd = isoWeekday(date);
  const inForce = (b.earlier ?? []).find((e) => date <= e.until)?.slots ?? b.slots;
  return inForce.filter((s) => s.weekday === wd).sort((x, y) => x.startTime.localeCompare(y.startTime));
}

/**
 * "Change this class" on a class page, and "Change a class" in a batch's workspace (admin
 * redesign 4.4): for any date, cancel or move that day's classes, add an extra class, or take
 * back the change that stands for it. A cancel or move takes all of the day's usual classes.
 * Students in the batch are told at once. A class moved or added on one date may overlap
 * another class of a student: it is never refused, the message names who, and their timetable
 * marks it. In the address: `?sheet=change-class&date=YYYY-MM-DD`.
 */
export function ChangeClassSheet({
  uni,
  batch,
  date,
  today,
  action,
  title = "Change a class",
  kind: firstKind,
}: {
  uni: string;
  batch: ChangeClassBatch;
  /** The day it opens on. */
  date: string;
  today: string;
  action: FormAction;
  title?: string;
  /** What it starts on; otherwise the first thing the day allows. */
  kind?: "cancelled" | "rescheduled" | "extra";
}) {
  return (
    <Sheet id={CHANGE_CLASS} params={["date", "kind"]} title={title} description="Students in this batch are told straight away, in Zinny and by email.">
      <SheetForm action={action} submitLabel="Save and tell students" pendingText="Saving…">
        <input type="hidden" name="uni" value={uni} />
        <input type="hidden" name="batchId" value={batch.id} />
        <ChangeFields batch={batch} first={date} today={today} firstKind={firstKind} />
      </SheetForm>
    </Sheet>
  );
}

function ChangeFields({ batch, first, today, firstKind }: { batch: ChangeClassBatch; first: string; today: string; firstKind?: "cancelled" | "rescheduled" | "extra" }) {
  const [date, setDate] = useState(first);
  const usual = usualOn(batch, date);
  const own = batch.changes.find((c) => c.kind !== "extra" && c.date === date);
  const movedHere = batch.changes.filter((c) => c.kind === "rescheduled" && c.newDate === date && c.date !== date);
  const extras = batch.changes.filter((c) => c.kind === "extra" && c.date === date);
  const has = usual.length > 0 || movedHere.length > 0;
  const choices: { kind: Kind; label: string; detail?: string; changeId?: string }[] = [];
  if (own) {
    const what = own.kind === "cancelled" ? "cancelled" : `moved to ${own.newDate ? day(own.newDate) : "another day"}`;
    if (own.takeBack) choices.push({ kind: "takeback", label: `Take back: classes on ${day(date)} were ${what}`, detail: "Puts the day's usual classes back.", changeId: own.id });
    if (own.cancelMoved) choices.push({ kind: "cancelmoved", label: `Cancel the class moved to ${day(own.newDate!)}`, changeId: own.id });
  }
  for (const m of movedHere) if (m.cancelMoved) choices.push({ kind: "cancelmoved", label: `Cancel the class moved here from ${day(m.date)}`, changeId: m.id });
  for (const x of extras) if (x.takeBack) choices.push({ kind: "takeback", label: `Take off the extra class, ${formatRange(hhmm(x.startTime), hhmm(x.endTime))}`, changeId: x.id });
  if (has && (!own || own.kind === "cancelled")) {
    choices.push({ kind: "cancelled", label: `Cancel classes on ${day(date)}`, detail: usual.length ? usual.map((s) => formatRange(hhmm(s.startTime), hhmm(s.endTime))).join(" and ") : undefined });
    choices.push({ kind: "rescheduled", label: `Move classes on ${day(date)}`, detail: own?.kind === "cancelled" ? "Makes up the cancelled classes on another day." : undefined });
  } else if (own?.kind === "rescheduled") {
    choices.push({ kind: "rescheduled", label: `Move the class to another day or time`, detail: `Now on ${own.newDate ? day(own.newDate) : "another day"}.` });
  }
  choices.push({ kind: "extra", label: `Add an extra class on ${day(date)}` });
  const startKind = choices.find((c) => c.kind === firstKind)?.kind ?? choices[0].kind;
  const [picked, setPicked] = useState<{ kind: Kind; changeId?: string }>({ kind: startKind, changeId: choices.find((c) => c.kind === startKind)?.changeId });
  // A new date can offer other choices: keep the kind when it is still offered.
  const current = choices.find((c) => c.kind === picked.kind && (c.changeId ?? "") === (picked.changeId ?? "")) ?? choices.find((c) => c.kind === picked.kind) ?? choices[0];
  const base = usual[0] ?? batch.slots[0];
  const start = hhmm(base?.startTime ?? "10:00");
  const end = hhmm(base?.endTime ?? "11:00");

  return (
    <>
      <p className="text-meta text-muted">{batch.label}</p>
      <Field label="Day">
        <DateField name="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </Field>
      {!has && !own && (
        <Notice tone="neutral">
          {date < batch.startDate || date > batch.endDate ? "The batch doesn't run on this day." : "The batch has no usual class on this day."} You can add an extra class.
        </Notice>
      )}
      <fieldset>
        <legend className="mb-1.5 block text-meta font-medium">What to do</legend>
        <ul className="divide-y divide-line rounded-control border border-line">
          {choices.map((c) => {
            const on = c === current;
            return (
              <li key={`${c.kind}-${c.changeId ?? ""}`}>
                <label className={cx("flex cursor-pointer items-start gap-2.5 px-3 py-2.5 text-body", on && "bg-brand-tint/50")}>
                  <input type="radio" name="choice" checked={on} onChange={() => setPicked({ kind: c.kind, changeId: c.changeId })} className="mt-1 size-4 shrink-0 accent-brand" />
                  <span className="min-w-0">
                    {c.label}
                    {c.detail && <span className="block text-meta text-muted">{c.detail}</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      <input type="hidden" name="kind" value={current.kind} />
      {current.changeId && <input type="hidden" name="changeId" value={current.changeId} />}
      {current.kind === "rescheduled" && (
        <>
          <Field label="Moved to">
            <DateField name="newDate" defaultValue={date > today ? date : today} min={today} required />
          </Field>
          <Times start={start} end={end} />
        </>
      )}
      {current.kind === "extra" && <Times start={start} end={end} />}
      {(current.kind === "cancelled" || current.kind === "rescheduled" || current.kind === "extra") && (
        <Field label="Note for students (optional)">
          <Input name="note" maxLength={200} placeholder={current.kind === "cancelled" ? "Diwali holiday" : "Revision before the test"} />
        </Field>
      )}
      {(current.kind === "rescheduled" || current.kind === "extra") && (
        <p className="text-meta text-muted">A class moved or added on one date may overlap another class of a student. It is still saved; the message says who, and their timetable marks it.</p>
      )}
    </>
  );
}

function Times({ start, end }: { start: string; end: string }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="From">
        <TimeField name="startTime" defaultValue={start} required />
      </Field>
      <Field label="To">
        <TimeField name="endTime" defaultValue={end} required />
      </Field>
    </div>
  );
}
