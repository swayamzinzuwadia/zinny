"use server";
/** The sign-up step that confirms a new account's mobile number: the profile's phone steps, for someone who may not have joined yet. */
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/forms";
import { attempt, str } from "@/server/action";
import { clientInfo, currentUserId } from "@/server/auth/session";
import { joinPhone } from "@/server/auth/phone";
import { universityBySlug } from "@/server/context";
import { siteContext } from "@/server/site/context";
import { NotFoundError } from "@/server/errors";
import { safeNext } from "@/modules/identity/auth";
import { DEMO_CODE_COOKIE, demoCodesShown } from "@/modules/identity/cookies";
import { cookieOptions } from "@/server/auth/session";
import { cookies } from "next/headers";
import { cancelPhoneChange, resendPhoneChange, signUpPhoneActor, startPhoneChange, verifyPhoneChange } from "@/modules/identity/profile";

const PATH = "/signup/phone";

/** Demo mode only: keeps the texted code so this screen can show it (no SMS goes out). */
async function keepDemoCode(code: string | undefined) {
  if (!demoCodesShown() || !code) return;
  (await cookies()).set(DEMO_CODE_COOKIE, code, { ...cookieOptions(), maxAge: 5 * 60 });
}

async function ctx(data: FormData) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const site = await siteContext();
  const university = await universityBySlug(str(data, "uni"));
  // On an institute's own address only that institute is here.
  if (!university || (site.kind === "institute" && university.id !== site.universityId)) throw new NotFoundError("Institute");
  return { userId, actor: await signUpPhoneActor(userId, university.id), next: safeNext(str(data, "next"), site) ?? "/" };
}

export async function startSignUpPhoneAction(_: ActionState, data: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { userId, actor } = await ctx(data);
    const { ip } = await clientInfo();
    const r = await startPhoneChange(actor, userId, { phone: joinPhone(str(data, "countryCode"), str(data, "phone")), ip });
    await keepDemoCode(r.demoCode);
    revalidatePath(PATH);
    return `We sent a code to ${r.masked}.`;
  });
}

export async function verifySignUpPhoneAction(_: ActionState, data: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { userId, actor, next } = await ctx(data);
    await verifyPhoneChange(actor, userId, { code: str(data, "code") });
    redirect(next);
  });
}

export async function resendSignUpPhoneAction(_: ActionState, data: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { userId, actor } = await ctx(data);
    const { ip } = await clientInfo();
    const r = await resendPhoneChange(actor, userId, { ip });
    await keepDemoCode(r.demoCode);
    revalidatePath(PATH);
    return `We sent a new code to ${r.masked}. The old code no longer works.`;
  });
}

export async function cancelSignUpPhoneAction(data: FormData) {
  const { userId, actor } = await ctx(data);
  await cancelPhoneChange(actor, userId);
  revalidatePath(PATH);
}

/** A new account has no number to remove; the form needs an action all the same. */
export async function noRemoveAction(): Promise<ActionState> {
  return null;
}
