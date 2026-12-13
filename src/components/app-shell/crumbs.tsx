"use client";

import Link from "next/link";
import { Fragment } from "react";
import { pageHref, useShell, useWhere } from "./context";

/**
 * Crumbs above a nested page's title (6.7): the area, then the page it sits under, from the
 * menus' own labels, so "Products" or "Details" never show. Only on pages below a menu page
 * (a record, a form); a page whose header names its own crumbs (with the records above it,
 * "Courses / Data Analytics") hides these.
 */
export function ShellCrumbs() {
  const { base } = useShell();
  const where = useWhere();
  if (!where.area || !where.page || where.exact) return null;
  const crumbs = [{ label: where.area.label, href: pageHref(base, where.area.href) }];
  if (where.page.label !== where.area.label && !where.page.hidden) crumbs.push({ label: where.page.label, href: pageHref(base, where.page.href) });
  return (
    <nav aria-label="Breadcrumb" className="shell-auto-crumbs mb-2 flex min-w-0 items-center gap-1.5 text-meta text-muted">
      {crumbs.map((c, i) => (
        <Fragment key={`${i}-${c.label}`}>
          {i > 0 && (
            <span aria-hidden className="text-faint">
              /
            </span>
          )}
          <Link href={c.href} className="truncate rounded-chip hover:text-ink">
            {c.label}
          </Link>
        </Fragment>
      ))}
    </nav>
  );
}
