"use client";

import { useActionState, useEffect, useState, type ReactNode } from "react";
import type { FormAction } from "@/components/forms";

const PLACED = "zinny:arrivals-placed";

/**
 * A form that places students. When it works, the card it sits in leaves the page, and the
 * form with it, so the good news is handed to `PlacedNotice`, which stays. A refusal is
 * shown right here: nothing moved, so the form is still on screen.
 */
export function PlaceForm({ action, confirm, className, children }: { action: FormAction; confirm?: string; className?: string; children: ReactNode }) {
  const [state, formAction] = useActionState(action, null);
  useEffect(() => {
    if (state?.ok) window.dispatchEvent(new CustomEvent(PLACED, { detail: state.ok }));
  }, [state]);
  return (
    <form
      action={formAction}
      className={className}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {children}
      {state?.error && <p className="mt-3 basis-full rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{state.error}</p>}
    </form>
  );
}

/** Says what the last placing did, for as long as the page is open. */
export function PlacedNotice() {
  const [message, setMessage] = useState<{ text: string; at: number } | null>(null);
  useEffect(() => {
    const hear = (e: Event) => setMessage({ text: String((e as CustomEvent).detail), at: Date.now() });
    window.addEventListener(PLACED, hear);
    return () => window.removeEventListener(PLACED, hear);
  }, []);
  return (
    <div aria-live="polite">
      {message && (
        <p key={message.at} className="pop-in rounded-xl bg-brand-soft px-4 py-3 text-[14px] text-brand-strong">
          {message.text}
        </p>
      )}
    </div>
  );
}
