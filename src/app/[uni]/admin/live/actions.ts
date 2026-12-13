"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/forms";
import { formatDate } from "@/server/lib/dates";
import { attempt, num, str } from "@/server/action";
import { spaceContext } from "@/server/context";
import { ValidationError } from "@/server/errors";
import { hrefs } from "@/server/site/context";
import { addSessionOverride, cancelMovedClass, deleteBatch, overlapNote, removeSessionChange, updateBatch } from "@/server/services/batches";
import { moveStudentToBatch, removeFromBatch } from "@/server/services/enrolment";
import { addHoliday, removeHoliday, type HolidayInput } from "@/server/services/holidays";
import { createBatchWithTeachers } from "@/server/services/quick-course";
import type { Slot } from "@/server/services/schedule";

/** Each ticked day (day=1..7) with its own times (start1, end1 … start7, end7). */
function slotsPerDay(data: FormData): Slot[] {
  const days = [...new Set(data.getAll("day").map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort();
  return days.map((d) => ({ weekday: d, startTime: str(data, `start${d}`), endTime: str(data, `end${d}`) }));
}

/**
 * Live classes › Batches › New batch (admin redesign 4.4): the course page's own service
 * (createBatchWithTeachers), with timings for each day. A new batch has no students, so no
 * seat is given here and the clash rule (rule 13) has nothing to check yet.
 */
export async function newBatchAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    const batch = await createBatchWithTeachers(actor, {
      courseId: str(data, "courseId"),
      name: str(data, "name"),
      startDate: str(data, "startDate"),
      endDate: str(data, "endDate"),
      seatLimit: num(data, "seatLimit"),
      meetingUrl: str(data, "meetingUrl") || null,
      slots: slotsPerDay(data),
      teacherIds: data.getAll("faculty").map(String).filter(Boolean),
      newTeachers: [{ name: str(data, "newTeacherName"), email: str(data, "newTeacherEmail") }],
      teachMyself: str(data, "teachMyself") === "on",
      approvalRequired: str(data, "approvalRequired") === "on",
    });
    revalidatePath(`/${uni}/admin`, "layout");
    return `${batch.name} is ready. Students can ask for a seat once the course is published.`;
  });
}

/* ─────────────── Part 8: a batch's workspace, a class page, Changes and holidays ─────────────── */

const refreshLive = (uni: string) => revalidatePath(`/${uni}/admin`, "layout");
const dayOf = (d: string) => formatDate(d, { weekday: true });

/**
 * "Change this class" and "Change a class" (one sheet): cancel or move a day's classes, add an
 * extra class, take back the change that stands, or call off a moved class. Students are told.
 * A class moved or added on one date is never refused for overlapping a student's other class;
 * the message says who.
 */
export async function changeClassAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  const batchId = str(data, "batchId");
  const kind = str(data, "kind");
  return attempt(async () => {
    let done: string;
    if (kind === "takeback") {
      const c = await removeSessionChange(actor, batchId, str(data, "changeId"));
      done =
        c.kind === "extra"
          ? `The extra class on ${dayOf(c.date)} is off.`
          : `The ${c.usualCount > 1 ? "classes" : "class"} on ${dayOf(c.date)} ${c.usualCount > 1 ? "are" : "is"} back on as usual.`;
    } else if (kind === "cancelmoved") {
      const c = await cancelMovedClass(actor, batchId, str(data, "changeId"));
      done = `The class moved to ${dayOf(c.newDate!)} is cancelled.`;
    } else if (kind === "cancelled" || kind === "rescheduled" || kind === "extra") {
      const o = await addSessionOverride(actor, batchId, {
        date: str(data, "date"),
        kind,
        newDate: str(data, "newDate") || undefined,
        startTime: str(data, "startTime") || undefined,
        endTime: str(data, "endTime") || undefined,
        note: str(data, "note") || undefined,
      });
      done =
        (kind === "cancelled"
          ? `Classes on ${dayOf(o.date)} are cancelled.`
          : kind === "rescheduled"
            ? `Moved to ${dayOf(o.newDate!)}.`
            : `Extra class added on ${dayOf(o.date)}.`) + overlapNote(o.overlaps);
    } else throw new ValidationError("Pick what to do with the class.");
    refreshLive(uni);
    return `${done} Students in this batch were told.`;
  });
}

/** Which batches a holiday is for, from the sheet's fields. */
function holidayInput(data: FormData): HolidayInput {
  const which = str(data, "which");
  const ids = (k: string) => data.getAll(k).map(String).filter(Boolean);
  return {
    startsOn: str(data, "from"),
    endsOn: str(data, "to") || str(data, "from"),
    note: str(data, "reason"),
    scope: which === "departments" ? { kind: "departments", departmentIds: ids("dept") } : which === "batches" ? { kind: "batches", batchIds: ids("batch") } : { kind: "all" },
  };
}

/**
 * Add a holiday, after its preview: one transaction, each batch's students told once. On success
 * it goes back to Changes and holidays without the sheet (its preview would now find nothing
 * left to cancel), saying what was done at the top.
 */
export async function addHolidayAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  let done = "";
  const res = await attempt(async () => {
    const r = await addHoliday(actor, holidayInput(data));
    done = `Holiday added: ${r.classes} ${r.classes === 1 ? "class" : "classes"} in ${r.batches} ${r.batches === 1 ? "batch" : "batches"} cancelled. Students were told once per batch.`;
    return done;
  });
  if (done && str(data, "back") !== "stay") {
    refreshLive(uni);
    redirect((await hrefs(uni)).app(`/admin/live/changes?done=${encodeURIComponent(done)}`));
  }
  return res;
}

/** Take a whole holiday back: every class it called off that hasn't gone by is back on. */
export async function removeHolidayAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    const r = await removeHoliday(actor, str(data, "holidayId"));
    refreshLive(uni);
    const kept = r.kept ? ` ${r.kept} ${r.kept === 1 ? "day has" : "days have"} gone by and stay${r.kept === 1 ? "s" : ""} cancelled.` : "";
    return r.restored === 0 ? `Nothing could be taken back.${kept}` : `Holiday taken back: ${r.restored} ${r.restored === 1 ? "day" : "days"} of classes back on in ${r.batches} ${r.batches === 1 ? "batch" : "batches"}. Students were told.${kept}`;
  });
}

/** The roster's Move to another batch: rule 13's clash check runs in moveStudentToBatch (firmClashesTx, in the same transaction). */
export async function moveStudentAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    const toBatchId = str(data, "toBatchId");
    if (!toBatchId) throw new ValidationError("Pick the batch to move them to.");
    const r = await moveStudentToBatch(actor, { enrolmentId: str(data, "enrolmentId"), toBatchId });
    refreshLive(uni);
    return `${r.student} moved from ${r.from} to ${r.to}. They were told.`;
  });
}

/** The roster's Remove from batch: the seat is free; attendance, marks and invoices stay. */
export async function removeStudentAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    const r = await removeFromBatch(actor, { enrolmentId: str(data, "enrolmentId"), reason: str(data, "reason") });
    refreshLive(uni);
    return `${r.student} is no longer in ${r.batch}. They were told.`;
  });
}

/** Close or reopen enrolment, or archive the batch (More in the workspace's header). */
export async function batchStatusAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  const status = str(data, "status");
  return attempt(async () => {
    if (status !== "open" && status !== "closed" && status !== "archived") throw new ValidationError("Pick what to do with the batch.");
    await updateBatch(actor, str(data, "batchId"), { status });
    refreshLive(uni);
    return status === "open" ? "Enrolment is open." : status === "closed" ? "Enrolment is closed. Students in the batch keep their seats." : "Batch archived.";
  });
}

/** Delete a batch that never had a student, then go back to Live classes › Batches. */
export async function deleteBatchAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  let gone: string | null = null;
  const res = await attempt(async () => {
    gone = (await deleteBatch(actor, str(data, "batchId"))).name;
  });
  if (gone) {
    refreshLive(uni);
    redirect((await hrefs(uni)).app(`/admin/live/batches?deleted=${encodeURIComponent(gone)}`));
  }
  return res;
}
