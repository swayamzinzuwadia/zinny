"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import type { ActionState, FormAction } from "./forms";
import { ButtonLabel, Select, Spinner, buttonClass, cx } from "./ui";

const FORM_ID = "bulk-place";

/** The tick box on each student's row, tied to the bar's form. */
export function BulkTick({ userId, name }: { userId: string; name: string }) {
  return <input type="checkbox" name="userId" value={userId} form={FORM_ID} aria-label={`Select ${name}`} className="h-4 w-4 accent-brand" />;
}

function Submit({ count, pending }: { count: number; pending: boolean }) {
  return (
    <button type="submit" disabled={pending || count === 0} data-pending={pending || undefined} aria-busy={pending || undefined} className={buttonClass("primary", "sm")}>
      {pending ? (
        <>
          <Spinner className="size-3.5" />
          Adding…
        </>
      ) : (
        <ButtonLabel>{`Add ${count} student${count === 1 ? "" : "s"} to batch`}</ButtonLabel>
      )}
    </button>
  );
}

/**
 * Bulk actions on the Students list: tick students (or all of them), pick a batch, add
 * them in one go. Students already in a batch at the same time are left out, and the
 * answer names each with the batch they clash with. The rows' tick boxes belong to this form through the `form` attribute,
 * so the list's own per-row forms keep working.
 */
export function BulkPlaceBar({ uni, batches, action }: { uni: string; batches: { id: string; label: string; seatsLeft: number }[]; action: FormAction }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, null);
  const [count, setCount] = useState(0);
  const boxes = () => [...document.querySelectorAll<HTMLInputElement>(`input[form="${FORM_ID}"][name="userId"]`)];
  useEffect(() => {
    const update = () => setCount(boxes().filter((b) => b.checked).length);
    document.addEventListener("change", update);
    update();
    return () => document.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!state?.ok) return;
    boxes().forEach((b) => (b.checked = false));
    setCount(0);
  }, [state]);
  const all = count > 0 && count === boxes().length;
  return (
    <form
      id={FORM_ID}
      // Sent by hand, not through the form's action: React clears a form's fields after an
      // action, and the ticks must survive an error (a full batch, say) so it can be sent again.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      // The bar only appears once someone is ticked; until then it is one quiet line.
      className={cx("mb-4", count > 0 && "rounded-2xl border border-line bg-surface p-3")}>
      <input type="hidden" name="uni" value={uni} />
      <div className={cx("flex flex-wrap items-center gap-3", count === 0 && "px-1")}>
        <label className="flex items-center gap-2 text-body">
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => {
              boxes().forEach((b) => (b.checked = e.target.checked));
              setCount(e.target.checked ? boxes().length : 0);
            }}
            className="h-4 w-4 accent-brand"
          />
          Select all
        </label>
        {count === 0 ? (
          <span className="text-meta text-muted">Tick students to add them to a batch</span>
        ) : (
          <span className="tabular text-meta text-ink">{count} selected</span>
        )}
        {/* Kept mounted while hidden, so the chosen batch survives unticking. */}
        <div className={cx("min-w-0 flex-1 basis-56", count === 0 && "hidden")}>
          <Select name="batchId" aria-label="Batch to add them to" defaultValue={batches[0]?.id} >
            {batches.map((b) => (
              <option key={b.id} value={b.id} disabled={b.seatsLeft <= 0}>
                {b.label} ({b.seatsLeft <= 0 ? "full" : `${b.seatsLeft} seat${b.seatsLeft === 1 ? "" : "s"} left`})
              </option>
            ))}
          </Select>
        </div>
        {count > 0 && <Submit count={count} pending={pending} />}
      </div>
      {state?.error && <p className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{state.error}</p>}
      {state?.ok && <p className="mt-3 rounded-xl bg-brand-soft px-3 py-2 text-sm text-brand-strong">{state.ok}</p>}
    </form>
  );
}
