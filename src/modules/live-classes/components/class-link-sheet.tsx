"use client";

import type { FormAction } from "@/components/forms";
import { Sheet, SheetBody, SheetClose, SheetFooter, SheetForm } from "@/components/sheet";
import { DateField, Field, Input, Notice, Select } from "@/components/ui";
import { CLASS_LINK } from "../links";

/** A batch whose class can get its own link. */
export type ClassLinkBatch = { id: string; label: string };

/**
 * Set a link for one class (admin redesign 4.4, from Create): the batch, the day and the link,
 * saved as that class's own link, so a class three weeks away gets its link without finding it
 * on the timetable first. The batch's other classes keep the batch's link. Opened through the
 * address (`?sheet=class-link`) on Live classes › Today; `batch=<id>` starts it on that batch.
 */
export function ClassLinkSheet({ uni, batches, batch, tomorrow, today, action }: { uni: string; batches: ClassLinkBatch[]; batch?: string; today: string; tomorrow: string; action: FormAction }) {
  if (batches.length === 0)
    return (
      <Sheet id={CLASS_LINK} title="Set a link for one class" size="simple">
        <SheetBody>
          <Notice tone="neutral">There is no running batch you can change. A class link belongs to a batch&apos;s class.</Notice>
        </SheetBody>
        <SheetFooter>
          <SheetClose variant="primary">Close</SheetClose>
        </SheetFooter>
      </Sheet>
    );
  return (
    <Sheet id={CLASS_LINK} title="Set a link for one class" size="simple" description="Students join this class here. The batch's other classes keep the batch's link.">
      <SheetForm action={action} submitLabel="Save link for this class" pendingText="Saving…">
        <input type="hidden" name="uni" value={uni} />
        <Field label="Batch">
          <Select name="batchId" defaultValue={batches.some((b) => b.id === batch) ? batch : batches[0].id} required>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Day of the class" hint="If the batch meets twice that day, the link goes on the first class; set the other from its page.">
          <DateField name="date" defaultValue={tomorrow} min={today} required />
        </Field>
        <Field label="Link for this class">
          <Input name="meetingUrl" type="url" placeholder="https://meet.google.com/…" autoComplete="off" required />
        </Field>
      </SheetForm>
    </Sheet>
  );
}
