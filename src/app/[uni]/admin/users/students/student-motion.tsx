"use client";

import { ViewTransition, useState, type ReactNode } from "react";
import { ButtonLabel, actionClass, buttonClass, cx, type ActionIconName, type ButtonVariant } from "@/components/ui";
import "./student-motion.css";

/** The shared name of a student's row and their page's header: the same on both sides makes one grow into the other. */
export const studentMorphName = (studentId: string) => `student-${studentId}`;

/** One half of the row-to-page pair. */
export function StudentMorph({ studentId, children }: { studentId: string; children: ReactNode }) {
  return (
    <ViewTransition name={studentMorphName(studentId)} share="student-morph" default="none">
      {children}
    </ViewTransition>
  );
}

/** A row of a list that a search or a filter changes: it scales and fades in and out, and glides when the others move. */
export function ListRow({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="student-row-in" exit="student-row-out" update="student-row-move" default="none">
      {children}
    </ViewTransition>
  );
}

/**
 * A button and the panel it opens. The panel unfolds from just under the button and folds
 * back into it. `variant` gives a filled button (the page's main action); without it the
 * button is a quiet row action.
 */
export function Unfold({
  label,
  closeLabel = "Close",
  icon,
  variant,
  children,
  panelClassName,
}: {
  label: string;
  closeLabel?: string;
  icon?: ActionIconName;
  variant?: ButtonVariant;
  children: ReactNode;
  panelClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={variant ? buttonClass(variant) : actionClass(label, "md")}>
        <ButtonLabel icon={open ? "close" : icon}>{open ? closeLabel : label}</ButtonLabel>
      </button>
      <div className={cx("student-unfold basis-full", panelClassName)} data-open={open} inert={!open}>
        <div>{children}</div>
      </div>
    </>
  );
}
