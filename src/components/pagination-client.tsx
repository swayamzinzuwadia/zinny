"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ActionIcon } from "./action-icons";
import { EN_DASH, formatCount } from "./format";
import { useListNav } from "./list-nav";
import { Menu } from "./menu";
import { PAGE_SIZES, pageRange } from "./paging";
import { ButtonLabel, buttonClass, cx, iconButtonClass } from "./ui";

/* The browser half of Pagination (./pagination). */

export type PageMode = {
  page: number;
  pageSize: number;
  total: number;
  sizes?: readonly number[];
  /** The size the address leaves out. */
  defaultSize?: number;
  pageKey?: string;
  sizeKey?: string;
  /** "users" in "Rows per page" and the read-out. */
  noun?: [string, string];
};

export type CursorMode = {
  /** Cursors for the next newer and older pages; null at either end. */
  cursor: { newer?: string | null; older?: string | null };
  newerKey?: string;
  olderKey?: string;
  /** How many rows this page shows: "Showing 50". */
  shown?: number;
};

export function Pagination(props: PageMode | CursorMode) {
  return "cursor" in props ? <CursorPages {...props} /> : <NumberedPages {...props} />;
}

function NavButton({ href, label, icon, onGo, children }: { href: string | null; label: string; icon: "back" | "forward"; onGo: (href: string) => void; children?: ReactNode }) {
  const text = children !== undefined;
  const cls = text ? buttonClass("secondary", "sm") : cx(iconButtonClass("secondary", "sm"));
  const inner = text ? <ButtonLabel icon={icon}>{children}</ButtonLabel> : <ActionIcon name={icon} />;
  if (!href)
    return (
      <button type="button" disabled aria-label={text ? undefined : label} title={text ? undefined : label} className={cls}>
        {inner}
      </button>
    );
  return (
    <Link
      href={href}
      aria-label={text ? undefined : label}
      title={text ? undefined : label}
      className={cls}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onGo(href);
      }}
    >
      {inner}
    </Link>
  );
}

function NumberedPages({ page, pageSize, total, sizes = PAGE_SIZES, defaultSize = 50, pageKey = "page", sizeKey = "size", noun = ["row", "rows"] }: PageMode) {
  const nav = useListNav({ pageKey });
  if (total <= 0) return null;
  const range = pageRange(page, pageSize, total);
  const last = Math.max(1, Math.ceil(total / pageSize));
  const to = (p: number) => nav.hrefWith({ [pageKey]: p <= 1 ? null : String(p) }, { keepPage: true });
  const prev = page > 1 ? to(Math.min(page - 1, last)) : null;
  const next = page < last ? to(page + 1) : null;
  const go = (href: string) => nav.go(href, { scroll: true });
  return (
    <nav aria-label="Pages" className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <Menu
        label="Rows per page"
        trigger={{ label: `${pageSize} per page`, icon: false, variant: "quiet", size: "sm", caret: true }}
        align="start"
        searchable={false}
        items={sizes.map((n) => ({ label: `${n} ${noun[1]} per page`, icon: false, checked: n === pageSize, onSelect: () => nav.apply({ [sizeKey]: n === defaultSize ? null : String(n) }) }))}
      />
      <div className="flex items-center gap-3">
        <span className="text-meta whitespace-nowrap text-muted tabular-nums" aria-live="polite">
          {range ? `${formatCount(range.from)}${EN_DASH}${formatCount(range.to)} of ${formatCount(total)}` : `Past the last page of ${formatCount(total)}`}
        </span>
        <div className="flex items-center gap-1">
          <NavButton href={prev} label="Previous page" icon="back" onGo={go} />
          <NavButton href={next} label="Next page" icon="forward" onGo={go} />
        </div>
      </div>
    </nav>
  );
}

function CursorPages({ cursor, newerKey = "after", olderKey = "before", shown }: CursorMode) {
  const nav = useListNav({ pageKey: olderKey });
  const newer = cursor.newer ? nav.hrefWith({ [newerKey]: cursor.newer, [olderKey]: null }, { keepPage: true }) : null;
  const older = cursor.older ? nav.hrefWith({ [olderKey]: cursor.older, [newerKey]: null }, { keepPage: true }) : null;
  if (!newer && !older && shown === undefined) return null;
  const go = (href: string) => nav.go(href, { scroll: true });
  return (
    <nav aria-label="Pages" className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <span className="text-meta text-muted tabular-nums">{shown !== undefined ? `Showing ${formatCount(shown)}` : ""}</span>
      <div className="flex items-center gap-2">
        <NavButton href={newer} label="Newer" icon="back" onGo={go}>
          Newer
        </NavButton>
        <NavButton href={older} label="Older" icon="forward" onGo={go}>
          Older
        </NavButton>
      </div>
    </nav>
  );
}
