"use client";

import { useState } from "react";
import { DateField, Field } from "@/components/ui";

/**
 * "Joined from" and "Joined to". Each calendar stops at the other field's current pick, not at
 * the range already applied, so a range can't end before it starts and moving it later takes
 * no extra round. The page keys its form on the address, so these start again from the
 * applied range after every search and after "Clear filters".
 */
export function JoinedFields({ from, to }: { from: string; to: string }) {
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  return (
    <>
      <Field label="Joined from">
        <DateField name="from" defaultValue={from} max={end || undefined} onChange={(e) => setStart(e.target.value)} />
      </Field>
      <Field label="Joined to">
        <DateField name="to" defaultValue={to} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
      </Field>
    </>
  );
}
