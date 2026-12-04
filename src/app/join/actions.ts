"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/forms";
import { clientInfo, currentUserId } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { guardFailure, guardLockedUntil, joinCodeGuard, joinCodeLockedMessage } from "@/server/security/limits";
import { siteContext } from "@/server/site/context";
import { pathHere } from "@/modules/identity/auth";
import { cancelJoinRequest, joinWithCode } from "@/modules/identity/joining";

const str = (d: FormData, k: string) => String(d.get(k) ?? "").trim();

/** Join (or ask to join) the institute behind a joining code. Wrong codes count towards a lock-out. */
export async function joinAction(_: ActionState, data: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) redirect("/login?next=/join");
  const guard = joinCodeGuard({ ip: (await clientInfo()).ip, userId });
  const locked = await guardLockedUntil(guard);
  if (locked) return { error: joinCodeLockedMessage(locked) };
  let dest: string;
  try {
    const { ip } = await clientInfo();
    // On an institute's own address only its code works; any other is "no such code".
    const site = await siteContext();
    const only = site.kind === "institute" ? site.universityId : null;
    const r = await joinWithCode(userId, { code: str(data, "code"), departmentId: str(data, "departmentId") || null, message: str(data, "message") || null, ip, only });
    dest = r.status === "joined" ? await pathHere(r.landing, site) : "/join?sent=1";
  } catch (e) {
    if (e instanceof AppError) {
      const lock = e.code === "unknown_code" ? await guardFailure(guard) : null;
      return { error: lock ? joinCodeLockedMessage(lock) : e.message };
    }
    throw e;
  }
  redirect(dest);
}

/** Withdraw a pending request. */
export async function cancelJoinAction(_: ActionState, data: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) redirect("/login?next=/join");
  try {
    await cancelJoinRequest(userId, str(data, "requestId"));
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  revalidatePath("/join");
  return { ok: "Request withdrawn." };
}
