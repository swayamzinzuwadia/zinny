/**
 * Zinny's decisions on a seller (admin redesign, part 1, spec 3.6). Each button says what
 * happens and opens its form in place, asking only for what that decision needs; the reasons
 * the institute will read are required. Pausing and ending stop a whole institute selling, so
 * they also ask for its web address, typed (checked on the server by decideSeller). Resume
 * needs only a confirmation.
 */
import type { ReactNode } from "react";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Card, Field, Input, Textarea, type ButtonVariant } from "@/components/ui";
import { zinnyMovesFrom, type SellerMove, type SellerState } from "@/server/core";
import { decideSellerAction } from "../actions";
import { CancelButton, ChoiceButtons } from "./seller-motion";

/** Where each decision moves the institute, its button, and what the form says it does. */
const DECISIONS: Record<Exclude<SellerMove, "apply" | "withdraw">, { to: SellerState; label: string; lead: string; variant: ButtonVariant }> = {
  approve: { to: "approved", label: "Approve seller", lead: "Their listings can go on sale. Their admins are told by email and in Zinny.", variant: "primary" },
  decline: { to: "declined", label: "Decline application", lead: "Nothing of theirs goes on sale. They see your reason.", variant: "secondary" },
  pause: { to: "paused", label: "Pause selling", lead: "Their listings leave the marketplace until you resume. Buyers keep what they bought.", variant: "secondary" },
  resume: { to: "approved", label: "Resume selling", lead: "Their listings go back on sale.", variant: "primary" },
  end: { to: "declined", label: "End selling", lead: "Their listings leave the marketplace for good. Buyers keep what they bought.", variant: "secondary" },
  turn_on: { to: "approved", label: "Turn on selling", lead: "They can sell without applying. Their admins are told by email and in Zinny.", variant: "primary" },
};

/** The application waiting for Zinny as the page showed it: approving or declining is made on these answers. */
export type WaitingApplication = { id: string; updatedAt: Date } | null;

function DecisionForm({
  universityId,
  from,
  move,
  waiting,
  children,
}: {
  universityId: string;
  from: SellerState;
  move: keyof typeof DECISIONS;
  waiting: WaitingApplication;
  children: ReactNode;
}) {
  const d = DECISIONS[move];
  const negative = move === "decline" || move === "pause" || move === "end";
  return (
    <Card className="mt-1">
      <h2 className="text-[18px] font-semibold">{d.label}</h2>
      <p className="mt-1 text-[14px] text-muted">{d.lead}</p>
      <ActionForm action={decideSellerAction} resetOnSuccess={false} className="mt-5 space-y-5">
        <input type="hidden" name="universityId" value={universityId} />
        <input type="hidden" name="from" value={from} />
        <input type="hidden" name="to" value={d.to} />
        {(move === "approve" || move === "decline") && (
          <>
            {/* Empty when no answers were waiting; decideSeller refuses if that has changed. */}
            <input type="hidden" name="applicationId" value={waiting?.id ?? ""} />
            <input type="hidden" name="applicationAt" value={waiting?.updatedAt.toISOString() ?? ""} />
          </>
        )}
        {children}
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
          <SubmitButton variant={negative ? "danger" : "primary"} pendingText="Saving…">
            {d.label}
          </SubmitButton>
          <CancelButton />
        </div>
      </ActionForm>
    </Card>
  );
}

const REVIEW_CHOICES = [
  { value: "first", label: "Zinny reviews the first listing", hint: "Recommended" },
  { value: "every", label: "Zinny reviews every listing", hint: "For sellers to watch closely" },
  { value: "none", label: "No review", hint: "Listings go on sale straight away" },
];

/** Approve and Turn on: which new listings Zinny reviews, live seats, and a note. */
function ApproveFields() {
  return (
    <>
      <fieldset>
        <legend className="mb-1.5 text-[13px] font-medium">New listings</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {REVIEW_CHOICES.map((c) => (
            <label
              key={c.value}
              className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-3 text-[14px] [transition-property:border-color,background-color] duration-150 hover:border-brand/40 has-[:checked]:border-brand has-[:checked]:bg-brand-soft/50"
            >
              <input type="radio" name="review" value={c.value} defaultChecked={c.value === "first"} className="mt-0.5 size-4 shrink-0 accent-brand" />
              <span>
                {c.label}
                <span className="block text-[12px] text-muted">{c.hint}</span>
              </span>
            </label>
          ))}
        </div>
        <span className="mt-1 block text-[12px] text-muted">Applies once listing review is on. Until then, listings go on sale straight away.</span>
      </fieldset>
      <label className="flex items-start gap-2.5 text-[14px]">
        <input type="hidden" name="hasLiveAllowed" value="1" />
        <input type="checkbox" name="liveAllowed" defaultChecked className="mt-0.5 size-4 shrink-0 accent-brand" />
        <span>
          Allow seats in live batches
          <span className="block text-[13px] text-muted">Off: they can sell recordings only.</span>
        </span>
      </label>
      <Field label="Note to the institute" hint="Optional. They see it on their Seller status page and in the email.">
        <Textarea name="note" maxLength={500} />
      </Field>
    </>
  );
}

function ReasonField() {
  return (
    <Field label="Reason" hint="10 to 500 characters. The institute sees it, word for word.">
      <Textarea name="note" required minLength={10} maxLength={500} />
    </Field>
  );
}

/** The institute's web address, typed, before its selling stops. Until the Dialog component exists (part 4), it sits in the form. */
function ConfirmField({ slug }: { slug: string }) {
  return (
    <Field label="Type the institute's web address to confirm" hint={`It's ${slug}, as in zinny.app/${slug}.`}>
      <Input name="confirm" required autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={120} className="sm:max-w-sm" />
    </Field>
  );
}

function MayReapplyField() {
  return (
    <label className="flex items-start gap-2.5 text-[14px]">
      <input type="hidden" name="hasMayReapply" value="1" />
      <input type="checkbox" name="mayReapply" defaultChecked className="mt-0.5 size-4 shrink-0 accent-brand" />
      <span>
        They may apply again
        <span className="block text-[13px] text-muted">Off: their Seller status page offers only Contact Zinny.</span>
      </span>
    </label>
  );
}

/** The decisions Zinny can make for an institute in this state, as buttons that open their forms. */
export function SellerDecisions({ universityId, slug, state, waiting }: { universityId: string; slug: string; state: SellerState; waiting: WaitingApplication }) {
  const moves = zinnyMovesFrom(state).filter((m): m is keyof typeof DECISIONS => m in DECISIONS);
  const resume = moves.includes("resume");
  const fields: Partial<Record<keyof typeof DECISIONS, ReactNode>> = {
    approve: <ApproveFields />,
    turn_on: <ApproveFields />,
    decline: (
      <>
        <ReasonField />
        <MayReapplyField />
      </>
    ),
    pause: (
      <>
        <ReasonField />
        <ConfirmField slug={slug} />
      </>
    ),
    end: (
      <>
        <ReasonField />
        <MayReapplyField />
        <ConfirmField slug={slug} />
      </>
    ),
  };
  return (
    <ChoiceButtons
      items={moves
        .filter((m) => m !== "resume")
        .map((m) => ({
          key: m,
          label: DECISIONS[m].label,
          // One primary action: approving or turning on. Pausing and ending sit beside Resume.
          variant: resume ? "secondary" : DECISIONS[m].variant,
          panel: (
            <DecisionForm universityId={universityId} from={state} move={m} waiting={waiting}>
              {fields[m]}
            </DecisionForm>
          ),
        }))}
      actions={
        resume ? (
          <ActionForm action={decideSellerAction} resetOnSuccess={false} confirm="Resume selling? Their listings go back on sale.">
            <input type="hidden" name="universityId" value={universityId} />
            <input type="hidden" name="from" value="paused" />
            <input type="hidden" name="to" value="approved" />
            <SubmitButton pendingText="Resuming…">Resume selling</SubmitButton>
          </ActionForm>
        ) : undefined
      }
    />
  );
}
