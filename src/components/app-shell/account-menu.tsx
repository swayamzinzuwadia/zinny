"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Popup } from "../popup";
import { Avatar, cx } from "../ui";

export type AccountLink = { label: string; href: string };

/**
 * The account menu (4.2): the 32 px avatar in the top bar opens Your profile, My notifications,
 * My public profile, Learner app, Switch institute and Sign out, whichever this person has.
 * It grows out of the avatar and folds back into it; Escape gives focus back to it.
 */
export function AccountMenu({ name, email, roles, links, signOut }: { name: string; email: string; roles: string; links: AccountLink[]; signOut: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${name}`}
        title={name}
        onClick={() => setOpen((o) => !o)}
        className="shell-icon-button rounded-full"
      >
        <Avatar name={name} size={32} />
      </button>
      {open && (
        <Popup anchor={button} onClose={close} align="end" className="w-64 overflow-hidden">
          <div className="flex items-center gap-3 border-b border-line px-3 py-3">
            <Avatar name={name} size={36} />
            <div className="min-w-0 leading-snug">
              <p className="truncate text-body font-medium text-ink">{name}</p>
              <p className="truncate text-meta text-muted">{email}</p>
              {roles && <p className="truncate text-meta text-muted">{roles}</p>}
            </div>
          </div>
          <MenuList onKeyClose={() => close(true)}>
            {links.map((l) => (
              <Link key={l.href + l.label} role="menuitem" href={l.href} onClick={() => setOpen(false)} className="shell-menu-item">
                {l.label}
              </Link>
            ))}
            <form action={signOut}>
              <button role="menuitem" className="shell-menu-item w-full text-left">
                Sign out
              </button>
            </form>
          </MenuList>
        </Popup>
      )}
    </>
  );
}

/** A list of menu items the arrow keys move through, Home and End too. */
export function MenuList({ children, onKeyClose, className }: { children: ReactNode; onKeyClose?: () => void; className?: string }) {
  const list = useRef<HTMLDivElement>(null);
  // Opening the menu puts focus on its first item, so the keys work at once.
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, []);
  function onKeyDown(e: React.KeyboardEvent) {
    const items = [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => items[(i + items.length) % items.length]?.focus();
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at < 0 ? items.length - 1 : at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(items.length - 1);
    else if (e.key === "Escape" && onKeyClose) onKeyClose();
    else return;
    e.preventDefault();
  }
  return (
    <div ref={list} role="menu" onKeyDown={onKeyDown} className={cx("p-1", className)}>
      {children}
    </div>
  );
}
