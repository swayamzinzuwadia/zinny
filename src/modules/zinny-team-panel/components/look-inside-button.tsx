"use client";

import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/forms";
import { Field, Select } from "@/components/ui";
import { lookInsideAction } from "../actions";

/**
 * Opens an institute's own admin panel, read only, for 30 minutes ("Look inside"). It goes
 * there with a normal page load, because a redirect from the action would render the panel
 * inside the action request, which a look inside refuses. `to` lands on one admin page.
 */
export function LookInsideButton({ universityId, to, size = "md" }: { universityId: string; to?: string; size?: "md" | "sm" }) {
  const [state, formAction] = useActionState(lookInsideAction, null);
  useEffect(() => {
    if (state?.ok) window.location.assign(state.ok);
  }, [state]);
  return (
    <form action={formAction} className="inline-block whitespace-nowrap">
      <input type="hidden" name="universityId" value={universityId} />
      {to && <input type="hidden" name="to" value={to} />}
      <SubmitButton size={size} variant="secondary" icon="inspect" pendingText="Opening…">
        Look inside
      </SubmitButton>
      {state?.error && <p className="mt-1 max-w-[260px] whitespace-normal text-meta text-danger">{state.error}</p>}
    </form>
  );
}

/** The same, with an institute picker: for the Support sessions page. */
export function LookInsidePicker({ universities, picked }: { universities: { id: string; name: string }[]; picked?: string }) {
  const [state, formAction] = useActionState(lookInsideAction, null);
  useEffect(() => {
    if (state?.ok) window.location.assign(state.ok);
  }, [state]);
  return (
    <form action={formAction} className="space-y-3">
      <Field label="Institute">
        <Select name="universityId" defaultValue={picked ?? ""} required>
          <option value="" disabled>
            Pick an institute
          </option>
          {universities.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </Select>
      </Field>
      <SubmitButton variant="secondary" icon="inspect" pendingText="Opening…">
        Look inside
      </SubmitButton>
      {state?.error && <p className="text-meta text-danger">{state.error}</p>}
    </form>
  );
}
