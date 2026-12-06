import Link from "next/link";
import { Children, isValidElement, type ReactNode } from "react";
import type { ActionIconName } from "./action-icons";
import type { Tone } from "./status";
import { ActionLink, cx } from "./ui";

/*
 * AttentionRow (section 6.8): one line of a "Needs you" list. 56 px: a 32 px tile with the
 * area's icon or an avatar, with a dot in the row's tone (6.3); the text (body 500) starts
 * with the count; a meta line of detail; one action. Gold is only for the single most urgent
 * row on a screen. Rows in a list are divided by hairlines (AttentionList).
 */

const DOT: Record<Tone, string> = {
  neutral: "bg-faint",
  brand: "bg-brand",
  gold: "bg-gold",
  info: "bg-info",
  warn: "bg-warn",
  danger: "bg-danger",
};

export function AttentionRow({
  tone = "warn",
  icon,
  title,
  detail,
  action,
  href,
  stack = false,
}: {
  tone?: Tone;
  /** The area's icon (16 px) or an Avatar of 32. */
  icon: ReactNode;
  /** Starts with the count: "3 sellers wait for a decision". */
  title: ReactNode;
  detail?: ReactNode;
  /** One action: `{ href, label }` for a quiet button, or any element. */
  action?: { href: string; label: string; icon?: ActionIconName | false } | ReactNode;
  /** The whole row opens this. */
  href?: string;
  /** Below 640 px the action moves under the text, so a long title keeps the row's width. */
  stack?: boolean;
}) {
  const act =
    action && typeof action === "object" && !isValidElement(action) && "href" in action && "label" in action ? (
      <ActionLink href={action.href} icon={action.icon}>
        {action.label}
      </ActionLink>
    ) : (
      (action as ReactNode)
    );
  const text = (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-body font-medium text-ink">{title}</span>
      {detail && <span className="block truncate text-meta text-muted">{detail}</span>}
    </span>
  );
  return (
    <div
      data-tone={tone === "gold" ? "gold" : undefined}
      className={cx(
        "relative flex min-h-14 items-center gap-3 py-2",
        stack && "flex-wrap gap-y-1.5 sm:flex-nowrap",
        href && "rounded-chip transition-colors duration-150 has-[a.attention-link:hover]:bg-canvas",
      )}
    >
      <span className="relative flex size-8 shrink-0 items-center justify-center rounded-control bg-sunken text-muted">
        {icon}
        <span aria-hidden className={cx("absolute -top-0.5 -right-0.5 size-2 rounded-full ring-2 ring-surface", DOT[tone])} />
      </span>
      {href ? (
        <Link href={href} className="attention-link flex min-w-0 flex-1 items-center rounded-chip after:absolute after:inset-0 after:content-['']">
          {text}
        </Link>
      ) : (
        text
      )}
      {act && <span className={cx("relative z-1 flex shrink-0 items-center gap-1", stack && "w-full pl-11 sm:w-auto sm:pl-0")}>{act}</span>}
    </div>
  );
}

/** Attention rows divided by hairlines, inside a card. */
export function AttentionList({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div role="list" aria-label={label} className="-my-2 divide-y divide-line">
      {Children.toArray(children).map((c, i) => (
        <div key={i} role="listitem">
          {c}
        </div>
      ))}
    </div>
  );
}
