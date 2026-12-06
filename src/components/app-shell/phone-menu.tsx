"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { menuPages, type ShellArea } from "@/server/authz/area-map";
import { useModal } from "../focus";
import { cx } from "../ui";
import { groupedPages, pageHref, useShell, useWhere } from "./context";
import { AreaIcon, PageIcon } from "./icons";

/*
 * The phone menu (6.6, below 768 px): a full-screen sheet with the areas as a 3-column grid,
 * then the pages of the area picked (the one you are in, to start). It grows out of the Menu
 * button and folds back into it; Escape or Close shuts it and gives focus back to the button;
 * opening a page closes it.
 */
export function PhoneMenu({ open, onClose, orgName }: { open: boolean; onClose: () => void; orgName: string }) {
  const [client, setClient] = useState(false);
  useEffect(() => setClient(true), []);
  if (!client || !open) return null;
  return createPortal(<Panel onClose={onClose} orgName={orgName} />, document.body);
}

function Panel({ onClose, orgName }: { onClose: () => void; orgName: string }) {
  const { areas, base } = useShell();
  const where = useWhere();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [picked, setPicked] = useState<ShellArea | null>(where.area ?? areas[0] ?? null);
  useModal(panel, { onEscape: onClose, initialFocus: close });

  // A page opened from here closes the menu.
  const opened = useRef(where.rel);
  useEffect(() => {
    if (where.rel !== opened.current) onClose();
  }, [where.rel, onClose]);

  return (
    <div ref={panel} role="dialog" aria-modal="true" aria-label="Menu" className="shell-phone-menu">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
        <p className="min-w-0 truncate text-body font-semibold text-ink">{orgName}</p>
        <button ref={close} type="button" onClick={onClose} className="shell-icon-button" aria-label="Close the menu">
          <PageIcon name="close" />
          <span className="text-body font-medium">Close</span>
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-8">
        <nav aria-label="Areas" className="grid grid-cols-3 gap-2">
          {areas.map((a) => {
            const on = picked?.key === a.key;
            return (
              <button
                key={a.key}
                type="button"
                aria-pressed={on}
                onClick={() => setPicked(a)}
                className={cx("flex h-20 flex-col items-center justify-center gap-1.5 rounded-card border px-1 text-caption font-medium transition-colors duration-150", on ? "border-brand bg-brand-soft text-brand-strong" : "border-line bg-surface text-ink")}
              >
                <AreaIcon name={a.icon} />
                <span className="max-w-full truncate">{a.label}</span>
              </button>
            );
          })}
        </nav>
        {picked && (
          <nav aria-label={`${picked.label} pages`} className="mt-6">
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <p className="text-heading font-semibold text-ink">{picked.label}</p>
              {picked.reach && <p className="text-meta text-muted">{picked.reach}</p>}
            </div>
            {menuPages(picked).length === 0 ? null : (
              groupedPages(picked).map((g, i) => (
                <div key={g.group ?? `g${i}`}>
                  {g.group && <p className="shell-group-label">{g.group}</p>}
                  <ul className="space-y-0.5">
                    {g.pages.map((p) => {
                      const active = where.page?.key === p.key && where.area?.key === picked.key;
                      return (
                        <li key={p.key}>
                          <Link href={pageHref(base, p.href)} aria-current={active ? "page" : undefined} onClick={onClose} className={cx("shell-page-item h-11", active && "is-active")}>
                            <PageIcon name={p.icon} className="shrink-0" />
                            <span className="min-w-0 flex-1 truncate">{p.label}</span>
                            {!!p.count && <span className="shell-count tabular">{p.count}</span>}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))
            )}
          </nav>
        )}
      </div>
    </div>
  );
}
