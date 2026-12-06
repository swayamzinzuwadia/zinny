"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { SubmitButton, type ActionState, type FormAction } from "@/components/forms";
import { formatMoney } from "@/components/format";
import { SheetBody, SheetClose, SheetFooter, useSheet } from "@/components/sheet";
import { toast } from "@/components/toast";
import { ButtonLabel, Field, Input, Notice, Textarea, actionClass } from "@/components/ui";

/*
 * Steps 3 and 4 of the New listing sheet (admin redesign, part 7): the details, then a preview
 * as buyers see it, then Put on sale. Steps 1 and 2 live in the address (kind, source); these
 * two are one form, so what was typed survives going back from the preview, and an error from
 * the server comes back to the details with everything still filled in.
 */

type Defaults = { title?: string; description?: string; price?: string; compareAt?: string };

/** Rupees typed by a person ("1,499.50") as paise, or null when it isn't a price. */
function paiseOf(text: string): number | null {
  const clean = text.replace(/[,\s₹]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

export function NewListingForm({
  action,
  hidden,
  defaults,
  live,
  titleRequired,
  titleHint,
  institute,
  kindLabel,
  gstRatePercent,
  summary,
  backHref,
  submitLabel = "Put on sale",
}: {
  action: FormAction;
  /** The kind, the source and the institute, as the action wants them. */
  hidden: Record<string, string | string[]>;
  defaults: Defaults;
  /** A seat in a live batch: the late-joining choice shows. */
  live: boolean;
  titleRequired: boolean;
  titleHint?: string;
  institute: string;
  kindLabel: string;
  /** GST added at checkout, in percent, or 0 when the institute doesn't charge it. */
  gstRatePercent: number;
  /** What is being sold, under the preview's title: "Data Analytics · 12 video lessons". */
  summary: ReactNode;
  /** Step 2, to choose a different source. */
  backHref: string;
  submitLabel?: string;
}) {
  const sheet = useSheet();
  const [state, formAction] = useActionState(action, null as ActionState);
  const [step, setStep] = useState<3 | 4>(3);
  const [values, setValues] = useState({ title: defaults.title ?? "", description: defaults.description ?? "", price: defaults.price ?? "", compareAt: defaults.compareAt ?? "", lateJoin: false });
  const body = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  // React empties a form after every action, even one that came back with an error: keep what
  // was typed unless it succeeded (the same guard as the kit's SheetForm).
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
    } else if (state?.error) {
      setStep(3);
      body.current?.scrollTo({ top: 0 });
    }
    // Only when a new result arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const set = (k: keyof typeof values) => (e: { target: { value: string; checked?: boolean } }) => {
    sheet.setDirty(true);
    setValues((v) => ({ ...v, [k]: k === "lateJoin" ? !!e.target.checked : e.target.value }));
  };

  const price = paiseOf(values.price);
  const compareAt = values.compareAt ? paiseOf(values.compareAt) : null;
  const gst = price && gstRatePercent ? Math.round((price * gstRatePercent) / 100) : 0;

  return (
    <form
      ref={form}
      action={formAction}
      className="flex min-h-0 flex-1 flex-col"
      // The details step's button is Preview: the browser checks the fields, then the preview shows instead of a send.
      onSubmit={(e) => {
        if (step === 3) {
          e.preventDefault();
          setStep(4);
          body.current?.scrollTo({ top: 0 });
        }
      }}
    >
      {Object.entries(hidden).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map((x, i) => <input key={`${k}-${i}`} type="hidden" name={k} value={x} />))}
      <SheetBody ref={body}>
        <p className="mb-4 text-meta text-muted">Step {step} of 4 · {step === 3 ? "The details buyers see" : "Check it as buyers will see it"}</p>
        {state?.error && (
          <div role="alert" className="mb-5" key={`error-${state.at ?? ""}`}>
            <Notice tone="danger">{state.error}</Notice>
          </div>
        )}
        <div hidden={step !== 3} className="space-y-4">
          <Field label="Title on the marketplace" hint={titleHint}>
            <Input name="title" required={titleRequired} minLength={3} maxLength={120} value={values.title} onChange={set("title")} />
          </Field>
          <Field label="Description" hint="What buyers will learn, and who it's for.">
            <Textarea name="description" maxLength={2000} value={values.description} onChange={set("description")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Price before GST (₹)" hint={gstRatePercent ? `${gstRatePercent}% GST is added at checkout.` : "Your institute doesn't charge GST, so this is what buyers pay."}>
              <Input name="price" required inputMode="decimal" placeholder="1499" value={values.price} onChange={set("price")} />
            </Field>
            <Field label="Compare-at price (₹)" hint="Optional. The usual price, shown struck through.">
              <Input name="compareAt" inputMode="decimal" placeholder="2999" value={values.compareAt} onChange={set("compareAt")} />
            </Field>
          </div>
          {live && (
            <label className="flex items-start gap-3 text-body">
              <input type="checkbox" name="lateJoin" checked={values.lateJoin} onChange={set("lateJoin")} className="mt-0.5 size-4 shrink-0 accent-brand" />
              <span>
                <span className="font-medium">Let people join after the batch has started</span>
                <span className="block text-meta text-muted">Left off, the listing leaves the marketplace on the batch&apos;s first day. Either way it leaves on the last day.</span>
              </span>
            </label>
          )}
        </div>
        {step === 4 && (
          <div className="space-y-4">
            <div className="rounded-card border border-line bg-surface p-5 shadow-card">
              <p className="text-meta text-muted">
                {kindLabel} · {institute}
              </p>
              <p className="mt-1 text-lead font-medium text-ink">{values.title || "Your course's own title"}</p>
              <div className="mt-1 text-meta text-muted">{summary}</div>
              {values.description && <p className="mt-3 line-clamp-4 max-w-[72ch] text-body whitespace-pre-line text-ink">{values.description}</p>}
              <p className="mt-4 flex flex-wrap items-baseline gap-x-2 tabular-nums">
                <span className="text-heading font-semibold text-ink">{price !== null ? formatMoney(price, { paise: price % 100 !== 0 }) : "No price yet"}</span>
                {compareAt !== null && compareAt > (price ?? 0) && <s className="text-body text-muted">{formatMoney(compareAt, { paise: compareAt % 100 !== 0 })}</s>}
                <span className="text-meta text-muted">{gst ? `+ ${formatMoney(gst, { paise: true })} GST at checkout` : "No GST"}</span>
              </p>
              {live && <p className="mt-2 text-meta text-muted">{values.lateJoin ? "People can join after the batch starts." : "On sale until the batch's first day."}</p>}
            </div>
            <p className="text-meta text-muted">Anyone on Zinny can buy it once it&apos;s on sale. You can change the details or pause it at any time from Listings.</p>
          </div>
        )}
      </SheetBody>
      <SheetFooter>
        {step === 3 ? (
          <>
            <Link href={backHref} replace scroll={false} className={actionClass("Back", "md")} onClick={() => sheet.setDirty(false)}>
              <ButtonLabel icon="back">Back</ButtonLabel>
            </Link>
            <SheetClose />
            <SubmitButton icon="view">Preview</SubmitButton>
          </>
        ) : (
          <>
            <button type="button" className={actionClass("Edit details", "md")} onClick={() => setStep(3)}>
              <ButtonLabel icon="edit">Edit details</ButtonLabel>
            </button>
            <SheetClose />
            <SubmitButton pendingText="Putting it on sale…" icon="check">
              {submitLabel}
            </SubmitButton>
          </>
        )}
      </SheetFooter>
    </form>
  );
}
