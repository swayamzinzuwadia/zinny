"use client";

import { useRef, useState } from "react";
import { openCommandPalette } from "../command-palette";
import { Menu, type MenuEntry } from "../menu";
import { Popup } from "../popup";
import { cx } from "../ui";
import { AccountMenu, MenuList, type AccountLink } from "./account-menu";
import { AreaTabs } from "./area-tabs";
import { useShell, useWhere } from "./context";
import { PageIcon } from "./icons";

export type CreateLink = { key: string; label: string; href: string };
export type UpdateItem = { id: string; title: string; body: string; when: string; unread: boolean };
export type HelpInfo = { lines: string[]; email?: string; links?: { label: string; href: string }[] };

/*
 * The top bar (6.6): 56 px, sticky, canvas at 90% with a blur. With the page column shown, a
 * 360 px search button on the left; otherwise the area's pages as tabs and a search icon.
 * On the right: Create (primary, small), Updates, Help and the avatar. On phones: Menu, the
 * area's name, search and the avatar. Which of these shows is plain CSS (app-shell.css), so
 * the first paint is right before any script runs.
 */
export function TopBar({
  create,
  updates,
  help,
  account,
  onMenu,
}: {
  create: CreateLink[];
  updates?: UpdateItem[];
  help: HelpInfo;
  account: { name: string; email: string; roles: string; links: AccountLink[]; signOut: () => Promise<void> };
  onMenu: () => void;
}) {
  const { setColumnHidden } = useShell();
  const where = useWhere();
  const createItems: MenuEntry[] = create.map((c) => ({ label: c.label, href: c.href }));
  return (
    <header className="shell-topbar">
      <button type="button" className="shell-icon-button tb-phone" onClick={onMenu} aria-haspopup="dialog" aria-label="Menu: areas and pages">
        <PageIcon name="menu" />
        <span className="text-body font-medium">Menu</span>
      </button>
      <p className="tb-phone min-w-0 flex-1 truncate text-body font-semibold text-ink">{where.area?.label ?? ""}</p>

      <button type="button" className="tb-show-pages shell-icon-button" onClick={() => setColumnHidden(false)} aria-label="Show pages beside the menu" title="Show pages">
        <PageIcon name="columns" />
      </button>
      <div className="tb-tabs min-w-0 flex-1">
        <AreaTabs />
      </div>
      <button type="button" onClick={openCommandPalette} className="tb-search-wide" aria-keyshortcuts="Control+K Meta+K /">
        <PageIcon name="search" className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate text-left text-muted">Search…</span>
        <kbd className="shell-kbd">Ctrl K</kbd>
      </button>
      <div className="tb-spacer flex-1" />

      <div className="flex shrink-0 items-center gap-1.5">
        <button type="button" onClick={openCommandPalette} className="tb-search-icon shell-icon-button" aria-label="Search (Ctrl K)" title="Search (Ctrl K)">
          <PageIcon name="search" />
        </button>
        {create.length > 0 && (
          <span className="tb-wide-only">
            <Menu label="Create" items={createItems} trigger={{ label: "Create", icon: "add", variant: "primary", size: "sm" }} align="end" />
          </span>
        )}
        {updates && <Updates items={updates} />}
        <Help info={help} />
        <AccountMenu {...account} />
      </div>
    </header>
  );
}

function Updates({ items }: { items: UpdateItem[] }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const unread = items.filter((i) => i.unread).length;
  return (
    <span className="tb-wide-only">
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread ? `Updates, ${unread} unread` : "Updates"}
        title="Updates"
        onClick={() => setOpen((o) => !o)}
        className="shell-icon-button relative"
      >
        <PageIcon name="bell" />
        {unread > 0 && <span className="shell-bell-count tabular">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <Popup
          anchor={button}
          onClose={(refocus) => {
            setOpen(false);
            if (refocus) button.current?.focus();
          }}
          align="end"
          className="w-80 overflow-hidden"
        >
          <div role="dialog" aria-label="Updates">
            <p className="border-b border-line px-4 py-3 text-body font-semibold text-ink">Updates</p>
            {items.length === 0 ? (
              <p className="px-4 py-6 text-body text-muted">Nothing new. Updates about your institute show here.</p>
            ) : (
              <ul className="max-h-96 divide-y divide-line overflow-y-auto">
                {items.map((u) => (
                  <li key={u.id} className="px-4 py-3">
                    <p className={cx("text-body text-ink", u.unread && "font-medium")}>{u.title}</p>
                    {u.body && <p className="line-clamp-2 text-meta text-muted">{u.body}</p>}
                    <p className="mt-0.5 text-caption text-muted">{u.when}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Popup>
      )}
    </span>
  );
}

function Help({ info }: { info: HelpInfo }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  return (
    <span className="tb-wide-only">
      <button ref={button} type="button" aria-haspopup="menu" aria-expanded={open} aria-label="Help" title="Help" onClick={() => setOpen((o) => !o)} className="shell-icon-button">
        <PageIcon name="help" />
      </button>
      {open && (
        <Popup anchor={button} onClose={close} align="end" className="w-72 overflow-hidden">
          <div className="border-b border-line px-4 py-3">
            <p className="text-body font-semibold text-ink">Help</p>
            {info.lines.map((l) => (
              <p key={l} className="mt-1 text-meta text-muted">
                {l}
              </p>
            ))}
          </div>
          <MenuList onKeyClose={() => close(true)}>
            <button role="menuitem" type="button" className="shell-menu-item w-full text-left" onClick={() => (close(false), openCommandPalette())}>
              Search pages and records
            </button>
            {info.links?.map((l) => (
              <a key={l.href} role="menuitem" href={l.href} className="shell-menu-item">
                {l.label}
              </a>
            ))}
            {info.email && (
              <a role="menuitem" href={`mailto:${info.email}`} className="shell-menu-item">
                Email support
              </a>
            )}
          </MenuList>
        </Popup>
      )}
    </span>
  );
}
