"use server";
/**
 * The first visit's steps. Each calls the service that owns the rule: the code is identity's,
 * the consent and the guardian's part are privacy's, and marking the visit done is core's.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/forms";
import { attempt, str } from "@/server/action";
import { appUrl } from "@/server/auth/config";
import { joinPhone } from "@/server/auth/phone";
import { clientInfo, cookieOptions } from "@/server/auth/session";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { completeFirstVisit, todayIn } from "@/server/core";
import { ValidationError } from "@/server/errors";
import { welcomeFor } from "@/modules/connect/first-visit";
import { resendPhoneChange, startPhoneChange, verifyPhoneChange } from "@/modules/identity/profile";
import { DEMO_CODE_COOKIE, demoCodesShown } from "@/modules/identity/cookies";
import { checkAgeInput, myMinorState, startGuardianConsent } from "@/modules/privacy/services/children";
import { recordFirstVisitConsents } from "@/modules/privacy/services/consents";

/** Demo mode only (ZINNY_DEMO=1, no SMS provider): keeps the texted code so the first visit can show it. */
async function keepDemoCode(code: string | undefined) {
  if (!demoCodesShown() || !code) return;
  (await cookies()).set(DEMO_CODE_COOKIE, code, { ...cookieOptions(), maxAge: 5 * 60 });
}

async function ctx(data: FormData) {
  const uni = str(data, "uni");
  const { actor, university } = await spaceContext(uni);
  // `path` is the route (what revalidatePath takes); `home` is the learner home as this address serves it.
  return { actor, university, uni, path: `/${uni}/learn`, home: (await hrefs(uni)).app("/learn") };
}

/** Sends the code: to the number the institute's website gave, or to one the student types. */
export async function sendCodeAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor, uni } = await ctx(data);
  return attempt(async () => {
    const welcome = await welcomeFor(actor);
    if (!welcome) throw new ValidationError("You have already done this.");
    const typed = str(data, "number");
    const phone = typed ? joinPhone(str(data, "countryCode") || "91", typed) : welcome.contactPhone;
    if (!phone) throw new ValidationError("Enter your mobile number.");
    const { ip } = await clientInfo();
    const sent = await startPhoneChange(actor, actor.userId, { phone, ip });
    await keepDemoCode(sent.demoCode);
    revalidatePath(`/${uni}/learn`, "layout");
    return `We sent a code to ${sent.masked}.`;
  });
}

export async function resendCodeAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor, uni } = await ctx(data);
  return attempt(async () => {
    const { ip } = await clientInfo();
    const sent = await resendPhoneChange(actor, actor.userId, { ip });
    await keepDemoCode(sent.demoCode);
    revalidatePath(`/${uni}/learn`, "layout");
    return `We sent a new code to ${sent.masked}.`;
  });
}

export async function confirmCodeAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor, uni } = await ctx(data);
  return attempt(async () => {
    await verifyPhoneChange(actor, actor.userId, { code: str(data, "code") });
    revalidatePath(`/${uni}/learn`, "layout");
    return "Your mobile number is confirmed.";
  });
}

/** Accepts how the details are used, starts the guardian's part for a student under 18, and lets the student in. */
export async function acceptAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor, university, path, home } = await ctx(data);
  const state = await attempt(async () => {
    if (str(data, "accept") !== "yes") throw new ValidationError("Tick the box to say you have read how your details are used.");
    const { ip } = await clientInfo();
    // Someone whose age is already on record (a guardian was asked before) isn't asked again.
    const known = (await myMinorState(actor)).minor;
    const guardian = known
      ? null
      : checkAgeInput({ age: str(data, "age"), guardianName: str(data, "guardianName"), guardianContact: str(data, "guardianContact") }, todayIn(university.timezone));
    await recordFirstVisitConsents(actor, { ip });
    if (guardian) await startGuardianConsent(actor, guardian, { ip, linkBase: appUrl() });
    await completeFirstVisit(actor);
    revalidatePath(path, "layout");
    return "You are in.";
  });
  if (state?.ok) redirect(home);
  return state;
}
