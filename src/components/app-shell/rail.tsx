"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ShellArea } from "@/server/authz/area-map";
import { cx } from "../ui";
import { pageHref, useShell, useWhere } from "./context";
import { AreaIcon } from "./icons";

/*
 * The rail (6.6): 88 px of brand-deep, full height, one 80 × 60 item per area with a 20 px
 * icon over a 12 px label that never wraps. The active area gets a cream 12% fill, full cream
 * words and a 3 px cream bar at its left edge. Settings (institute) or System and Team (Zinny)
 * sit at the foot under a hairline. The logo tile on top links Home.
 */
export function Rail({ logo, homeLabel }: { logo: ReactNode; homeLabel: string }) {
  const { areas, base } = useShell();
  const where = useWhere();
  const main = areas.filter((a) => !a.foot);
  const foot = areas.filter((a) => a.foot);
  const inner = useRef<HTMLDivElement>(null);
  const overflow = useOverflow(inner);
  return (
    <aside className="shell-rail" aria-label="Areas">
      <div ref={inner} className="shell-rail-inner" data-overflow={overflow || undefined}>
        <Link href={base} aria-label={homeLabel} title={homeLabel} className="shell-logo">
          {logo}
        </Link>
        <nav aria-label="Areas" className="shell-rail-list">
          {main.map((a) => (
            <RailItem key={a.key} area={a} base={base} active={where.area?.key === a.key} />
          ))}
        </nav>
        {foot.length > 0 && (
          <nav aria-label="More areas" className="shell-rail-foot">
            {foot.map((a) => (
              <RailItem key={a.key} area={a} base={base} active={where.area?.key === a.key} />
            ))}
          </nav>
        )}
      </div>
    </aside>
  );
}

/**
 * Which ends of the rail hide items on a short screen: "below", "above" or both, so the rail
 * fades at that edge and nobody misses the foot's items (Settings, System, Team).
 */
function useOverflow(ref: React.RefObject<HTMLDivElement | null>): string {
  const [edges, setEdges] = useState("");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      const more = [el.scrollTop > 1 && "above", el.scrollTop + el.clientHeight < el.scrollHeight - 1 && "below"].filter(Boolean).join(" ");
      setEdges(more);
    };
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    ro?.observe(el);
    window.addEventListener("resize", check);
    return () => {
      el.removeEventListener("scroll", check);
      ro?.disconnect();
      window.removeEventListener("resize", check);
    };
  }, [ref]);
  return edges;
}

function RailItem({ area, base, active }: { area: ShellArea; base: string; active: boolean }) {
  const b = area.badge;
  return (
    <Link
      href={pageHref(base, area.href)}
      aria-current={active ? "page" : undefined}
      data-area={area.key}
      title={area.reach ? `${area.label} · ${area.reach}` : area.label}
      className={cx("shell-rail-item", active && "is-active")}
    >
      <span className="relative">
        <AreaIcon name={area.icon} />
        {b?.kind === "count" && b.count > 0 && (
          <span className="shell-badge-count tabular" aria-label={b.label} data-tone="gold">
            {b.count > 99 ? "99+" : b.count}
          </span>
        )}
        {b && b.kind !== "count" && <span className={cx("shell-badge-dot", `is-${b.kind}`)} aria-label={b.label} role="img" data-tone={b.kind === "live" ? "gold" : b.kind} />}
      </span>
      <span className="shell-rail-label" data-rail-label>
        {area.label}
      </span>
    </Link>
  );
}
