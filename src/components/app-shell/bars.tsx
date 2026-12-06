"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ActionIcon, type ActionIconName } from "../action-icons";
import { cx } from "../ui";

/*
 * The bars above the top bar (6.6), 36 px each, in this order: signed in as someone (ink),
 * support mode (gold with brand-deep words), looking inside or viewing as (info, white words),
 * a licence in its last 7 days (warn). Each is one sentence and at most two quiet buttons with
 * icons, never underlined text. They wrap onto a second line only on a narrow phone.
 */
export type BarTone = "ink" | "gold" | "info" | "warn";

/** Where each kind of bar sits, top first. */
export const BAR_ORDER: Record<BarTone, number> = { ink: 1, gold: 2, info: 3, warn: 4 };

export function ShellBar({ tone, children, actions, label }: { tone: BarTone; children: ReactNode; actions?: ReactNode; label?: string }) {
  return (
    <div role="status" aria-label={label} data-bar={tone} data-tone={tone === "gold" ? "gold" : undefined} className={cx("shell-bar", `is-${tone}`)} style={{ order: BAR_ORDER[tone] - 10 }}>
      {/* One line that truncates; on a narrow phone the sentence takes a line and the buttons the next. */}
      <p className="min-w-0 shrink truncate max-sm:basis-full max-sm:text-center max-sm:whitespace-normal" title={typeof children === "string" ? children : undefined}>
        {children}
      </p>
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </div>
  );
}

/** A quiet button inside a bar: an icon and a few words. */
export function BarButton({ icon, children, ...rest }: { icon: ActionIconName; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={cx("shell-bar-button", rest.className)}>
      <ActionIcon name={icon} />
      {children}
    </button>
  );
}

/** A quiet link inside a bar. */
export function BarLink({ icon, href, children }: { icon: ActionIconName; href: string; children: ReactNode }) {
  return (
    <a href={href} className="shell-bar-button">
      <ActionIcon name={icon} />
      {children}
    </a>
  );
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * A bar that can be hidden for 24 hours ("Hide for a day"), remembered in this browser. It
 * comes back after that, or at once in a browser that doesn't keep it.
 */
export function DismissibleBar({ storageKey, tone, children, actions }: { storageKey: string; tone: BarTone; children: ReactNode; actions?: ReactNode }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try {
      const at = Number(window.localStorage.getItem(storageKey) ?? 0);
      if (at && Date.now() - at < DAY) setHidden(true);
    } catch {
      // Storage blocked: the bar stays.
    }
  }, [storageKey]);
  if (hidden) return null;
  return (
    <ShellBar
      tone={tone}
      actions={
        <>
          {actions}
          <BarButton
            icon="close"
            onClick={() => {
              setHidden(true);
              try {
                window.localStorage.setItem(storageKey, String(Date.now()));
              } catch {
                // Nothing to keep it in: it comes back on the next page.
              }
            }}
          >
            Hide for a day
          </BarButton>
        </>
      }
    >
      {children}
    </ShellBar>
  );
}
