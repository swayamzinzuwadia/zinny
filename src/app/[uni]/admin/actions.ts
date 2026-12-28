"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/forms";
import type { RoleName } from "@/db/schema";
import { attempt, num, rupeesToPaise, str } from "@/server/action";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { AppError, ValidationError } from "@/server/errors";
import { formatDate, todayIn } from "@/server/lib/dates";
import { addSessionOverride, assignFaculty, cancelMovedClass, ChangeGoneError, overlapNote, removeFaculty, removeSessionChange, setSeatLimit, updateBatch } from "@/server/services/batches";
import { changeCourseDepartment, deleteCourse, duplicateCourse, updateCourse } from "@/server/services/courses";
import { createBatchWithTeachers, createCourseQuickly, type QuickSection } from "@/server/services/quick-course";
import { canSeeSetup, setupHiddenCookie } from "@/server/services/setup";
import { createDepartment, setHod } from "@/server/services/departments";
import { decideEnrolment, decideSwitch, listSwitchRequests } from "@/server/services/enrolment";
import { deleteRole, parseRoleChoice, resetRole, roleDraft, saveRole } from "@/server/services/roles";
import type { Slot } from "@/server/services/schedule";
import { addPerson, graduate, importPeople, linkParent, revokeRole, roleEndOn } from "@/server/services/users";
import { setStudentDepartments } from "@/server/services/students";

async function ctx(data: FormData) {
  const uni = str(data, "uni");
  const { actor, university } = await spaceContext(uni);
  return { uni, actor, timezone: university.timezone };
}

/**
 * Days come in as checkboxes (day=1..7). Each ticked day takes its own times when the form sends
 * them (start1, end1 … start7, end7: the per-day timings of New batch and Edit timings), else the
 * one start and end time for all of them (startTime, endTime).
 */
function slotsFrom(data: FormData): Slot[] {
  const start = str(data, "startTime");
  const end = str(data, "endTime");
  const days = [...new Set(data.getAll("day").map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort((a, b) => a - b);
  return days.map((d) => ({ weekday: d, startTime: str(data, `start${d}`) || start, endTime: str(data, `end${d}`) || end }));
}

/* ── Courses ── */

export type QuickCourseState = (NonNullable<ActionState> & { section?: QuickSection }) | null;

/** What the New course page posts: one JSON field, so the page keeps everything as typed. */
type QuickCoursePayload = {
  title: string;
  description: string;
  price: string;
  gst: string | null;
  departmentId: string | null;
  newDepartmentName: string;
  batch: {
    name: string;
    startDate: string;
    endDate: string;
    seatLimit: string;
    meetingUrl: string;
    slots: { weekday: number; startTime: string; endTime: string }[];
  } | null;
  teacherIds: string[];
  newTeachers: { name: string; email: string }[];
  teachMyself: boolean;
  publish: boolean;
  incharge: string;
  /** Rupees, before GST; null when not selling on the marketplace. */
  marketplacePrice: string | null;
  lateJoin: boolean;
};

/** The New course page: course, department, first batch, teachers and publishing in one go. */
export async function quickCourseAction(_: QuickCourseState, data: FormData): Promise<QuickCourseState> {
  const { uni, actor } = await ctx(data);
  let p: QuickCoursePayload;
  try {
    p = JSON.parse(str(data, "payload"));
  } catch {
    return { error: "The form didn't arrive in one piece. Reload the page and try again.", at: Date.now() };
  }
  const price = p.price.replace(/[,₹\s]/g, "");
  if (price && !/^\d+(\.\d{1,2})?$/.test(price))
    return { error: "Enter the price as a number of rupees, like 4999. Use 0 for a free course.", section: "course", at: Date.now() };
  const seatLimit = p.batch ? Number(p.batch.seatLimit || "0") : 0;
  const mktPrice = p.marketplacePrice === null ? null : p.marketplacePrice.replace(/[,₹\s]/g, "");
  if (mktPrice !== null && !/^\d+(\.\d{1,2})?$/.test(mktPrice))
    return { error: "Enter the marketplace price as a number of rupees, like 4999.", section: "publish", at: Date.now() };
  let created: { courseId: string } | null = null;
  try {
    created = await createCourseQuickly(actor, {
      title: p.title,
      description: p.description,
      pricePaise: rupeesToPaise(price),
      gstRateBp: p.gst === null || p.gst === "" ? undefined : Number(p.gst) * 100,
      departmentId: p.departmentId || null,
      newDepartmentName: p.departmentId ? null : p.newDepartmentName.trim() || "General",
      batch: p.batch && {
        name: p.batch.name.trim() || "Batch 1",
        startDate: p.batch.startDate,
        endDate: p.batch.endDate,
        seatLimit,
        meetingUrl: p.batch.meetingUrl.trim() || null,
        slots: p.batch.slots,
      },
      teacherIds: p.teacherIds,
      newTeachers: p.newTeachers.filter((t) => t.name.trim() || t.email.trim()),
      teachMyself: p.teachMyself,
      publish: p.publish,
      incharge: p.incharge || null,
      marketplace: mktPrice === null ? null : { pricePaise: rupeesToPaise(mktPrice), lateJoin: p.lateJoin },
    });
  } catch (e) {
    if (e instanceof AppError) {
      const section = (e.details as { section?: QuickSection } | undefined)?.section;
      return { error: e.message, section, at: Date.now() };
    }
    console.error(e);
    return { error: "Something went wrong, and nothing was saved. Please try again.", at: Date.now() };
  }
  revalidatePath(`/${uni}/admin`, "layout");
  redirect((await hrefs(uni)).app(`/admin/products/courses/${created.courseId}?created=1`));
}

/** Hides the dashboard's "Get set up" card for this institute, in this browser. */
export async function dismissSetupAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  if (!canSeeSetup(actor)) return { error: "Only institute admins see the setup checklist.", at: Date.now() };
  // The admin panel's own path on this address: /<slug>/admin on Zinny's, /admin on the institute's.
  const path = (await hrefs(uni)).app("/admin");
  (await cookies()).set(setupHiddenCookie(actor.universityId!), "1", { path, maxAge: 60 * 60 * 24 * 365, httpOnly: true, sameSite: "lax" });
  revalidatePath(`/${uni}/admin`);
  return { ok: "Checklist hidden.", at: Date.now() };
}

export async function updateCourseAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  const courseId = str(data, "courseId");
  return attempt(async () => {
    await updateCourse(actor, courseId, {
      title: str(data, "title"),
      description: str(data, "description"),
      pricePaise: rupeesToPaise(str(data, "price")),
      gstRateBp: num(data, "gst") * 100,
      certificateEnabled: data.get("certificate") === "on",
    });
    revalidatePath(`/${uni}/admin/products/courses/${courseId}`);
    return "Course saved.";
  });
}

/** Publish, unpublish (back to a draft), archive, or restore an archived course as a draft. */
export async function setCourseStatusAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  const courseId = str(data, "courseId");
  const status = str(data, "status");
  return attempt(async () => {
    if (status !== "draft" && status !== "published" && status !== "archived") throw new ValidationError("Pick what to do with the course.");
    await updateCourse(actor, courseId, { status });
    // The Courses list and its Archived list change too.
    revalidatePath(`/${uni}/admin`, "layout");
    if (status === "published") return "Published. Students can enrol now.";
    if (status === "archived") return "Course archived. It has left the Courses list. Its students keep their seats, and its records stay in reports.";
    return str(data, "from") === "archived" ? "Course restored as a draft. Publish it when it's ready." : "Course is a draft again. Students can't enrol until you publish it.";
  });
}

/** A draft copy of the course (its own fields only), then the copy's page. */
export async function duplicateCourseAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  let copyId: string | null = null;
  const res = await attempt(async () => {
    copyId = (await duplicateCourse(actor, str(data, "courseId"))).id;
  });
  if (copyId) {
    revalidatePath(`/${uni}/admin`, "layout");
    redirect((await hrefs(uni)).app(`/admin/products/courses/${copyId}?copied=1`));
  }
  return res;
}

/** Move a course that hasn't been run yet to another department. */
export async function changeCourseDepartmentAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const departmentId = str(data, "departmentId");
    if (!departmentId) throw new ValidationError("Pick the department to move the course to.");
    await changeCourseDepartment(actor, str(data, "courseId"), departmentId);
    revalidatePath(`/${uni}/admin`, "layout");
    return "Department changed. The course now belongs to the department you picked.";
  });
}

/** Delete a course nobody enrolled in or ordered, then go back to the Courses list. */
export async function deleteCourseAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  let gone: string | null = null;
  const res = await attempt(async () => {
    gone = (await deleteCourse(actor, str(data, "courseId"))).title;
  });
  if (gone) {
    revalidatePath(`/${uni}/admin`, "layout");
    redirect((await hrefs(uni)).app(`/admin/products/courses?deleted=${encodeURIComponent(gone)}`));
  }
  return res;
}

/* ── Batches ── */

export async function createBatchAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  const courseId = str(data, "courseId");
  return attempt(async () => {
    // Faculty already in the department, plus (optionally) a new teacher or the person themselves.
    await createBatchWithTeachers(actor, {
      courseId,
      name: str(data, "name"),
      startDate: str(data, "startDate"),
      endDate: str(data, "endDate"),
      seatLimit: num(data, "seatLimit"),
      meetingUrl: str(data, "meetingUrl") || null,
      slots: slotsFrom(data),
      teacherIds: data.getAll("faculty").map(String).filter(Boolean),
      newTeachers: [{ name: str(data, "newTeacherName"), email: str(data, "newTeacherEmail") }],
      teachMyself: str(data, "teachMyself") === "on",
      approvalRequired: str(data, "approvalRequired") === "on",
    });
    revalidatePath(`/${uni}/admin/products/courses/${courseId}`);
    return "Batch created.";
  });
}

/**
 * A batch's details, or only some of them: each form sends the fields it shows (the workspace's
 * Settings: name, enrolment, approval, link; its Schedule: per-day timings and dates). A timing
 * or date change that would put a student in two classes at once is refused (code "clash").
 */
export async function updateBatchAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  const batchId = str(data, "batchId");
  return attempt(async () => {
    const days = data.getAll("day");
    const status = str(data, "status");
    const saved = await updateBatch(actor, batchId, {
      ...(data.has("name") && { name: str(data, "name") }),
      ...(data.has("startDate") && { startDate: str(data, "startDate") }),
      ...(data.has("endDate") && { endDate: str(data, "endDate") }),
      ...(data.has("seatLimit") && { seatLimit: num(data, "seatLimit") }),
      ...(data.has("meetingUrl") && { meetingUrl: str(data, "meetingUrl") }),
      ...(days.length > 0 && { slots: slotsFrom(data) }),
      ...(days.length > 0 && str(data, "slotsFrom") && { slotsFrom: str(data, "slotsFrom") }),
      ...(status === "open" || status === "closed" ? { status } : {}),
      ...(data.has("approvalShown") && { approvalRequired: str(data, "approvalRequired") === "on" }),
    });
    revalidatePath(`/${uni}/admin`, "layout");
    if (saved.timingsFrom) return `New timings start on ${formatDate(saved.timingsFrom)}. Classes before that keep their times. Students were told.`;
    return days.length > 0 ? "Timings saved. Students were told." : "Batch saved.";
  });
}

/** Just the seat limit, from the course or batch page, at any point in the batch's life. */
export async function seatLimitAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const r = await setSeatLimit(actor, str(data, "batchId"), num(data, "seatLimit"));
    revalidatePath(`/${uni}/admin`, "layout");
    return `${r.seatLimit} seats. ${r.taken} taken, ${r.seatLimit - r.taken} left.`;
  });
}

/** Faculty, HOD or admin accepts or declines a student's request for a seat; the button pressed says which. */
export async function decideEnrolmentAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  let done = "";
  const res = await attempt(async () => {
    const accept = str(data, "choice") === "accept";
    const r = await decideEnrolment(actor, str(data, "enrolmentId"), accept, str(data, "note"));
    revalidatePath(`/${uni}/admin`, "layout");
    const who = str(data, "name") || "The student";
    done = r.status === "enrolled" ? `${who} is enrolled. They've been told.` : `Declined. ${who} has been told.`;
  });
  // The request disappears once answered: say what happened at the top of the page it was on.
  const back = str(data, "back");
  if (done && back.startsWith((await hrefs(uni)).app("/admin"))) redirect(`${back}${back.includes("?") ? "&" : "?"}done=${encodeURIComponent(done)}`);
  return res;
}

export async function overrideAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  const batchId = str(data, "batchId");
  return attempt(async () => {
    const kind = str(data, "kind") as "cancelled" | "rescheduled" | "extra";
    const o = await addSessionOverride(actor, batchId, {
      date: str(data, "date"),
      kind,
      newDate: str(data, "newDate") || undefined,
      startTime: str(data, "startTime") || undefined,
      endTime: str(data, "endTime") || undefined,
      note: str(data, "note") || undefined,
    });
    revalidatePath(`/${uni}/admin`, "layout");
    const what = kind === "cancelled" ? "Cancelled" : kind === "rescheduled" ? "Moved" : "Extra class added";
    return `${what}. Students in this batch were told.${overlapNote(o.overlaps)}`;
  });
}

/**
 * A change taken back, or one gone in the meantime, leaves the list and takes its form (and its
 * message) with it, so that answer goes to the top of the batch page. Any other refusal stays
 * by the button, with the page as it was.
 */
async function changeAction(uni: string, batchId: string, data: FormData, run: () => Promise<string>): Promise<ActionState> {
  let done = "";
  let gone = false;
  const res = await attempt(async () => {
    try {
      done = await run();
    } catch (e) {
      if (e instanceof ChangeGoneError) gone = true;
      throw e;
    }
  });
  if (done || gone) {
    revalidatePath(`/${uni}/admin`, "layout");
    // Back to the page the change was on (the workspace's Schedule, or Changes and holidays), with what happened.
    const here = await hrefs(uni);
    const back = backTo(str(data, "back"), here.app("/admin")) ?? here.app(`/admin/live/batches/${encodeURIComponent(batchId)}?tab=schedule`);
    redirect(`${back}${back.includes("?") ? "&" : "?"}${done ? `done=${encodeURIComponent(done)}` : "changed=1"}`);
  }
  return res;
}

/** A page below the admin panel to go back to, or null: never anywhere else. */
function backTo(back: string, root: string): string | null {
  if (!back.startsWith(`${root}/`) || back.includes("//") || /[\\\s]/.test(back)) return null;
  // Without an earlier answer, which the new one replaces.
  const url = new URL(back, "http://x");
  url.searchParams.delete("done");
  url.searchParams.delete("changed");
  return `${url.pathname}${url.search}`;
}

const dayOf = (d: string) => formatDate(d, { weekday: true });

/** Takes back a cancel, a move or an extra class. Students are told. */
export async function removeOverrideAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  const batchId = str(data, "batchId");
  return changeAction(uni, batchId, data, async () => {
    const c = await removeSessionChange(actor, batchId, str(data, "changeId"));
    return c.kind === "extra"
      ? `The extra class on ${dayOf(c.date)} is off. Students in this batch were told.`
      : c.usualCount > 1
        ? `The classes on ${dayOf(c.date)} are back on as usual. Students in this batch were told.`
        : `The class on ${dayOf(c.date)} is back on as usual. Students in this batch were told.`;
  });
}

/** Calls off a class that was moved, until it has ended. Students are told. */
export async function cancelMovedAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  const batchId = str(data, "batchId");
  return changeAction(uni, batchId, data, async () => {
    const c = await cancelMovedClass(actor, batchId, str(data, "changeId"));
    return `The class moved to ${dayOf(c.newDate!)} is cancelled. Students in this batch were told.`;
  });
}

export async function addFacultyAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor, timezone } = await ctx(data);
  const batchId = str(data, "batchId");
  return attempt(async () => {
    const userId = str(data, "userId");
    if (!userId) throw new ValidationError("Pick a faculty member.");
    // A visiting teacher keeps their end date (the service also holds them to their department access).
    const endsOn = str(data, "endsOn");
    const visiting = str(data, "role") === "visiting_faculty";
    if (endsOn && !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) throw new ValidationError("Pick the day their access ends.");
    const a = await assignFaculty(actor, batchId, { userId, role: visiting ? "visiting_faculty" : "permanent_faculty", endsAt: visiting ? await roleEndOn(actor, endsOn) : null });
    revalidatePath(`/${uni}/admin`, "layout");
    // The day their access ends is a day where the institute is (the service may have brought it forward).
    return a.role === "visiting_faculty" && a.endsAt ? `Teacher added, until ${formatDate(todayIn(timezone, a.endsAt))}.` : "Teacher added.";
  });
}

export async function removeFacultyAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  const batchId = str(data, "batchId");
  return attempt(async () => {
    const { sectionsWithoutFaculty: left } = await removeFaculty(actor, batchId, str(data, "userId"));
    revalidatePath(`/${uni}/admin`, "layout");
    if (left.length === 0) return "Teacher taken off the batch.";
    return `Teacher taken off the batch. ${left.join(", ")} now ${left.length === 1 ? "has" : "have"} no teacher: pick someone under Plan.`;
  });
}

export async function decideSwitchAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const [decision, requestId] = str(data, "choice").split("|");
    // Named in the confirmation, which stays on screen after the request leaves the list.
    const req = (await listSwitchRequests(actor)).find((x) => x.id === requestId);
    const r = await decideSwitch(actor, requestId, { approve: decision === "approve", note: str(data, "note") });
    revalidatePath(`/${uni}/admin`, "layout");
    const who = req?.student ?? "The student";
    if (r.status === "approved") return req ? `${who} moved to ${req.toBatchName}. Their timetable is updated.` : "Approved. The student's timetable is updated.";
    if (r.reason === "batch_full") return `Couldn't approve: ${req?.toBatchName ?? "that batch"} has no free seat. ${who} was told.`;
    if (r.reason === "batch_closed") return `Couldn't approve: ${req?.toBatchName ?? "that batch"} is no longer open. ${who} was told and keeps their place.`;
    // The student joined another batch at that time after asking: nobody can be in two classes at once.
    if (r.reason === "clash") return `Couldn't approve: ${req?.toBatchName ?? "that batch"} now clashes with another batch they are in, and a student can't be in two classes at once. ${who} was told.`;
    return `Declined. ${who} has been told.`;
  });
}

/* ── People ── */

export async function addPersonAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const endsAt = str(data, "endsAt");
    const { role, customRoleId } = parseRoleChoice(str(data, "role"));
    const userId = await addPerson(actor, {
      name: str(data, "name"),
      email: str(data, "email"),
      phone: str(data, "phone"),
      role: role as RoleName,
      customRoleId,
      departmentId: str(data, "departmentId") || null,
      endsAt: await roleEndOn(actor, endsAt),
    });
    // Students are placed in departments; they only see those departments' courses.
    const studentDepartments = data.getAll("studentDepartmentId").map(String).filter(Boolean);
    if (role === "student" && studentDepartments.length > 0) await setStudentDepartments(actor, userId, studentDepartments);
    revalidatePath(`/${uni}/admin/users`, "layout");
    return "Added.";
  });
}

/** The departments a student belongs to: what they can see in the institute. */
export async function studentDepartmentsAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    await setStudentDepartments(actor, str(data, "userId"), data.getAll("studentDepartmentId").map(String).filter(Boolean));
    revalidatePath(`/${uni}/admin/users`, "layout");
    return "Departments saved.";
  });
}

export async function saveRoleAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const saved = await saveRole(actor, actor.universityId, roleDraft(data));
    revalidatePath(`/${uni}/admin`, "layout");
    return saved;
  });
}

export async function resetRoleAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const done = await resetRole(actor, actor.universityId, str(data, "role"));
    revalidatePath(`/${uni}/admin`, "layout");
    return done;
  });
}

export async function deleteRoleAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const done = await deleteRole(actor, actor.universityId, str(data, "id"));
    revalidatePath(`/${uni}/admin`, "layout");
    return done;
  });
}

export async function revokeRoleAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    await revokeRole(actor, str(data, "assignmentId"));
    revalidatePath(`/${uni}/admin/users`, "layout");
    return "Role removed.";
  });
}

export async function graduateAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const r = await graduate(actor, str(data, "userId"));
    revalidatePath(`/${uni}/admin/users`, "layout");
    return `Moved to alumni. ${r.endedEnrolments} program course${r.endedEnrolments === 1 ? "" : "s"} removed; certificates kept.`;
  });
}

export async function linkParentAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    await linkParent(actor, { studentUserId: str(data, "userId"), parentEmail: str(data, "parentEmail"), parentName: str(data, "parentName") });
    revalidatePath(`/${uni}/admin/users`, "layout");
    return "Parent linked. They get a read-only view.";
  });
}

export async function createDepartmentAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    await createDepartment(actor, { code: str(data, "code"), name: str(data, "name") });
    revalidatePath(`/${uni}/admin/users/departments`);
    return "Department created.";
  });
}

export async function setHodAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    await setHod(actor, str(data, "departmentId"), str(data, "userId"));
    revalidatePath(`/${uni}/admin/users`, "layout");
    return "Head of Department updated.";
  });
}

export type ImportState = (NonNullable<ActionState> & { result?: Awaited<ReturnType<typeof importPeople>>; csv?: string }) | null;

export async function importAction(_: ImportState, data: FormData): Promise<ImportState> {
  const { uni, actor } = await ctx(data);
  const file = data.get("file");
  const csv = file instanceof File && file.size > 0 ? await file.text() : str(data, "csv");
  const commit = str(data, "mode") === "commit";
  let result: Awaited<ReturnType<typeof importPeople>> | undefined;
  const res = await attempt(async () => {
    result = await importPeople(actor, csv, { commit, batchId: str(data, "batchId") || null });
    revalidatePath(`/${uni}/admin`, "layout");
    if (result.errors > 0) throw new ValidationError(`${result.errors} row${result.errors === 1 ? "" : "s"} need fixing. Nothing was imported.`);
    if (!commit) return `All ${result.total} rows look good. Import them when ready.`;
    const o = result.orders;
    // A seat that came with an imported order is a student added to the batch, not one who was "already in it".
    const withOrder = result.placed ? (o?.placed ?? 0) : 0;
    const p = result.placed ? { ...result.placed, added: result.placed.added + withOrder, already: Math.max(0, result.placed.already - withOrder) } : null;
    const batch = p
      ? ` ${p.added} added to ${p.batchName}${p.already ? `, ${p.already} already in it` : ""}${p.elsewhere ? `, ${p.elsewhere} already in another batch of the course (move them with a batch switch)` : ""}.${
          p.leftOut.length
            ? ` Not added to the batch, because a student can't be in two classes at once: ${p.leftOut
                .slice(0, 5)
                .map((l) => `${l.name} (${l.clashesWith})`)
                .join("; ")}${p.leftOut.length > 5 ? `; and ${p.leftOut.length - 5} more` : ""}.`
            : ""
        }`
      : "";
    const orders = o
      ? ` Recorded ${o.recorded} website order${o.recorded === 1 ? "" : "s"}${o.placed ? `, ${o.placed} with a seat` : ""}.${o.waiting ? ` ${o.waiting} ${o.waiting === 1 ? "student waits" : "students wait"} in Arrivals for you to place.` : ""}`
      : "";
    return `Imported ${result.saved} people.${batch}${orders}`;
  });
  return { ...res, result, csv };
}
