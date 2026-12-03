"use client";

import { useActionState, useRef, useState, type ReactNode } from "react";
import { SubmitButton, type ActionState, type FormAction } from "@/components/forms";
import { ButtonLabel, Field, Input, actionClass, cx } from "@/components/ui";

function Message({ state }: { state: ActionState }) {
  if (!state?.error && !state?.ok) return null;
  return (
    <p aria-live="polite" className={cx("mt-3 rounded-xl px-3 py-2 text-[14px]", state.error ? "bg-danger-soft text-danger" : "bg-brand-soft text-brand-strong")}>
      {state.error ?? state.ok}
    </p>
  );
}

/** A form with one button that says what it does, and its answer underneath. */
export function OneTap({ action, uni, label, pending, variant = "primary", quiet }: { action: FormAction; uni: string; label: string; pending: string; variant?: "primary" | "secondary"; quiet?: boolean }) {
  const [state, formAction] = useActionState(action, null);
  return (
    <form action={formAction}>
      <input type="hidden" name="uni" value={uni} />
      {quiet ? (
        <SubmitButton variant="quiet" size="md" pendingText={pending} icon={false}>
          {label}
        </SubmitButton>
      ) : (
        <SubmitButton variant={variant} pendingText={pending} icon={false}>
          {label}
        </SubmitButton>
      )}
      <Message state={state} />
    </form>
  );
}

/**
 * The six-digit code. One real field underneath, drawn as six boxes, so the phone's keyboard
 * can fill it from the SMS and nobody has to hop between inputs. It sends itself at six digits.
 */
export function CodeForm({ action, uni }: { action: FormAction; uni: string }) {
  const [state, formAction, pending] = useActionState(action, null);
  const [code, setCode] = useState("");
  const form = useRef<HTMLFormElement>(null);
  return (
    <form ref={form} action={formAction}>
      <input type="hidden" name="uni" value={uni} />
      <label className="relative block">
        <span className="sr-only">The 6-digit code from the SMS</span>
        <input
          name="code"
          value={code}
          onChange={(e) => {
            const next = e.target.value.replace(/\D/g, "").slice(0, 6);
            setCode(next);
            if (next.length === 6) setTimeout(() => form.current?.requestSubmit(), 0);
          }}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
          disabled={pending}
          className="peer absolute inset-0 h-full w-full cursor-text opacity-0"
        />
        <span aria-hidden className="grid grid-cols-6 gap-2 peer-focus:[&>span[data-next=true]]:border-brand peer-focus:[&>span[data-next=true]]:ring-4 peer-focus:[&>span[data-next=true]]:ring-gold-soft">
          {Array.from({ length: 6 }, (_, i) => (
            <span
              key={i}
              data-next={i === Math.min(code.length, 5)}
              className={cx(
                "tabular flex aspect-[5/6] max-h-16 items-center justify-center rounded-2xl border bg-surface text-[24px] font-medium transition-[border-color,box-shadow]",
                code[i] ? "border-brand" : "border-line",
              )}
            >
              {code[i] ?? ""}
            </span>
          ))}
        </span>
      </label>
      <div className="mt-4">
        <SubmitButton pendingText="Checking…" icon="check">
          Confirm the code
        </SubmitButton>
      </div>
      <Message state={state} />
    </form>
  );
}

/** A quiet button and the panel it opens just under itself. */
export function Reveal({ label, closeLabel, children }: { label: string; closeLabel: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={actionClass(label, "md")}>
        <ButtonLabel icon={false}>{open ? closeLabel : label}</ButtonLabel>
      </button>
      <div className="conn-unfold" data-open={open} inert={!open}>
        <div>{children}</div>
      </div>
    </div>
  );
}

/** Sends the code to a number the student types. */
export function NumberForm({ action, uni, label }: { action: FormAction; uni: string; label: string }) {
  const [state, formAction] = useActionState(action, null);
  return (
    <form action={formAction} className="pt-3">
      <input type="hidden" name="uni" value={uni} />
      <Field label="Mobile number" hint="An Indian number needs no code in front. For any other, start with + and the country code.">
        <Input name="number" inputMode="tel" autoComplete="tel" placeholder="98200 11001" required maxLength={20} />
      </Field>
      <div className="mt-3">
        <SubmitButton variant="secondary" pendingText="Sending…" icon="send">
          {label}
        </SubmitButton>
      </div>
      <Message state={state} />
    </form>
  );
}

/**
 * The second step: the short read, the age question, and one button. A student under 18
 * names a parent or guardian, who is then asked for their consent (privacy's existing flow).
 */
export function AcceptForm({
  action,
  uni,
  institute,
  askAge,
  guardianName,
  guardianContact,
  disabled,
}: {
  action: FormAction;
  uni: string;
  institute: string;
  askAge: boolean;
  guardianName: string;
  guardianContact: string;
  disabled: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  const [age, setAge] = useState("");
  const choice = "flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-[15px] has-[:checked]:border-brand has-[:checked]:bg-brand-soft";
  return (
    <form action={formAction}>
      <input type="hidden" name="uni" value={uni} />
      <fieldset disabled={disabled} className="space-y-4 disabled:opacity-60">
        {askAge && (
          <div>
            <p className="mb-2 text-[14px] font-medium">How old are you?</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className={choice}>
                <input type="radio" name="age" value="adult" required className="size-4 accent-brand" checked={age === "adult"} onChange={() => setAge("adult")} />
                18 or older
              </label>
              <label className={choice}>
                <input type="radio" name="age" value="minor" required className="size-4 accent-brand" checked={age === "minor"} onChange={() => setAge("minor")} />
                Under 18
              </label>
            </div>
            <div className="conn-unfold" data-open={age === "minor"} inert={age !== "minor"}>
              <div>
                <div className="space-y-3 pt-3">
                  <p className="text-[14px] text-muted">The law asks for a parent or guardian&apos;s consent for a student under 18. We will send them a link. You can start your classes meanwhile.</p>
                  <Field label="Parent or guardian's name">
                    <Input name="guardianName" defaultValue={guardianName} autoComplete="off" maxLength={200} required={age === "minor"} />
                  </Field>
                  <Field label="Their email or mobile number">
                    <Input name="guardianContact" defaultValue={guardianContact} autoComplete="off" maxLength={320} required={age === "minor"} />
                  </Field>
                </div>
              </div>
            </div>
          </div>
        )}
        <label className="flex cursor-pointer items-start gap-3 text-[15px]">
          <input type="checkbox" name="accept" value="yes" required className="mt-1 size-4 shrink-0 accent-brand" />
          <span>I have read how {institute} and Zinny use my details, and I agree.</span>
        </label>
        <SubmitButton pendingText="Opening your classes…" icon={false}>
          {age === "minor" ? "Agree, ask my guardian and continue" : "Agree and continue"}
        </SubmitButton>
      </fieldset>
      <Message state={state} />
    </form>
  );
}
