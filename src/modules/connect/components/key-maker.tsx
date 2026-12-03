"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/forms";
import { ButtonLabel, Field, Input, Select, buttonClass } from "@/components/ui";

export type KeyState = { ok?: string; error?: string; at?: number; key?: string; mode?: "live" | "test" } | null;
type KeyAction = (prev: KeyState, data: FormData) => Promise<KeyState>;

/** Copies text when pressed, and says so for a moment. */
export function CopyButton({ text, label, variant = "secondary" }: { text: string; label: string; variant?: "secondary" | "primary" }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={buttonClass(variant)}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
    >
      <ButtonLabel icon={copied ? "check" : "copy"}>{copied ? "Copied" : label}</ButtonLabel>
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </button>
  );
}

/**
 * Makes a key and shows it once. The key lives only in this form's state: leaving the page,
 * or making another, and it is gone for good.
 */
export function KeyMaker({ uni, action }: { uni: string; action: KeyAction }) {
  const [state, formAction] = useActionState(action, null);
  return (
    <div>
      <form action={formAction} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="uni" value={uni} />
        <div className="min-w-[200px] flex-1">
          <Field label="Name" hint="Where the key will be used, so you can tell keys apart.">
            <Input name="name" placeholder="Website" maxLength={60} />
          </Field>
        </div>
        <div className="w-[220px]">
          <Field label="Kind" hint="A test key saves nothing.">
            <Select name="mode" defaultValue="live">
              <option value="live">Live key</option>
              <option value="test">Test key</option>
            </Select>
          </Field>
        </div>
        <div className="pb-[26px]">
          <SubmitButton icon="key" pendingText="Making…">
            Make the key
          </SubmitButton>
        </div>
      </form>
      {state?.error && <p className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{state.error}</p>}
      {state?.key && (
        <div className="mt-4 rounded-xl border border-gold/50 bg-gold-soft p-4" role="status">
          <p className="text-[14px] font-medium text-gold-strong">{state.ok}</p>
          <code className="mt-3 block overflow-x-auto rounded-lg bg-surface px-3 py-2.5 text-[13px] break-all select-all">{state.key}</code>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <CopyButton text={state.key} label="Copy the key" variant="primary" />
            <span className="text-[13px] text-gold-strong">Put it in your website&apos;s settings, on the server. Never in a page a visitor can open.</span>
          </div>
        </div>
      )}
    </div>
  );
}
