/**
 * The pieces of selling on the marketplace (admin redesign, part 1) that the institute's Seller
 * status page, its locked marketplace pages and Zinny's seller pages share. Server components;
 * the motion lives in ./seller-motion.
 */
import type { ReactNode } from "react";
import { ActionForm, SubmitButton } from "@/components/forms";
import { ActionAnchor, ActionLink, Badge, ButtonLabel, ButtonLink, Card, Field, Input, buttonClass, cx, type ActionIconName, type ButtonVariant } from "@/components/ui";
import { SELLER_STATE_LABEL, type SellerReview, type SellerState } from "@/server/core";
import { formatDate, todayIn } from "@/server/lib/dates";
import { applyToSellAction, updateApplicationAction } from "../actions";
import { SELLS_LABEL, historyLabel, type HistoryEntry, type Readiness, type SellerApplication } from "../seller";
import type { SellsWhat } from "../schema";
import { CountedTextarea } from "./seller-fields";
import { CancelButton } from "./seller-motion";

/** "4 Dec" this year, "4 Dec 2025" before it; `year` always shows it. In the given time zone. */
export function dayText(at: Date, timezone: string, opts: { year?: boolean } = {}): string {
  const day = todayIn(timezone, at);
  return formatDate(day, { year: opts.year || day.slice(0, 4) !== todayIn(timezone).slice(0, 4) });
}

const TONE: Record<SellerState, "neutral" | "info" | "brand" | "danger"> = { off: "neutral", applied: "info", approved: "brand", paused: "danger", declined: "danger" };

/** The seller state's status word. On Zinny's side (`forZinny`) an application waiting is "To review". */
export function sellerStateWord(state: SellerState, forZinny = false): string {
  return forZinny && state === "applied" ? "To review" : SELLER_STATE_LABEL[state];
}

/** The seller state in its status words. For Zinny, an application waiting is "To review", in gold. */
export function SellerBadge({ state, forZinny = false }: { state: SellerState; forZinny?: boolean }) {
  return <Badge tone={forZinny && state === "applied" ? "gold" : TONE[state]}>{sellerStateWord(state, forZinny)}</Badge>;
}

export const REVIEW_TEXT: Record<SellerReview, string> = {
  first: "Zinny reviews the first listing",
  every: "Zinny reviews every listing",
  none: "No review",
};

/**
 * A page header with its status: eyebrow, the one headline with the state's badge, a line of
 * facts, what it means, and the page's actions.
 */
export function SellerHeader({
  eyebrow,
  title,
  badge,
  meta,
  children,
}: {
  eyebrow: ReactNode;
  title: string;
  badge: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="mb-6">
      <div className="text-[13px] text-muted">{eyebrow}</div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.01em]">{title}</h1>
        {badge}
      </div>
      {meta && <div className="mt-1.5 text-[13px] text-muted">{meta}</div>}
      {children && <div className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">{children}</div>}
    </header>
  );
}

/** A small tick or an empty ring, for checklists. */
export function Tick({ done }: { done: boolean }) {
  return done ? (
    <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-brand text-canvas">
      <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m3.5 8.4 3 2.9 6-6.3" />
      </svg>
    </span>
  ) : (
    <span aria-hidden className="mt-0.5 size-5 shrink-0 rounded-full border-[1.5px] border-muted/40" />
  );
}

/**
 * "Before you apply": each item ticked from the institute's real data. With `fix`, an item that
 * isn't done carries the link that fixes it; Zinny's side shows the facts only.
 */
export function ReadinessList({ readiness, fix }: { readiness: Readiness; fix?: { courses: string; profile: string; contact: string } }) {
  const items: { key: string; done: boolean; label: string; hint: string; action?: ReactNode }[] = [
    {
      key: "details",
      done: readiness.details,
      label: "Institute details are complete",
      hint: `Zinny keeps your legal name, address and GSTIN. Missing: ${readiness.missingDetails.join(", ")}.`,
      action: fix && <ActionAnchor href={fix.contact}>Contact Zinny</ActionAnchor>,
    },
    {
      key: "sellable",
      done: readiness.sellable,
      label: "At least one course with a ready video lesson, or an open batch with class times",
      hint: "Upload a video lesson to a course, or open a batch and give it days and times.",
      action: fix && <ActionLink href={fix.courses} icon="forward">Open courses</ActionLink>,
    },
    {
      key: "contact",
      done: readiness.contact,
      label: "Someone Zinny can contact",
      hint: "An Institute Admin with a mobile number on their profile.",
      action: fix && <ActionLink href={fix.profile} icon="add">Add your mobile number</ActionLink>,
    },
  ];
  return (
    <ul className="divide-y divide-line">
      {items.map((i) => (
        <li key={i.key} className="flex flex-wrap items-start gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
          <Tick done={i.done} />
          <div className="min-w-0 flex-1 basis-64">
            <div className={cx("text-[14px]", i.done ? "text-ink" : "font-medium text-ink")}>{i.label}</div>
            {!i.done && <div className="mt-0.5 text-[13px] text-muted">{i.hint}</div>}
          </div>
          {!i.done && i.action && <div className="-my-1 shrink-0">{i.action}</div>}
        </li>
      ))}
    </ul>
  );
}

/**
 * One choice from a few, as plain rows inside a form's card: a radio, the label, and a muted
 * hint under it. The chosen row's label turns medium; no box around each row (a card never
 * holds boxes of its own).
 */
export function RadioRows({
  name,
  options,
  defaultValue,
  required = false,
}: {
  name: string;
  options: { value: string; label: string; hint?: string }[];
  defaultValue: string;
  required?: boolean;
}) {
  return (
    <div className="space-y-2.5">
      {options.map((o) => (
        <label key={o.value} className="group flex w-fit cursor-pointer items-start gap-2.5 text-[14px]">
          <input type="radio" name={name} value={o.value} defaultChecked={o.value === defaultValue} required={required} className="mt-0.5 size-4 shrink-0 accent-brand" />
          <span>
            <span className="group-has-[:checked]:font-medium">{o.label}</span>
            {o.hint && <span className="block text-[13px] text-muted">{o.hint}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

/** The application form: Apply to sell, Apply again, or Edit application. It opens in place (OpenInPlace) and its Cancel folds it back. */
export function ApplicationForm({
  uni,
  mode,
  initial,
  termsUrl,
  institute,
}: {
  uni: string;
  mode: "apply" | "again" | "edit";
  initial: Partial<Pick<SellerApplication, "storefrontName" | "about" | "sells" | "subjects" | "contactName" | "contactPhone" | "contactEmail">> | null;
  termsUrl: string | null;
  institute: string;
}) {
  const heading = mode === "edit" ? "Edit your application" : mode === "again" ? "Apply again" : "Apply to sell";
  const lead =
    mode === "edit" ? "Zinny sees your new answers straight away." : "Zinny reviews your answers and replies by email and on this page.";
  return (
    <Card className="mt-1">
      <h2 className="text-[18px] font-semibold">{heading}</h2>
      <p className="mt-1 text-[14px] text-muted">{lead}</p>
      <ActionForm action={mode === "edit" ? updateApplicationAction : applyToSellAction} resetOnSuccess={false} className="mt-5 space-y-5">
        <input type="hidden" name="uni" value={uni} />
        <Field label="Storefront name" hint="How your institute is named on the marketplace. 3 to 60 characters.">
          <Input name="storefrontName" required minLength={3} maxLength={60} defaultValue={initial?.storefrontName ?? institute} />
        </Field>
        <CountedTextarea
          name="about"
          label="About your institute"
          hint="What you teach, who it's for, and why learners trust you. 120 to 600 characters."
          min={120}
          max={600}
          defaultValue={initial?.about ?? ""}
        />
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium">What you&apos;ll sell</legend>
          <RadioRows
            name="sells"
            options={(Object.keys(SELLS_LABEL) as SellsWhat[]).map((v) => ({ value: v, label: SELLS_LABEL[v] }))}
            defaultValue={initial?.sells ?? "both"}
            required
          />
        </fieldset>
        <Field label="Subjects" hint="Up to 10, separated by commas, like Data analytics, Python.">
          <Input name="subjects" maxLength={440} defaultValue={initial?.subjects?.join(", ") ?? ""} placeholder="Data analytics, Python, Digital marketing" />
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium">Who Zinny can contact</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Name">
              <Input name="contactName" required minLength={2} maxLength={80} defaultValue={initial?.contactName ?? ""} autoComplete="name" />
            </Field>
            <Field label="Mobile">
              <Input name="contactPhone" required inputMode="tel" maxLength={20} defaultValue={initial?.contactPhone ?? ""} autoComplete="tel" placeholder="98765 43210" />
            </Field>
            <Field label="Email">
              <Input name="contactEmail" type="email" required maxLength={200} defaultValue={initial?.contactEmail ?? ""} autoComplete="email" />
            </Field>
          </div>
        </fieldset>
        <label className="flex items-start gap-2.5 text-[14px]">
          <input type="checkbox" name="agreed" required defaultChecked={mode === "edit"} className="mt-0.5 size-4 shrink-0 accent-brand" />
          <span>
            I agree to the{" "}
            {termsUrl ? (
              <a href={termsUrl} target="_blank" rel="noreferrer" className="font-medium text-brand underline underline-offset-2">
                Zinny seller terms
              </a>
            ) : (
              "Zinny seller terms"
            )}
          </span>
        </label>
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
          <SubmitButton pendingText={mode === "edit" ? "Saving…" : "Sending…"} icon={mode === "edit" ? "check" : "send"}>
            {mode === "edit" ? "Save changes" : "Send application"}
          </SubmitButton>
          <CancelButton />
        </div>
      </ActionForm>
    </Card>
  );
}

/** Label and value rows inside a card, hairline divided. `stacked` puts each label above its value (side panels). */
export function Facts({ rows, stacked = false }: { rows: { label: string; value: ReactNode }[]; stacked?: boolean }) {
  return (
    <dl className="divide-y divide-line">
      {rows.map((r) => (
        <div key={r.label} className={cx("grid gap-1 py-3 first:pt-0 last:pb-0", !stacked && "sm:grid-cols-[168px_minmax(0,1fr)] sm:gap-4", stacked && "gap-0.5 py-2.5")}>
          <dt className="text-[13px] text-muted">{r.label}</dt>
          <dd className="min-w-0 text-[14px] text-ink">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The application's answers, read only, labelled as the form asked them: "About your
 * institute" on the institute's own page, "About the institute" on Zinny's (`forZinny`).
 */
export function ApplicationAnswers({ app, forZinny = false }: { app: SellerApplication; forZinny?: boolean }) {
  return (
    <Facts
      rows={[
        { label: "Storefront name", value: app.storefrontName },
        { label: forZinny ? "About the institute" : "About your institute", value: <p className="whitespace-pre-line leading-relaxed">{app.about}</p> },
        { label: forZinny ? "What they'll sell" : "What you'll sell", value: SELLS_LABEL[app.sells] },
        { label: "Subjects", value: app.subjects.length ? app.subjects.join(", ") : <span className="text-muted">None given</span> },
        {
          label: "Contact",
          value: (
            <>
              {app.contactName}
              <span className="block text-[13px] text-muted">
                {app.contactPhone} · {app.contactEmail}
              </span>
            </>
          ),
        },
        { label: "Seller terms", value: `Agreed, version ${app.termsVersion}` },
      ]}
    />
  );
}

/** "Contact Zinny", as a button that writes an email. */
export function ContactZinny({ href, variant = "secondary", size = "md" }: { href: string; variant?: ButtonVariant; size?: "md" | "sm" }) {
  return (
    <a href={href} className={buttonClass(variant, size)}>
      <ButtonLabel icon="mail">Contact Zinny</ButtonLabel>
    </a>
  );
}

/**
 * A button that can't be used right now, with the reason on hover and for screen readers. It
 * keeps the icon the working button has: pass `icon` when the label doesn't start with a verb
 * the icons know ("List…" is "add", "Relist" and "Put back on sale" are "resend").
 */
export function LockedButton({
  reason,
  children,
  icon,
  variant = "primary",
  size = "md",
}: {
  reason: string;
  children: string;
  icon?: ActionIconName;
  variant?: ButtonVariant;
  size?: "md" | "sm";
}) {
  return (
    <span title={reason} className="inline-flex cursor-not-allowed">
      <button type="button" disabled className={buttonClass(variant, size)}>
        <ButtonLabel icon={icon}>{children}</ButtonLabel>
        <span className="sr-only">. {reason}</span>
      </button>
    </span>
  );
}

/** Why nothing new can go on sale while Zinny has paused the institute's selling. */
export const PAUSED_REASON = "Zinny paused your selling, so nothing new can go on sale. You can still edit listings and codes.";

/**
 * The banner on every marketplace page while Zinny has paused the institute's selling (final
 * plan 5.5): what the pause means, then Zinny's reason in Zinny's exact words, with a way to
 * reach Zinny. It is the one place the pause is explained; Seller status's header only says
 * since when.
 */
export function PausedBanner({ note, contactHref, className = "mb-6" }: { note: string | null; contactHref: string; className?: string }) {
  const reason = (note ?? "").trim();
  return (
    <div role="status" className={cx("flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-danger-soft px-4 py-3 text-[14px] text-ink", className)}>
      <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0 self-start text-danger sm:mt-0.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <circle cx="8" cy="8" r="6" />
        <path d="M6.6 5.8v4.4M9.4 5.8v4.4" />
      </svg>
      <div className="min-w-0 flex-1 basis-72 leading-relaxed">
        <p>
          Zinny paused your selling, so your listings are off the marketplace and nothing new can go on sale. You can still edit listings and codes, and buyers
          keep what they bought.
        </p>
        {reason && (
          <p className="mt-1 whitespace-pre-line">
            <span className="font-medium">Zinny&apos;s reason:</span> {reason}
          </p>
        )}
      </div>
      <ContactZinny href={contactHref} size="sm" />
    </div>
  );
}

/**
 * A marketplace page while the institute isn't selling: still there, but locked, saying why
 * and where to go (spec 3.5). One primary action. When Zinny said no, the page says which no
 * it was (declined, or `ended` after selling) and gives Zinny's reason in full, never cut short.
 */
export function SellingLocked({
  sellerHref,
  state,
  note,
  ended = false,
  canApply,
}: {
  sellerHref: string;
  state: "off" | "applied" | "declined";
  note: string | null;
  ended?: boolean;
  canApply: boolean;
}) {
  const title = state === "declined" ? "Selling isn't on" : "Selling isn't on yet";
  const body =
    state === "applied"
      ? "Zinny is reviewing your application."
      : state === "declined"
        ? ended
          ? "Zinny ended your selling."
          : "Zinny didn't approve your institute to sell."
        : "Apply to sell, and Zinny will review your institute.";
  const reason = state === "declined" ? (note ?? "").trim() : "";
  const seller = sellerHref;
  return (
    <div className="rounded-2xl border border-line bg-surface px-6 py-12 text-center">
      <span aria-hidden className="mx-auto grid size-10 place-items-center rounded-full bg-canvas text-muted ring-1 ring-line">
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
          <path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7" />
        </svg>
      </span>
      <p className="mt-4 text-[16px] font-medium">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-[14px] text-muted">{body}</p>
      {reason && (
        <figure className="mx-auto mt-4 max-w-lg">
          <figcaption className="text-[13px] text-muted">Zinny&apos;s reason</figcaption>
          <blockquote className="mt-1 whitespace-pre-line text-[14px] leading-relaxed text-ink">{reason}</blockquote>
        </figure>
      )}
      <div className="mt-5">
        {state === "off" && canApply ? (
          <ButtonLink href={seller} icon="send">
            Apply to sell
          </ButtonLink>
        ) : (
          <ButtonLink href={seller} icon="view">
            See seller status
          </ButtonLink>
        )}
      </div>
    </div>
  );
}

/**
 * The decisions and changes, newest first. The institute sees Zinny's moves as "Zinny"; on
 * Zinny's own side (`forZinny`) they name the team member, with the review Zinny chose, which
 * the institute doesn't see until listing review is switched on.
 */
export function SellerHistory({ entries, timezone, forZinny = false }: { entries: (HistoryEntry & { by: string | null })[]; timezone: string; forZinny?: boolean }) {
  if (entries.length === 0) return null;
  return (
    <Card className="p-0!">
      <h2 className="px-5 pt-4 text-[16px] font-medium">History</h2>
      <ol className="mt-2 divide-y divide-line">
        {entries.map((h) => (
          <li key={h.id} className="grid gap-x-4 gap-y-0.5 px-5 py-3 sm:grid-cols-[112px_minmax(0,1fr)]">
            <time dateTime={h.at.toISOString()} className="tabular text-[13px] text-muted">
              {dayText(h.at, timezone, { year: true })}
            </time>
            <div className="min-w-0 text-[14px]">
              <span className="font-medium text-ink">{historyLabel(h)}</span>
              <span className="text-muted">
                {" "}
                · {h.zinny ? (forZinny && h.by ? h.by : "Zinny") : (h.by ?? "Someone at the institute")}
                {h.support && " in support mode"}
              </span>
              {h.note && h.action !== "backfill" && <p className="mt-0.5 text-[13px] text-muted">{h.note}</p>}
              {(h.action === "approve" || h.action === "turn_on") && h.review && (
                <p className="mt-0.5 text-[13px] text-muted">
                  {forZinny && `${REVIEW_TEXT[h.review]} · `}
                  {h.liveAllowed === false ? "No seats in live batches" : "Seats in live batches allowed"}
                </p>
              )}
              {(h.action === "decline" || h.action === "end") && h.mayReapply === false && <p className="mt-0.5 text-[13px] text-muted">May not apply again</p>}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}
