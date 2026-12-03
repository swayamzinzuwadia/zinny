"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/forms";
import { attempt, str } from "@/server/action";
import { spaceContext } from "@/server/context";
import { ValidationError } from "@/server/errors";
import { bringStudentBack, getStudent, markStudentLeft, sendStudentSignInLink, signOutStudent, updateStudent } from "@/server/core";
import { moveStudentToBatch, removeFromBatch } from "@/server/services/enrolment";

async function ctx(data: FormData) {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  return { uni, actor, studentId: str(data, "studentId") };
}

const refresh = (uni: string) => revalidatePath(`/${uni}/admin/users/students`, "layout");

/** A ten-digit mobile is an Indian one: it is kept the way every other number is, with +91. Anything else is kept as typed. */
function mobile(typed: string): string | null {
  const digits = typed.replace(/[\s().-]/g, "");
  if (!digits) return null;
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : digits;
}

export async function editDetailsAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor, studentId } = await ctx(data);
  return attempt(async () => {
    await updateStudent(actor, studentId, {
      displayName: str(data, "displayName"),
      contactPhone: mobile(str(data, "contactPhone")),
      contactEmail: str(data, "contactEmail") || null,
      guardianName: str(data, "guardianName") || null,
      guardianPhone: mobile(str(data, "guardianPhone")),
      school: str(data, "school") || null,
      city: str(data, "city") || null,
    });
    refresh(uni);
    return "Details saved. The student's own sign-in is unchanged.";
  });
}

export async function sendSignInLinkAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor, studentId } = await ctx(data);
  return attempt(async () => {
    const { sentTo } = await sendStudentSignInLink(actor, studentId);
    refresh(uni);
    return `Sign-in link sent to ${sentTo}. It works once, for a day.`;
  });
}

export async function signOutAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor, studentId } = await ctx(data);
  return attempt(async () => {
    const { everywhere } = await signOutStudent(actor, studentId);
    refresh(uni);
    return everywhere
      ? "Signed out everywhere. They sign in again on each phone and browser."
      : "Signed out of this institute. They also use Zinny in another role, so their own Zinny sign-in is theirs to end: if a phone is lost, ask them to change their password.";
  });
}

export async function moveBatchAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const toBatchId = str(data, "toBatchId");
    if (!toBatchId) throw new ValidationError("Pick the batch to move them to.");
    const moved = await moveStudentToBatch(actor, { enrolmentId: str(data, "enrolmentId"), toBatchId });
    revalidatePath(`/${uni}/admin`, "layout");
    return `${moved.student} moved from ${moved.from} to ${moved.to}.`;
  });
}

export async function removeFromBatchAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor, studentId } = await ctx(data);
  return attempt(async () => {
    await removeFromBatch(actor, { enrolmentId: str(data, "enrolmentId"), reason: str(data, "reason") });
    revalidatePath(`/${uni}/admin`, "layout");
    // The seat's form goes with the seat, so the page itself says what was done. A viewer who
    // saw the student only through that seat goes back to the list.
    const still = await getStudent(actor, studentId).then(
      (s) => s.id,
      () => null,
    );
    redirect(still ? `/${uni}/admin/users/students/${still}?done=removed` : `/${uni}/admin/users/students`);
  });
}

export async function markLeftAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor, studentId } = await ctx(data);
  return attempt(async () => {
    const s = await markStudentLeft(actor, studentId);
    refresh(uni);
    return `${s.displayName} is marked as left. Their records are kept.`;
  });
}

export async function bringBackAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor, studentId } = await ctx(data);
  return attempt(async () => {
    const back = await bringStudentBack(actor, studentId);
    refresh(uni);
    redirect(`/${uni}/admin/users/students/${back.id}?done=back`);
  });
}
