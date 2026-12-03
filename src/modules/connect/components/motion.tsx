"use client";

import { ViewTransition, useState, type ReactNode } from "react";
import { ButtonLabel, actionClass, cx } from "@/components/ui";
import type { ActionIconName } from "@/components/ui";
import "./connect-motion.css";

/** One item of a list that changes: it scales and fades as it leaves or arrives, and glides when the others move. */
export function ListItem({ id, children }: { id: string; children: ReactNode }) {
  return (
    <ViewTransition name={`conn-${id.replace(/[^a-zA-Z0-9]/g, "-")}`} enter="conn-arrive" exit="conn-leave" update="conn-move" default="none">
      {children}
    </ViewTransition>
  );
}

/**
 * A button and the panel it opens. The panel unfolds from just under the button and folds
 * back into it, so the eye never loses where it came from.
 */
export function Unfold({ label, closeLabel, icon, children, startOpen = false }: { label: string; closeLabel?: string; icon?: ActionIconName; children: ReactNode; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={actionClass(label, "md")}>
        <ButtonLabel icon={open ? "close" : icon}>{open ? (closeLabel ?? "Close") : label}</ButtonLabel>
      </button>
      <div className={cx("conn-unfold basis-full")} data-open={open} inert={!open}>
        <div>{children}</div>
      </div>
    </>
  );
}
