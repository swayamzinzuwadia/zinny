"use client";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { menuPages } from "@/server/authz/area-map";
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
  const { base } = useShell();
  const where = useWhere();
  const area = where.area;
  const pages = useMemo(() => (area ? menuPages(area) : []), [area]);
  const active = pages.findIndex((p) => p.key === where.page?.key);

  const box = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<number[] | null>(null);
  const [line, setLine] = useState<{ x: number; w: number } | null>(null);

  // Measure every tab once per area, then fit them to the room there is, again on every resize.
  useLayoutEffect(() => {
    const el = box.current;
    const m = measure.current;
    if (!el || !m) return;
    const widths = [...m.children].map((c) => (c as HTMLElement).getBoundingClientRect().width);
    const fit = () => setShown(fitTabs(widths, el.clientWidth, active, MORE_WIDTH));
    fit();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", fit);
      return () => window.removeEventListener("resize", fit);
    }
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pages, active]);

  // The underline sits under the active tab; moving it is a transform, so it slides.
  useLayoutEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('[data-tab][aria-current="page"]');
    setLine(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
  }, [shown, active]);

  if (!area || pages.length === 0) return <div className="min-w-0 flex-1" />;

  const visible = shown ?? pages.map((_, i) => i);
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
