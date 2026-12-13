"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ActionIcon } from "./action-icons";
import type { Tone } from "./status";
import { cx, iconButtonClass } from "./ui";
import "./motion.css";

/*
 * Banner (section 6.8, what Notice becomes): a note inside a page. A tinted band with
 * radius 12, 12 × 16 inside, a 16 px icon, body text, small actions on the right, and
 * optionally a close button. One tone per meaning (6.3): brand done, info waiting on
 * someone else, warn needs attention soon, danger wrong or blocked, gold now.
 */

const TONE: Record<Tone, string> = {
  neutral: "bg-sunken text-ink",
  brand: "bg-brand-soft text-brand-strong",
  gold: "bg-gold-soft text-gold-strong",
  info: "bg-info-soft text-info",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
};

const GLYPH: Record<Tone, ReactNode> = {
  neutral: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 7.2v3.6M8 5.1v.1" />
    </>
  ),
  info: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 7.2v3.6M8 5.1v.1" />
    </>
  ),
  brand: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="m5.5 8.2 1.8 1.8 3.3-3.6" />
    </>
  ),
  gold: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.8V8l2 1.3" />
    </>
  ),
  warn: (
    <>
      <path d="M7.1 2.6a1 1 0 0 1 1.8 0l5.2 9.6a1 1 0 0 1-.9 1.5H2.8a1 1 0 0 1-.9-1.5z" />
      <path d="M8 6.4v2.8M8 11.1v.1" />
    </>
  ),
  danger: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.9v3.5M8 10.9v.1" />
    </>
  ),
};

export function Banner({
  tone = "info",
  title,
  children,
  actions,
  dismissible,
  onDismiss,
}: {
  tone?: Tone;
  /** A short lead in body 500, before the text. */
  title?: string;
  children?: ReactNode;
  /** Small buttons on the right: ActionLink, or SubmitButton size="sm". */
  actions?: ReactNode;
  /** A close button that hides it (for this view). */
  dismissible?: boolean;
  onDismiss?: () => void;
}) {
  const [phase, setPhase] = useState<"shown" | "leaving" | "gone">("shown");
  useEffect(() => {
    if (phase !== "leaving") return;
    const t = setTimeout(() => {
      setPhase("gone");
      onDismiss?.();
    }, 150);
    return () => clearTimeout(t);
  }, [phase, onDismiss]);
  if (phase === "gone") return null;
  return (
    <div
      data-tone={tone}
      role={tone === "danger" ? "alert" : undefined}
      className={cx("flex items-start gap-3 rounded-control px-4 py-3 text-body", TONE[tone], phase === "leaving" && "kit-fade-leave")}
    >
      <svg aria-hidden viewBox="0 0 16 16" className="mt-0.5 size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        {GLYPH[tone]}
      </svg>
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 max-w-[72ch]">
          {title && <span className="font-medium">{title} </span>}
          {children}
        </div>
        {actions && <div className="-my-1 flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {dismissible && (
        <button type="button" aria-label="Dismiss" title="Dismiss" onClick={() => setPhase("leaving")} className={cx(iconButtonClass("quiet", "sm"), "-my-1.5 -mr-2 shrink-0 text-current hover:bg-surface/60")}>
          <ActionIcon name="close" />
        </button>
      )}
    </div>
  );
}
