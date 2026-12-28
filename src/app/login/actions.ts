"use server";
/**
 * Server actions for the sign-in screens (/login, /reset, /invite). They only call the
 * identity auth service and set cookies; every rule lives in the service.
 */
import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import type { ActionState } from "@/components/forms";
import { str } from "@/server/action";
import { AppError, ValidationError } from "@/server/errors";
import { humanDuration } from "@/server/auth/config";
import { joinPhone, normalizePhone } from "@/server/auth/phone";
import { signUpPhoneActor, startPhoneChange } from "@/modules/identity/profile";
import { clientInfo, cookieOptions, homeSpacesFor, signOut, startSession, type SessionMethod } from "@/server/auth/session";
import { recordSignIn } from "@/server/auth/audit";
import { siteContext, type SiteContext } from "@/server/site/context";
import {
  PHONE_COOKIE_MS,
  acceptInvite,
  landingAfterSignIn,
  landingAfterPhoneSignIn,
  phoneRefUniversity,
  choosePhoneAccount,
  completePasswordReset,
  demoSignIn,
  requestPasswordReset,
  resendPhoneCode,
  safeNext,
  signInMessage,
  signInWithPassword,
  signUpMarketplaceLearner,
  signUpStudent,
  signUpWithCode,
  startPhoneSignIn,
  verifyPhoneCode,
  loginUniversity,
  instituteHere,
  pathHere,
  phoneRefHere,
} from "@/modules/identity/auth";
import { DEMO_CODE_COOKIE, PHONE_COOKIE, UNI_COOKIE, demoCodesShown } from "@/modules/identity/cookies";


/**
 * Signs in, remembers the institute when the person belongs to exactly one, and returns
 * where to go next. On an institute's own address the address is the institute, so nothing
 * is remembered, and the landing stays inside it.
 */
async function signInAs(userId: string, method: SessionMethod, next?: string | null): Promise<string> {
  if (method === "phone") throw new Error("Phone sign-ins go through signInWithPhoneAt.");
  const site = await siteContext();
  await startSession(userId, method, { keepFresh: true });
  await recordSignIn(userId, method);
  if (site.kind === "platform") {
    const spaces = await homeSpacesFor(userId);
    if (spaces.length === 1) (await cookies()).set(UNI_COOKIE, spaces[0].slug, { ...cookieOptions(), maxAge: 400 * 86_400 });
  }
  return landingAfterSignIn(userId, next, site);
}

/**
 * Signs in with a phone code. The session is bound to the institute the code was entered
 * at (a number can be typed in by that institute's admin), so the landing is inside it. On an
 * institute's own address only a code started there is continued.
 */
async function signInWithPhoneAt(userId: string, ref: string | null, next?: string | null): Promise<string> {
  const site = await siteContext();
  const universityId = phoneRefUniversity(phoneRefHere(ref, site));
  if (!universityId) throw new ValidationError("This sign-in has timed out. Enter your mobile number again to get a new code.", "restart");
  await startSession(userId, "phone", { keepFresh: true, scopeUniversityId: universityId });
  await recordSignIn(userId, "phone", universityId);
  const { slug, landing } = await landingAfterPhoneSignIn(userId, universityId, next, site);
  if (slug && site.kind === "platform") (await cookies()).set(UNI_COOKIE, slug, { ...cookieOptions(), maxAge: 400 * 86_400 });
  return landing;
}

/** /login for the phone tab, keeping `next`. On Zinny's address it names the institute (?uni=); on its own address the address does. */
function phoneLogin(site: SiteContext, uni: string, next: string | null, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams({ ...(site.kind === "platform" ? { uni } : {}), tab: "phone", ...extra, ...(next && next !== "/" ? { next } : {}) });
  return `/login?${q}`;
}

/** "Not your institute?" on /login. An institute's own address has no other institute to choose. */
export async function forgetUniversityAction(data: FormData) {
  const site = await siteContext();
  const next = safeNext(str(data, "next"), site);
  if (site.kind === "institute") redirect(next && next !== "/" ? `/login?${new URLSearchParams({ next })}` : "/login");
  (await cookies()).delete(UNI_COOKIE);
  redirect(next && next !== "/" ? `/login?${new URLSearchParams({ next, uni: "" })}` : "/login?uni=");
}

/** "Sign out" on the page that says this account has no access at this institute's address. */
export async function signOutHereAction() {
  await signOut();
  redirect("/login");
}

/** Codes the screens use to pick a state (locked, expired link …). */
export type AuthState = (ActionState & { code?: string; email?: string; name?: string; demoLink?: string }) | null;

function fail(e: unknown): AuthState {
  unstable_rethrow(e);
  if (e instanceof AppError) return { error: e.message, code: e.code, at: Date.now() };
  console.error(e);
  return { error: "Something went wrong on our side. Please try again.", at: Date.now() };
}

/* ───────────────────────────── Password ───────────────────────────── */

export async function passwordSignInAction(_: AuthState, data: FormData): Promise<AuthState> {
  const email = str(data, "email");
  let dest: string | null = null;
  try {
    const { ip } = await clientInfo();
    const r = await signInWithPassword({ email, password: String(data.get("password") ?? ""), ip });
    if (!r.ok) return { error: signInMessage(r), code: r.reason, email, at: Date.now() };
    dest = await signInAs(r.userId, "password", str(data, "next"));
  } catch (e) {
    return { ...fail(e), email };
  }
  redirect(dest);
}

export async function demoSignInAction(data: FormData) {
  const userId = await demoSignIn(str(data, "email"));
  redirect(await signInAs(userId, "demo"));
}

/* ───────────────────────────── Student sign-up ───────────────────────────── */

export async function signUpAction(_: AuthState, data: FormData): Promise<AuthState> {
  const email = str(data, "email");
  const name = str(data, "name");
  // Only bots fill in this hidden field.
  if (str(data, "website")) return { error: "We couldn't create your account. Please try again.", email, name, at: Date.now() };
  let dest: string | null = null;
  try {
    const { ip } = await clientInfo();
    // On an institute's own address every sign-up joins that institute: ?uni= and a code of
    // any other institute don't count there.
    const site = await siteContext();
    const here = await instituteHere(site);
    if (site.kind === "institute" && !here) throw new ValidationError("We can't find that institute. Check the address and try again.", "unknown_institute");
    const code = str(data, "code");
    const slug = here ? (code ? "" : here.slug) : str(data, "uni");
    const departmentId = str(data, "departmentId") || null;
    const details = { name, email, password: String(data.get("password") ?? ""), confirm: String(data.get("confirm") ?? ""), ip };
    // An optional mobile number, for sign-ups into an institute: checked before the account exists.
    const phone = code || slug ? joinPhone(str(data, "countryCode"), str(data, "phone")) : "";
    if (phone && !normalizePhone(phone)) {
      throw new ValidationError("Enter a valid mobile number, like 98200 11001, or leave it empty. For a number outside India, pick its country code.");
    }
    const r = code
      ? await signUpWithCode({ ...details, code, departmentId, only: here?.id ?? null })
      : slug
        ? await signUpStudent({ ...details, slug, departmentId })
        : await signUpMarketplaceLearner(details);
    if (r.status === "network_limited") {
      const wait = humanDuration(r.retryAt.getTime() - Date.now());
      return { error: `Too many new accounts from your network. Try again in ${wait}.`, code: "network_limited", email, name, at: Date.now() };
    }
    await signInAs(r.userId, "password");
    dest = await pathHere(r.landing, site);
    if (phone && r.institute) dest = await startSignUpPhone(r.userId, r.institute, phone, ip, dest);
  } catch (e) {
    return { ...fail(e), email, name };
  }
  redirect(dest);
}

/**
 * Texts a new account's mobile number a code and sends them to confirm it. The account is made
 * either way, so a code that can't be sent leaves the number for them to try again there.
 */
async function startSignUpPhone(userId: string, institute: { id: string; slug: string }, phone: string, ip: string | null, landing: string) {
  const step = (failed: boolean) => `/signup/phone?${new URLSearchParams({ uni: institute.slug, next: landing, ...(failed ? { failed: "1" } : {}) })}`;
  try {
    const r = await startPhoneChange(await signUpPhoneActor(userId, institute.id), userId, { phone, ip });
    await setDemoCode(r.demoCode);
    return step(false);
  } catch (e) {
    unstable_rethrow(e);
    return step(true);
  }
}

/* ───────────────────────────── Phone ───────────────────────────── */

async function phoneRef() {
  return (await cookies()).get(PHONE_COOKIE)?.value ?? null;
}

async function setPhoneRef(ref: string) {
  (await cookies()).set(PHONE_COOKIE, ref, { ...cookieOptions(), maxAge: Math.floor(PHONE_COOKIE_MS / 1000) });
}

async function clearPhoneRef() {
  const jar = await cookies();
  jar.delete(PHONE_COOKIE);
  jar.delete(DEMO_CODE_COOKIE);
}

/** Demo mode only: keeps the texted code so the code screen can show it (no SMS goes out). */
async function setDemoCode(code: string | undefined) {
  if (!demoCodesShown()) return;
  if (!code) return void (await cookies()).delete(DEMO_CODE_COOKIE);
  (await cookies()).set(DEMO_CODE_COOKIE, code, { ...cookieOptions(), maxAge: Math.floor(PHONE_COOKIE_MS / 1000) });
}

/** Back to the number step from the code step. */
export async function phoneRestartAction(data: FormData) {
  await clearPhoneRef();
  const site = await siteContext();
  redirect(phoneLogin(site, str(data, "uni"), safeNext(str(data, "next"), site)));
}

export async function phoneSendAction(_: AuthState, data: FormData): Promise<AuthState> {
  const site = await siteContext();
  const slug = str(data, "uni");
  const next = safeNext(str(data, "next"), site);
  try {
    const uni = site.kind === "institute" ? await instituteHere(site) : await loginUniversity(slug);
    if (!uni) throw new ValidationError("We couldn't find your institute. Sign in with your email instead.");
    const { ip } = await clientInfo();
    const s = await startPhoneSignIn({ universityId: uni.id, phone: joinPhone(str(data, "countryCode"), str(data, "phone")), ip });
    await setPhoneRef(s.ref);
    await setDemoCode(s.demoCode);
  } catch (e) {
    return fail(e);
  }
  redirect(phoneLogin(site, slug, next));
}

export async function phoneResendAction(_: AuthState, _data: FormData): Promise<AuthState> {
  void _data;
  try {
    const { ip } = await clientInfo();
    const r = await resendPhoneCode({ ref: phoneRefHere(await phoneRef(), await siteContext()), ip });
    await setDemoCode(r.demoCode);
    return { ok: "We sent a new code. Codes you had before no longer work.", at: Date.now() };
  } catch (e) {
    if (e instanceof AppError && e.code === "restart") await clearPhoneRef();
    return fail(e);
  }
}

export async function phoneVerifyAction(_: AuthState, data: FormData): Promise<AuthState> {
  let dest: string | null = null;
  try {
    const site = await siteContext();
    const ref = phoneRefHere(await phoneRef(), site);
    const r = await verifyPhoneCode({ ref, code: str(data, "code") });
    // Its own address: a redirect to the page already open wouldn't show the new step.
    if (r.status === "choose") redirect(phoneLogin(site, str(data, "uni"), safeNext(str(data, "next"), site), { step: "choose" }));
    await clearPhoneRef();
    dest = await signInWithPhoneAt(r.userId, ref, str(data, "next"));
  } catch (e) {
    if (e instanceof AppError && ["restart", "locked"].includes(e.code)) await clearPhoneRef();
    return fail(e);
  }
  redirect(dest);
}

export async function phoneChooseAction(_: AuthState, data: FormData): Promise<AuthState> {
  let dest: string | null = null;
  try {
    const ref = phoneRefHere(await phoneRef(), await siteContext());
    const r = await choosePhoneAccount({ ref, userId: str(data, "userId") });
    await clearPhoneRef();
    dest = await signInWithPhoneAt(r.userId, ref, str(data, "next"));
  } catch (e) {
    return fail(e);
  }
  redirect(dest);
}

/* ───────────────────────────── Reset ───────────────────────────── */

export async function resetRequestAction(_: AuthState, data: FormData): Promise<AuthState> {
  const email = str(data, "email");
  try {
    const { ip } = await clientInfo();
    const r = await requestPasswordReset({ email, ip });
    if (r.status === "network_limited") {
      return { error: "Too many reset requests from your network. Try again in an hour.", code: "rate_limited", email, at: Date.now() };
    }
    return { ok: "sent", code: "sent", email: email.trim().toLowerCase(), ...(r.demoLink ? { demoLink: r.demoLink } : {}), at: Date.now() };
  } catch (e) {
    return { ...fail(e), email };
  }
}

export async function resetCompleteAction(_: AuthState, data: FormData): Promise<AuthState> {
  let dest: string | null = null;
  try {
    const r = await completePasswordReset({
      token: str(data, "token"),
      password: String(data.get("password") ?? ""),
      confirm: String(data.get("confirm") ?? ""),
    });
    dest = await signInAs(r.userId, "reset");
  } catch (e) {
    return fail(e);
  }
  redirect(dest);
}

/* ───────────────────────────── Invite ───────────────────────────── */

export async function acceptInviteAction(_: AuthState, data: FormData): Promise<AuthState> {
  let landing = "/";
  try {
    const site = await siteContext();
    const r = await acceptInvite({
      token: str(data, "token"),
      password: String(data.get("password") ?? ""),
      confirm: String(data.get("confirm") ?? ""),
      site,
    });
    await signInAs(r.userId, "invite");
    landing = await pathHere(r.landing, site);
  } catch (e) {
    return fail(e);
  }
  redirect(landing);
}
