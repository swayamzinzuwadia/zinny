"use client";

import { useState, type ReactNode } from "react";
import { ActionIcon, type ActionIconName } from "../action-icons";
import { cx } from "../ui";
import { BAR_HIDDEN_FOR, barCookie } from "./placement";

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

/**
 * A bar that can be hidden for 24 hours ("Hide for a day"), kept in a cookie (`barCookie`) the
 * server reads too: render it from a server component through `barHidden(key)` (bar-hidden.ts),
 * so a hidden bar is never drawn and never flashes on a page load. It comes back after a day,
 * or at once in a browser that keeps no cookies.
 */
export function DismissibleBar({ storageKey, tone, children, actions }: { storageKey: string; tone: BarTone; children: ReactNode; actions?: ReactNode }) {
  // Drawn again in the browser (another page, the same banner): the cookie decides at once.
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && cookieSet(barCookie(storageKey)));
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
                document.cookie = `${barCookie(storageKey)}=1; path=/; max-age=${BAR_HIDDEN_FOR}; samesite=lax`;
              } catch {
                // Cookies blocked: it comes back on the next page load.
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

function cookieSet(name: string): boolean {
  try {
    return document.cookie.split(";").some((c) => c.trim() === `${name}=1`);
  } catch {
    return false;
  }
}
