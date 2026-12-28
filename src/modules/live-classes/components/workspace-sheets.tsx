"use client";

import { useState, type ReactNode } from "react";
import type { FormAction } from "@/components/forms";
import { formatDate } from "@/components/format";
import { Sheet, SheetBody, SheetClose, SheetFooter, SheetForm } from "@/components/sheet";
import { DateField, Field, Input, Notice, Select } from "@/components/ui";
import { ADD_STUDENTS, ADD_TEACHER, BATCH_LINK, EDIT_TIMINGS, MOVE_STUDENT, REMOVE_STUDENT } from "../links";
import { DayTimings } from "./day-timings";

/*
 * The sheets of a batch's workspace (admin redesign 4.4, part 8): its forms, moved out of the
 * page into sheets in the address. Each posts to the admin panel's own actions, so a batch
 * changes the same way from anywhere.
 */

/** A sheet with nothing to submit (no batch to move to, nobody to add): the reason, and only Close. */
function NothingToDo({ children }: { children: ReactNode }) {
  return (
    <>
      <SheetBody>
        <Notice tone="neutral">{children}</Notice>
      </SheetBody>
      <SheetFooter>
        <SheetClose variant="primary">Close</SheetClose>
      </SheetFooter>
    </>
  );
}

const Hidden = ({ uni, batchId }: { uni: string; batchId: string }) => (
  <>
    <input type="hidden" name="uni" value={uni} />
    <input type="hidden" name="batchId" value={batchId} />
  </>
);

/** Add students: one of the institute's students by email (the list suggests those not in the course yet). */
export function AddStudentsSheet({ uni, batchId, students, seatsLeft, action }: { uni: string; batchId: string; students: { name: string; email: string }[]; seatsLeft: number; action: FormAction }) {
  return (
    <Sheet id={ADD_STUDENTS} title="Add students" size="simple" description="They are told, and the batch is on their timetable straight away.">
      {seatsLeft <= 0 ? (
        <NothingToDo>The batch is full. Add seats on its Settings tab first, then add students.</NothingToDo>
      ) : (
        <SheetForm action={action} submitLabel="Add to batch" pendingText="Adding…">
          <Hidden uni={uni} batchId={batchId} />
          <p className="text-meta text-muted">
            {seatsLeft} {seatsLeft === 1 ? "seat" : "seats"} left. A student whose other batch meets at the same time can&apos;t be added: nobody is in two classes at once.
          </p>
          <Field label="Student's email">
            <Input name="email" type="email" list={`students-${batchId}`} placeholder="Start typing a name or email" autoComplete="off" required />
          </Field>
          <datalist id={`students-${batchId}`}>
            {students.map((s) => (
              <option key={s.email} value={s.email}>
                {s.name}
              </option>
            ))}
          </datalist>
        </SheetForm>
      )}
    </Sheet>
  );
}

/** The weekly timings, each day its own times, and the dates. A change that would put a student in two classes at once is refused. */
export function EditTimingsSheet({
  uni,
  batchId,
  slots,
  startDate,
  endDate,
  changeFrom,
  action,
}: {
  uni: string;
  batchId: string;
  slots: { weekday: number; startTime: string; endTime: string }[];
  startDate: string;
  endDate: string;
  /** The earliest day new timings may start, once the batch has held a class; null before that. */
  changeFrom: string | null;
  action: FormAction;
}) {
  return (
    <Sheet id={EDIT_TIMINGS} title="Change timings" description="Students in the batch are told. A change that would put any of them in two classes at once is refused, naming who.">
      <SheetForm action={action} submitLabel="Save timings and tell students" pendingText="Saving…">
        <Hidden uni={uni} batchId={batchId} />
        <DayTimings initial={slots} />
        {changeFrom && (
          <Field label="New timings start on" hint="Classes before this day keep the times they had, with their attendance.">
            <DateField name="slotsFrom" defaultValue={changeFrom} min={changeFrom} max={endDate} required />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts on">
            <DateField name="startDate" defaultValue={startDate} required />
          </Field>
          <Field label="Ends on">
            <DateField name="endDate" defaultValue={endDate} required />
          </Field>
        </div>
      </SheetForm>
    </Sheet>
  );
}

/** The batch's class link (each class can have its own on its page). */
export function BatchLinkSheet({ uni, batchId, meetingUrl, action }: { uni: string; batchId: string; meetingUrl: string | null; action: FormAction }) {
  return (
    <Sheet id={BATCH_LINK} title="Class link" size="simple" description="Students join every class of the batch here, unless a class has its own link.">
      <SheetForm action={action} submitLabel="Save link" pendingText="Saving…">
        <Hidden uni={uni} batchId={batchId} />
        <Field label="Class link" hint="Leave empty for no link. Students can't join until there is one.">
          <Input name="meetingUrl" type="url" defaultValue={meetingUrl ?? ""} placeholder="https://meet.google.com/…" autoComplete="off" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

export type TeacherChoice = { id: string; name: string; visiting: boolean; endsOn: string | null };

/**
 * Add a teacher from the department's teaching staff. A visiting teacher is added as visiting,
 * with the day their access ends (their department access at most), never as permanent.
 */
export function AddTeacherSheet({ uni, batchId, choices, action }: { uni: string; batchId: string; choices: TeacherChoice[]; action: FormAction }) {
  const [id, setId] = useState(choices[0]?.id ?? "");
  const chosen = choices.find((c) => c.id === id);
  return (
    <Sheet id={ADD_TEACHER} title="Add a teacher" size="simple" description="From the department's teaching staff. They see the batch's classes, registers and students.">
      {choices.length === 0 ? (
        <NothingToDo>Everyone on the department&apos;s teaching staff already teaches this batch. Add teaching staff under People first.</NothingToDo>
      ) : (
        <SheetForm action={action} submitLabel="Add teacher" pendingText="Adding…">
          <Hidden uni={uni} batchId={batchId} />
          <Field label="Teacher">
            <Select name="userId" value={id} onChange={(e) => setId(e.target.value)} required>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.visiting ? " (visiting)" : ""}
                </option>
              ))}
            </Select>
          </Field>
          <input type="hidden" name="role" value={chosen?.visiting ? "visiting_faculty" : "permanent_faculty"} />
          {chosen?.visiting && (
            <Field label="Teaches this batch until" hint={chosen.endsOn ? `Their access ends on ${formatDate(chosen.endsOn)}; this can't be later.` : undefined}>
              <DateField key={chosen.id} name="endsOn" defaultValue={chosen.endsOn ?? ""} max={chosen.endsOn ?? undefined} required />
            </Field>
          )}
        </SheetForm>
      )}
    </Sheet>
  );
}

export type MoveTarget = { id: string; label: string; seatsLeft: number };

/** Move to another batch of the same course. A full batch, or one at the same time as another of theirs, is refused. */
export function MoveStudentSheet({ uni, enrolmentId, student, from, targets, action }: { uni: string; enrolmentId: string; student: string; from: string; targets: MoveTarget[]; action: FormAction }) {
  return (
    <Sheet id={MOVE_STUDENT} params={["enrolment"]} title={`Move ${student}`} size="simple" description={`From ${from}. They are told, and their timetable changes straight away.`}>
      {targets.length === 0 ? (
        <NothingToDo>There is no other open batch of this course to move to. Open enrolment in another batch, or add one, first.</NothingToDo>
      ) : (
        <SheetForm action={action} submitLabel="Move to this batch" pendingText="Moving…">
          <input type="hidden" name="uni" value={uni} />
          <input type="hidden" name="enrolmentId" value={enrolmentId} />
          <Field label="Move to">
            <Select name="toBatchId" defaultValue="" required>
              <option value="">Pick a batch</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label} · {t.seatsLeft === 0 ? "full" : `${t.seatsLeft} ${t.seatsLeft === 1 ? "seat" : "seats"} left`}
                </option>
              ))}
            </Select>
          </Field>
          <p className="text-meta text-muted">A full batch, or one that meets at the same time as another of {student}&apos;s classes, is refused.</p>
        </SheetForm>
      )}
    </Sheet>
  );
}

/** Remove from batch, with the reason kept on the student's record. */
export function RemoveStudentSheet({ uni, enrolmentId, student, from, action }: { uni: string; enrolmentId: string; student: string; from: string; action: FormAction }) {
  return (
    <Sheet
      id={REMOVE_STUDENT}
      params={["enrolment"]}
      title={`Remove ${student} from the batch`}
      size="simple"
      description={`The seat in ${from} becomes free. Their attendance, marks, payments and invoices stay, and they stay your student.`}
    >
      <SheetForm action={action} submitLabel="Remove from batch" pendingText="Removing…">
        <input type="hidden" name="uni" value={uni} />
        <input type="hidden" name="enrolmentId" value={enrolmentId} />
        <Field label="Why they are leaving the batch">
          <Input name="reason" required minLength={3} maxLength={300} placeholder="Moved to another city" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}
