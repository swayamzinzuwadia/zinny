"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/forms";
import { Badge, ButtonLabel, Field, Input, Notice, buttonClass } from "@/components/ui";
import type { EnrolState } from "@/app/sample-website/actions";

const REASONS: Record<string, string> = {
  not_matched: "the institute hasn't matched this website course to a batch yet",
  amount_differs: "the amount paid isn't the course's fee",
  batch_full: "the batch has no free seat",
  clash: "the batch meets at the same time as one you are already in",
  batch_closed: "the batch is no longer open for new students",
  already_enrolled: "you already study this course",
};

/**
 * Sign-up and a demo payment. On "Pay", the sample site's server sends the student and the
 * paid order to Zinny, and this shows what Zinny answered, in plain words.
 */
export function EnrolForm({
  action,
  goToClasses,
  courseId,
  batchId,
  courseName,
  total,
  taxNote,
  testKey,
}: {
  action: (prev: EnrolState, data: FormData) => Promise<EnrolState>;
  goToClasses: () => Promise<void>;
  courseId: string;
  batchId: string;
  courseName: string;
  total: string;
  taxNote: string | null;
  testKey: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  const r = state?.result;

  if (r) {
    const placed = r.status === "placed";
    return (
      <div className="pop-in" key={state?.at}>
        <Badge tone={placed ? "brand" : "gold"}>{placed ? "Seat confirmed" : "Waiting for a seat"}</Badge>
        <h2 className="mt-3 text-[1.5rem] leading-tight font-medium">
          {placed && r.batch ? `You're in ${r.batch.course}, ${r.batch.name}` : "Payment received. The institute will give you a seat soon"}
        </h2>
        <p className="mt-2 text-[15px] text-muted">
          {placed
            ? "Your seat and your student ID are ready. Open your classes whenever you like."
            : `You aren't placed in a batch yet because ${REASONS[r.waiting?.reason ?? ""] ?? "a person needs to check your order"}. You are waiting in the institute's Arrivals list, where staff place you with one tap.`}
        </p>
        <dl className="mt-5 grid gap-3 rounded-xl border border-line bg-canvas p-4 text-[14px] sm:grid-cols-3">
          <div>
            <dt className="text-[12.5px] text-muted">Student ID</dt>
            <dd className="tabular font-medium">{r.studentId}</dd>
          </div>
          <div>
            <dt className="text-[12.5px] text-muted">Order</dt>
            <dd className="tabular font-medium">{r.orderRef}</dd>
          </div>
          <div>
            <dt className="text-[12.5px] text-muted">Paid</dt>
            <dd className="tabular font-medium">{total}</dd>
          </div>
        </dl>
        <div className="mt-4 rounded-xl bg-brand-soft px-4 py-3 text-[14px] text-brand-strong">
          <p className="text-[12.5px] font-medium">Zinny answered the website</p>
          <p className="mt-0.5">{r.message}</p>
          {r.note && <p className="mt-1 text-[13px]">{r.note}</p>}
        </div>
        {r.mode === "test" && (
          <div className="mt-4">
            <Notice tone="warn">This site uses a test key, so Zinny saved nothing. Connect it with a live key to see the student arrive.</Notice>
          </div>
        )}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <form action={goToClasses}>
            <button type="submit" className={buttonClass("primary")}>
              <ButtonLabel icon="open">Go to my classes</ButtonLabel>
            </button>
          </form>
        </div>
        <details className="mt-6 text-[13px] text-muted">
          <summary className="cursor-pointer select-none">What the website sent and got back</summary>
          <p className="mt-2">
            <code>PUT /api/v1/students/{r.studentRef}</code>, then <code>PUT /api/v1/orders/{r.orderRef}</code> for &ldquo;{r.courseName}&rdquo;, from the website&apos;s server with its key. The answer:
          </p>
          <pre className="mt-2 overflow-x-auto rounded-lg bg-brand-deep p-3 text-[12px] leading-relaxed text-canvas">
            {JSON.stringify({ status: r.status, message: r.message, student: { ref: r.studentRef, student_id: r.studentId }, batch: r.batch, waiting: r.waiting, mode: r.mode }, null, 2)}
          </pre>
        </details>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="course" value={courseId} />
      <input type="hidden" name="batch" value={batchId} />
      <h2 className="text-[16px] font-medium">Your details</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name">
          <Input name="name" autoComplete="name" required minLength={2} />
        </Field>
        <Field label="Email">
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label="Mobile">
          <Input name="mobile" type="tel" autoComplete="tel" inputMode="tel" required placeholder="98200 12345" />
        </Field>
        <Field label="City">
          <Input name="city" autoComplete="address-level2" placeholder="Mumbai" />
        </Field>
      </div>
      <div className="mt-2 rounded-xl border border-dashed border-gold bg-gold-soft/60 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[16px] font-medium">Payment</h2>
          <Badge tone="gold">Demo payment</Badge>
        </div>
        <p className="mt-1 text-[14px] text-muted">
          {courseName}: <span className="tabular font-medium text-ink">{total}</span>
          {taxNote ? ` ${taxNote}` : ""}.
        </p>
        <p className="mt-2 text-[13px] text-muted">No money moves. This step stands in for the institute&apos;s own payment gateway; pressing Pay counts as a successful payment.</p>
      </div>
      {testKey && <Notice tone="warn">This site uses a test key: Zinny will answer as it would, and save nothing.</Notice>}
      {state?.error && (
        <div className="pop-in" key={state.at}>
          <Notice tone="danger">{state.error}</Notice>
        </div>
      )}
      <div>
        <SubmitButton pendingText="Paying and sending to Zinny…" icon="money">
          Pay {total}
        </SubmitButton>
      </div>
    </form>
  );
}
