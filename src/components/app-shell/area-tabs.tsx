"use client";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { menuPages, type ShellArea } from "@/server/authz/area-map";
import { Menu, type MenuEntry } from "../menu";
import { cx } from "../ui";
import { pageHref, useShell, useWhere } from "./context";
import { fitTabs } from "./tabs-fit";

/** The More button's width, with its gap: "More" and a caret at 14/500. */
export const MORE_WIDTH = 88;

/*
 * The area's pages as top-bar tabs (6.6): on tablets, and at any width with the page column
 * hidden. As many as fit, in order, with the rest under More (under the page column's group
 * labels), and the page you are on always one of the visible tabs. The 2 px underline slides
 * to the tab you open.
 */
export function AreaTabs() {
  const where = useWhere();
  const area = where.area;
  if (!area || menuPages(area).length === 0) return <div className="min-w-0 flex-1" />;
  // A new area starts its own fitting: the last area's tabs (and its indexes) never carry over.
  return <TabsOf key={area.key} area={area} activeKey={where.page?.key} />;
}

function TabsOf({ area, activeKey }: { area: ShellArea; activeKey: string | undefined }) {
  const { base, columnHidden } = useShell();
  const pages = useMemo(() => menuPages(area), [area]);
  const active = pages.findIndex((p) => p.key === activeKey);

  const box = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<number[] | null>(null);
  const [line, setLine] = useState<{ x: number; w: number } | null>(null);

  // Fit the tabs to the room there is, measuring them each time: while the page column shows
  // the tabs are hidden (no width at all), so they are measured once they can be seen again,
  // after "Hide pages" or a resize.
  useLayoutEffect(() => {
    const el = box.current;
    const m = measure.current;
    if (!el || !m) return;
    const fit = () => {
      const room = el.clientWidth;
      if (room === 0) return;
      const widths = [...m.children].map((c) => (c as HTMLElement).getBoundingClientRect().width);
      setShown(fitTabs(widths, room, active, MORE_WIDTH));
    };
    fit();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", fit);
      return () => window.removeEventListener("resize", fit);
    }
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pages, active, columnHidden]);

  // The underline sits under the active tab; moving it is a transform, so it slides.
  useLayoutEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('[data-tab][aria-current="page"]');
    setLine(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
  }, [shown, active]);

  // Only indexes of this area's pages (a stale fit never names a page that isn't here).
  const visible = (shown ?? pages.map((_, i) => i)).filter((i) => i < pages.length);
  const rest = pages.filter((_, i) => !visible.includes(i));
  const more: MenuEntry[] = [];
  let lastGroup: string | undefined = undefined;
  for (const p of rest) {
    if (p.group && p.group !== lastGroup) more.push({ heading: p.group });
    lastGroup = p.group;
    more.push({ label: p.label, href: pageHref(base, p.href), icon: false, checked: undefined });
  }

  return (
    <div ref={box} className="shell-tabs" role="navigation" aria-label={`${area.label} pages`}>
      {/* Every tab, laid out off screen, to measure. */}
      <div ref={measure} aria-hidden className="shell-tabs-measure">
        {pages.map((p) => (
          <span key={p.key} className="shell-tab">
            {p.label}
          </span>
        ))}
      </div>
      <div className={cx("shell-tabs-row", !shown && "is-unmeasured")}>
        {visible.map((i) => {
          const p = pages[i];
          const on = i === active;
          return (
            <Link key={p.key} href={pageHref(base, p.href)} data-tab aria-current={on ? "page" : undefined} className={cx("shell-tab", on && "is-active")}>
              {p.label}
            </Link>
          );
        })}
        {rest.length > 0 && (
          <span className="shell-tab-more">
            <Menu label={`More ${area.label} pages`} items={more} trigger={{ label: "More", icon: false, caret: true, variant: "quiet", size: "sm", className: "text-ink" }} align="start" />
          </span>
        )}
        {line && <span aria-hidden className="shell-tab-line" style={{ transform: `translateX(${line.x}px) scaleX(${line.w / 100})` }} />}
      </div>
    </div>
  );
}
