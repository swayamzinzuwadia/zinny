"use client";

import { SubmitButton, type FormAction } from "@/components/forms";
import { PlaceForm } from "./place-form";

export type PickerBatch = { id: string; label: string; timings: string; seatsLeft: number; blocked: string | null };

/** Every batch this student could be placed in, each with its own button. A batch that is full, or clashes with one they are in, is listed with the reason and can't be chosen. */
export function BatchPicker({ uni, arrivalKey, batches, action }: { uni: string; arrivalKey: string; batches: PickerBatch[]; action: FormAction }) {
  return (
    <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface">
      {batches.map((b) => (
        <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
          <div className="min-w-0">
            <div className="text-[14px] font-medium">{b.label}</div>
            <div className="text-[13px] text-muted">
              {b.timings} · {b.blocked ?? `${b.seatsLeft} ${b.seatsLeft === 1 ? "seat" : "seats"} free`}
            </div>
          </div>
          {!b.blocked && (
            <PlaceForm action={action}>
              <input type="hidden" name="uni" value={uni} />
              <input type="hidden" name="key" value={arrivalKey} />
              <input type="hidden" name="batchId" value={b.id} />
              <SubmitButton variant="secondary" size="sm" icon="check" pendingText="Placing…">
                Place here
              </SubmitButton>
            </PlaceForm>
          )}
        </li>
      ))}
    </ul>
  );
}
