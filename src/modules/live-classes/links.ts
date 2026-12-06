/**
 * Links into live-classes pages. Join and start links have side effects, so render them
 * as a plain <a> (join) or a POST form (start), never as a prefetching <Link>.
 *
 * The admin pages live in Live classes (admin redesign, part 8): a batch's workspace at
 * `/admin/live/batches/[id]` and a class's page at `/admin/live/classes/[batchId]/[date]`.
 * Each admin link takes `at`: the admin panel's root as this address serves it, from
 * `hrefs(uni).app("/admin")` ("/demo/admin" on Zinny's address, "/admin" on an institute's own).
 * A bare slug ("demo") still works and builds Zinny's form, which an institute's own address
 * redirects to its short path.
 */
import { hhmm } from "./time";

/** The admin panel's root: `at` itself when it is a path, else Zinny's form for the slug. */
export function adminRoot(at: string): string {
  return at.startsWith("/") ? at.replace(/\/$/, "") : `/${at}/admin`;
}

/** The student's join link for one class. `start` picks a class when a batch has two on one day. */
export function joinHref(uni: string, batchId: string, date: string, start?: string | null) {
  const base = `/${uni}/learn/join/${batchId}/${date}`;
  return start ? `${base}?start=${hhmm(start)}` : base;
}

/** The tabs of a batch's workspace. */
export const WORKSPACE_TABS = ["overview", "schedule", "students", "plan", "attendance", "settings"] as const;
export type WorkspaceTab = (typeof WORKSPACE_TABS)[number];

/** A batch's workspace in Live classes, on one of its tabs (Overview without one). */
export function workspaceHref(at: string, batchId: string, tab?: WorkspaceTab | null, extra?: Record<string, string>) {
  const q = new URLSearchParams({ ...(tab && tab !== "overview" ? { tab } : {}), ...(extra ?? {}) }).toString();
  return `${adminRoot(at)}/live/batches/${batchId}${q ? `?${q}` : ""}`;
}

/** A batch's attendance: its workspace's Attendance tab. */
export function attendanceHref(at: string, batchId: string) {
  return workspaceHref(at, batchId, "attendance");
}

/** The page of one class (its register): `start` picks a class when a batch has two on one day. */
export function registerHref(at: string, batchId: string, date: string, start?: string | null) {
  const base = `${adminRoot(at)}/live/classes/${batchId}/${date}`;
  return start ? `${base}?start=${hhmm(start)}` : base;
}

/** POST target of the "Start class" form (records the start, then opens the meeting). */
export function startHref(at: string, batchId: string, date: string) {
  return `${adminRoot(at)}/live/classes/${batchId}/${date}/start`;
}

/** A batch's dated timetable as a CSV. */
export function timetableCsvHref(at: string, batchId: string) {
  return `${adminRoot(at)}/live/batches/${batchId}/timetable.csv`;
}

export function learnerTabHref(uni: string, enrolmentId: string) {
  return `/${uni}/learn/my/${enrolmentId}?tab=live`;
}

/** Live classes › Batches' New batch sheet, in the address: `?sheet=new-batch`. */
export const NEW_BATCH = "new-batch";

/** Live classes' Add an extra class sheet, in the address: `?sheet=extra-class` (on Today and the Timetable). */
export const EXTRA_CLASS = "extra-class";

/** Live classes' Set a link for one class sheet, in the address: `?sheet=class-link` (on Today, also from Create). */
export const CLASS_LINK = "class-link";

/** "Change this class" on a class page, and "Change a class" in a batch's workspace: `?sheet=change-class&date=…`. */
export const CHANGE_CLASS = "change-class";

/** Changes and holidays' Add a holiday sheet: `?sheet=add-holiday` (also from Create). */
export const ADD_HOLIDAY = "add-holiday";

/** A batch's Add students sheet, on its workspace. */
export const ADD_STUDENTS = "add-students";

/** A batch's weekly timings, edited in a sheet on its Schedule tab. */
export const EDIT_TIMINGS = "edit-timings";

/** A batch's Add a teacher sheet, on its Settings tab. */
export const ADD_TEACHER = "add-teacher";

/** The batch's link, in a sheet: Batches' row action "Change link" opens it straight on the workspace. */
export const BATCH_LINK = "batch-link";

/** A roster row's Move to another batch, and Remove from batch: `&enrolment=<id>`. */
export const MOVE_STUDENT = "move-student";
export const REMOVE_STUDENT = "remove-student";
