"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { isDestructive, type ActionIconName } from "./action-icons";
import { ButtonLabel, buttonClass, cx, type ButtonVariant } from "./ui";

export type ActionState = { ok?: string; error?: string; at?: number } | null;
export type FormAction = (prev: ActionState, data: FormData) => Promise<ActionState>;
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
  // A quiet Delete or Remove is shown in red.
  const v = variant === "quiet" && isDestructive(children) ? "quietDanger" : variant;
  return (
    <button type="submit" disabled={pending} className={buttonClass(v, size)}>
      {pending ? (
        <>
          <span aria-hidden className="size-3.5 shrink-0 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" />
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
      {state?.error && <p className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{state.error}</p>}
      {state?.ok && <p className={cx("mt-3 rounded-xl bg-brand-soft px-3 py-2 text-sm text-brand-strong")}>{state.ok}</p>}
    </form>
  );
}
