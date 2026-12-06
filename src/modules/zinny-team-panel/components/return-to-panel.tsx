"use client";

import { useActionState } from "react";
import { ActionIcon } from "@/components/action-icons";
import { returnToPanelAction } from "../actions";

/** Ends "sign in as"; the action redirects into the Super Admin's own session. `compact`: a quiet button inside a shell bar. */
export function ReturnToPanel({ compact }: { compact?: boolean }) {
  const [state, formAction, pending] = useActionState(returnToPanelAction, null);
  return (
    <form action={formAction} className="inline-flex items-center">
      <button
        disabled={pending}
        className={compact ? "shell-bar-button" : "rounded-full bg-canvas px-4 py-1.5 text-meta font-medium whitespace-nowrap text-ink hover:bg-surface disabled:opacity-60"}
      >
        {compact && <ActionIcon name="back" />}
        {pending ? "Returning…" : "Return to the Zinny panel"}
      </button>
      {state?.error && <span className="ml-2 text-meta">{state.error}</span>}
    </form>
  );
}
