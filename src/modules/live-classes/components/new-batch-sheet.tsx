"use client";

import { useState } from "react";
import type { FormAction } from "@/components/forms";
import { formatDate } from "@/components/format";
import { Sheet, SheetForm } from "@/components/sheet";
import { DateField, Field, Input, Select, TimeField, cx } from "@/components/ui";
import type { NewBatchOptions } from "@/server/core";
import { NEW_BATCH } from "../links";


const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
type Timing = { on: boolean; start: string; end: string };

/**
 * New batch (admin redesign 4.4): course, name, timings for each day, dates, seats, teachers
 * (visiting ones with the day their access ends), the class link and approval. Opened from Live
 * classes › Batches and the Create menu, through the address (`?sheet=new-batch`); a
 * `course=<id>` there (the list's own filter) starts it on that course.
 */
export function NewBatchSheet({ uni, me, options, action, course }: { uni: string; me: string; options: NewBatchOptions; action: FormAction; course?: string }) {
  return (
    <Sheet id={NEW_BATCH} title="New batch" description="Students see its days and times as soon as the course is published.">
      <SheetForm action={action} submitLabel="Create batch" pendingText="Creating…">
        <input type="hidden" name="uni" value={uni} />
        <NewBatchFields me={me} options={options} course={course} />
      </SheetForm>
    </Sheet>
  );
}

function NewBatchFields({ me, options, course }: { me: string; options: NewBatchOptions; course?: string }) {
  const [courseId, setCourseId] = useState(options.courses.some((c) => c.id === course) ? course! : (options.courses[0]?.id ?? ""));
  const [days, setDays] = useState<Timing[]>(DAYS.map(() => ({ on: false, start: "09:00", end: "11:00" })));
  const chosen = options.courses.find((c) => c.id === courseId);
  const dept = options.departments.find((d) => d.id === chosen?.departmentId);
  const staff = dept?.staff ?? [];

  /** A day ticked for the first time takes the times of the last day set, so a weekday batch is five clicks. */
  const toggle = (i: number) =>
    setDays((all) => {
      const last = [...all].reverse().find((d) => d.on);
      return all.map((d, j) => (j === i ? { ...d, on: !d.on, ...(!d.on && last ? { start: last.start, end: last.end } : {}) } : d));
    });
  const set = (i: number, key: "start" | "end", value: string) => setDays((all) => all.map((d, j) => (j === i ? { ...d, [key]: value } : d)));

  if (options.courses.length === 0) return <p className="text-body text-muted">You can&apos;t add a batch to any course yet. A batch belongs to a course: create the course first.</p>;

  return (
    <>
      <Field label="Course">
        <Select name="courseId" value={courseId} onChange={(e) => setCourseId(e.target.value)} required>
          {options.courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title} ({c.departmentName})
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Batch name">
        <Input name="name" placeholder="Weekday morning" required minLength={2} maxLength={80} autoComplete="off" />
      </Field>

      <fieldset>
        <legend className="mb-1.5 block text-meta font-medium">Days and times</legend>
        <p className="mb-2 text-meta text-muted">Tick the days it meets. Each day can have its own times.</p>
        <ul className="divide-y divide-line rounded-control border border-line">
          {DAYS.map((label, i) => {
            const d = days[i];
            return (
              <li key={label} className={cx("flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2", d.on && "bg-brand-tint/50")}>
                <label className="flex min-w-28 items-center gap-2 text-body">
                  <input type="checkbox" name="day" value={i + 1} checked={d.on} onChange={() => toggle(i)} className="size-4 accent-brand" />
                  {label}
                </label>
                {d.on && (
                  <span className="flex flex-1 items-center gap-2">
                    <span className="min-w-0 flex-1">
                      <TimeField name={`start${i + 1}`} aria-label={`${label}: starts at`} value={d.start} onChange={(e) => set(i, "start", e.target.value)} required />
                    </span>
                    <span aria-hidden className="text-faint">
                      to
                    </span>
                    <span className="min-w-0 flex-1">
                      <TimeField name={`end${i + 1}`} aria-label={`${label}: ends at`} value={d.end} onChange={(e) => set(i, "end", e.target.value)} required />
                    </span>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts on">
          <DateField name="startDate" defaultValue={options.defaults.startDate} min={options.today} required />
        </Field>
        <Field label="Ends on">
          <DateField name="endDate" defaultValue={options.defaults.endDate} min={options.today} required />
        </Field>
      </div>
      <Field label="Seat limit" hint="How many students it takes.">
        <Input type="number" name="seatLimit" min={1} max={10000} defaultValue={30} required inputMode="numeric" />
      </Field>

      <fieldset>
        <legend className="mb-1.5 block text-meta font-medium">Teachers</legend>
        {staff.length === 0 && !dept?.canAddTeachers ? (
          <p className="text-meta text-warn">Nobody teaches in {chosen?.departmentName} yet, and every batch needs a teacher. Ask an institute admin to add teaching staff there.</p>
        ) : (
          <div className="space-y-1.5">
            {staff.map((t) => (
              <label key={`${courseId}-${t.id}`} className="flex items-start gap-2 text-body">
                <input type="checkbox" name="faculty" value={t.id} defaultChecked={staff.length === 1} className="mt-0.5 size-4 shrink-0 accent-brand" />
                <span>
                  {t.id === me ? `${t.name} (you)` : t.name}
                  {t.visiting && <span className="block text-meta text-muted">{t.endsOn ? `Visiting, access until ${formatDate(t.endsOn)}` : "Visiting"}</span>}
                </span>
              </label>
            ))}
            {dept?.canAddTeachers && !staff.some((t) => t.id === me) && (
              <label className="flex items-start gap-2 text-body">
                <input type="checkbox" name="teachMyself" defaultChecked={staff.length === 0} className="mt-0.5 size-4 shrink-0 accent-brand" />
                <span>
                  I&apos;ll teach it myself
                  <span className="block text-meta text-muted">You join {chosen?.departmentName}&apos;s teaching staff and this batch.</span>
                </span>
              </label>
            )}
          </div>
        )}
        {dept?.canAddTeachers && (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="New teacher's name (optional)">
              <Input name="newTeacherName" placeholder="Priya Nair" autoComplete="off" />
            </Field>
            <Field label="Their email" hint="They get an email invitation.">
              <Input name="newTeacherEmail" type="email" placeholder="priya@example.com" autoComplete="off" />
            </Field>
          </div>
        )}
      </fieldset>

      <Field label="Class link (optional)" hint="Shown as the Join button on the timetable. Each class can have its own later.">
        <Input name="meetingUrl" type="url" placeholder="https://meet.google.com/…" autoComplete="off" />
      </Field>
      <label className="flex items-start gap-2.5 text-body">
        <input type="checkbox" name="approvalRequired" defaultChecked className="mt-0.5 size-4 shrink-0 accent-brand" />
        <span>
          Faculty approve each enrolment
          <span className="block text-meta text-muted">Students ask for a seat, and the batch&apos;s faculty accept or decline. Untick for open enrolment.</span>
        </span>
      </label>
    </>
  );
}
