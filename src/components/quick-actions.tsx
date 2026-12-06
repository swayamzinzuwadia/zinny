"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useActionState, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { ActionForm, SubmitButton, type ActionState, type FormAction } from "./forms";
import type { ActionIconName } from "./action-icons";
import { useAppBase } from "./app-base";
import { ButtonLabel, ButtonLink, Card, Field, Input, Select, Textarea, actionClass, cx } from "./ui";

export type QuickBatch = {
  id: string;
  courseId: string;
  label: string;
  pricePaise: number;
  seatsLeft: number;
  startTime: string | null;
  endTime: string | null;
};

export type QuickActionsProps = {
  uni: string;
  today: string;
  tomorrow: string;
  place: QuickBatch[];
  departments: { id: string; name: string }[];
  announce: QuickBatch[];
  schedule: QuickBatch[];
  fee: {
    gstEnabled: boolean;
    courses: { id: string; title: string; pricePaise: number }[];
    students: { id: string; name: string; email: string }[];
    modes: { value: string; label: string }[];
  } | null;
  actions: { addStudent: FormAction; recordFee: FormAction; announce: FormAction; extraClass: FormAction };
};

type Key = "student" | "fee" | "announce" | "extra" | "invite";
const KEYS: readonly Key[] = ["student", "fee", "announce", "extra", "invite"];
const LABEL: Record<Key, string> = { student: "Add a student", fee: "Record a fee payment", announce: "Send an announcement", extra: "Add an extra class", invite: "Invite students" };

const rupees = (paise: number) => (paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });

type Ctx = { p: QuickActionsProps; invite: ReactNode; offered: { key: Key; label: string }[]; open: Key | null; setOpen: (k: Key | null) => void };
const QuickCtx = createContext<Ctx | null>(null);

/**
 * The dashboard's quick actions: the forms an institute fills in every day, opened in
 * place with sensible defaults (the batch's price, its usual class time, cash, today).
 * Only the actions this person may take are offered. The buttons (`QuickActionButtons`) sit
 * in the Today board's corner; the opened form (`QuickActionPanel`) shows under the board.
 * `invite` is the joining code and its sharing options, for the people who accept students.
 */
export function QuickActions({ invite, children, ...p }: QuickActionsProps & { invite?: ReactNode; children: ReactNode }) {
  const ready: Record<Key, boolean> = {
    student: p.place.length > 0 || p.departments.length > 0,
    fee: !!p.fee && p.fee.students.length > 0,
    announce: p.announce.length > 0,
    extra: p.schedule.length > 0,
    invite: !!invite,
  };
  const offered = KEYS.filter((k) => ready[k]).map((key) => ({ key, label: LABEL[key] }));
  // The open form follows the address (?quick=student), so the top bar's Create menu and the
  // command palette open exactly the form these buttons open, and Back closes it. A form that
  // can't open yet (no students to record a payment for) opens what to do first instead.
  const params = useSearchParams();
  const pathname = usePathname();
  const asked = params.get("quick");
  const fromAddress = KEYS.includes(asked as Key) && (asked !== "invite" || ready.invite) ? (asked as Key) : null;
  const [open, setOwn] = useState<Key | null>(fromAddress);
  useEffect(() => {
    setOwn(fromAddress);
    if (fromAddress) document.getElementById("quick-action-panel")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [fromAddress]);
  const setOpen = useCallback(
    (k: Key | null) => {
      setOwn(k);
      const next = new URLSearchParams(params.toString());
      if (k) next.set("quick", k);
      else next.delete("quick");
      const q = next.toString();
      // The browser's own history: Next keeps useSearchParams in step, with no trip to the server.
      window.history.replaceState(null, "", `${pathname}${q ? `?${q}` : ""}`);
    },
    [params, pathname],
  );
  return <QuickCtx.Provider value={{ p, invite, offered, open, setOpen }}>{children}</QuickCtx.Provider>;
}

const QUICK_ICON: Record<Key, ActionIconName> = { student: "add", fee: "money", announce: "send", extra: "add", invite: "add" };

/**
 * The quick action buttons on the green board: the kit's on-dark buttons (40 px, an icon and
 * a label). The open one turns cream, so it reads as pressed.
 */
export function QuickActionButtons() {
  const c = useContext(QuickCtx);
  if (!c || c.offered.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Quick actions">
      {c.offered.map((o) => (
        <button
          key={o.key}
          type="button"
          aria-expanded={c.open === o.key}
          aria-controls="quick-action-panel"
          onClick={() => c.setOpen(c.open === o.key ? null : o.key)}
          className={cx(
            "inline-flex h-10 items-center justify-center gap-2 rounded-full border px-4 text-body font-medium transition-[background-color,border-color,color] duration-150",
            c.open === o.key ? "border-canvas bg-canvas text-brand-deep" : "border-canvas/25 text-canvas hover:bg-canvas/10 active:bg-canvas/15",
          )}
        >
          <ButtonLabel icon={QUICK_ICON[o.key]}>{o.label}</ButtonLabel>
        </button>
      ))}
    </div>
  );
}

/**
 * What to do before a quick form can open, for a Create item or palette command whose form
 * has nothing to work with yet: what is missing, and a button to where it is made.
 */
const FIRST: Record<Exclude<Key, "invite">, { line: string; label: string; href: (admin: string, c: Ctx) => string }> = {
  student: {
    line: "Add a department before adding a student. Each student belongs to a department, and joins a batch of one of its courses.",
    label: "Add a department",
    href: (admin) => `${admin}/users/departments`,
  },
  fee: {
    line: "Add a student before recording a payment. A payment is recorded against a student's fee.",
    label: "Add a student",
    href: (admin, c) => (c.offered.some((o) => o.key === "student") ? `${admin}?quick=student` : `${admin}/users/students`),
  },
  announce: {
    line: "Start a batch before sending an announcement. Announcements go to the students of a running batch.",
    label: "Open courses",
    href: (admin) => `${admin}/products/courses`,
  },
  extra: {
    line: "Add a running batch before adding an extra class. An extra class belongs to a batch.",
    label: "Open courses",
    href: (admin) => `${admin}/products/courses`,
  },
};

/** The opened quick action's form, in a card under the board. */
export function QuickActionPanel() {
  const c = useContext(QuickCtx);
  const admin = `${useAppBase()}/admin`;
  if (!c || !c.open) return null;
  const { p, open } = c;
  const label = LABEL[open];
  if (open !== "invite" && !c.offered.some((o) => o.key === open)) {
    const first = FIRST[open];
    return (
      <Card id="quick-action-panel">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-lead font-medium">{label}</h2>
          <button type="button" onClick={() => c.setOpen(null)} className={actionClass()}>
            <ButtonLabel icon="close">Close</ButtonLabel>
          </button>
        </div>
        <p className="mt-2 text-body text-muted" data-quick-first={open}>
          {first.line}
        </p>
        <div className="mt-4">
          <ButtonLink href={first.href(admin, c)} variant="secondary" size="sm" icon="forward">
            {first.label}
          </ButtonLink>
        </div>
      </Card>
    );
  }
  return (
    <Card id="quick-action-panel">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lead font-medium">{label}</h2>
        <button type="button" onClick={() => c.setOpen(null)} className={actionClass()}>
          <ButtonLabel icon="close">Close</ButtonLabel>
        </button>
      </div>
      {open === "student" && <AddStudentForm {...p} />}
      {open === "fee" && p.fee && <FeeForm {...p} fee={p.fee} />}
      {open === "announce" && <AnnounceForm {...p} />}
      {open === "extra" && <ExtraClassForm {...p} />}
      {open === "invite" && <div className="mt-4">{c.invite}</div>}
    </Card>
  );
}

function Hidden({ uni }: { uni: string }) {
  return <input type="hidden" name="uni" value={uni} />;
}

type Controlled = { value: string; onChange: (e: { target: { value: string } }) => void };

function PaymentFields({
  modes,
  pricePaise,
  gstEnabled,
  amountLabel,
  amount,
  reference,
}: {
  modes: { value: string; label: string }[];
  pricePaise: number | null;
  gstEnabled: boolean;
  amountLabel: string;
  amount?: Controlled;
  reference?: Controlled;
}) {
  const [mode, setMode] = useState("cash");
  return (
    <>
      <Field label={gstEnabled ? `${amountLabel} before GST (₹)` : `${amountLabel} (₹)`} hint={pricePaise ? `Leave empty for the course price, ₹${rupees(pricePaise)}.` : undefined}>
        <Input name="amount" inputMode="decimal" placeholder={pricePaise ? rupees(pricePaise) : "3500"} {...amount} />
      </Field>
      <Field label="Paid by">
        <Select name="mode" value={mode} onChange={(e) => setMode(e.target.value)}>
          {modes.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
      </Field>
      {mode !== "cash" && (
        <Field label="Reference" hint="UPI transaction id, bank UTR or cheque number.">
          <Input name="reference" maxLength={80} className="font-mono" {...reference} />
        </Field>
      )}
    </>
  );
}

function AddStudentForm({ uni, place, departments, fee, actions }: QuickActionsProps) {
  const [batchId, setBatchId] = useState(place[0]?.id ?? "");
  const [paid, setPaid] = useState(false);
  const batch = place.find((b) => b.id === batchId) ?? null;
  const [state, formAction] = useActionState<ActionState, FormData>(actions.addStudent, null);
  // Controlled, because React clears a form's uncontrolled fields after every submit: the
  // person must not retype the student after an error (a clash with their other batch, say).
  const [who, setWho] = useState({ name: "", email: "", phone: "", amount: "", reference: "" });
  const set = (k: keyof typeof who) => (e: { target: { value: string } }) => setWho((w) => ({ ...w, [k]: e.target.value }));
  useEffect(() => {
    if (state?.ok) {
      setWho({ name: "", email: "", phone: "", amount: "", reference: "" });
      setPaid(false);
    }
  }, [state]);
  return (
    <form action={formAction} className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
      <Hidden uni={uni} />
      <Field label="Full name">
        <Input name="name" required autoComplete="off" value={who.name} onChange={set("name")} />
      </Field>
      <Field label="Email" hint="They sign in with it. We email them a link to set a password.">
        <Input name="email" type="email" required autoComplete="off" value={who.email} onChange={set("email")} />
      </Field>
      <Field label="Phone (optional)">
        <Input name="phone" inputMode="tel" maxLength={20} value={who.phone} onChange={set("phone")} />
      </Field>
      <Field label="Batch" hint={batch ? `${batch.seatsLeft} seat${batch.seatsLeft === 1 ? "" : "s"} left` : "They see the department's courses and can join a batch later."}>
        <Select name="batchId" value={batchId} onChange={(e) => setBatchId(e.target.value)}>
          {place.map((b) => (
            <option key={b.id} value={b.id} disabled={b.seatsLeft <= 0}>
              {b.label}
              {b.seatsLeft <= 0 ? " (full)" : ""}
            </option>
          ))}
          {departments.length > 0 && <option value="">No batch yet</option>}
        </Select>
      </Field>
      {!batchId && departments.length > 0 && (
        <Field label="Department" hint="They see this department's courses.">
          <Select name="departmentId" defaultValue={departments[0].id}>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {fee && batch && (
        <label className="flex items-center gap-2 text-body md:col-span-2">
          <input type="checkbox" name="paid" checked={paid} onChange={(e) => setPaid(e.target.checked)} className="accent-brand" />
          Paid now: record the fee and give them a receipt
        </label>
      )}
      {fee && batch && paid && (
        <PaymentFields
          modes={fee.modes}
          pricePaise={batch.pricePaise || null}
          gstEnabled={fee.gstEnabled}
          amountLabel="Fee"
          amount={{ value: who.amount, onChange: set("amount") }}
          reference={{ value: who.reference, onChange: set("reference") }}
        />
      )}
      <div className="md:col-span-2">
        <SubmitButton pendingText="Adding…">{batch ? (paid ? "Add student and record fee" : "Add student to batch") : "Add student"}</SubmitButton>
        {state?.error && <p className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{state.error}</p>}
        {state?.ok && <p className="mt-3 rounded-xl bg-brand-soft px-3 py-2 text-sm text-brand-strong">{state.ok}</p>}
      </div>
    </form>
  );
}

function FeeForm({ uni, fee, actions }: QuickActionsProps & { fee: NonNullable<QuickActionsProps["fee"]> }) {
  const [courseId, setCourseId] = useState(fee.courses[0]?.id ?? "");
  const course = fee.courses.find((c) => c.id === courseId) ?? null;
  return (
    <ActionForm action={actions.recordFee} className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
      <Hidden uni={uni} />
      <Field label="Student">
        <Select name="student" required aria-label="Student">
          {fee.students.map((s) => (
            <option key={s.id} value={s.email}>
              {s.name} · {s.email}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="For">
        <Select name="courseId" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
          {fee.courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
          <option value="">Something else</option>
        </Select>
      </Field>
      {!course && (
        <Field label="What the fee is for">
          <Input name="description" maxLength={120} placeholder="Semester 2 exam fee" required />
        </Field>
      )}
      <PaymentFields modes={fee.modes} pricePaise={course?.pricePaise || null} gstEnabled={fee.gstEnabled} amountLabel="Amount" />
      <p className="text-meta text-muted md:col-span-2">This issues an invoice dated today, marked paid. The student sees it under Invoices.</p>
      <div className="md:col-span-2">
        <SubmitButton pendingText="Recording…">Record payment</SubmitButton>
      </div>
    </ActionForm>
  );
}

function AnnounceForm({ uni, announce, actions }: QuickActionsProps) {
  return (
    <ActionForm action={actions.announce} className="mt-5 space-y-4">
      <Hidden uni={uni} />
      <fieldset>
        <legend className="mb-1.5 text-meta font-medium">Send to</legend>
        <div className="flex flex-wrap gap-2">
          {announce.map((b) => (
            <label key={b.id} className="flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-meta has-[:checked]:border-brand has-[:checked]:bg-brand-soft">
              <input type="checkbox" name="batchId" value={b.id} defaultChecked={announce.length === 1} className="accent-brand" />
              {b.label}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Headline">
        <Input name="title" required maxLength={120} placeholder="No class on Friday" />
      </Field>
      <Field label="Message (optional)">
        <Textarea name="body" maxLength={1000} rows={3} placeholder="We make it up on Saturday at the usual time." />
      </Field>
      <p className="text-meta text-muted">Students get it in Zinny and by email, the way they chose in their notification settings.</p>
      <SubmitButton pendingText="Sending…">Send announcement</SubmitButton>
    </ActionForm>
  );
}

function ExtraClassForm({ uni, schedule, tomorrow, today, actions }: QuickActionsProps) {
  const [batchId, setBatchId] = useState(schedule[0]?.id ?? "");
  const batch = schedule.find((b) => b.id === batchId) ?? schedule[0];
  return (
    <ActionForm action={actions.extraClass} className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
      <Hidden uni={uni} />
      <div className="md:col-span-2">
        <Field label="Batch">
          <Select name="batchId" value={batchId} onChange={(e) => setBatchId(e.target.value)}>
            {schedule.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Day">
        <Input type="date" name="date" defaultValue={tomorrow} min={today} required />
      </Field>
      {/* Keyed by batch, so the times start from the batch's usual class time. */}
      <div key={batch?.id} className="grid grid-cols-2 gap-3">
        <Field label="From">
          <Input type="time" name="startTime" defaultValue={batch?.startTime ?? "10:00"} required />
        </Field>
        <Field label="To">
          <Input type="time" name="endTime" defaultValue={batch?.endTime ?? "11:00"} required />
        </Field>
      </div>
      <div className="md:col-span-2">
        <Field label="Note for students (optional)">
          <Input name="note" maxLength={200} placeholder="Revision before the test" />
        </Field>
      </div>
      <div className="md:col-span-2">
        <SubmitButton pendingText="Adding…">Add extra class and tell students</SubmitButton>
      </div>
    </ActionForm>
  );
}
