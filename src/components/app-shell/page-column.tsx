"use client";

import Link from "next/link";
import { cx } from "../ui";
import { groupedPages, pageHref, useShell, useWhere } from "./context";
import { PageIcon } from "./icons";

/*
 * The page column (6.6): 248 px of surface beside the rail, at 1280 px and wider. Its head
 * names the area, then the institute and your reach in it; then every page of the area,
 * grouped, never folding. "Hide pages" at its foot puts the pages in the top bar as tabs.
 */
export function PageColumn({ orgName }: { orgName: string }) {
  const { base, setColumnHidden } = useShell();
  const where = useWhere();
  const area = where.area;
  return (
    <aside className="shell-column" aria-label={area ? `${area.label} pages` : "Pages"}>
      <div className="shell-column-inner">
        {area && (
          <>
            <div className="shell-column-head">
              <p className="truncate text-heading font-semibold text-ink">{area.label}</p>
              <p className="truncate text-meta text-muted" title={[orgName, area.reach].filter(Boolean).join(" · ")}>
                {[orgName, area.reach].filter(Boolean).join(" · ")}
              </p>
            </div>
            <nav aria-label={`${area.label} pages`} className="shell-column-list">
              {groupedPages(area).map((g, i) => (
                <div key={g.group ?? `g${i}`}>
                  {g.group && <p className="shell-group-label">{g.group}</p>}
                  <ul className="space-y-0.5">
                    {g.pages.map((p) => {
                      const active = where.page?.key === p.key;
                      return (
                        <li key={p.key}>
                          <Link href={pageHref(base, p.href)} aria-current={active ? "page" : undefined} className={cx("shell-page-item", active && "is-active")}>
                            <PageIcon name={p.icon} className="shrink-0" />
                            <span className="min-w-0 flex-1 truncate">{p.label}</span>
                            {!!p.count && (
                              <span className="shell-count tabular" aria-label={`${p.count} waiting`}>
                                {p.count > 99 ? "99+" : p.count}
                              </span>
                            )}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>
          </>
        )}
        <div className="shell-column-foot">
          <button type="button" onClick={() => setColumnHidden(true)} className="shell-page-item text-muted" aria-label="Hide pages: show them as tabs in the top bar">
            <PageIcon name="columns" className="shrink-0" />
            <span>Hide pages</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
