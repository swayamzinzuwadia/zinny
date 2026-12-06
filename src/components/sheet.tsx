"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, forwardRef, useActionState, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ActionIcon, type ActionIconName } from "./action-icons";
import { ConfirmDialog, useIsClient } from "./dialog";
import { useModal } from "./focus";
import { SubmitButton, type ActionState, type FormAction } from "./forms";
import { MOTION, sheetKey, sheetMorphName, type SheetTarget } from "./motion-names";
import { SheetMorph, ViewTransition, prefersReducedMotion } from "./motion-client";
import { PopupLayer } from "./popup";
import { toast } from "./toast";
import { ButtonLabel, Notice, buttonClass, cx, iconButtonClass, type ButtonVariant } from "./ui";
import "./motion.css";

/*
 * Sheets (section 6.8): a panel from the right, 440, 560 or 720 px wide, floating 8 px in from
 * the edges (full screen below 768 px). A 56 px header, a body that scrolls with 24 px inside,
 * and a 64 px footer: Cancel, then the primary button on the right.
 *
 * A sheet lives in the address (`?sheet=edit-person&person=…`): Back closes it, a refresh
 * keeps it open, and a link shares it. The page renders <Sheet id="edit-person"> (with its
 * data) when the address asks for it; <SheetLink> or a Menu item opens it. Focus stays inside;
 * Escape closes it, asking first if a field changed; focus goes back to the button that
 * opened it. <SheetForm> runs a server action: on success the sheet closes and the action's
 * message shows as a toast; an error shows at the top of the sheet.
 *
 * It grows out of the button that opened it and folds back into it (SheetMorph, 260 ms in,
 * 200 ms out). Opened straight from an address it slides in 24 px and fades.
 */

const SIZES = { simple: "md:max-w-110", default: "md:max-w-140", wide: "md:max-w-180" } as const;
export type SheetSize = keyof typeof SIZES;

/** A query string with its parameters in order, so two spellings of one address compare equal. */
function normal(pathname: string, params: URLSearchParams): string {
  const sorted = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const q = new URLSearchParams(sorted).toString();
  return q ? `${pathname}?${q}` : pathname;
}

/** The address with this sheet open, keeping everything else on it. */
export function sheetHref(pathname: string, current: URLSearchParams | null | undefined, target: SheetTarget): string {
  const p = new URLSearchParams(current?.toString() ?? "");
  p.set("sheet", target.sheet);
  for (const [k, v] of Object.entries(target.params ?? {})) p.set(k, v);
  return `${pathname}?${p.toString()}`;
}

/** The address with the sheet closed: without `sheet` and the sheet's own parameters. */
export function closedHref(pathname: string, current: URLSearchParams | null | undefined, own: string[] = []): string {
  const p = new URLSearchParams(current?.toString() ?? "");
  p.delete("sheet");
  for (const k of own) p.delete(k);
  const q = p.toString();
  return q ? `${pathname}?${q}` : pathname;
}

/**
 * What opened the sheet now open: the address that was pushed (so closing steps back through
 * history instead of adding an entry) and the button to give focus back to.
 */
const opened: { href: string | null; returnKey: string | null } = { href: null, returnKey: null };

/** Records a sheet being opened from a button on this page. Menu items and SheetLink call it. */
export function noteSheetOpened(href: string, returnKey: string | null) {
  const url = new URL(href, "http://x");
  opened.href = normal(url.pathname, url.searchParams);
  opened.returnKey = returnKey;
}

type Router = ReturnType<typeof useRouter>;

/** Opens a sheet from code: pushes its address, so Back closes it. */
export function openSheet(router: Router, href: string, returnKey: string | null = null) {
  noteSheetOpened(href, returnKey);
  router.push(href, { scroll: false, transitionTypes: [MOTION.sheet] });
}

/**
 * A link that opens a sheet, keeping the rest of the address. Styled by `className` (a button
 * class, usually). The sheet grows out of it unless `morph={false}`.
 */
export function SheetLink({
  sheet,
  params,
  morph = true,
  children,
  className,
  onClick,
  ...rest
}: SheetTarget & Omit<ComponentProps<"a">, "href" | "children"> & { morph?: boolean; children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const search = useSearchParams();
  const returnKey = useId();
  const [warm, setWarm] = useState(false);
  const target = useMemo(() => ({ sheet, params }), [sheet, params]);
  const href = sheetHref(pathname, search, target);
  const link = (
    <Link
      {...rest}
      href={href}
      scroll={false}
      prefetch={warm}
      transitionTypes={[MOTION.sheet]}
      aria-haspopup="dialog"
      data-sheet-return={returnKey}
      className={className}
      onPointerEnter={() => setWarm(true)}
      onFocus={() => setWarm(true)}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) noteSheetOpened(href, returnKey);
      }}
    >
      {children}
    </Link>
  );
  return morph ? (
    <SheetMorph target={target} opener={returnKey}>
      {link}
    </SheetMorph>
  ) : (
    link
  );
}

/**
 * A page's button that opens a sheet (a header's "Add students"): drawn like ButtonLink, with its
 * icon, and the sheet grows out of it and folds back into it (6.12).
 */
export function SheetButton({
  sheet,
  params,
  variant = "primary",
  size = "md",
  icon,
  children,
}: SheetTarget & { variant?: ButtonVariant; size?: "md" | "sm"; icon?: ActionIconName | false; children: ReactNode }) {
  return (
    <SheetLink sheet={sheet} params={params} className={buttonClass(variant, size)}>
      <ButtonLabel icon={icon}>{children}</ButtonLabel>
    </SheetLink>
  );
}

type SheetApi = {
  /** Closes the sheet: steps back if a button here opened it, otherwise takes it off the address. Asks first if a field changed, unless `force`. */
  close: (opts?: { force?: boolean }) => void;
  /** Marks the sheet as changed, so closing asks first. SheetForm does this as fields change. */
  setDirty: (dirty: boolean) => void;
  description?: ReactNode;
};

const SheetContext = createContext<SheetApi | null>(null);

/** The open sheet's controls, for content inside it. */
export function useSheet(): SheetApi {
  const api = useContext(SheetContext);
  if (!api) throw new Error("useSheet() is for content inside a <Sheet>.");
  return api;
}

/**
 * A sheet. It shows while the address says `?sheet=<id>` (or while `open`), with `params` the
 * other address parameters that belong to it: they leave with it when it closes.
 */
export function Sheet({
  id,
  params = [],
  title,
  description,
  size = "default",
  open: openProp,
  onClose,
  children,
}: {
  id: string;
  params?: string[];
  /** Heading 18/26 in the 56 px header. */
  title: string;
  /** A line or two under the header, in the body. */
  description?: ReactNode;
  size?: SheetSize;
  /**
   * Only for a sheet that isn't in the address, together with `onClose`. Without them the
   * sheet follows the address (`?sheet=<id>`), which is what pages should use.
   */
  open?: boolean;
  onClose?: () => void;
  /** <SheetForm>, or <SheetBody> and an optional <SheetFooter>. */
  children: ReactNode;
}) {
  const search = useSearchParams();
  const client = useIsClient();
  const open = onClose ? !!openProp : search?.get("sheet") === id;
  if (!client || !open) return null;
  return createPortal(
    <SheetFrame id={id} params={params} title={title} description={description} size={size} onClose={onClose}>
      {children}
    </SheetFrame>,
    document.body,
  );
}

function supportsViewTransitions() {
  return typeof document !== "undefined" && "startViewTransition" in document;
}

function SheetFrame({
  id,
  params,
  title,
  description,
  size,
  onClose,
  children,
}: {
  id: string;
  params: string[];
  title: string;
  description?: ReactNode;
  size: SheetSize;
  onClose?: () => void;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const search = useSearchParams();
  const panel = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const here = normal(pathname, new URLSearchParams(search?.toString() ?? ""));
  const ownValues = Object.fromEntries(params.map((k) => [k, search?.get(k) ?? ""]));
  const key = sheetKey(id, ownValues);
  // The button that opened it, when one on this page did.
  const [opener] = useState(() => (!onClose && opened.href === here ? opened.returnKey : null));
  // Opened by a button here, the sheet grows out of it (a view transition). Opened straight
  // from an address (a refresh, a shared link) it slides in on its own.
  const [fromAddress] = useState(() => !!onClose || opened.href !== here || !supportsViewTransitions());
  // Only that button carries the same name; with reduced motion nothing morphs. Settled when
  // it opens, so the panel's name stays put while it is open.
  const [reduced] = useState(prefersReducedMotion);
  const morph = reduced ? undefined : sheetMorphName(key, fromAddress ? null : opener);

  const leave = useCallback(() => {
    if (onClose) return onClose();
    const steppedIn = opened.href === here;
    opened.href = null;
    if (steppedIn) router.back();
    // The page's data hasn't changed, so the address changes without asking the server again.
    else window.history.replaceState(null, "", closedHref(pathname, search, params));
  }, [onClose, here, router, pathname, search, params]);

  // Through the address, a view transition folds the sheet away; otherwise it slides out first.
  const depart = useCallback(() => {
    if (!onClose && supportsViewTransitions()) leave();
    else setLeaving(true);
  }, [onClose, leave]);

  const close = useCallback(
    ({ force = false }: { force?: boolean } = {}) => {
      if (dirty && !force) setAsking(true);
      else depart();
    },
    [dirty, depart],
  );

  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(leave, 200);
    return () => clearTimeout(t);
  }, [leaving, leave]);

  useModal(panel, {
    onEscape: () => close(),
    // The button may have been drawn again while the sheet was open: find it by its mark.
    returnFocus: () => (opener ? ([...document.querySelectorAll<HTMLElement>("[data-sheet-return]")].find((el) => el.dataset.sheetReturn === opener) ?? null) : null),
    // The scrim sits beside the panel on the page body (each has its own view transition, which
    // React only runs when no element wraps them): it stays live, so a click on it arrives.
    alsoLive: [scrim],
  });

  const api = useMemo<SheetApi>(() => ({ close, setDirty, description }), [close, description]);

  return (
    <>
      <ViewTransition enter={fromAddress ? "none" : "scrim-in"} exit="scrim-out" default="none">
        <div ref={scrim} aria-hidden data-sheet-scrim="" className={cx("fixed inset-0 z-(--z-scrim) bg-ink/30", leaving ? "kit-fade-leave" : fromAddress && "kit-scrim-enter")} onClick={() => close()} />
      </ViewTransition>
      <ViewTransition name={morph} share="sheet-morph" enter={fromAddress ? "none" : "sheet-in"} exit="sheet-out" default="none">
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          data-sheet={id}
          className={cx(
            "fixed inset-0 z-(--z-sheet) flex flex-col bg-surface text-body text-ink outline-none md:inset-y-2 md:right-2 md:left-auto md:w-full md:rounded-card md:border md:border-line md:shadow-sheet",
            SIZES[size],
            leaving ? "kit-sheet-leave" : fromAddress && "kit-sheet-enter",
          )}
        >
          <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line pr-3 pl-6">
            <h2 id={titleId} className="min-w-0 flex-1 truncate text-heading font-semibold text-ink" title={title}>
              {title}
            </h2>
            <button type="button" aria-label="Close" title="Close" className={cx(iconButtonClass("quiet", "md"), "text-muted hover:text-ink")} onClick={() => close()}>
              <ActionIcon name="close" />
            </button>
          </header>
          {/* Dropdowns, date pickers and menus opened in the sheet open above it. */}
          <PopupLayer z="var(--z-sheet)">
            <SheetContext.Provider value={api}>{children}</SheetContext.Provider>
          </PopupLayer>
        </div>
      </ViewTransition>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        spec={{
          title: "Discard your changes?",
          body: `What you changed in “${title}” isn't saved yet.`,
          confirmLabel: "Discard changes",
          cancelLabel: "Keep editing",
          destructive: true,
        }}
        onConfirm={() => {
          setDirty(false);
          depart();
        }}
      />
    </>
  );
}

/** The sheet's scrolling middle: 24 px inside, with the sheet's description first. */
export const SheetBody = forwardRef<HTMLDivElement, { children: ReactNode; className?: string }>(function SheetBody({ children, className }, ref) {
  const sheet = useContext(SheetContext);
  return (
    <div ref={ref} className={cx("min-h-0 flex-1 overflow-y-auto overscroll-contain p-6", className)}>
      {sheet?.description && <div className="mb-5 max-w-[72ch] text-body text-muted">{sheet.description}</div>}
      {children}
    </div>
  );
});

/** The 64 px footer: Cancel first, the primary button last, on the right. */
export function SheetFooter({ children }: { children: ReactNode }) {
  return <div className="flex h-16 shrink-0 items-center justify-end gap-2 border-t border-line bg-surface px-6">{children}</div>;
}

/** A button that closes the sheet (asking first if something changed): "Cancel" by default. */
export function SheetClose({ children = "Cancel", variant = "secondary" }: { children?: string; variant?: "secondary" | "quiet" | "primary" }) {
  const sheet = useSheet();
  return (
    <button type="button" className={buttonClass(variant)} onClick={() => sheet.close()}>
      <ButtonLabel>{children}</ButtonLabel>
    </button>
  );
}

/**
 * A sheet's form, run by a server action. The fields scroll in the body; the footer holds
 * Cancel and `submitLabel`. On success the sheet closes and the action's message shows as a
 * toast; an error shows at the top of the sheet, and what was typed stays.
 */
export function SheetForm({
  action,
  submitLabel,
  pendingText = "Saving…",
  cancelLabel = "Cancel",
  children,
}: {
  action: FormAction;
  /** Says exactly what happens: "Save details". */
  submitLabel: string;
  pendingText?: string;
  cancelLabel?: string;
  children: ReactNode;
}) {
  const sheet = useSheet();
  const [state, formAction] = useActionState(action, null as ActionState);
  const body = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  // React empties a form after every action, even one that came back with an error, which
  // throws away what was typed: only a success may. A native listener, because React resets
  // the form while its own events are paused; capturing, so the fields' own reset listeners
  // (dropdowns, date fields) don't run either.
  const allowReset = useRef(false);
  allowReset.current = !!state?.ok;
  useEffect(() => {
    const el = form.current;
    if (!el) return;
    const keep = (e: Event) => {
      if (allowReset.current) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    el.addEventListener("reset", keep, true);
    return () => el.removeEventListener("reset", keep, true);
  }, []);

  useEffect(() => {
    if (state?.ok) {
      toast(state.ok);
      sheet.close({ force: true });
    } else if (state?.error) body.current?.scrollTo({ top: 0 });
    // Only when a new result arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form ref={form} action={formAction} className="flex min-h-0 flex-1 flex-col" onInput={() => sheet.setDirty(true)} onChange={() => sheet.setDirty(true)}>
      <SheetBody ref={body}>
        {state?.error && (
          <div role="alert" className="mb-5" key={`error-${state.at ?? ""}`}>
            <Notice tone="danger">{state.error}</Notice>
          </div>
        )}
        <div className="space-y-4">{children}</div>
      </SheetBody>
      <SheetFooter>
        <SheetClose>{cancelLabel}</SheetClose>
        <SubmitButton pendingText={pendingText}>{submitLabel}</SubmitButton>
      </SheetFooter>
    </form>
  );
}
