"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { SubmitButton } from "@/components/forms";
import { ButtonLabel, ButtonLink, Card, DateField, Field, Input, Notice, Select, actionClass, cx } from "@/components/ui";
import type { NotSellingReason, QuickCourseOptions, QuickSection } from "@/server/services/quick-course";
import { quickCourseAction, type QuickCourseState } from "../../../actions";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const NEW_DEPT = "__new";

type Times = { start: string; end: string };

/** One section of the form: a numbered card, with its own error when the save failed there. */
function Section({ id, n, title, hint, error, children }: { id: QuickSection; n: number; title: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <Card id={`section-${id}`} className={cx("scroll-mt-6 p-5 sm:p-6", error && "border-danger/50")}>
      <div className="mb-4 flex items-start gap-3">
        <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-caption font-semibold text-brand-strong">{n}</span>
        <div className="min-w-0">
          <h2 className="text-lead font-medium">{title}</h2>
          {hint && <p className="mt-0.5 text-meta text-muted">{hint}</p>}
        </div>
      </div>
      {error && (
        <div className="mb-4">
          <Notice tone="danger">{error}</Notice>
        </div>
      )}
      <div className="space-y-4">{children}</div>
    </Card>
  );
}

function Check({ checked, onChange, disabled, children }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; children: ReactNode }) {
  return (
    <label className={cx("flex items-start gap-2.5 text-body", disabled ? "opacity-60" : "cursor-pointer")}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-brand" />
      <span className="min-w-0">{children}</span>
    </label>
  );
}

const linkClass = "text-meta font-medium text-brand hover:underline";

/** Step 5's line when a seat can't go on the marketplace from here, saying why (admin redesign, part 1). */
const NOT_SELLING_LINE: Record<NotSellingReason, string> = {
  off: "To sell seats on the marketplace, Zinny approves your institute first.",
  applied: "Zinny is reviewing your application to sell, so seats can't go on the marketplace yet.",
  declined: "Zinny didn't approve your institute to sell, so seats can't go on the marketplace.",
  ended: "Zinny ended your selling, so seats can't go on the marketplace.",
  paused: "Zinny has paused your selling, so seats can't go on sale now.",
  no_live_seats: "Zinny hasn't allowed seats in live batches for your institute. To sell recordings, add video lessons, then list the course from its Marketplace tab.",
};

export function NewCourseForm({
  uni,
  me,
  options,
  showGst,
  marketplace,
  sellerHref,
  cancelHref,
}: {
  uni: string;
  me: string;
  options: QuickCourseOptions;
  showGst: boolean;
  /** "selling": offer a seat on the marketplace; a reason it can't: a line about it, linking to Seller status; "none": nothing. */
  marketplace: "selling" | "none" | NotSellingReason;
  /** Marketplace › Seller status, as this address serves it. */
  sellerHref: string;
  cancelHref: string;
}) {
  const sells = marketplace === "selling";
  const [state, action] = useActionState<QuickCourseState, FormData>(quickCourseAction, null);

  const depts = options.departments;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("0");
  const [gst, setGst] = useState("18");

  const [deptChoice, setDeptChoice] = useState(depts[0]?.id ?? NEW_DEPT);
  const [newDeptName, setNewDeptName] = useState("");
  const dept = depts.find((d) => d.id === deptChoice) ?? null;
  const staff = dept?.staff ?? [];
  const iTeachHere = staff.some((s) => s.id === me);
  const canAddTeachers = dept ? dept.canAddTeachers : options.canAddTeachersAnywhere;

  const [batchOn, setBatchOn] = useState(options.firstBatch);
  const [batchName, setBatchName] = useState("Batch 1");
  const [startDate, setStartDate] = useState(options.defaults.startDate);
  const [endDate, setEndDate] = useState(options.defaults.endDate);
  const [days, setDays] = useState<number[]>([]);
  const [times, setTimes] = useState<Times>({ start: "10:00", end: "11:00" });
  const [perDay, setPerDay] = useState(false);
  const [dayTimes, setDayTimes] = useState<Record<number, Times>>({});
  const [seatLimit, setSeatLimit] = useState("30");
  const [meetingUrl, setMeetingUrl] = useState("");

  const [teacherIds, setTeacherIds] = useState<string[]>(staff.length === 1 ? [staff[0].id] : []);
  const [newTeachers, setNewTeachers] = useState<{ name: string; email: string }[]>([]);
  const [teachMyself, setTeachMyself] = useState(staff.length === 0 && canAddTeachers);
  const [publish, setPublish] = useState(true);
  const [incharge, setIncharge] = useState("");
  const [sell, setSell] = useState(false);
  const [mktPrice, setMktPrice] = useState("");
  const [lateJoin, setLateJoin] = useState(false);

  // A new department starts with nobody teaching in it: offer to teach it yourself.
  function pickDepartment(id: string) {
    setDeptChoice(id);
    const next = depts.find((d) => d.id === id);
    const people = next?.staff ?? [];
    setTeacherIds(people.length === 1 ? [people[0].id] : []);
    setTeachMyself(people.length === 0 && (next ? next.canAddTeachers : options.canAddTeachersAnywhere));
  }

  function toggleDay(d: number) {
    setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort()));
  }

  // The section that failed comes into view, with its message.
  useEffect(() => {
    if (state?.section) document.getElementById(`section-${state.section}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [state]);

  // Who can be the batch's incharge: its teachers, the person themselves first when they teach it.
  const myName = staff.find((s) => s.id === me)?.name;
  const teachingMe = canAddTeachers && !iTeachHere && teachMyself;
  const inchargeOptions = [
    ...(teachingMe ? [{ value: "me", label: "You" }] : []),
    ...staff.filter((s) => teacherIds.includes(s.id)).map((s) => ({ value: s.id, label: s.id === me ? `${myName} (you)` : s.name })),
    ...(canAddTeachers ? newTeachers : []).filter((t) => t.email.trim()).map((t) => ({ value: `new:${t.email.trim()}`, label: t.name.trim() || t.email.trim() })),
  ];
  const inchargeValue = inchargeOptions.some((o) => o.value === incharge) ? incharge : (inchargeOptions[0]?.value ?? "");

  // An error shows until the form changes: by then it may already be fixed.
  const errorIn = (s: QuickSection) => (shownError && state?.section === s ? state.error : undefined);

  const payload = JSON.stringify({
    title,
    description,
    price,
    gst: showGst ? gst : null,
    departmentId: dept?.id ?? null,
    newDepartmentName: newDeptName,
    batch: batchOn
      ? {
          name: batchName,
          startDate,
          endDate,
          seatLimit,
          meetingUrl,
          slots: days.map((weekday) => {
            const t = perDay ? (dayTimes[weekday] ?? times) : times;
            return { weekday, startTime: t.start, endTime: t.end };
          }),
        }
      : null,
    teacherIds: teacherIds.filter((id) => staff.some((s) => s.id === id)),
    newTeachers: canAddTeachers ? newTeachers : [],
    teachMyself: canAddTeachers && !iTeachHere && teachMyself,
    publish: batchOn && publish,
    incharge: batchOn ? inchargeValue : "",
    marketplacePrice: sells && batchOn && sell ? mktPrice : null,
    lateJoin,
  });

  const paid = Number(price.replace(/[,₹\s]/g, "")) > 0;

  const latestPayload = useRef(payload);
  latestPayload.current = payload;
  const [errorPayload, setErrorPayload] = useState<string | null>(null);
  useEffect(() => {
    if (state?.error) setErrorPayload(latestPayload.current);
  }, [state]);
  const shownError = !!state?.error && errorPayload === payload;

  return (
    <form action={action} className="max-w-3xl space-y-5">
      <input type="hidden" name="uni" value={uni} />
      <input type="hidden" name="payload" value={payload} />

      {shownError && !state?.section && <Notice tone="danger">{state?.error}</Notice>}

      <Section id="course" n={1} title="Course" error={errorIn("course")}>
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Spoken English for beginners" required minLength={3} autoFocus />
        </Field>
        <Field label="Short description" hint="Optional. One or two lines on what students will learn.">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Speak with confidence in 12 weeks" />
        </Field>
        <div className={cx("grid gap-3", showGst && "sm:grid-cols-2")}>
          <Field
            label="Price (₹)"
            hint={
              showGst
                ? "0 means free. Your own students always join for free; the price is for your website."
                : "0 means free. GST is off for this institute, so this is the total. Your own students always join for free."
            }
          >
            <Input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />
          </Field>
          {showGst && (
            <Field label="GST" hint={paid ? "Added on top of the price." : undefined}>
              <Select value={gst} onChange={(e) => setGst(e.target.value)}>
                {[0, 5, 12, 18, 28].map((g) => (
                  <option key={g} value={g}>
                    {g}%
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      </Section>

      <Section
        id="department"
        n={2}
        title="Department"
        hint={depts.length === 0 ? "Every course sits in a department. You don't have one yet, so one is made for you with this course." : "Every course sits in one department, like Languages or Commerce."}
        error={errorIn("department")}
      >
        {depts.length > 0 && (
          <Field label="Department">
            <Select value={deptChoice} onChange={(e) => pickDepartment(e.target.value)}>
              {depts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
              {options.canCreateDepartment && <option value={NEW_DEPT}>New department…</option>}
            </Select>
          </Field>
        )}
        {!dept && (
          <Field label={depts.length ? "New department name" : "Department name"} hint="Leave it empty to use General.">
            <Input value={newDeptName} onChange={(e) => setNewDeptName(e.target.value)} placeholder="General" />
          </Field>
        )}
      </Section>

      <Section id="batch" n={3} title="First batch" hint="A batch is one group of students with fixed days and times. Add more later." error={errorIn("batch")}>
        <Check checked={batchOn} onChange={setBatchOn}>
          <span className="font-medium">Add the first batch now</span>
          <span className="block text-muted">Untick to only create the course and add batches later.</span>
        </Check>
        {batchOn && (
          <>
            <Field label="Batch name">
              <Input value={batchName} onChange={(e) => setBatchName(e.target.value)} placeholder="Batch 1" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Starts on">
                <DateField value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </Field>
              <Field label="Ends on" hint="12 weeks after the start, unless you change it.">
                <DateField value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
              </Field>
            </div>
            <div>
              <span className="mb-1.5 block text-meta font-medium">Class days</span>
              <div className="flex flex-wrap gap-1.5">
                {DAYS.map((d, i) => {
                  const on = days.includes(i + 1);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleDay(i + 1)}
                      className={cx(
                        "inline-flex h-9 w-12 items-center justify-center rounded-chip border text-meta focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none",
                        on ? "border-brand bg-brand-soft font-medium text-brand-strong" : "border-line bg-surface hover:border-brand/40",
                      )}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>
            {!perDay ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Class starts at">
                  <Input type="time" value={times.start} onChange={(e) => setTimes({ ...times, start: e.target.value })} />
                </Field>
                <Field label="Class ends at">
                  <Input type="time" value={times.end} onChange={(e) => setTimes({ ...times, end: e.target.value })} />
                </Field>
              </div>
            ) : (
              <div className="space-y-2">
                {days.length === 0 && <p className="text-meta text-muted">Pick the class days first.</p>}
                {days.map((d) => {
                  const t = dayTimes[d] ?? times;
                  return (
                    <div key={d} className="grid grid-cols-[3rem_1fr_1fr] items-center gap-2">
                      <span className="text-meta font-medium">{DAYS[d - 1]}</span>
                      <Input type="time" aria-label={`${DAYS[d - 1]} starts at`} value={t.start} onChange={(e) => setDayTimes({ ...dayTimes, [d]: { ...t, start: e.target.value } })} />
                      <Input type="time" aria-label={`${DAYS[d - 1]} ends at`} value={t.end} onChange={(e) => setDayTimes({ ...dayTimes, [d]: { ...t, end: e.target.value } })} />
                    </div>
                  );
                })}
              </div>
            )}
            <button type="button" className={linkClass} onClick={() => setPerDay(!perDay)}>
              {perDay ? "Use the same time every day" : "Different times on different days"}
            </button>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Seat limit">
                <Input type="number" min={1} value={seatLimit} onChange={(e) => setSeatLimit(e.target.value)} />
              </Field>
              <Field label="Live class link" hint="Optional. Students see it as the Join button.">
                <Input type="url" value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} placeholder="https://meet.google.com/…" />
              </Field>
            </div>
          </>
        )}
      </Section>

      <Section
        id="teachers"
        n={4}
        title="Who teaches it"
        hint={batchOn ? "A batch needs at least one teacher." : "Optional until you add a batch. Anyone added here joins the department's teaching staff."}
        error={errorIn("teachers")}
      >
        {staff.length > 0 && (
          <div className="space-y-2">
            {staff.map((s) => (
              <Check
                key={s.id}
                checked={teacherIds.includes(s.id)}
                onChange={(on) => setTeacherIds((cur) => (on ? [...cur, s.id] : cur.filter((x) => x !== s.id)))}
              >
                {s.id === me ? `${s.name} (you)` : s.name}
                {s.visiting && <span className="text-muted"> · Visiting faculty</span>}
              </Check>
            ))}
          </div>
        )}
        {canAddTeachers ? (
          <>
            {!iTeachHere && (
              <Check checked={teachMyself} onChange={setTeachMyself}>
                <span className="font-medium">I&apos;ll teach it myself</span>
                <span className="block text-muted">You join this department&apos;s teaching staff{batchOn ? " and this batch" : ""}.</span>
              </Check>
            )}
            {newTeachers.map((t, i) => (
              <div key={i} className="rounded-card border border-line p-3 sm:p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="New teacher's name">
                    <Input value={t.name} onChange={(e) => setNewTeachers(newTeachers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Priya Nair" />
                  </Field>
                  <Field label="Email">
                    <Input type="email" value={t.email} onChange={(e) => setNewTeachers(newTeachers.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))} placeholder="priya@example.com" />
                  </Field>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-caption text-muted">They get an email invitation to set a password.</span>
                  <button type="button" className={actionClass("Remove")} onClick={() => setNewTeachers(newTeachers.filter((_, j) => j !== i))}>
                    <ButtonLabel>Remove</ButtonLabel>
                  </button>
                </div>
              </div>
            ))}
            <button type="button" className={actionClass("Add")} onClick={() => setNewTeachers([...newTeachers, { name: "", email: "" }])}>
              <ButtonLabel icon="add">{newTeachers.length ? "Add another teacher" : "Add a new teacher"}</ButtonLabel>
            </button>
          </>
        ) : (
          staff.length === 0 && <p className="text-body text-muted">Nobody teaches in this department yet. Ask an institute admin to add teaching staff.</p>
        )}
        {batchOn && inchargeOptions.length > 1 && (
          <Field label="Batch incharge" hint="Runs the batch: its subjects, day plan and timetable. Change it later on the batch page.">
            <Select value={inchargeValue} onChange={(e) => setIncharge(e.target.value)}>
              {inchargeOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </Section>

      <Section id="publish" n={5} title="When it's ready" error={errorIn("publish")}>
        <Check checked={batchOn && publish} onChange={setPublish} disabled={!batchOn}>
          <span className="font-medium">Publish now so students can enrol</span>
          <span className="block text-muted">{batchOn ? "Untick to keep it as a draft only staff can see." : "Students enrol in a batch, so add the first batch to publish now."}</span>
        </Check>
        {marketplace !== "selling" && marketplace !== "none" && (
          <p className="text-meta text-muted">
            {NOT_SELLING_LINE[marketplace]}{" "}
            <Link href={sellerHref} className={linkClass}>
              See seller status
            </Link>
          </p>
        )}
        {sells && (
          <>
            <Check checked={batchOn && sell} onChange={(on) => { setSell(on); if (on && !mktPrice && paid) setMktPrice(price); }} disabled={!batchOn}>
              <span className="font-medium">Also sell a seat in this batch on the marketplace</span>
              <span className="block text-muted">
                {batchOn ? "Learners across Zinny can buy a seat. Your own students still join for free." : "Add the first batch to sell its seats."}
              </span>
            </Check>
            {batchOn && sell && (
              <div className="space-y-3 border-l-2 border-line pl-4 sm:pl-6">
                <Field label="Marketplace price (₹)" hint={showGst ? "Before GST. At least ₹1." : "At least ₹1."}>
                  <Input value={mktPrice} onChange={(e) => setMktPrice(e.target.value)} inputMode="decimal" placeholder={paid ? price : "1999"} />
                </Field>
                <Check checked={lateJoin} onChange={setLateJoin}>
                  Buyers can join after the batch starts
                </Check>
              </div>
            )}
            <p className="text-meta text-muted">To sell recordings instead, add video lessons first, then list the course from its Marketplace tab.</p>
          </>
        )}
      </Section>

      <div className="flex flex-wrap items-center gap-3 pb-6">
        <SubmitButton pendingText="Creating…">{!batchOn ? "Create course" : sells && sell ? "Create course, batch and listing" : "Create course and batch"}</SubmitButton>
        <ButtonLink href={cancelHref} variant="ghost" icon="close">
          Cancel
        </ButtonLink>
        {shownError && state?.section && <span className="text-meta text-danger">Nothing was saved. Fix the part marked above and try again.</span>}
      </div>
    </form>
  );
}
