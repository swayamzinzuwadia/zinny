"use client";

import { useState } from "react";
import type { FormAction } from "@/components/forms";
import { Sheet, SheetBody, SheetClose, SheetFooter, SheetForm } from "@/components/sheet";
import { ButtonLink, DateField, Field, Input, Select, TimeField } from "@/components/ui";
import { EXTRA_CLASS } from "../links";

/** A batch the extra class may be for, with its usual class time to start from. */
export type ExtraClassBatch = { id: string; label: string; startTime: string | null; endTime: string | null };

/**
 * Add an extra class (admin redesign 4.4), in a sheet on Live classes' pages, so people stay in
 * Live classes: the batch, the day, the times (from the batch's usual time) and a note for its
 * students. Home's quick form posts to the same action. Opened through the address
 * (`?sheet=extra-class`), also from Create; `batch=<id>` there (the timetable's own filter)
 * starts it on that batch. With no batch to add it to, it says what to do first.
 */
export function ExtraClassSheet({
  uni,
  batches,
  today,
  tomorrow,
  batch,
  action,
  newBatchHref,
}: {
  uni: string;
  batches: ExtraClassBatch[];
  today: string;
  tomorrow: string;
  batch?: string;
  action: FormAction;
  /** Live classes › Batches' New batch, for someone who may add one. */
  newBatchHref: string | null;
}) {
  if (batches.length === 0)
    return (
      <Sheet id={EXTRA_CLASS} title="Add an extra class" size="simple">
        <SheetBody>
          <p data-extra-first className="text-body text-muted">
            Add a running batch before adding an extra class. An extra class belongs to a batch.
          </p>
          {newBatchHref && (
            <div className="mt-4">
              <ButtonLink href={newBatchHref} icon="add">
                New batch
              </ButtonLink>
            </div>
          )}
        </SheetBody>
        <SheetFooter>
          <SheetClose>Close</SheetClose>
        </SheetFooter>
      </Sheet>
    );
  return (
    <Sheet id={EXTRA_CLASS} title="Add an extra class" description="Its students are told straight away, in Zinny and by email.">
      <SheetForm action={action} submitLabel="Add extra class and tell students" pendingText="Adding…">
        <input type="hidden" name="uni" value={uni} />
        <ExtraClassFields batches={batches} today={today} tomorrow={tomorrow} batch={batch} />
      </SheetForm>
    </Sheet>
  );
}

function ExtraClassFields({ batches, today, tomorrow, batch }: { batches: ExtraClassBatch[]; today: string; tomorrow: string; batch?: string }) {
  const [batchId, setBatchId] = useState(batches.some((b) => b.id === batch) ? batch! : batches[0].id);
  const chosen = batches.find((b) => b.id === batchId) ?? batches[0];
  return (
    <>
      <Field label="Batch">
        <Select name="batchId" value={batchId} onChange={(e) => setBatchId(e.target.value)} required>
          {batches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Day">
        <DateField name="date" defaultValue={tomorrow} min={today} required />
      </Field>
      {/* Keyed by batch, so the times start from the batch's usual class time. */}
      <div key={chosen.id} className="grid grid-cols-2 gap-3">
        <Field label="From">
          <TimeField name="startTime" defaultValue={chosen.startTime ?? "10:00"} required />
        </Field>
        <Field label="To">
          <TimeField name="endTime" defaultValue={chosen.endTime ?? "11:00"} required />
        </Field>
      </div>
      <Field label="Note for students (optional)">
        <Input name="note" maxLength={200} placeholder="Revision before the test" />
      </Field>
    </>
  );
}
