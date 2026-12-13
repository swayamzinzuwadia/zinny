"use client";

import { useActionState, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ActionIconName } from "./action-icons";
import { useModal } from "./focus";
import { SubmitButton, type ActionState, type FormAction } from "./forms";
import { PopupLayer } from "./popup";
import { toast } from "./toast";
import { typedMatches } from "./typed-confirm";
import { ButtonLabel, Field, Input, Notice, buttonClass, cx, type ButtonVariant } from "./ui";
import "./motion.css";

/*
 * Dialogs (section 6.8): 440 px, padding 24, for confirmations only. Anything with fields is
 * a Sheet. A destructive dialog names the thing and what happens to it; the most severe ask
 * for the web address, or "delete" and the name, before the button wakes up. Solid red
 * (`danger`) is used here and nowhere else.
 */

export { typedMatches };

const subscribeNothing = () => () => {};
/** True once the page is running in the browser (false while it is being hydrated). */
export function useIsClient() {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
}

/** What a confirmation says and asks. Plain data, so a server page can pass it. */
export type ConfirmSpec = {
  /** A question that names the thing: "Suspend Riverside College?" */
  title: string;
  /** What happens, in a sentence or two: "Its 412 students and staff can't sign in until you restore it." */
  body?: ReactNode;
  /** Says exactly what happens: "Suspend institute". */
  confirmLabel: string;
  cancelLabel?: string;
  /** Solid red confirm button. */
  destructive?: boolean;
  /**
   * Typed confirmation: the confirm button stays off until this text is typed (the web address,
   * or "delete" and the name), and Enter does nothing before then. What was typed is posted as
   * `confirmText`; the server action must check it again with `confirmTextMatches(data, typed)`
   * from ./typed-confirm and refuse otherwise, since the browser's check can be skipped.
   */
  typed?: string;
  /** The label over the typing box. */
  typedLabel?: string;
};

/**
 * The frame every dialog shares: a scrim, a 440 px panel in the middle, a title (heading
 * 18/26), the body and the buttons on the right. Escape and the scrim close it; Tab stays in;
 * focus goes back to what opened it, or to `returnFocus()` when that is gone (a menu item that
 * closed with its menu).
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  role = "dialog",
  returnFocus,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  /** The buttons, Cancel first and the confirming one last. */
  footer?: ReactNode;
  /** "alertdialog" for a destructive confirmation. */
  role?: "dialog" | "alertdialog";
  /** Where focus goes when the dialog closes, if what had focus when it opened has left the page. */
  returnFocus?: () => HTMLElement | null | undefined;
}) {
  const client = useIsClient();
  // Stays on the page for its leaving animation after `open` turns false.
  const [shown, setShown] = useState(open);
  const [leaving, setLeaving] = useState(false);
  if (open && (!shown || leaving)) {
    setShown(true);
    setLeaving(false);
  } else if (!open && shown && !leaving) setLeaving(true);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => {
      setShown(false);
      setLeaving(false);
    }, 150);
    return () => clearTimeout(t);
  }, [leaving]);

  if (!client || !shown) return null;
  return createPortal(
    <DialogFrame title={title} footer={footer} role={role} leaving={leaving} onClose={onClose} returnFocus={returnFocus}>
      {children}
    </DialogFrame>,
    document.body,
  );
}

function DialogFrame({
  title,
  footer,
  role,
  leaving,
  onClose,
  returnFocus,
  children,
}: {
  title: string;
  footer?: ReactNode;
  role: "dialog" | "alertdialog";
  leaving: boolean;
  onClose: () => void;
  returnFocus?: () => HTMLElement | null | undefined;
  children?: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const bodyId = useId();
  useModal(panel, { onEscape: onClose, returnFocus });
  return (
    <div className="fixed inset-0 z-(--z-dialog) flex items-start justify-center overflow-y-auto p-4 sm:items-center">
      <div aria-hidden className={cx("fixed inset-0 bg-ink/40", leaving ? "kit-fade-leave" : "kit-fade-enter")} onClick={onClose} />
      <div
        ref={panel}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={children ? bodyId : undefined}
        tabIndex={-1}
        className={cx(
          "relative my-auto w-full max-w-110 rounded-card border border-line bg-surface p-6 text-body text-ink shadow-pop outline-none",
          leaving ? "kit-pop-leave" : "pop-in",
        )}
      >
        <PopupLayer z="var(--z-dialog)">
          <h2 id={titleId} className="text-heading font-semibold text-ink">
            {title}
          </h2>
          {children && (
            <div id={bodyId} className="mt-2 text-body text-muted">
              {children}
            </div>
          )}
          {footer && <div className="mt-6 flex flex-wrap items-center justify-end gap-2">{footer}</div>}
        </PopupLayer>
      </div>
    </div>
  );
}

/**
 * A confirmation. With `action` (a server action) it posts `fields`, plus `confirmText` when
 * typing is asked for, so the server can check it too; on success it closes and shows the
 * action's message as a toast, and an error stays in the dialog. With `onConfirm` it simply
 * calls it.
 */
export function ConfirmDialog({
  open,
  onClose,
  spec,
  action,
  fields,
  onConfirm,
  onSuccess,
  pendingText,
  returnFocus,
}: {
  open: boolean;
  onClose: () => void;
  spec: ConfirmSpec;
  action?: FormAction;
  fields?: Record<string, string>;
  onConfirm?: () => void;
  /** After `action` succeeds, with its message (already shown as a toast). */
  onSuccess?: (message: string) => void;
  pendingText?: string;
  /** Where focus goes when it closes, if what opened it has left the page (a menu item). */
  returnFocus?: () => HTMLElement | null | undefined;
}) {
  // A fresh form (and typing box) every time it opens.
  const [opening, setOpening] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpening((n) => n + 1);
  }
  return (
    <Dialog open={open} onClose={onClose} title={spec.title} role={spec.destructive ? "alertdialog" : "dialog"} returnFocus={returnFocus}>
      <ConfirmBody key={opening} spec={spec} action={action} fields={fields} onConfirm={onConfirm} onSuccess={onSuccess} onClose={onClose} pendingText={pendingText} />
    </Dialog>
  );
}

const noAction: FormAction = async () => null;

function ConfirmBody({
  spec,
  action,
  fields,
  onConfirm,
  onSuccess,
  onClose,
  pendingText,
}: {
  spec: ConfirmSpec;
  action?: FormAction;
  fields?: Record<string, string>;
  onConfirm?: () => void;
  onSuccess?: (message: string) => void;
  onClose: () => void;
  pendingText?: string;
}) {
  const [typed, setTyped] = useState("");
  const [state, formAction] = useActionState(action ?? noAction, null as ActionState);
  const ready = !spec.typed || typedMatches(typed, spec.typed);
  const variant: ButtonVariant = spec.destructive ? "dangerSolid" : "primary";

  useEffect(() => {
    if (state?.ok) {
      toast(state.ok);
      onSuccess?.(state.ok);
      onClose();
    }
    // Only when a new result arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const typing = spec.typed ? (
    <div className="mt-4 text-left">
      <Field label={spec.typedLabel ?? `Type “${spec.typed}” to confirm`}>
        <Input name="confirmText" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-invalid={typed !== "" && !ready ? true : undefined} />
      </Field>
    </div>
  ) : null;
  const cancel = (
    <button type="button" className={buttonClass("secondary")} onClick={onClose}>
      <ButtonLabel>{spec.cancelLabel ?? "Cancel"}</ButtonLabel>
    </button>
  );

  if (!action) {
    return (
      <>
        {spec.body}
        {typing}
        <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
          {cancel}
          <button
            type="button"
            disabled={!ready}
            className={buttonClass(variant)}
            onClick={() => {
              onConfirm?.();
              onClose();
            }}
          >
            <ButtonLabel>{spec.confirmLabel}</ButtonLabel>
          </button>
        </div>
      </>
    );
  }

  return (
    <form
      action={formAction}
      // Enter in the typing box submits the form on its own (implicit submission): not before
      // the text matches. A prevented submit never reaches the action.
      onSubmit={(e) => {
        if (!ready) e.preventDefault();
      }}
    >
      {state?.error && (
        <div role="alert" className="mb-3">
          <Notice tone="danger">{state.error}</Notice>
        </div>
      )}
      {spec.body}
      {Object.entries(fields ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {typing}
      <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
        {cancel}
        <ConfirmSubmit label={spec.confirmLabel} variant={variant} ready={ready} pendingText={pendingText} />
      </div>
    </form>
  );
}

function ConfirmSubmit({ label, variant, ready, pendingText }: { label: string; variant: ButtonVariant; ready: boolean; pendingText?: string }) {
  // SubmitButton is disabled only while pending; until the typed text matches, a disabled
  // button stands in. It stays a submit button: a form whose default button is disabled
  // can't be sent with Enter, while a form with no submit button and one text field can.
  if (!ready)
    return (
      <button type="submit" disabled className={buttonClass(variant)}>
        <ButtonLabel>{label}</ButtonLabel>
      </button>
    );
  return (
    <SubmitButton variant={variant} pendingText={pendingText ?? "Working…"}>
      {label}
    </SubmitButton>
  );
}

/**
 * A button that asks before it acts: it opens a ConfirmDialog, which runs `action` (a server
 * action, posting `fields`) or `onConfirm`. Usable straight from a server page.
 */
export function ConfirmButton({
  children,
  variant = "secondary",
  size = "md",
  icon,
  className,
  disabled,
  action,
  fields,
  onConfirm,
  onSuccess,
  pendingText,
  ...spec
}: ConfirmSpec & {
  /** The button's label. */
  children: string;
  variant?: ButtonVariant;
  size?: "md" | "sm";
  icon?: ActionIconName | false;
  className?: string;
  disabled?: boolean;
  action?: FormAction;
  fields?: Record<string, string>;
  onConfirm?: () => void;
  onSuccess?: (message: string) => void;
  pendingText?: string;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={button} type="button" disabled={disabled} aria-haspopup="dialog" className={cx(buttonClass(variant, size), className)} onClick={() => setOpen(true)}>
        <ButtonLabel icon={icon}>{children}</ButtonLabel>
      </button>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} spec={spec} action={action} fields={fields} onConfirm={onConfirm} onSuccess={onSuccess} pendingText={pendingText} returnFocus={() => button.current} />
    </>
  );
}
