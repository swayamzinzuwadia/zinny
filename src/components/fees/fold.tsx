"use client";

import { ViewTransition, useId, useState, type ReactNode } from "react";
import "./fees-motion.css";
import { ButtonLabel, actionClass, cx, type ActionIconName } from "../ui";

/**
 * Opens downward out of whatever is above it and folds back into it. The content stays
 * mounted while closed, so typed values survive and still post with the form.
 */
export function Fold({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
  return (
    <div
      id={id}
      inert={!open}
      className={cx(
        "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

/** A tick box that turns a group on, with the group's fields folding out under it. */
export function ToggleGroup({ name, defaultOn, label, hint, children }: { name: string; defaultOn: boolean; label: string; hint?: string; children: ReactNode }) {
  const [on, setOn] = useState(defaultOn);
  const id = useId();
  return (
    <div>
      <label className="flex items-start gap-2.5 text-[14px]">
        <input type="checkbox" name={name} checked={on} onChange={(e) => setOn(e.target.checked)} aria-controls={id} className="mt-1 h-4 w-4 accent-brand" />
        <span>
          <span className="font-medium">{label}</span>
          {hint && <span className="block text-[13px] text-muted">{hint}</span>}
        </span>
      </label>
      <Fold open={on} id={id}>
        <div className="space-y-4 pt-4 sm:pl-6">{children}</div>
      </Fold>
    </div>
  );
}

/**
 * "Zinny's default" or the institute's own values for one group. The own values fold out
 * when chosen; while Zinny's default is chosen they stay in the form but are not used.
 */
export function FollowOrOwn({
  defaultOwn,
  zinnySays,
  ownLabel,
  ownDetail,
  disabled,
  children,
}: {
  defaultOwn: boolean;
  ownDetail?: string;
  /** Zinny's values in a sentence. */
  zinnySays: string;
  ownLabel: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [own, setOwn] = useState(defaultOwn);
  const id = useId();
  const choice = (value: "zinny" | "own", title: string, detail?: string) => (
    <label
      className={cx(
        "flex flex-1 cursor-pointer items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[14px] transition-colors",
        (value === "own") === own ? "border-brand bg-brand-soft/50" : "border-line hover:border-brand/40",
        disabled && "cursor-not-allowed opacity-70",
      )}
    >
      <input
        type="radio"
        name="mode"
        value={value}
        checked={(value === "own") === own}
        onChange={() => setOwn(value === "own")}
        disabled={disabled}
        aria-controls={value === "own" ? id : undefined}
        className="mt-1 h-4 w-4 accent-brand"
      />
      <span className="min-w-0">
        <span className="font-medium">{title}</span>
        {detail && <span className="block text-[13px] text-muted">{detail}</span>}
      </span>
    </label>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        {choice("zinny", "Zinny's default", zinnySays)}
        {choice("own", ownLabel, ownDetail)}
      </div>
      <Fold open={own} id={id}>
        <div className="space-y-4 pt-1">{children}</div>
      </Fold>
    </div>
  );
}

/**
 * A list row with an Edit button that opens its form underneath, out of the row, and folds
 * it back on Close. `actions` follow Edit on the line under the row (move, archive). The row glides when the
 * list is reordered, and fades out when it leaves.
 */
export function EditRow({
  itemId,
  children,
  actions,
  form,
  editLabel = "Edit",
  editIcon = "edit",
}: {
  itemId: string;
  children: ReactNode;
  actions?: ReactNode;
  form: ReactNode;
  editLabel?: string;
  editIcon?: ActionIconName;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <ViewTransition name={`fee-${itemId.replace(/[^a-zA-Z0-9]/g, "-")}`} enter="fee-arrive" exit="fee-leave" update="fee-move" default="none">
    <li className={cx("px-5 py-3 transition-colors", open && "bg-canvas/60")}>
      <div className="min-w-0">{children}</div>
      <div className="-ml-2.5 mt-1.5 flex flex-wrap items-center gap-1">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className={actionClass()}>
          <ButtonLabel icon={open ? "close" : editIcon}>{open ? "Close" : editLabel}</ButtonLabel>
        </button>
        {actions}
      </div>
      <Fold open={open} id={id}>
        <div className="mt-3 border-t border-line pt-4">{form}</div>
      </Fold>
    </li>
    </ViewTransition>
  );
}

/** A button that opens what is underneath it ("Add template", "Show archived"), and folds it back on Close. */
export function AddPanel({ label, icon, children }: { label: string; icon?: ActionIconName; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className={actionClass(label, "md")}>
        <ButtonLabel icon={open ? "close" : icon}>{open ? "Close" : label}</ButtonLabel>
      </button>
      <Fold open={open} id={id}>
        <div className="mt-3 rounded-xl border border-line bg-canvas/60 p-4">{children}</div>
      </Fold>
    </div>
  );
}

/**
 * Radio choices, each with its own fields; only the chosen one's fields are open. All of
 * them stay in the form, and the service reads the ones that go with the choice.
 */
export function PickOne({ name, defaultValue, options }: { name: string; defaultValue: string; options: { value: string; label: string; fields?: ReactNode }[] }) {
  const [picked, setPicked] = useState(defaultValue);
  const id = useId();
  return (
    <div className="space-y-3">
      <div role="radiogroup" className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label
            key={o.value}
            className={cx(
              "flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-[14px] transition-colors",
              picked === o.value ? "border-brand bg-brand-soft/50 font-medium" : "border-line hover:border-brand/40",
            )}
          >
            <input type="radio" name={name} value={o.value} checked={picked === o.value} onChange={() => setPicked(o.value)} className="h-4 w-4 accent-brand" />
            {o.label}
          </label>
        ))}
      </div>
      {options.map((o) =>
        o.fields ? (
          <Fold key={o.value} open={picked === o.value} id={`${id}-${o.value}`}>
            {o.fields}
          </Fold>
        ) : null,
      )}
    </div>
  );
}

/** A list row with nothing to open, sharing its motion with an EditRow of the same `itemId` (a due that was just paid stays in place). */
export function StillRow({ itemId, className, children }: { itemId: string; className?: string; children: ReactNode }) {
  return (
    <ViewTransition name={`fee-${itemId.replace(/[^a-zA-Z0-9]/g, "-")}`} enter="fee-arrive" exit="fee-leave" update="fee-move" default="none">
      <li className={className ?? "px-5 py-3"}>{children}</li>
    </ViewTransition>
  );
}
