"use server";
/**
 * Asked to join (People › Admissions, admin redesign 4.5) and the joining code (Settings › Sign-in
 * and joining, 4.11). Each service checks its own permission.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/forms";
import { attempt, str } from "@/server/action";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { decideJoinRequest, regenerateJoinCode, setJoinMode, type JoinMode } from "./joining";
import { setPhoneSignIn, setSelfSignup } from "./settings";

async function ctx(data: FormData) {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  return { actor, uni };
}

/** Accept (into the ticked departments) or decline a join request; the button pressed says which. */
export async function decideJoinAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor, uni } = await ctx(data);
  let done = "";
  const res = await attempt(async () => {
    const accept = str(data, "choice") === "accept";
    const departmentIds = data.getAll("departmentId").map(String).filter(Boolean);
    await decideJoinRequest(actor, str(data, "requestId"), { accept, departmentIds, note: str(data, "note") });
    revalidatePath(`/${uni}/admin`, "layout");
    done = accept ? `${str(data, "name")} is now a student.` : `${str(data, "name")}'s request was declined. They've been told by email.`;
  });
  // The request's card disappears once answered, so say what happened at the top of the page.
  if (done) redirect((await hrefs(uni)).app(`/admin/users/admissions?queue=join&done=${encodeURIComponent(done)}`));
  return res;
}

export async function joinModeAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor, uni } = await ctx(data);
  return attempt(async () => {
    const mode = str(data, "mode") as JoinMode;
    await setJoinMode(actor, mode);
    revalidatePath(`/${uni}/admin`, "layout");
    return mode === "instant" ? "Students with the code now join straight away." : "Every student with the code now needs to be accepted.";
  });
}

export async function newJoinCodeAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor, uni } = await ctx(data);
  return attempt(async () => {
    const { code } = await regenerateJoinCode(actor);
    revalidatePath(`/${uni}/admin`, "layout");
    return `New code: ${code}. The old one no longer works.`;
  });
}

/** Settings › Sign-in and joining: signing in with a mobile number. */
export async function phoneSignInAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor, uni } = await ctx(data);
  return attempt(async () => {
    const on = str(data, "on") === "1";
    await setPhoneSignIn(actor, on);
    revalidatePath(`/${uni}/admin`, "layout");
    return on ? "Phone sign-in is on. People can sign in with a code sent to their mobile." : "Phone sign-in is off.";
  });
}

/** Settings › Sign-in and joining: students making their own account. */
export async function selfSignupAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor, uni } = await ctx(data);
  return attempt(async () => {
    const on = str(data, "on") === "1";
    await setSelfSignup(actor, on);
    revalidatePath(`/${uni}/admin`, "layout");
    return on ? "Student sign-up is on. Students can create their own account." : "Student sign-up is off. Students now need an invitation.";
  });
}
