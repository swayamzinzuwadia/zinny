import Link from "next/link";
import { Children, Fragment, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { ActionIcon, iconFor, isDestructive, type ActionIconName } from "./action-icons";
import { DateField, DateTimeField, TimeField } from "./date-time-fields";
import { formatCount } from "./format";
import { Popover } from "./popover";
import type { Tone } from "./status";
import { TabStrip } from "./tab-strip";

export { ActionIcon, iconFor, type ActionIconName } from "./action-icons";
export { DateField, DateTimeField, TimeField } from "./date-time-fields";
export type { Tone } from "./status";

export { Select } from "./select";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

/*
 * The kit's look follows docs/v2/admin-redesign.md, section 6: white paper on cream, fine
 * lines, type for hierarchy, colour only where it means something. Every value is a token
 * from src/app/globals.css; /dev/kit shows every component in every state.
 */

/* ─────────────── Brand ─────────────── */

export function LogoMark({ size = 36, className }: { size?: number; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brand/zinny-mark.png" alt="" width={size} height={size} className={className} />;
}

/** Full lockup. `tone="cream"` for dark green backgrounds. */
export function Logo({ height = 32, tone = "green" }: { height?: number; tone?: "green" | "cream" }) {
  return (
    <span className="inline-flex items-center gap-2.5" aria-label="Zinny">
      <LogoMark size={height} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={tone === "cream" ? "/brand/zinny-wordmark-cream.png" : "/brand/zinny-wordmark.png"}
        alt="zinny"
        style={{ height: height * 0.95, width: "auto" }}
      />
    </span>
  );
}

/* ─────────────── Small icons the kit draws itself ─────────────── */

const GLYPHS = {
  info: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 7.2v3.6M8 5.1v.1" />
    </>
  ),
  done: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="m5.5 8.2 1.8 1.8 3.3-3.6" />
    </>
  ),
  clock: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.8V8l2 1.3" />
    </>
  ),
  warn: (
    <>
      <path d="M7.1 2.6a1 1 0 0 1 1.8 0l5.2 9.6a1 1 0 0 1-.9 1.5H2.8a1 1 0 0 1-.9-1.5z" />
      <path d="M8 6.4v2.8M8 11.1v.1" />
    </>
  ),
  error: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.9v3.5M8 10.9v.1" />
    </>
  ),
  empty: (
    <>
      <path d="M2.5 9.5 4.3 3.9c.1-.4.5-.7 1-.7h5.4c.5 0 .9.3 1 .7l1.8 5.6" />
      <path d="M2.5 9.5v2.6c0 .6.5 1.1 1.1 1.1h8.8c.6 0 1.1-.5 1.1-1.1V9.5H10l-.8 1.4H6.8L6 9.5z" />
    </>
  ),
  chevron: <path d="M4 6.2 8 10l4-3.8" />,
} as const;

function Glyph({ name, className = "size-4 shrink-0" }: { name: keyof typeof GLYPHS; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className}>
      {GLYPHS[name]}
    </svg>
  );
}

/* ─────────────── Layout ─────────────── */

/** Content widths (section 6.6): lists and monitors, records and overviews, settings and long forms. */
const WIDTH = { wide: "max-w-wide", standard: "max-w-standard", narrow: "max-w-narrow" } as const;

export type Crumb = { label: string; href?: string };

/**
 * The top of every page: an optional trail of the pages above it, the title (the page's only
 * h1) with an optional status badge, and the page's actions centred on the title row, then a
 * facts line or a subtitle, and optional tabs. At most one primary action and two secondary
 * ones; the rest belong under More.
 */
export function PageHeader({
  title,
  subtitle,
  actions,
  crumbs,
  status,
  facts,
  wrapFacts,
  tabs,
  width,
  about,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** The pages above this one, nested pages only: "Live classes / Batches". */
  crumbs?: Crumb[];
  /** A badge beside the title: the record's state. */
  status?: ReactNode;
  /** One line of short facts, joined by " · ". It truncates rather than wrap (see `wrapFacts`). */
  facts?: ReactNode[];
  /** On a phone, let the facts wrap onto more lines instead of cutting them (a record whose facts all matter). */
  wrapFacts?: boolean;
  /** Underline tabs for a record's pages. */
  tabs?: ReactNode;
  /** Keeps the header to the page's content width. */
  width?: keyof typeof WIDTH;
  /** Definitions behind an "About these numbers" button, instead of a long subtitle. */
  about?: ReactNode | { label: string; content: ReactNode };
}) {
  const shownFacts = (facts ?? []).filter((f) => f !== null && f !== undefined && f !== false && f !== "");
  const aboutPanel = about && typeof about === "object" && !isValidElement(about) && "content" in about ? about : about ? { label: "About these numbers", content: about } : null;
  return (
    <header className={cx("mb-6", width && WIDTH[width])}>
      {crumbs && crumbs.length > 0 && (
        // data-page-crumbs: the shell's own crumbs (area / page) step aside for these, which name the records above.
        <nav aria-label="Breadcrumb" data-page-crumbs className="mb-2 flex min-w-0 items-center gap-1.5 text-meta text-muted">
          {crumbs.map((c, i) => (
            <Fragment key={`${i}-${c.label}`}>
              {i > 0 && (
                <span aria-hidden className="text-faint">
                  /
                </span>
              )}
              {c.href ? (
                <Link href={c.href} className="truncate rounded-chip hover:text-ink">
                  {c.label}
                </Link>
              ) : (
                <span className="truncate">{c.label}</span>
              )}
            </Fragment>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="min-w-0 text-title font-semibold tracking-title text-ink">{title}</h1>
          {status}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {(shownFacts.length > 0 || (aboutPanel && !subtitle)) && (
        <div className="mt-1 flex min-w-0 items-center gap-3 text-meta text-muted">
          {shownFacts.length > 0 && (
            // The whole line as a tooltip, since it truncates.
            <p className={cx("min-w-0", wrapFacts ? "max-sm:break-words sm:truncate" : "truncate")} title={factsText(shownFacts)}>
              {shownFacts.map((f, i) => (
                <Fragment key={i}>
                  {i > 0 && " · "}
                  {f}
                </Fragment>
              ))}
            </p>
          )}
          {aboutPanel && !subtitle && <About label={aboutPanel.label}>{aboutPanel.content}</About>}
        </div>
      )}
      {subtitle && (
        <div className="mt-1.5 max-w-[72ch] text-body text-muted">
          {subtitle}
          {aboutPanel && (
            <span className="ml-2 inline-flex align-middle">
              <About label={aboutPanel.label}>{aboutPanel.content}</About>
            </span>
          )}
        </div>
      )}
      {/* The header's own 24 px follows the tabs, so Tabs' bottom margin goes. */}
      {tabs && <div className="mt-4 [&>*:last-child]:mb-0">{tabs}</div>}
    </header>
  );
}

/** The facts line as plain text, for its tooltip: the words of each fact, joined by " · ". */
function factsText(facts: ReactNode[]): string | undefined {
  const text = (n: ReactNode): string =>
    typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(text).join("") : isValidElement<{ children?: ReactNode }>(n) ? text(n.props.children) : "";
  const joined = facts.map(text).filter((t) => t.trim() !== "").join(" · ");
  return joined || undefined;
}

/**
 * A small button that opens the definitions beside it. The panel stays on the screen, even
 * from the end of a phone's facts line, and Escape or a click outside closes it.
 */
function About({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Popover
      label={label}
      className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-meta font-medium text-brand transition-colors duration-150 hover:bg-brand-soft aria-expanded:bg-brand-soft"
      panelClassName="w-80 max-w-[calc(100vw-1rem)] p-4 text-body text-ink"
      trigger={
        <>
          <Glyph name="info" className="size-3.5 shrink-0" />
          {label}
        </>
      }
    >
      {children}
    </Popover>
  );
}

export function Card({ className, children, ...rest }: ComponentProps<"div">) {
  return (
    <div data-card="" className={cx("rounded-card border border-line bg-surface p-5 shadow-card", className)} {...rest}>
      {children}
    </div>
  );
}

/** A card header's action: a quiet button link on the right ("See all", "Edit plan"). */
export type CardAction = { href: string; label: string; icon?: ActionIconName | false };

function isCardAction(a: unknown): a is CardAction {
  return !!a && typeof a === "object" && !isValidElement(a) && "href" in a && "label" in a;
}

/**
 * A card's title (lead, 500), with a short `hint` on the right ("3 waiting") and an optional
 * `action`: give `{ href, label }` for the usual quiet button, or any element. A hint too long
 * to sit beside the title drops under it and wraps there; the title is never squeezed.
 */
export function CardTitle({ children, hint, action }: { children: ReactNode; hint?: ReactNode; action?: CardAction | ReactNode }) {
  const act = isCardAction(action) ? (
    <ActionLink href={action.href} icon={action.icon}>
      {action.label}
    </ActionLink>
  ) : (
    action
  );
  return (
    <div className={cx("mb-4 flex flex-wrap justify-between gap-x-3 gap-y-1", act ? "items-center" : "items-baseline")}>
      <h2 className="min-w-0 text-lead font-medium wrap-break-word text-ink">{children}</h2>
      {(hint || act) && (
        <div className="flex min-w-0 items-center gap-3">
          {hint && <span className="min-w-0 text-meta text-muted">{hint}</span>}
          {act && <span className="-my-1 -mr-3 flex shrink-0 items-center gap-1">{act}</span>}
        </div>
      )}
    </div>
  );
}

/** The same component under the name the redesign uses. */
export const CardHeader = CardTitle;

/* ─────────────── Badges and notices ─────────────── */

const TONES: Record<Tone, string> = {
  neutral: "bg-sunken text-muted",
  brand: "bg-brand-soft text-brand-strong",
  gold: "bg-gold-soft text-gold-strong",
  info: "bg-info-soft text-info",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
};

/**
 * A state in a word: 20 px, a pill, with an optional dot (`dot="pulse"` for Live now). The
 * word and tone come from statusTone() in ./status. Gold carries data-tone="gold" so the
 * demo crawl can count gold on a screen.
 */
export function Badge({ tone = "neutral", dot, children }: { tone?: Tone; dot?: boolean | "pulse"; children: ReactNode }) {
  return (
    <span data-tone={tone} className={cx("inline-flex h-5 max-w-full items-center gap-1.5 rounded-full px-2 text-caption font-medium whitespace-nowrap", TONES[tone])}>
      {dot && <span aria-hidden className={cx("size-1.5 shrink-0 rounded-full bg-current", dot === "pulse" && "now-dot")} />}
      {children}
    </span>
  );
}

const NOTICE: Record<Tone, string> = {
  neutral: "bg-sunken text-ink",
  brand: "bg-brand-soft text-brand-strong",
  gold: "bg-gold-soft text-gold-strong",
  info: "bg-info-soft text-info",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
};

const NOTICE_GLYPH: Record<Tone, keyof typeof GLYPHS> = { neutral: "info", brand: "done", gold: "clock", info: "info", warn: "warn", danger: "error" };

/** A note inside a page: a tinted band with an icon, body text and, if needed, small actions. */
export function Notice({ tone = "brand", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <div data-tone={tone} className={cx("flex items-start gap-3 rounded-control px-4 py-3 text-body", NOTICE[tone])}>
      <Glyph name={NOTICE_GLYPH[tone]} className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/* ─────────────── Controls ─────────────── */

const BTN = {
  primary: "bg-brand text-canvas hover:bg-brand-strong active:bg-brand-deep",
  /** Start or Join class while it is live: nothing else. */
  gold: "bg-gold text-brand-deep hover:bg-gold-hover active:bg-gold-hover",
  secondary: "border border-line-strong bg-surface text-ink hover:border-control hover:bg-canvas active:bg-sunken",
  ghost: "text-brand hover:bg-brand-soft active:bg-brand-soft/80",
  /**
   * A red button on a page (Suspend institute, Sign out everywhere): outlined, so it never
   * outweighs the page's primary.
   */
  danger: "border border-line-strong bg-surface text-danger hover:border-danger/40 hover:bg-danger-soft active:bg-danger-soft",
  /**
   * Solid red: the confirming button of a destructive dialog (part 4), and what a solid button
   * becomes for Delete and Remove. Never a page's own button otherwise.
   */
  dangerSolid: "bg-danger text-canvas hover:brightness-95 active:brightness-90",
  onDark: "border border-canvas/25 text-canvas hover:bg-canvas/10 active:bg-canvas/15",
  /** The one main button on a dark board (the Today board): cream fill, dark green words. */
  onDarkPrimary: "bg-canvas text-brand-deep hover:bg-surface active:bg-sunken",
  /** A row's action (Edit, Archive, Open…): an icon and a label, with a soft pill on hover. */
  quiet: "text-brand hover:bg-brand-soft active:bg-brand-soft/80",
  /** A row's destructive action (Delete, Remove). */
  quietDanger: "text-danger hover:bg-danger-soft active:bg-danger-soft/80",
  /** What secondary becomes for Delete and Remove. */
  secondaryDanger: "border border-line-strong bg-surface text-danger hover:border-danger/40 hover:bg-danger-soft active:bg-danger-soft",
};
export type ButtonVariant = keyof typeof BTN;

const BUTTON_BASE =
  "inline-flex items-center justify-center rounded-full font-medium transition-[background-color,border-color,color,box-shadow,filter] duration-150 disabled:cursor-not-allowed disabled:opacity-50 data-pending:cursor-progress data-pending:opacity-100";

/** md is 40 px (body, padding 16); sm is 32 px (meta, padding 12) and 40 px on touch screens. */
export const buttonClass = (v: ButtonVariant = "primary", size: "md" | "sm" = "md") =>
  cx(BUTTON_BASE, size === "md" ? "h-10 gap-2 px-4 text-body" : "h-8 gap-1.5 px-3 text-meta pointer-coarse:h-10", BTN[v]);

/** A round button with only an icon: 40 or 32 px. Give it an aria-label and a title. */
export const iconButtonClass = (v: ButtonVariant = "quiet", size: "md" | "sm" = "md") =>
  cx(BUTTON_BASE, size === "md" ? "size-10" : "size-8 pointer-coarse:size-10", BTN[v]);

/** What each variant becomes for Delete and Remove: red, in the variant's own shape. */
const DESTRUCTIVE: Record<ButtonVariant, ButtonVariant> = {
  primary: "dangerSolid",
  gold: "dangerSolid",
  onDark: "dangerSolid",
  onDarkPrimary: "dangerSolid",
  dangerSolid: "dangerSolid",
  secondary: "secondaryDanger",
  secondaryDanger: "secondaryDanger",
  danger: "danger",
  ghost: "quietDanger",
  quiet: "quietDanger",
  quietDanger: "quietDanger",
};

/** Delete and Remove are red in every variant: the variant a destructive label is shown in. */
export function destructiveVariant(v: ButtonVariant): ButtonVariant {
  return DESTRUCTIVE[v];
}

/**
 * A button's label with its icon in front. The icon comes from the label's first word
 * ("Edit plan" gets the pencil); pass `icon` to choose one, or `icon={false}` for none.
 */
export function ButtonLabel({ icon, children }: { icon?: ActionIconName | false; children: ReactNode }) {
  const name = icon === false ? null : (icon ?? iconFor(children));
  return (
    <>
      {name && <ActionIcon name={name} />}
      {children}
    </>
  );
}

export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  icon,
  children,
}: {
  href: string;
  variant?: ButtonVariant;
  size?: "md" | "sm";
  icon?: ActionIconName | false;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={buttonClass(variant, size)}>
      <ButtonLabel icon={icon}>{children}</ButtonLabel>
    </Link>
  );
}

/** A row's action as a link: icon and label in a compact pill (Edit, Open, Download…). Red for Delete and Remove. */
export const actionClass = (label?: ReactNode, size: "md" | "sm" = "sm") => buttonClass(isDestructive(label) ? "quietDanger" : "quiet", size);

export function ActionLink({
  href,
  icon,
  size = "sm",
  className,
  children,
  ...rest
}: Omit<ComponentProps<typeof Link>, "children"> & { icon?: ActionIconName | false; size?: "md" | "sm"; children: ReactNode }) {
  return (
    <Link href={href} className={cx(actionClass(children, size), className)} {...rest}>
      <ButtonLabel icon={icon}>{children}</ButtonLabel>
    </Link>
  );
}

/** The same for a plain `<a>`: file downloads and other sites. */
export function ActionAnchor({
  icon,
  size = "sm",
  className,
  children,
  ...rest
}: Omit<ComponentProps<"a">, "children"> & { icon?: ActionIconName | false; size?: "md" | "sm"; children: ReactNode }) {
  // Links that open another tab say so with the box-and-arrow icon.
  const chosen = icon ?? (rest.target === "_blank" && iconFor(children) !== "download" ? "open" : undefined);
  return (
    <a className={cx(actionClass(children, size), className)} {...rest}>
      <ButtonLabel icon={chosen}>{children}</ButtonLabel>
    </a>
  );
}

/** The spinner a pending button shows in place of its icon. */
export function Spinner({ className = "size-4" }: { className?: string }) {
  return <span aria-hidden className={cx("shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none", className)} />;
}

/**
 * Inputs, selects, date and time fields: 40 px, a `control` border you can see (3.4:1),
 * white, and a brand border with a soft brand ring on focus. An invalid field
 * (aria-invalid) keeps a red border.
 */
export const inputClass =
  "h-10 w-full rounded-control border border-control bg-surface px-3 text-body text-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted hover:border-muted focus:border-brand focus:ring-3 focus:ring-brand/15 disabled:cursor-not-allowed disabled:border-line-strong disabled:bg-sunken disabled:text-muted aria-invalid:border-danger aria-invalid:focus:ring-danger/15";

/** Text size utilities (tokens, Tailwind's scale, or an arbitrary length), not text colours. */
const TEXT_SIZES = new Set(["caption", "meta", "body", "lead", "heading", "title", "display", "stat", "xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl"]);
const isTextSize = (c: string) => {
  const m = /^text-(.+?)(\/.*)?$/.exec(c);
  return !!m && (TEXT_SIZES.has(m[1]) || /^\[\d/.test(m[1]));
};
/** A border colour (border-danger, border-line/60), not a width or a style. */
const isBorderColour = (c: string) => /^border-(?!(\d|x\b|y\b|[trblse]\b|[xytrblse]-|solid|dashed|dotted|double|none|hidden|\[\d))/.test(c);
const FIELD_GROUPS: ((c: string) => boolean)[] = [
  (c) => /^w-/.test(c),
  (c) => /^h-/.test(c),
  (c) => /^rounded(-|$)/.test(c),
  isTextSize,
  // Padding on both sides (p-4, px-4). One side alone (pl-9, room for an icon) already wins
  // over px-3, and the other side keeps its padding.
  (c) => /^px?-/.test(c),
  (c) => /^bg-/.test(c),
  isBorderColour,
];

/**
 * The field look, minus whatever width, height, shape, text size, padding, background or
 * border colour the page sets itself (`className="h-9 w-40"`): Tailwind orders utilities by
 * name, not by where they're written, so both can't be given and the page's win.
 */
export function fieldClass(own = "", base = inputClass) {
  const mine = own.split(/\s+/).filter(Boolean);
  const taken = FIELD_GROUPS.filter((g) => mine.some(g));
  return base
    .split(" ")
    .filter((c) => !taken.some((g) => g(c)))
    .join(" ");
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-meta font-medium text-ink">{label}</span>
      {children}
      {error ? (
        <span className="mt-1.5 flex items-start gap-1.5 text-meta text-danger">
          <Glyph name="error" className="mt-px size-4 shrink-0" />
          <span className="min-w-0">{error}</span>
        </span>
      ) : (
        hint && <span className="mt-1.5 block text-meta text-muted">{hint}</span>
      )}
    </label>
  );
}

export function Input(props: ComponentProps<"input">) {
  if (props.type === "date") return <DateField {...props} />;
  if (props.type === "time") return <TimeField {...props} />;
  if (props.type === "datetime-local") return <DateTimeField {...props} />;
  return <input {...props} className={cx(fieldClass(props.className), props.className)} />;
}

const textareaClass = `${inputClass.replace("h-10 ", "")} h-auto min-h-24 py-2.5 leading-relaxed`;

export function Textarea(props: ComponentProps<"textarea">) {
  return <textarea {...props} className={cx(fieldClass(props.className, textareaClass), props.className)} />;
}

/* ─────────────── Content ─────────────── */

/**
 * Nothing to show: a 24 px icon in a sunken circle, the title, then at most two lines and one
 * button. On the canvas it is a card of its own; inside a card or a table it sits plain
 * (src/app/globals.css, .empty-state).
 */
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty-state flex flex-col items-center rounded-card border border-line bg-surface px-6 py-10 text-center shadow-card">
      <span aria-hidden className="flex size-10 items-center justify-center rounded-full bg-sunken text-muted">
        <Glyph name="empty" className="size-6" />
      </span>
      <p className="mt-3 text-lead font-medium text-ink">{title}</p>
      {children && <div className="mt-1 max-w-[72ch] text-body text-muted">{children}</div>}
    </div>
  );
}

type Align = "left" | "center" | "right";

/** A column heading with its alignment, for a column of numbers: `{ label: "Amount", align: "right" }`. */
export type TableHead = { label: ReactNode; align?: Align; className?: string };

function isTableHead(h: unknown): h is TableHead {
  return !!h && typeof h === "object" && !isValidElement(h) && !Array.isArray(h) && "label" in h;
}

const ALIGN: Record<Align, string> = { left: "text-left", center: "text-center", right: "text-right" };

/** The rows a table body was given, through fragments and arrays. */
function rowsOf(children: ReactNode): ReactElement[] {
  return Children.toArray(children).flatMap((c) => {
    if (!isValidElement(c)) return [];
    if (c.type === Fragment) return rowsOf((c.props as { children?: ReactNode }).children);
    return [c];
  });
}

/**
 * How each column lines up, read from the first row: a cell with `align="right"` (or
 * text-right) puts its heading on the right too, so headings never sit off their numbers.
 */
function columnAligns(children: ReactNode): (Align | undefined)[] {
  const first = rowsOf(children).find((r) => r.type === "tr");
  if (!first) return [];
  const cells = rowsOf((first.props as { children?: ReactNode }).children);
  if (cells.some((c) => (c.props as { colSpan?: number }).colSpan)) return [];
  return cells.map((c) => {
    const p = c.props as { align?: Align; className?: string };
    if (p.align) return p.align;
    const cls = ` ${p.className ?? ""} `;
    return cls.includes(" text-right ") ? "right" : cls.includes(" text-center ") ? "center" : undefined;
  });
}

/**
 * A table on a white card: a 40 px head on the sunken band with a firmer rule under it, then
 * 48 px rows, divided by hairlines, with their content centred. Numbers go on the right:
 * `<Td align="right">`, and the column's heading follows.
 */
export function Table({ head, children }: { head: (ReactNode | TableHead)[]; children: ReactNode }) {
  const aligns = columnAligns(children);
  return (
    <div className="kit-frame relative overflow-x-auto rounded-card border border-line bg-surface shadow-card">
      <table className="w-full min-w-160 text-left text-body">
        <thead className="bg-sunken text-meta text-muted">
          <tr>
            {head.map((h, i) => {
              const col: TableHead = isTableHead(h) ? h : { label: h as ReactNode };
              const align = col.align ?? aligns[i];
              return (
                <th key={i} scope="col" className={cx("h-10 border-b border-line-strong px-4 py-2 align-middle font-medium whitespace-nowrap", align && ALIGN[align], col.className)}>
                  {col.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

/** A table cell: 48 px rows, centred. `align="right"` for numbers, in tabular figures. */
export function Td({ children, className, align }: { children: ReactNode; className?: string; align?: Align }) {
  return <td className={cx("h-12 px-4 py-2 align-middle", align === "right" && "text-right tabular-nums", align === "center" && "text-center", className)}>{children}</td>;
}

type Tab = { key: string; label: string; href: string; count?: number };

/**
 * Tabs for a record's pages: underlined, 40 px, with counts in a small pill. Up to seven show;
 * the rest are under More (the open tab always shows). On a phone they scroll sideways, with
 * the open tab scrolled into view and a fade at an edge with more beyond it.
 *
 * `variant="pills"` is for filters on a list (Waiting, Approved, Hidden): pills on a sunken
 * track, so they don't read as the page's own tabs. Give a filter a `label` ("Filter reviews
 * by status") for screen readers.
 */
export function Tabs({ tabs, active, variant = "underline", label }: { tabs: Tab[]; active: string; variant?: "underline" | "pills"; label?: string }) {
  if (variant === "pills") return <PillTabs tabs={tabs} active={active} label={label} />;
  const at = tabs.findIndex((t) => t.key === active);
  const shown = tabs.length <= 7 ? tabs : at >= 7 ? [...tabs.slice(0, 6), tabs[at]] : tabs.slice(0, 7);
  const more = tabs.filter((t) => !shown.includes(t));
  const count = (t: Tab) =>
    t.count !== undefined && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-sunken px-1.5 text-caption font-medium text-muted tabular-nums">{formatCount(t.count)}</span>;
  return (
    <div className="mb-6 flex items-end gap-6 shadow-[inset_0_-1px_0_var(--color-line)]">
      {/* 4 px of room all round (taken back by the margin), so the scrolling row can't clip a tab's focus ring. */}
      <TabStrip active={active} label={label} className="-m-1 flex min-w-0 gap-6 overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {shown.map((t) => {
          const on = t.key === active;
          return (
            <Link
              key={t.key}
              href={t.href}
              aria-current={on ? "page" : undefined}
              className={cx(
                "relative flex h-10 shrink-0 items-center gap-2 rounded-t-chip text-body font-medium whitespace-nowrap transition-colors duration-150",
                on ? "text-ink" : "text-muted hover:text-ink",
              )}
            >
              {t.label}
              {count(t)}
              {on && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-brand" />}
            </Link>
          );
        })}
      </TabStrip>
      {more.length > 0 && (
        // Keyed by the open tab, so it is closed again on the page a pick leads to.
        <Popover
          key={active}
          align="end"
          className="flex h-10 shrink-0 items-center gap-1 rounded-t-chip text-body font-medium text-muted transition-colors duration-150 hover:text-ink aria-expanded:text-ink"
          panelClassName="flex min-w-48 flex-col p-1"
          trigger={
            <>
              More
              <Glyph name="chevron" className="size-4 shrink-0 transition-transform duration-150 group-aria-expanded:rotate-180 motion-reduce:transition-none" />
            </>
          }
        >
          {more.map((t) => (
            <Link key={t.key} href={t.href} className="flex h-9 items-center justify-between gap-3 rounded-chip px-3 text-body whitespace-nowrap text-ink transition-colors duration-150 hover:bg-canvas">
              {t.label}
              {count(t)}
            </Link>
          ))}
        </Popover>
      )}
    </div>
  );
}

/** Filter pills: a 32 px sunken track with the chosen pill raised on paper, like a segmented control. */
function PillTabs({ tabs, active, label }: { tabs: Tab[]; active: string; label?: string }) {
  return (
    <TabStrip
      active={active}
      label={label}
      className="mb-6 flex h-8 w-fit max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-sunken p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((t) => {
        const on = t.key === active;
        return (
          <Link
            key={t.key}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={cx(
              // The ring is drawn inside the pill: the track scrolls, so it would clip one outside.
              "flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 text-meta font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 focus-visible:-outline-offset-2",
              on ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink",
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span className={cx("inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-caption font-medium text-muted tabular-nums", on ? "bg-sunken" : "bg-surface")}>
                {formatCount(t.count)}
              </span>
            )}
          </Link>
        );
      })}
    </TabStrip>
  );
}

/** One figure on a card: a meta label, the value in 24 px tabular figures, and a line under it. */
export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="kit-frame rounded-card border border-line bg-surface px-5 py-4 shadow-card">
      <div className="text-meta text-muted">{label}</div>
      <div className="mt-1 text-stat font-medium tracking-stat tabular-nums">{value}</div>
      {hint && <div className="mt-1 text-meta text-muted">{hint}</div>}
    </div>
  );
}

/** Avatars take one of the six series colours, picked from the name. Gold is never one. */
const AVATAR = [
  "bg-cat-1-soft text-cat-1",
  "bg-cat-2-soft text-cat-2",
  "bg-cat-3-soft text-cat-3",
  "bg-cat-4-soft text-cat-4",
  "bg-cat-5-soft text-cat-5",
  "bg-cat-6-soft text-cat-6",
];

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const tone = AVATAR[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % AVATAR.length];
  return (
    <span
      className={cx("inline-flex shrink-0 items-center justify-center rounded-full font-medium", tone)}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden
    >
      {initials}
    </span>
  );
}

/**
 * A batch's seats as a little seat map: filled = enrolled, gold = someone paying right now,
 * outline = free. Large batches fall back to a bar.
 */
export function SeatMap({ limit, taken, held = 0 }: { limit: number; taken: number; held?: number }) {
  if (limit > 60) {
    const pct = (n: number) => `${Math.min(100, (n / limit) * 100)}%`;
    return (
      <div className="flex h-2 overflow-hidden rounded-full bg-sunken" role="img" aria-label={`${taken} of ${limit} seats taken`}>
        <div className="bg-brand" style={{ width: pct(taken) }} />
        <div className="bg-gold" style={{ width: pct(held) }} />
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-1" role="img" aria-label={`${taken} of ${limit} seats taken${held ? `, ${held} being paid for` : ""}`}>
      {Array.from({ length: limit }, (_, i) => (
        <span key={i} className={cx("size-3 rounded-sm", i < taken ? "bg-brand" : i < taken + held ? "bg-gold" : "border border-line-strong")} />
      ))}
    </div>
  );
}
