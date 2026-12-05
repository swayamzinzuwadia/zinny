import { isValidElement, type ReactNode } from "react";
import type { ActionIconName } from "./action-icons";
import { ActionLink, cx } from "./ui";

/**
 * A section on the canvas (section 6.8): a borderless heading (heading 18/26, 600), an
 * optional description under it, and an action on the right. Sections sit 32 px apart; the
 * content starts 16 px under the heading. Give `action` as `{ href, label }` for the usual
 * quiet button, or any element.
 */
export function Section({
  title,
  description,
  action,
  id,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: { href: string; label: string; icon?: ActionIconName | false } | ReactNode;
  /** An anchor for links to this section; its heading gets `${id}-title`. */
  id?: string;
  className?: string;
  children?: ReactNode;
}) {
  const act =
    action && typeof action === "object" && !isValidElement(action) && "href" in action && "label" in action ? (
      <ActionLink href={action.href} icon={action.icon}>
        {action.label}
      </ActionLink>
    ) : (
      (action as ReactNode)
    );
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className={cx("scroll-mt-20", className)}>
      <div className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 id={id ? `${id}-title` : undefined} className="min-w-0 text-heading font-semibold text-ink">
            {title}
          </h2>
          {act && <div className="-my-1 flex shrink-0 items-center gap-2">{act}</div>}
        </div>
        {description && <div className="mt-1 max-w-[72ch] text-body text-muted">{description}</div>}
      </div>
      {children}
    </section>
  );
}
