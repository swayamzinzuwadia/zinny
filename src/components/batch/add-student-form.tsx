"use client";

import { useActionState, useEffect, useState } from "react";
import { SubmitButton } from "@/components/forms";
import type { ActionState } from "@/components/forms";
import { Input } from "@/components/ui";
import { addStudentAction } from "./plan-actions";

/**
 * Staff add one of the institute's students to this batch by email (the list suggests the
 * students not yet in the course). When the batch clashes with one the student is already in,
 * they are not added and the form says which batch: a student can't be in two classes at once.
 */
export function AddStudentForm({ uni, batchId, students, full }: { uni: string; batchId: string; students: { name: string; email: string }[]; full: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(addStudentAction, null);
  const [email, setEmail] = useState("");

  useEffect(() => {
    if (state?.ok) setEmail("");
  }, [state]);

  if (full) {
    // Adding the last student fills the batch: still say they were added.
    return (
      <div className="space-y-3">
        {state?.ok && <p className="rounded-xl bg-brand-soft px-3 py-2 text-body text-brand-strong">{state.ok}</p>}
        <p className="text-body text-muted">The batch is full. Add seats under Seats to add more students.</p>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="uni" value={uni} />
      <input type="hidden" name="batchId" value={batchId} />
      <label className="block">
        <span className="mb-1.5 block text-meta font-medium">Student&apos;s email</span>
        <Input
          name="email"
          type="email"
          list={`students-${batchId}`}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Start typing a name or email"
          autoComplete="off"
          required
        />
        <datalist id={`students-${batchId}`}>
          {students.map((s) => (
            <option key={s.email} value={s.email}>
              {s.name}
            </option>
          ))}
        </datalist>
      </label>
      <SubmitButton variant="secondary" pendingText="Adding…">
        Add to batch
      </SubmitButton>
      {state?.error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-body text-danger">{state.error}</p>}
      {state?.ok && <p className="rounded-xl bg-brand-soft px-3 py-2 text-body text-brand-strong">{state.ok}</p>}
    </form>
  );
}
