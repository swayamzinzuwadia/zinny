"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { isDestructive, type ActionIconName } from "./action-icons";
import { ButtonLabel, Notice, Spinner, buttonClass, destructiveVariant, type ButtonVariant } from "./ui";

export type ActionState = { ok?: string; error?: string; at?: number } | null;
export type FormAction = (prev: ActionState, data: FormData) => Promise<ActionState>;

/** The variant a submit button shows in: Delete and Remove are red in every variant. */
export function submitVariant(variant: ButtonVariant, label: ReactNode): ButtonVariant {
  return isDestructive(label) ? destructiveVariant(variant) : variant;
}

export function SubmitButton({
  children,
  variant = "primary",
  size = "md",
  pendingText,
  icon,
}: {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: "md" | "sm";
  pendingText?: string;
  /** Picked from the label ("Archive plan" gets the archive box); `false` for none. */
  icon?: ActionIconName | false;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} data-pending={pending || undefined} aria-busy={pending || undefined} className={buttonClass(submitVariant(variant, children), size)}>
      {pending ? (
        <>
          <Spinner className={size === "md" ? "size-4" : "size-3.5"} />
          {pendingText ?? "Saving…"}
        </>
      ) : (
        <ButtonLabel icon={icon}>{children}</ButtonLabel>
      )}
    </button>
  );
}

/** A form wired to a server action, showing its success or error message inline. */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = true,
  confirm,
}: {
  action: FormAction;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  confirm?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  // React empties a form after every action, even one that came back with an error, which
  // throws away what the person typed. Only a success on a form that asks to be cleared may
  // empty it. Read when React resets the form, which happens as the new state commits.
  const clearNow = useRef(false);
  // Set while rendering: it must be current when React resets the form, before any effect runs.
  clearNow.current = !!state?.ok && resetOnSuccess;
  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form
      ref={ref}
      action={formAction}
      className={className}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      // Capture, so it runs before the fields' own reset listeners (dropdowns, file pickers,
      // editors): stopped here, none of them empties itself while the typed text stays.
      onResetCapture={(e) => {
        if (!clearNow.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      {children}
      {state?.error && (
        <div role="alert" className="pop-in mt-3" key={`error-${state.at ?? ""}`}>
          <Notice tone="danger">{state.error}</Notice>
        </div>
      )}
      {state?.ok && (
        <div role="status" className="pop-in mt-3" key={`ok-${state.at ?? ""}`}>
          <Notice tone="brand">{state.ok}</Notice>
        </div>
      )}
    </form>
  );
}
