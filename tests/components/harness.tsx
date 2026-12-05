/**
 * A small harness for the kit's browser components, in jsdom: render into the document, act,
 * press keys, and a stand-in for Next's router that keeps the address in the real
 * window.location (push, replace, back and popstate behave as in the browser).
 *
 * In a test file:
 *   // @vitest-environment jsdom
 *   vi.mock("next/navigation", async () => (await import("./harness")).navigation);
 *   vi.mock("next/link", async () => (await import("./harness")).link);
 */
import { act, forwardRef, useSyncExternalStore, type AnchorHTMLAttributes, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/* ─────────────── What jsdom lacks ─────────────── */

if (typeof window !== "undefined") {
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
  if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};
  if (!window.matchMedia)
    window.matchMedia = (query: string) =>
      ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }) as MediaQueryList;
}

/* ─────────────── The address ─────────────── */

const listeners = new Set<() => void>();
let snapshot = "";
const notify = () => {
  snapshot = typeof window === "undefined" ? "" : window.location.pathname + window.location.search;
  listeners.forEach((l) => l());
};
if (typeof window !== "undefined") {
  window.addEventListener("popstate", notify);
  // Next keeps its router in step with history.pushState and replaceState; so does this one.
  for (const method of ["pushState", "replaceState"] as const) {
    const original = window.history[method].bind(window.history);
    window.history[method] = (data: unknown, unused: string, url?: string | URL | null) => {
      original(data, unused, url);
      notify();
    };
  }
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const current = () => snapshot;

/** Every navigation the components asked for, newest last. */
export const navigations: { kind: "push" | "replace" | "back"; href?: string; options?: unknown }[] = [];

export const router = {
  push: vi.fn((href: string, options?: unknown) => {
    navigations.push({ kind: "push", href, options });
    window.history.pushState({}, "", href);
  }),
  replace: vi.fn((href: string, options?: unknown) => {
    navigations.push({ kind: "replace", href, options });
    window.history.replaceState({}, "", href);
  }),
  back: vi.fn(() => {
    navigations.push({ kind: "back" });
    window.history.back();
  }),
  forward: vi.fn(() => window.history.forward()),
  prefetch: vi.fn(),
  refresh: vi.fn(),
};

const paramCache = new Map<string, URLSearchParams>();

export const navigation = {
  useRouter: () => router,
  usePathname: () => {
    const at = useSyncExternalStore(subscribe, current, () => "");
    return at.split("?")[0] || "/";
  },
  useSearchParams: () => {
    const at = useSyncExternalStore(subscribe, current, () => "");
    const q = at.includes("?") ? at.slice(at.indexOf("?") + 1) : "";
    if (!paramCache.has(q)) paramCache.set(q, new URLSearchParams(q));
    return paramCache.get(q)!;
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
};

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean | null; scroll?: boolean; replace?: boolean; transitionTypes?: string[]; children?: ReactNode };

/** Next's Link: a plain anchor that pushes through the router, as Link does on a plain click. */
const Link = forwardRef<HTMLAnchorElement, LinkProps>(function Link({ href, prefetch: _p, scroll, replace, transitionTypes, children, onClick, ...rest }, ref) {
  void _p;
  return (
    <a
      ref={ref}
      href={href}
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        (replace ? router.replace : router.push)(href, { scroll, transitionTypes });
      }}
    >
      {children}
    </a>
  );
});

export const link = { default: Link, __esModule: true };

/** Puts the address where a test wants it, as a fresh page load would. */
export function at(href: string) {
  window.history.replaceState({}, "", href);
  navigations.length = 0;
}

/* ─────────────── Rendering ─────────────── */

let roots: { root: Root; host: HTMLElement }[] = [];

export function render(ui: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(ui));
  roots.push({ root, host });
  return {
    host,
    rerender: (next: ReactNode) => act(() => root.render(next)),
  };
}

export function cleanup() {
  for (const { root, host } of roots) {
    act(() => root.unmount());
    host.remove();
  }
  roots = [];
  document.body.innerHTML = "";
}

/** Lets effects, microtasks and timers queued by the last change run. */
export async function settle(ms = 0) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

export function click(el: Element | null | undefined) {
  if (!el) throw new Error("Nothing to click");
  act(() => {
    (el as HTMLElement).click();
  });
}

/** A key on the focused element (or `target`), bubbling like a real one. */
export function press(key: string, opts: { shift?: boolean; ctrl?: boolean; meta?: boolean; target?: Element | null } = {}) {
  const target = opts.target ?? document.activeElement ?? document.body;
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey: !!opts.shift, ctrlKey: !!opts.ctrl, metaKey: !!opts.meta, bubbles: true, cancelable: true }));
  });
}

/** Types into an input as a person would: React sees a change event. */
export function type(input: HTMLInputElement, text: string) {
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

export const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector);
export const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => [...root.querySelectorAll<T>(selector)];

/** An element by its role and accessible name (aria-label, or its text). */
export function byRole(role: string, name?: string | RegExp, root: ParentNode = document): HTMLElement | null {
  const implicit: Record<string, string> = { button: "button", link: "a[href]", textbox: "input:not([type]),input[type=text],input[type=search],input[type=email]", checkbox: "input[type=checkbox]", searchbox: "input[type=search]", table: "table", navigation: "nav", img: "svg[role=img]" };
  const els = $$<HTMLElement>(`[role="${role}"]${implicit[role] ? `,${implicit[role]}` : ""}`, root).filter((el) => !el.getAttribute("role") || el.getAttribute("role") === role);
  if (name === undefined) return els[0] ?? null;
  const labelledBy = (el: HTMLElement) => el.getAttribute("aria-labelledby")?.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
  const nameOf = (el: HTMLElement) => (el.getAttribute("aria-label") ?? labelledBy(el) ?? el.textContent ?? "").replace(/\s+/g, " ").trim();
  return els.find((el) => (typeof name === "string" ? nameOf(el) === name : name.test(nameOf(el)))) ?? null;
}
