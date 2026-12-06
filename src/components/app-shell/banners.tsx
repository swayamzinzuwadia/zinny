"use client";

import type { ReactNode } from "react";
import { usePageWhere } from "./context";
import { onPages } from "./placement";

/**
 * The panel's banners (the adminBanners slot), drawn once by the layout with what each one
 * needs to know (the licence's end, the trial's days). A layout isn't drawn again when the
 * browser moves to another page, and nothing has to be: each banner picks its form for the
 * page on screen here, in the browser, from the committed path (never the link just clicked,
 * so nothing moves before the page does). A bar sits above the top bar (CSS order), a full
 * banner above the page.
 */
export function ShellBanners({ children }: { children?: ReactNode }) {
  return <div className="contents">{children}</div>;
}

/**
 * A banner that shows in full on some pages (`fullOn`, paths below the panel's root: "" is
 * Home) and as a bar, or nothing, on the rest.
 */
export function PlacedBanner({ full, bar, fullOn }: { full: ReactNode; bar?: ReactNode; fullOn: readonly string[] }) {
  const { rel } = usePageWhere();
  return <>{onPages(rel, fullOn) ? full : (bar ?? null)}</>;
}

/** A banner placed in some areas only (its slot entry's `where`); `areas` null is everywhere. */
export function BannerIn({ areas, children }: { areas: readonly string[] | null; children: ReactNode }) {
  const { area } = usePageWhere();
  if (areas && !areas.includes(area?.key ?? "home")) return null;
  return <>{children}</>;
}
