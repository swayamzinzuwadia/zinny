"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useSyncExternalStore, useTransition } from "react";
import { MOTION } from "./motion-names";

/*
 * How lists change their address (section 6.9): every filter, sort and page lives in the
 * address and applies at once through router.replace inside a transition, so rows move to
 * their new places and Back leaves the list instead of undoing each filter. While the new
 * rows load, the table dims (after 160 ms).
 */

const pending = new Set<symbol>();
/**
 * The address the latest change is heading for. While it loads, the next change builds on it
 * rather than on the address still showing, so two quick changes (typing, then a filter)
 * never undo each other.
 */
let heading: { href: string; at: number } | null = null;
/** A change still on its way after this long has failed or been left behind. */
const HEADING_MS = 10_000;
// Back and Forward go somewhere else entirely: forget where the last change was heading.
if (typeof window !== "undefined") window.addEventListener("popstate", () => (heading = null));
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Whether a list on the page is waiting for its new rows. */
export function useListPending(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => pending.size > 0,
    () => false,
  );
}

/** The address with some parameters set or removed (`null` or "" removes), and the page reset. */
export function withParams(pathname: string, current: URLSearchParams | null | undefined, changes: Record<string, string | null | undefined>, resetKeys: string[] = []): string {
  const p = new URLSearchParams(current?.toString() ?? "");
  for (const [k, v] of Object.entries(changes)) {
    if (v === null || v === undefined || v === "") p.delete(k);
    else p.set(k, v);
  }
  for (const k of resetKeys) if (!(k in changes)) p.delete(k);
  const q = p.toString();
  return q ? `${pathname}?${q}` : pathname;
}

/**
 * The current address and a way to change it in place: `apply({ status: "active" })` sets a
 * parameter (and drops `page`), in a transition, without scrolling.
 */
export function useListNav({ pageKey = "page" }: { pageKey?: string } = {}) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const params = useSearchParams();
  const [isPending, start] = useTransition();
  const me = useRef(Symbol("list"));

  useEffect(() => {
    if (!isPending) return;
    const id = me.current;
    pending.add(id);
    emit();
    return () => {
      pending.delete(id);
      // Arrived (or given up): the address on screen is the one to build on again.
      if (pending.size === 0) heading = null;
      emit();
    };
  }, [isPending]);

  /** `scroll: true` brings the top of the page back into view (a new page of results). */
  const go = useCallback(
    (href: string, { scroll = false }: { scroll?: boolean } = {}) => {
      heading = { href, at: Date.now() };
      start(() => router.replace(href, { scroll, transitionTypes: [MOTION.filter] }));
    },
    [router],
  );
  const hrefWith = useCallback(
    (changes: Record<string, string | null | undefined>, { keepPage = false } = {}) => {
      const here = withParams(pathname, params, {});
      const ahead = heading && heading.href !== here && heading.href.startsWith(pathname) && Date.now() - heading.at < HEADING_MS ? heading.href : null;
      const base = ahead ? new URLSearchParams(ahead.slice(pathname.length).replace(/^\?/, "")) : params;
      return withParams(pathname, base, changes, keepPage ? [] : [pageKey]);
    },
    [pathname, params, pageKey],
  );
  const apply = useCallback((changes: Record<string, string | null | undefined>, opts?: { keepPage?: boolean }) => go(hrefWith(changes, opts)), [go, hrefWith]);

  return { params, pathname, go, hrefWith, apply, isPending };
}
