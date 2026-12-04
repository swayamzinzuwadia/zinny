"use client";

import { useActionState, useRef } from "react";
import type { FormAction } from "@/components/forms";
import { Select, cx } from "@/components/ui";

type Batch = { id: string; label: string; timings: string };

/**
 * The one choice for a website course: a batch, or "Ask me each time". Choosing saves at
 * once; there is nothing else to press. A course nobody has chosen for yet is gold.
 */
export function CourseChoice({ uni, courseId, name, value, batches, action }: { uni: string; courseId: string; name: string; value: string; batches: Batch[]; action: FormAction }) {
  const [state, formAction, pending] = useActionState(action, null);
  const form = useRef<HTMLFormElement>(null);
  const isNew = value === "";
  return (
    <form ref={form} action={formAction} className="min-w-0">
      <input type="hidden" name="uni" value={uni} />
      <input type="hidden" name="courseId" value={courseId} />
      {/* Keyed by the saved choice: React resets a form after its action, which would put the
          dropdown back on the choice it was first drawn with, not the one just saved. */}
      <Select
        key={value}
        name="choice"
        defaultValue={value}
        aria-label={`Where students of ${name} go`}
        disabled={pending}
        onChange={() => form.current?.requestSubmit()}
        className={cx("h-12 rounded-xl", isNew && "border-gold/60 bg-gold-soft text-gold-strong")}
      >
        {isNew && (
          <option value="" disabled>
            Choose a batch
          </option>
        )}
        <option value="ask">Ask me each time</option>
        <optgroup label="Put in">
          {batches.map((b) => (
            <option key={b.id} value={b.id}>
              {`Put in ${b.label}`}
            </option>
          ))}
        </optgroup>
      </Select>
      <p aria-live="polite" className={cx("mt-1.5 min-h-[18px] text-[12.5px]", state?.error ? "text-danger" : "text-muted")}>
        {pending ? "Saving…" : (state?.error ?? state?.ok ?? "")}
      </p>
    </form>
  );
}
