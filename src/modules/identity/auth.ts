import "server-only";
/**
 * identity's auth service: everything that happens before someone is inside a university
 * (signing in, invitation links, password reset, phone codes).
 *
 * Brief exception: this file and src/server/auth/ may use systemDb(), and the only core
 * data they write is users.password_hash, the sessions table, and the new user, student
 * role and audit entry of a sign-up (signUpStudent, signUpMarketplaceLearner). Other university tables
 * (invitations, phone challenges, settings) are still read and written under row-level
 * security with withTenant(systemActorFor(universityId)), so an invitation for one
 * university can never be found, or used, from another.
 */
import { randomUUID } from "node:crypto";
import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { systemDb, type Tx } from "@/db/client";
import { departments, roleAssignments, sessions, universities, users, type RoleName } from "@/db/schema";
import type { DomainEvent } from "@/contracts/events";
import { PLATFORM_SITE, adminLandingFor, audit, hrefsFor, isInstitutePage, ownerClaimedLogin, sendEmail, sendSms, systemActorFor, universityLite, withTenant, type SiteContext } from "@/server/core";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { auditEverywhere, personActor } from "@/server/auth/audit";
import { AUTH, LIMITS, appUrl, demoEnabled, humanDuration } from "@/server/auth/config";
import { deferAfterResponse, type Defer } from "@/server/auth/defer";
import { checkNewPassword, hashPassword, verifyAgainstNothing, verifyPassword } from "@/server/auth/passwords";
import { maskEmail, maskPhone, normalizePhone, phoneTail } from "@/server/auth/phone";
import { clearThrottle, consume, lockedUntil, pruneThrottles, recordFailure, throttleKey } from "@/server/auth/throttle";
import { homeSpacesFor, pruneSessions, spacesFor } from "@/server/auth/session";
import { compactUuid, expandUuid, hmac, randomToken, sameHex, sha256, sixDigitCode } from "@/server/auth/tokens";
import { mktLearners } from "@/modules/marketplace/schema";
import { passwordChangedEmail, resetEmail, signInCodeSms } from "./emails";
import { ADMIN_PANEL, landingFor, roleTitle } from "./labels";
import { findInstituteByTypedCode, joinTx, type JoinResult, type JoinTarget } from "./joining";
import { idnInvites, idnOtpChallenges, idnSettings, idnTokens } from "./schema";
import { demoCodesShown } from "./cookies";

const normEmail = (e: string) => e.trim().toLowerCase();
const emailLike = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const resetUrl = () => `${appUrl()}/reset`;

/* ───────────────────────────── Universities on the sign-in screens ───────────────────────────── */

export type LoginUniversity = { id: string; slug: string; name: string; phoneSignIn: boolean; signupOpen: boolean };

/**
 * Zinny's own top-level pages (src/app), which are never an institute's slug. Only these, not
 * every name new institutes are refused (RESERVED_SLUGS): an institute made before a name was
 * reserved keeps its slug, and must still find its sign-in page (tests/identity/signin.test.ts).
 */
const ROUTES = new Set(["login", "signup", "join", "invite", "reset", "platform", "marketplace", "api", "verify", "site", "_next", "brand", "favicon.ico", "privacy", "frozen", "suspended", "book-a-demo", "enter", "sample-website", "dev"]);

/** The university slug at the start of a `next` path ("/demo/learn" → "demo"), if any. */
export function slugFromNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  const first = next.split(/[/?#]/)[1]?.toLowerCase();
  return first && /^[a-z0-9-]{2,40}$/.test(first) && !ROUTES.has(first) ? first : null;
}

/** The university a sign-in screen is for, by slug. Null for unknown or reserved slugs. */
export async function loginUniversity(slug: string | null | undefined): Promise<LoginUniversity | null> {
  const s = (slug ?? "").toLowerCase();
  if (!s || ROUTES.has(s) || !/^[a-z0-9-]{2,40}$/.test(s)) return null;
  return loginUniversityWhere(eq(universities.slug, s));
}

/**
 * The institute whose own address this is, for the sign-in screens there; null on Zinny's
 * address. There, ?uni= and the remembered institute (UNI_COOKIE) don't count: the address
 * decides.
 */
export async function instituteHere(site: SiteContext): Promise<LoginUniversity | null> {
  return site.kind === "institute" ? loginUniversityWhere(eq(universities.id, site.universityId)) : null;
}

async function loginUniversityWhere(where: ReturnType<typeof eq>): Promise<LoginUniversity | null> {
  const [u] = await systemDb()
    .select({ id: universities.id, slug: universities.slug, name: universities.name, status: universities.status })
    .from(universities)
    .where(where);
  if (!u) return null;
  const [settings] = await withTenant(systemActorFor(u.id), (tx) =>
    tx.select({ phoneSignIn: idnSettings.phoneSignIn, selfSignup: idnSettings.selfSignup }).from(idnSettings).where(eq(idnSettings.universityId, u.id)),
  );
  return {
    id: u.id,
    slug: u.slug,
    name: u.name,
    phoneSignIn: settings?.phoneSignIn ?? false,
    signupOpen: u.status === "active" && (settings?.selfSignup ?? true),
  };
}

export async function phoneSignInEnabled(universityId: string): Promise<boolean> {
  const [s] = await withTenant(systemActorFor(universityId), (tx) =>
    tx.select({ on: idnSettings.phoneSignIn }).from(idnSettings).where(eq(idnSettings.universityId, universityId)),
  );
  return s?.on ?? false;
}

/**
 * A path on this site to go to after signing in, or null. Refuses "//host" and "/\host"
 * (browsers treat both as another site) and anything that isn't a path. On an institute's own
 * address the short paths (/learn, /admin, /profile, the website's pages) are real pages and
 * are kept; on Zinny's address a single segment is an institute's slug, which has no page.
 */
export function safeNext(next: string | null | undefined, site: SiteContext = PLATFORM_SITE): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  if (/[\u0000-\u001f]/.test(next) || next.length > 500) return null;
  if (/^\/(login|reset|invite)(\/|$|\?)/.test(next)) return "/";
  if (site.kind === "institute") return next;
  // "/demo" alone has no page: the space picker at "/" sends people to the right app.
  const path = next.split(/[?#]/)[0];
  if (/^\/[a-z0-9-]+\/?$/i.test(path) && path !== "/marketplace") return "/";
  return next;
}

/** A page of the learner app or admin panel on an institute's own address (APP_SEGMENTS in src/server/site/paths.ts). */
const APP_PAGE = /^\/(learn|admin|profile|join-poster)(\/|$|\?|#)/;

/**
 * Where someone lands in the institute whose own address this is: its admin panel or learner
 * app, by their roles there (a marketplace purchase alone isn't a place here). Null when they
 * hold no role there.
 */
export async function homeHere(userId: string, universityId: string): Promise<string | null> {
  const space = (await homeSpacesFor(userId)).find((s) => s.id === universityId);
  if (!space) return null;
  // The admin panel opens on Live classes › Today for faculty, Home for everyone else.
  return space.roles.some((r) => ADMIN_PANEL.has(r as RoleName)) ? adminLandingFor(userId, universityId) : "/learn";
}

/**
 * Where to go after signing in: `next` when it's a real page; otherwise straight to the
 * person's app when they belong to one institute (or to the one `next` names), so the
 * browser doesn't bounce through the space picker. Zinny team members go to the picker.
 *
 * On an institute's own address: `next`, else that institute's app, and never another
 * institute's. Someone with no role there goes to /login, which tells them this account has
 * no access here.
 */
export async function landingAfterSignIn(userId: string, next: string | null | undefined, site: SiteContext = PLATFORM_SITE): Promise<string> {
  if (site.kind === "institute") {
    const safe = safeNext(next, site);
    const home = await homeHere(userId, site.universityId);
    // The app's pages need a role here: without one, /login says this account has no access
    // (the app's layouts would otherwise send them on to the website). Website pages, such as
    // a course's enrol page, stay open to anyone.
    if (safe && safe !== "/" && (home || !APP_PAGE.test(safe))) return safe;
    return home ?? "/login";
  }
  const safe = safeNext(next) ?? "/";
  if (safe !== "/") return safe;
  if (await activePlatformRole(userId, new Date())) return "/";
  const spaces = await homeSpacesFor(userId);
  const wanted = slugFromNext(next);
  const space = spaces.find((s) => s.slug === wanted) ?? (spaces.length === 1 ? spaces[0] : null);
  if (!space) {
    // Someone who signed up for the marketplace has no institute to go to.
    const [learner] = spaces.length === 0 ? await systemDb().select({ id: mktLearners.userId }).from(mktLearners).where(eq(mktLearners.userId, userId)) : [];
    return learner ? "/marketplace" : "/";
  }
  return space.roles.some((r) => ADMIN_PANEL.has(r as RoleName)) ? adminLandingFor(userId, space.id, (p) => `/${space.slug}${p}`) : `/${space.slug}/learn`;
}

/**
 * Where to go after signing in with a phone code at one institute. The session only counts
 * there (server/auth/session.ts), so `next` is used only when it is inside that institute:
 * on Zinny's address a path under its slug, on its own address one of its app or website
 * pages (not a shared page such as /join or /privacy/my, which needs a full session and would
 * send them back to sign in again). The landing is a short path on its own address.
 */
export async function landingAfterPhoneSignIn(
  userId: string,
  universityId: string,
  next: string | null | undefined,
  site: SiteContext = PLATFORM_SITE,
): Promise<{ slug: string; landing: string }> {
  const [u] = await systemDb().select({ slug: universities.slug }).from(universities).where(eq(universities.id, universityId));
  if (!u) return { slug: "", landing: "/login" };
  const here = site.kind === "institute";
  if (here && site.universityId !== universityId) return { slug: u.slug, landing: "/login" };
  const safe = safeNext(next, site);
  if (safe && (here ? safe !== "/" && isInstitutePage({ slug: u.slug, purpose: site.purpose }, safe) : slugFromNext(safe) === u.slug)) return { slug: u.slug, landing: safe };
  const space = (await spacesFor(userId)).find((s) => s.id === universityId);
  const prefix = (p: string) => (here ? p : `/${u.slug}${p}`);
  const landing = space?.roles.some((r) => ADMIN_PANEL.has(r as RoleName)) ? await adminLandingFor(userId, universityId, prefix) : prefix("/learn");
  return { slug: u.slug, landing };
}

/**
 * A slug path of an institute ("/<slug>/learn") as this address serves it: the short path on
 * the institute's own address, unchanged on Zinny's.
 */
export async function pathHere(path: string, site: SiteContext): Promise<string> {
  if (site.kind === "platform") return path;
  const [u] = await systemDb().select({ slug: universities.slug }).from(universities).where(eq(universities.id, site.universityId));
  return u ? hrefsFor(site, u.slug).fromLegacy(path) : path;
}

/**
 * The phone sign-in in progress (PHONE_COOKIE's value) if it may be continued at this address:
 * on an institute's own address, only one started at that institute. Null otherwise.
 */
export function phoneRefHere(ref: string | null | undefined, site: SiteContext): string | null {
  if (!ref) return null;
  if (site.kind === "platform") return ref;
  return phoneRefUniversity(ref) === site.universityId ? ref : null;
}

/* ───────────────────────────── Student sign-up ───────────────────────────── */

export type SignUpResult =
  | { status: "created"; userId: string; landing: string; /** Set when the account joined (or asked to join) an institute. */ institute?: { id: string; slug: string } }
  | { status: "network_limited"; retryAt: Date };

type SignUpInput = { name: string; email: string; password: string; confirm: string; ip: string | null; now?: Date };

/**
 * Sign-up only ever creates a new person: an email already in Zinny is refused, so nobody
 * can take over an account or a pending invitation by signing up with its address. The
 * caller starts the session. The answer does show that an email is taken, so attempts are
 * capped per network. `setUp` adds what makes this person a student or a marketplace learner.
 */
async function createAccount(input: SignUpInput, setUp: (tx: Tx, userId: string) => Promise<string>): Promise<SignUpResult> {
  const now = input.now ?? new Date();
  const name = input.name.trim().replace(/\s+/g, " ");
  const email = normEmail(input.email);
  if (name.length < 2 || name.length > 100) throw new ValidationError("Enter your full name.");
  if (!emailLike.test(email)) throw new ValidationError("Enter a valid email address, like name@example.com.");
  checkNewPassword(input.password, { email, name, confirm: input.confirm });

  const byIp = await consume(throttleKey("signup-ip", input.ip ?? "unknown"), LIMITS.signupPerIp, now);
  if (!byIp.ok) return { status: "network_limited", retryAt: byIp.retryAt };

  const passwordHash = await hashPassword(input.password);
  // The owner connection: the app role can't insert users, and zinny_upsert_user would reuse an existing one.
  return systemDb().transaction(async (tx) => {
    // The unique index on the email settles two sign-ups racing for the same address.
    const [created] = await tx.insert(users).values({ email, name, passwordHash }).onConflictDoNothing().returning({ id: users.id });
    if (!created) throw new ValidationError("This email already has a Zinny account. Sign in, or reset your password if you've forgotten it.", "email_taken");
    return { status: "created" as const, userId: created.id, landing: await setUp(tx, created.id) };
  });
}

/** A person on their own, for the marketplace. They belong to no institute. */
export async function signUpMarketplaceLearner(input: SignUpInput): Promise<SignUpResult> {
  return createAccount(input, async (tx, userId) => {
    await tx.insert(mktLearners).values({ userId });
    return "/marketplace";
  });
}

/**
 * A new account that joins an institute: straight in, or with a join request when the
 * institute approves each student (joining.ts). Until they're in, the marketplace is theirs.
 */
async function signUpAndJoin(input: SignUpInput, target: JoinTarget, departmentId: string | null): Promise<SignUpResult> {
  const r = await createAccount(input, async (tx, userId) => {
    const [person] = await tx.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, userId));
    await tx.insert(mktLearners).values({ userId }).onConflictDoNothing();
    await audit(tx, personActor(target.id, userId), "user.self_signup", "user", userId, { joinMode: target.joinMode });
    const r: JoinResult = await joinTx(tx, target, person, { departmentId });
    return r.status === "joined" ? r.landing : "/join?sent=1";
  });
  return r.status === "created" ? { ...r, institute: { id: target.id, slug: target.slug } } : r;
}

async function joinTargetBySlug(university: LoginUniversity): Promise<JoinTarget> {
  const [s] = await systemDb().select({ joinMode: idnSettings.joinMode }).from(idnSettings).where(eq(idnSettings.universityId, university.id));
  const depts = await systemDb()
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(eq(departments.universityId, university.id))
    .orderBy(departments.name);
  return { id: university.id, slug: university.slug, name: university.name, code: "", joinMode: (s?.joinMode as JoinTarget["joinMode"]) ?? "approval", departments: depts };
}

/** A student account at one institute, for /signup?uni=<institute> (the institute's own site links here). */
export async function signUpStudent(input: SignUpInput & { slug: string; departmentId?: string | null }): Promise<SignUpResult> {
  const university = await loginUniversity(input.slug);
  if (!university) throw new ValidationError("We can't find that institute. Check the code and try again.", "unknown_institute");
  if (!university.signupOpen) throw new ValidationError(`${university.name} isn't taking new students here. Please contact the institute.`, "signup_closed");
  return signUpAndJoin(input, await joinTargetBySlug(university), input.departmentId ?? null);
}

/**
 * A student account made with an institute's joining code, for /signup?code=<code>. On an
 * institute's own address (`only`), another institute's code is refused like a wrong one.
 */
export async function signUpWithCode(input: SignUpInput & { code: string; departmentId?: string | null; only?: string | null }): Promise<SignUpResult> {
  const target = await findInstituteByTypedCode(input.code, { ip: input.ip, userId: null }, input.now, input.only ?? null);
  if (!target) throw new ValidationError("We can't find an institute with that code. Check it with your institute and try again.", "unknown_code");
  return signUpAndJoin(input, target, input.departmentId ?? null);
}

/* ───────────────────────────── Password sign-in ───────────────────────────── */

export type SignInResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "wrong"; remaining: number }
  | { ok: false; reason: "locked"; until: Date }
  | { ok: false; reason: "network_locked"; until: Date };

/**
 * Checks an email and password. Wrong passwords are counted per email (whether or not
 * the account exists, so the answer never reveals who has one) and per network; too many
 * lock sign-in for a while. A locked email is refused even with the right password.
 * Unknown emails take as long as wrong passwords.
 */
export async function signInWithPassword(input: { email: string; password: string; ip: string | null; now?: Date }): Promise<SignInResult> {
  const now = input.now ?? new Date();
  const email = normEmail(input.email);
  if (!email) throw new ValidationError("Enter the email address you sign in with.");
  if (!input.password) throw new ValidationError("Enter your password.");
  const emailKey = throttleKey("signin-email", email);
  const ipKey = throttleKey("signin-ip", input.ip ?? "unknown");

  const ipLock = await lockedUntil(ipKey, now);
  if (ipLock) return { ok: false, reason: "network_locked", until: ipLock };
  const emailLock = await lockedUntil(emailKey, now);
  if (emailLock) return { ok: false, reason: "locked", until: emailLock };

  const [user] = await systemDb()
    .select({ id: users.id, passwordHash: users.passwordHash })
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`);
  const ok = user?.passwordHash ? await verifyPassword(input.password, user.passwordHash) : await verifyAgainstNothing(input.password);

  if (!ok) {
    const byEmail = await recordFailure(emailKey, LIMITS.passwordPerEmail, now);
    const byIp = await recordFailure(ipKey, LIMITS.passwordPerIp, now);
    if (byEmail.lockedUntil) {
      if (user) await auditEverywhere(user.id, "auth.locked", { until: byEmail.lockedUntil.toISOString(), by: "password" });
      return { ok: false, reason: "locked", until: byEmail.lockedUntil };
    }
    if (byIp.lockedUntil) return { ok: false, reason: "network_locked", until: byIp.lockedUntil };
    return { ok: false, reason: "wrong", remaining: byEmail.remaining };
  }

  await clearThrottle(emailKey);
  // Older, cheaper hashes are upgraded the moment the password is known.
  if (bcrypt.getRounds(user!.passwordHash!) < (process.env.NODE_ENV === "production" ? 12 : 10)) {
    await systemDb().update(users).set({ passwordHash: await hashPassword(input.password) }).where(eq(users.id, user!.id));
  }
  return { ok: true, userId: user!.id };
}

/** The message a sign-in screen shows for a failed attempt. */
export function signInMessage(r: Exclude<SignInResult, { ok: true }>, now = new Date()): string {
  if (r.reason === "locked") {
    return `Too many wrong passwords for this email. For your security, signing in with it is paused for ${humanDuration(r.until.getTime() - now.getTime())}. Reset your password to get back in now.`;
  }
  if (r.reason === "network_locked") {
    return `Too many sign-in attempts from your network. Try again in ${humanDuration(r.until.getTime() - now.getTime())}.`;
  }
  const left = r.remaining;
  if (left <= 2) {
    return `Email or password is wrong. ${left === 1 ? "One more wrong try pauses" : `${left} more wrong tries pause`} signing in with this email for ${humanDuration(LIMITS.passwordPerEmail.lockMs)}.`;
  }
  return "Email or password is wrong. Check both and try again.";
}

/* ───────────────────────────── Demo accounts ───────────────────────────── */

/** One-click demo accounts on /login (development, or production with ZINNY_DEMO=1). */
export const DEMO_ACCOUNTS = [
  ["Zinny team", "zara@zinny.demo", "Super Admin"],
  ["Zinny team", "sid@zinny.demo", "Support Agent"],
  ["Administration", "asha@demo.edu", "Institute Admin"],
  ["Administration", "bharat@demo.edu", "Board or owner"],
  ["Administration", "arun@demo.edu", "Accounts and fees"],
  ["Teaching", "hema@demo.edu", "HOD, Computer Science"],
  ["Teaching", "farah@demo.edu", "Permanent Faculty"],
  ["Teaching", "vikram@demo.edu", "Visiting Faculty"],
  ["Students", "riya@demo.edu", "Student (PRD example week)"],
  ["Students", "kabir@demo.edu", "Student (switch pending)"],
  ["Students", "neha@zinny.demo", "Marketplace learner"],
  ["Parents", "pallavi@demo.edu", "Parent of Riya"],
] as const;

/**
 * One click never opens a Zinny team account on a production build, whatever ZINNY_DEMO says:
 * a Super Admin can sign in as anyone at every institute, so a demo flag left on (or set on the
 * wrong deployment) must not hand that out without a password. Outside production it can.
 */
const teamDemoAllowed = (env: NodeJS.ProcessEnv = process.env) => env.NODE_ENV !== "production";
const isTeamDemo = (email: string) => DEMO_ACCOUNTS.some(([group, x]) => x === email && group === "Zinny team");

/** The demo accounts this database has, so a site seeded before an account was added never offers a broken button. */
export async function availableDemoAccounts() {
  const rows = await systemDb().select({ email: users.email }).from(users).where(inArray(sql`lower(${users.email})`, DEMO_ACCOUNTS.map(([, email]) => email)));
  const present = new Set(rows.map((r) => r.email.toLowerCase()));
  return DEMO_ACCOUNTS.filter(([, email]) => present.has(email) && (teamDemoAllowed() || !isTeamDemo(email)));
}

/**
 * Only the listed demo accounts, and only when demo mode is on. On a production build, never
 * an account that holds a Zinny team role (it signs in with its password like anyone else).
 */
export async function demoSignIn(email: string): Promise<string> {
  if (!demoEnabled()) throw new ForbiddenError("Demo accounts are turned off.");
  const e = normEmail(email);
  if (!DEMO_ACCOUNTS.some(([, x]) => x === e)) throw new ForbiddenError("That isn't a demo account.");
  const [u] = await systemDb().select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${e}`);
  if (!u) throw new NotFoundError("Demo account");
  if (!teamDemoAllowed() && (isTeamDemo(e) || (await activePlatformRole(u.id, new Date())))) {
    throw new ForbiddenError("Zinny team demo accounts sign in with their password here.");
  }
  return u.id;
}

/* ───────────────────────────── Password reset ───────────────────────────── */

export type ResetRequest = { status: "sent"; demoLink?: string } | { status: "network_limited"; retryAt: Date };

/**
 * Starts a password reset. The answer is the same whether or not the account exists:
 * finding the person, creating the link and sending the email all happen after the
 * response (`defer`), so neither the words nor the response time give anything away.
 * Emails to one address are capped per hour (silently: the screen still says "sent").
 */
export async function requestPasswordReset(input: { email: string; ip: string | null; now?: Date; defer?: Defer }): Promise<ResetRequest> {
  const now = input.now ?? new Date();
  const email = normEmail(input.email);
  if (!emailLike.test(email)) throw new ValidationError("Enter the email address you sign in with, like name@institute.edu.");
  const byIp = await consume(throttleKey("reset-ip", input.ip ?? "unknown"), LIMITS.resetPerIp, now);
  if (!byIp.ok) return { status: "network_limited", retryAt: byIp.retryAt };
  // A demo site has no email provider: the link is made now and shown on screen instead.
  // Never for a Zinny team account (as with one-click demo sign-in): its link only goes by email.
  if (demoCodesShown()) {
    const url = await issueResetLink(email, now, { skipTeam: true });
    return url ? { status: "sent", demoLink: url } : { status: "sent" };
  }
  (input.defer ?? deferAfterResponse)(async () => void (await issueResetLink(email, now)));
  return { status: "sent" };
}

async function issueResetLink(email: string, now: Date, opts: { skipTeam?: boolean } = {}): Promise<string | null> {
  const perEmail = await consume(throttleKey("reset-email", email), LIMITS.resetPerEmail, now);
  if (!perEmail.ok) return null;
  const [user] = await systemDb()
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`);
  if (!user) return null;
  const token = randomToken();
  await systemDb().insert(idnTokens).values({
    purpose: "reset",
    userId: user.id,
    tokenHash: sha256(token),
    expiresAt: new Date(now.getTime() + AUTH.reset.validMs),
    createdAt: now,
  });
  const mail = resetEmail({ name: user.name, url: `${appUrl()}/reset/${token}`, validMinutes: AUTH.reset.validMs / 60_000 });
  await sendEmail({ to: user.email, ...mail, kind: "security.reset" });
  if (opts.skipTeam && (await activePlatformRole(user.id, now))) return null;
  // Relative, so the demo note's link stays on the site it is shown on.
  return `/reset/${token}`;
}

export type ResetLink =
  | { state: "valid"; name: string; email: string; expiresAt: Date }
  | { state: "expired" | "used" | "invalid" };

/** What /reset/[token] shows. Looks up only the hash; never changes anything. */
export async function inspectResetToken(token: string, now = new Date()): Promise<ResetLink> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return { state: "invalid" };
  const [row] = await systemDb()
    .select({ usedAt: idnTokens.usedAt, revokedAt: idnTokens.revokedAt, expiresAt: idnTokens.expiresAt, name: users.name, email: users.email })
    .from(idnTokens)
    .innerJoin(users, eq(users.id, idnTokens.userId))
    .where(and(eq(idnTokens.tokenHash, sha256(token)), eq(idnTokens.purpose, "reset")));
  if (!row) return { state: "invalid" };
  if (row.usedAt || row.revokedAt) return { state: "used" };
  if (row.expiresAt <= now) return { state: "expired" };
  return { state: "valid", name: row.name, email: maskEmail(row.email), expiresAt: row.expiresAt };
}

/**
 * Sets a new password from a reset link. The link works once; every reset link the
 * person has is cancelled, every session they have is ended (the caller then signs this
 * browser in), and a lock from wrong passwords is lifted, since the link proves who they are.
 */
export async function completePasswordReset(input: { token: string; password: string; confirm: string; now?: Date }): Promise<{ userId: string }> {
  const now = input.now ?? new Date();
  if (!/^[A-Za-z0-9_-]{43}$/.test(input.token)) throw new ValidationError("This link isn't valid. Ask for a new one.", "invalid_link");
  const result = await systemDb().transaction(async (tx) => {
    const [t] = await tx
      .select()
      .from(idnTokens)
      .where(and(eq(idnTokens.tokenHash, sha256(input.token)), eq(idnTokens.purpose, "reset")))
      .for("update");
    if (!t) throw new ValidationError("This link isn't valid. Ask for a new one.", "invalid_link");
    if (t.usedAt || t.revokedAt) throw new ValidationError("This link was already used. Ask for a new one.", "used_link");
    if (t.expiresAt <= now) throw new ValidationError("This link has expired. Ask for a new one.", "expired_link");
    const [u] = await tx.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, t.userId));
    if (!u) throw new ValidationError("This link isn't valid. Ask for a new one.", "invalid_link");
    checkNewPassword(input.password, { email: u.email, name: u.name, confirm: input.confirm });
    await tx.update(users).set({ passwordHash: await hashPassword(input.password) }).where(eq(users.id, u.id));
    await tx.update(idnTokens).set({ usedAt: now }).where(eq(idnTokens.id, t.id));
    await tx
      .update(idnTokens)
      .set({ revokedAt: now })
      .where(and(eq(idnTokens.userId, u.id), eq(idnTokens.purpose, "reset"), isNull(idnTokens.usedAt), isNull(idnTokens.revokedAt)));
    const ended = await tx.delete(sessions).where(eq(sessions.userId, u.id)).returning({ id: sessions.id });
    return { user: u, ended: ended.length };
  });
  await clearThrottle(throttleKey("signin-email", result.user.email));
  await auditEverywhere(result.user.id, "password.reset", { sessionsEnded: result.ended });
  // The email's owner holds the login now: no website may open it on its own word any more.
  await ownerClaimedLogin(result.user.id);
  await notifyPasswordChanged(result.user, "reset", now);
  return { userId: result.user.id };
}

/** For the profile page's password change: the stored hash and who it belongs to. */
export async function passwordRecord(userId: string) {
  const [u] = await systemDb()
    .select({ id: users.id, name: users.name, email: users.email, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId));
  return u ?? null;
}

/** Writes users.password_hash (the brief's exception). */
export async function storePassword(userId: string, password: string) {
  await systemDb().update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, userId));
}

export async function notifyPasswordChanged(u: { name: string; email: string }, how: "reset" | "profile", now = new Date()) {
  try {
    await sendEmail({ to: u.email, ...passwordChangedEmail({ name: u.name, when: now, how, resetUrl: resetUrl() }), kind: "security.password_changed" });
  } catch (e) {
    console.error("[identity] couldn't send the password-changed email:", e);
  }
}

/* ───────────────────────────── Invitation links ───────────────────────────── */

/**
 * University invitation tokens are "<university id, 22 chars>.<secret>": the first part
 * says which university to look in (under its row-level security), and the hash covers
 * the whole token, so changing the university part can only make it invalid.
 * Zinny team invitations (no university) are "team.<secret>".
 */
export function makeInviteToken(universityId: string | null): string {
  return `${universityId ? compactUuid(universityId) : "team"}.${randomToken()}`;
}

function parseInviteToken(token: string): { universityId: string | null } | null {
  const m = /^([A-Za-z0-9_-]{22}|team)\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return null;
  if (m[1] === "team") return { universityId: null };
  const universityId = expandUuid(m[1]);
  return universityId ? { universityId } : null;
}

export type InviteLink =
  | {
      state: "valid";
      institute: string;
      slug: string | null;
      userId: string;
      name: string;
      email: string;
      roleLabel: string;
      expiresAt: Date;
    }
  | { state: "expired" | "revoked" | "replaced" | "no_access"; institute: string }
  | { state: "accepted" | "has_password"; institute: string; email: string }
  | { state: "invalid" };

const ZINNY_TEAM = "the Zinny team";

/** Active university roles of a person, under the tenant transaction. */
async function activeRoleInTenant(tx: Tx, userId: string, now: Date) {
  const [r] = await tx
    .select({ id: roleAssignments.id })
    .from(roleAssignments)
    .where(
      and(
        eq(roleAssignments.userId, userId),
        sql`${roleAssignments.universityId} = zinny_current_university()`,
        isNull(roleAssignments.revokedAt),
        or(isNull(roleAssignments.endsAt), gt(roleAssignments.endsAt, now)),
      ),
    )
    .limit(1);
  return !!r;
}

/**
 * An invitation token as this address may use it: on an institute's own address only that
 * institute's invitations exist (another's, or the Zinny team's, is simply not valid there,
 * and nothing says whose it is).
 */
function inviteTokenHere(token: string, site: SiteContext) {
  const parsed = parseInviteToken(token);
  if (!parsed) return null;
  if (site.kind === "institute" && parsed.universityId !== site.universityId) return null;
  return parsed;
}

/** What /invite/[token] shows. Never changes anything. */
export async function inspectInvite(token: string, now = new Date(), site: SiteContext = PLATFORM_SITE): Promise<InviteLink> {
  const parsed = inviteTokenHere(token, site);
  if (!parsed) return { state: "invalid" };
  if (!parsed.universityId) return inspectTeamInvite(token, now);

  const uniId = parsed.universityId;
  const [exists] = await systemDb().select({ id: universities.id }).from(universities).where(eq(universities.id, uniId));
  if (!exists) return { state: "invalid" };
  return withTenant(systemActorFor(uniId), async (tx) => {
    const [row] = await tx
      .select({ invite: idnInvites, name: users.name, email: users.email, passwordHash: users.passwordHash })
      .from(idnInvites)
      .innerJoin(users, eq(users.id, idnInvites.userId))
      .where(eq(idnInvites.tokenHash, sha256(token)));
    if (!row) return { state: "invalid" } as const;
    const uni = await universityLite(tx);
    const institute = uni.name;
    if (row.invite.acceptedAt) return { state: "accepted", institute, email: row.email } as const;
    if (row.invite.revokedAt) return { state: row.invite.revokeReason === "replaced" ? "replaced" : "revoked", institute } as const;
    if (row.passwordHash) return { state: "has_password", institute, email: row.email } as const;
    if (row.invite.expiresAt <= now) return { state: "expired", institute } as const;
    if (!(await activeRoleInTenant(tx, row.invite.userId, now))) return { state: "no_access", institute } as const;
    return {
      state: "valid",
      institute,
      slug: uni.slug,
      userId: row.invite.userId,
      name: row.name,
      email: row.email,
      roleLabel: roleTitle(row.invite.role),
      expiresAt: row.invite.expiresAt,
    } as const;
  });
}

async function inspectTeamInvite(token: string, now: Date): Promise<InviteLink> {
  const [row] = await systemDb()
    .select({ t: idnTokens, name: users.name, email: users.email, passwordHash: users.passwordHash })
    .from(idnTokens)
    .innerJoin(users, eq(users.id, idnTokens.userId))
    .where(and(eq(idnTokens.tokenHash, sha256(token)), eq(idnTokens.purpose, "team_invite")));
  if (!row) return { state: "invalid" };
  const institute = ZINNY_TEAM;
  if (row.t.usedAt) return { state: "accepted", institute, email: row.email };
  if (row.t.revokedAt) return { state: "replaced", institute };
  if (row.passwordHash) return { state: "has_password", institute, email: row.email };
  if (row.t.expiresAt <= now) return { state: "expired", institute };
  if (!(await activePlatformRole(row.t.userId, now))) return { state: "no_access", institute };
  return {
    state: "valid",
    institute,
    slug: null,
    userId: row.t.userId,
    name: row.name,
    email: row.email,
    roleLabel: row.t.role ? roleTitle(row.t.role) : "Zinny team",
    expiresAt: row.t.expiresAt,
  };
}

async function activePlatformRole(userId: string, now: Date) {
  const [r] = await systemDb()
    .select({ id: roleAssignments.id })
    .from(roleAssignments)
    .where(
      and(
        eq(roleAssignments.userId, userId),
        eq(roleAssignments.scopeType, "platform"),
        isNull(roleAssignments.revokedAt),
        or(isNull(roleAssignments.endsAt), gt(roleAssignments.endsAt, now)),
      ),
    )
    .limit(1);
  return !!r;
}

const INVITE_ERRORS: Record<Exclude<InviteLink["state"], "valid">, [string, string]> = {
  invalid: ["This invitation link isn't valid. Check you copied the whole link from the email.", "invalid_link"],
  expired: ["This invitation has expired. Ask your institute to send a new one.", "expired_link"],
  revoked: ["This invitation was cancelled by your institute.", "revoked_link"],
  replaced: ["A newer invitation was sent to you. Use the link in the latest email.", "replaced_link"],
  no_access: ["You no longer have a role at this institute, so this invitation can't be used.", "no_access"],
  accepted: ["You've already used this invitation. Sign in with your email and password.", "used_link"],
  has_password: ["Your account already has a password. Sign in with it, or reset it if you've forgotten it.", "has_password"],
};

/**
 * Accepts an invitation: sets the person's first password and marks the link used.
 * Returns where to send them; the caller starts the session.
 */
export async function acceptInvite(input: {
  token: string;
  password: string;
  confirm: string;
  now?: Date;
  site?: SiteContext;
}): Promise<{ userId: string; landing: string }> {
  const now = input.now ?? new Date();
  const parsed = inviteTokenHere(input.token, input.site ?? PLATFORM_SITE);
  const fail = (state: Exclude<InviteLink["state"], "valid">) => new ValidationError(...INVITE_ERRORS[state]);
  if (!parsed) throw fail("invalid");
  if (!parsed.universityId) return acceptTeamInvite(input.token, input, now);

  const uniId = parsed.universityId;
  const [exists] = await systemDb().select({ id: universities.id }).from(universities).where(eq(universities.id, uniId));
  if (!exists) throw fail("invalid");
  const accepted = await withTenant(systemActorFor(uniId), async (tx) => {
    const [invite] = await tx.select().from(idnInvites).where(eq(idnInvites.tokenHash, sha256(input.token))).for("update");
    if (!invite) throw fail("invalid");
    const [u] = await tx
      .select({ id: users.id, name: users.name, email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, invite.userId))
      .for("update");
    if (!u) throw fail("invalid");
    if (invite.acceptedAt) throw fail("accepted");
    if (invite.revokedAt) throw fail(invite.revokeReason === "replaced" ? "replaced" : "revoked");
    if (u.passwordHash) throw fail("has_password");
    if (invite.expiresAt <= now) throw fail("expired");
    if (!(await activeRoleInTenant(tx, u.id, now))) throw fail("no_access");
    checkNewPassword(input.password, { email: u.email, name: u.name, confirm: input.confirm });

    await tx.update(users).set({ passwordHash: await hashPassword(input.password) }).where(eq(users.id, u.id));
    await tx.update(idnInvites).set({ acceptedAt: now }).where(eq(idnInvites.id, invite.id));
    const uni = await universityLite(tx);
    await audit(tx, personActor(uniId, u.id), "invite.accept", "idn_invite", invite.id, { role: invite.role });
    return { userId: u.id, slug: uni.slug, role: invite.role };
  });
  // The person who chose this password holds the login now: no website may open it on its own word.
  await ownerClaimedLogin(accepted.userId);
  // The admin panel opens where it opens on any sign-in: Live classes › Today for faculty.
  const landing = ADMIN_PANEL.has(accepted.role) ? await adminLandingFor(accepted.userId, uniId, (p) => `/${accepted.slug}${p}`) : landingFor(accepted.slug, accepted.role);
  return { userId: accepted.userId, landing };
}

async function acceptTeamInvite(token: string, input: { password: string; confirm: string }, now: Date) {
  const fail = (state: Exclude<InviteLink["state"], "valid">) => new ValidationError(...INVITE_ERRORS[state]);
  const accepted = await systemDb().transaction(async (tx) => {
    const [t] = await tx
      .select()
      .from(idnTokens)
      .where(and(eq(idnTokens.tokenHash, sha256(token)), eq(idnTokens.purpose, "team_invite")))
      .for("update");
    if (!t) throw fail("invalid");
    const [u] = await tx
      .select({ id: users.id, name: users.name, email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, t.userId))
      .for("update");
    if (!u) throw fail("invalid");
    if (t.usedAt) throw fail("accepted");
    if (t.revokedAt) throw fail("replaced");
    if (u.passwordHash) throw fail("has_password");
    if (t.expiresAt <= now) throw fail("expired");
    if (!(await activePlatformRole(u.id, now))) throw fail("no_access");
    checkNewPassword(input.password, { email: u.email, name: u.name, confirm: input.confirm });
    await tx.update(users).set({ passwordHash: await hashPassword(input.password) }).where(eq(users.id, u.id));
    await tx.update(idnTokens).set({ usedAt: now }).where(eq(idnTokens.id, t.id));
    return { userId: u.id, landing: "/platform" };
  });
  await ownerClaimedLogin(accepted.userId);
  return accepted;
}

/**
 * Handler work for a Zinny team member's user.invited (no university). `tx` is the
 * system transaction the event runner gives platform events. Idempotent per event.
 */
export async function sendTeamInvite(tx: Tx, event: DomainEvent<"user.invited">, now = new Date()) {
  const [done] = await tx.select({ id: idnTokens.id }).from(idnTokens).where(eq(idnTokens.eventId, event.id));
  if (done) return;
  const [u] = await tx.select({ id: users.id, name: users.name, email: users.email, passwordHash: users.passwordHash }).from(users).where(eq(users.id, event.payload.userId));
  if (!u || u.passwordHash) return;
  await tx
    .update(idnTokens)
    .set({ revokedAt: now })
    .where(and(eq(idnTokens.userId, u.id), eq(idnTokens.purpose, "team_invite"), isNull(idnTokens.usedAt), isNull(idnTokens.revokedAt)));
  const token = makeInviteToken(null);
  await tx.insert(idnTokens).values({
    purpose: "team_invite",
    userId: u.id,
    tokenHash: sha256(token),
    eventId: event.id,
    role: event.payload.role,
    expiresAt: new Date(now.getTime() + AUTH.invite.validMs),
    createdAt: now,
  });
  const { inviteEmail } = await import("./emails");
  const mail = inviteEmail({
    name: u.name,
    institute: "the Zinny team",
    roleLabel: roleTitle(event.payload.role),
    url: `${appUrl()}/invite/${token}`,
    expiresAt: new Date(now.getTime() + AUTH.invite.validMs),
    timeZone: "Asia/Kolkata",
  });
  await sendEmail({ to: u.email, ...mail, subject: "Join the Zinny team", kind: "identity.invite" });
}

/* ───────────────────────────── Phone sign-in ───────────────────────────── */

/**
 * The browser keeps "<university>.<challenge>.<secret>" in an httpOnly cookie while a
 * phone sign-in is in progress. Only the secret's hash is stored.
 */
type Ref = { universityId: string; challengeId: string; nonce: string };

function parseRef(ref: string | null | undefined): Ref | null {
  const m = ref ? /^([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(ref) : null;
  if (!m) return null;
  const universityId = expandUuid(m[1]);
  const challengeId = expandUuid(m[2]);
  return universityId && challengeId ? { universityId, challengeId, nonce: m[3] } : null;
}

/**
 * The institute a phone sign-in is for, from its cookie. Only meaningful once
 * verifyPhoneCode or choosePhoneAccount accepted the same ref: they load the challenge
 * under that institute's row-level security and check the ref's secret.
 */
export function phoneRefUniversity(ref: string | null | undefined): string | null {
  return parseRef(ref)?.universityId ?? null;
}

export type PhoneAccount = { id: string; name: string; email: string };

/** Active members of the current university whose mobile number is `e164`. */
async function membersByPhone(tx: Tx, e164: string, now: Date): Promise<PhoneAccount[]> {
  const rows = await tx
    .select({ id: users.id, name: users.name, email: users.email, phone: users.phone })
    .from(users)
    .where(
      and(
        sql`right(regexp_replace(coalesce(${users.phone}, ''), '\\D', '', 'g'), 10) = ${phoneTail(e164)}`,
        // A number somebody else put on the login signs it in only at the institute that did.
        sql`(${users.phoneBoundUniversityId} is null or ${users.phoneBoundUniversityId} = zinny_current_university())`,
        sql`exists (
          select 1 from ${roleAssignments} ra
          where ra.user_id = ${users.id} and ra.university_id = zinny_current_university()
            and ra.revoked_at is null
            and (ra.ends_at is null or ra.ends_at > ${now.toISOString()}::timestamptz))`,
      ),
    )
    .orderBy(users.name);
  return rows.filter((r) => normalizePhone(r.phone) === e164).map(({ id, name, email }) => ({ id, name, email }));
}

const phoneLockKey = (e164: string) => throttleKey("otp-verify", e164);

function lockedMessage(until: Date, now: Date) {
  return `Too many wrong codes for this number. For your security, phone sign-in is paused for ${humanDuration(until.getTime() - now.getTime())}. You can still sign in with your email and password.`;
}

async function assertSendAllowed(e164: string, ip: string | null, now: Date) {
  const lock = await lockedUntil(phoneLockKey(e164), now);
  if (lock) throw new ValidationError(lockedMessage(lock, now), "locked");
  const byPhone = await consume(throttleKey("otp-send", e164), LIMITS.codeSendsPerPhone, now);
  if (!byPhone.ok) {
    throw new ValidationError(
      `We've sent this number several codes already. Try again in ${humanDuration(byPhone.retryAt.getTime() - now.getTime())}, or sign in with your email.`,
      "rate_limited",
    );
  }
  await countCodeSendForNetwork(ip, now);
}

/**
 * One count per network for every code sent by SMS, whatever the code is for: signing in
 * (above) or confirming a new mobile number (profile.ts). Refuses once the network has asked
 * for LIMITS.codeSendsPerIp codes in the hour.
 */
export async function countCodeSendForNetwork(ip: string | null | undefined, now: Date) {
  const byIp = await consume(throttleKey("otp-send-ip", ip ?? "unknown"), LIMITS.codeSendsPerIp, now);
  if (!byIp.ok) throw new ValidationError(`Too many codes were asked for from your network. Try again in ${humanDuration(byIp.retryAt.getTime() - now.getTime())}.`, "rate_limited");
}

/** `demoCode` is set only on a demo deployment (demoCodesShown), for a number that has an account. */
export type PhoneStart = { ref: string; masked: string; resendAt: Date; expiresAt: Date; demoCode?: string };

/**
 * Sends a 6-digit code to a mobile number. A challenge is created whether or not the
 * number belongs to anyone (no SMS goes out then), and the SMS is sent after the
 * response, so the screen and its timing never reveal who is a member.
 */
export async function startPhoneSignIn(input: { universityId: string; phone: string; ip: string | null; now?: Date; defer?: Defer }): Promise<PhoneStart> {
  const now = input.now ?? new Date();
  if (!(await phoneSignInEnabled(input.universityId))) {
    throw new ValidationError("Signing in with a mobile number isn't turned on for this institute. Use your email and password.", "disabled");
  }
  const e164 = normalizePhone(input.phone);
  if (!e164) throw new ValidationError("Enter a valid mobile number, like 98200 11001. For a number outside India, pick its country code.", "invalid_phone");
  await assertSendAllowed(e164, input.ip, now);

  const id = randomUUID();
  const nonce = randomToken();
  const code = sixDigitCode();
  const expiresAt = new Date(now.getTime() + AUTH.otp.validMs);
  const { matches, institute } = await withTenant(systemActorFor(input.universityId), async (tx) => {
    await tx.insert(idnOtpChallenges).values({
      id,
      universityId: input.universityId,
      purpose: "sign_in",
      phone: e164,
      codeHash: hmac(code, id),
      nonceHash: sha256(nonce),
      sentAt: now,
      expiresAt,
      createdAt: now,
    });
    return { matches: await membersByPhone(tx, e164, now), institute: (await universityLite(tx)).name };
  });
  if (matches.length > 0) {
    (input.defer ?? deferAfterResponse)(async () => {
      await sendSms({ to: e164, text: signInCodeSms({ code, institute, validMinutes: AUTH.otp.validMs / 60_000 }), kind: "security.otp", universityId: input.universityId });
    });
  }
  return {
    ref: `${compactUuid(input.universityId)}.${compactUuid(id)}.${nonce}`,
    masked: maskPhone(e164),
    resendAt: new Date(now.getTime() + AUTH.otp.resendAfterMs),
    expiresAt,
    ...(matches.length > 0 && demoCodesShown() ? { demoCode: code } : {}),
  };
}

type Challenge = typeof idnOtpChallenges.$inferSelect;

async function loadChallenge(tx: Tx, r: Ref, lock: boolean): Promise<Challenge | null> {
  const q = tx.select().from(idnOtpChallenges).where(and(eq(idnOtpChallenges.id, r.challengeId), eq(idnOtpChallenges.purpose, "sign_in")));
  const [c] = lock ? await q.for("update") : await q;
  if (!c || !sameHex(c.nonceHash, sha256(r.nonce))) return null;
  return c;
}

const stale = (c: Challenge, now: Date) => !!c.consumedAt || c.createdAt.getTime() + AUTH.otp.challengeMs <= now.getTime();

export type PhoneView = { universityId: string } & (
  | { step: "code"; masked: string; resendAt: Date; expiresAt: Date; attemptsLeft: number; sendsLeft: number }
  | { step: "choose"; masked: string; accounts: { id: string; name: string; email: string }[] }
);

/** What the phone tab shows for a sign-in in progress, or null to start again. */
export async function phoneSignInView(ref: string | null | undefined, now = new Date()): Promise<PhoneView | null> {
  const r = parseRef(ref);
  if (!r) return null;
  return withTenant(systemActorFor(r.universityId), async (tx) => {
    const c = await loadChallenge(tx, r, false);
    if (!c || stale(c, now)) return null;
    if (c.verifiedAt) {
      const accounts = (await membersByPhone(tx, c.phone, now)).map((a) => ({ ...a, email: maskEmail(a.email) }));
      return { universityId: r.universityId, step: "choose", masked: maskPhone(c.phone), accounts };
    }
    return {
      universityId: r.universityId,
      step: "code",
      masked: maskPhone(c.phone),
      resendAt: new Date(c.sentAt.getTime() + AUTH.otp.resendAfterMs),
      expiresAt: c.expiresAt,
      attemptsLeft: Math.max(0, AUTH.otp.maxAttempts - c.attempts),
      sendsLeft: Math.max(0, AUTH.otp.maxSendsPerChallenge - c.sends),
    };
  });
}

export type PhoneVerify = { status: "signed_in"; userId: string } | { status: "choose" };

/**
 * Checks a code. Each code allows AUTH.otp.maxAttempts tries and lasts AUTH.otp.validMs;
 * wrong codes also count against the number (LIMITS.codePerPhone), which pauses phone
 * sign-in for it. With the right code: one account signs in; several (a family sharing
 * a phone) are offered to choose from.
 */
export async function verifyPhoneCode(input: { ref: string | null | undefined; code: string; now?: Date }): Promise<PhoneVerify> {
  const now = input.now ?? new Date();
  const r = parseRef(input.ref);
  const restart = () => new ValidationError("This sign-in has timed out. Enter your mobile number again to get a new code.", "restart");
  if (!r) throw restart();
  const code = input.code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) throw new ValidationError("Enter the 6-digit code from the SMS.", "invalid_code");

  type Outcome =
    | { kind: "restart" | "expired" | "exhausted" }
    | { kind: "locked"; until: Date }
    | { kind: "wrong"; phone: string; left: number }
    | { kind: "no_account" }
    | { kind: "ok"; phone: string; matches: PhoneAccount[] };
  const outcome: Outcome = await withTenant(systemActorFor(r.universityId), async (tx): Promise<Outcome> => {
    const c = await loadChallenge(tx, r, true);
    if (!c || stale(c, now)) return { kind: "restart" };
    if (c.verifiedAt) return { kind: "ok", phone: c.phone, matches: await membersByPhone(tx, c.phone, now) };
    const lock = await lockedUntil(phoneLockKey(c.phone), now);
    if (lock) return { kind: "locked", until: lock };
    if (c.expiresAt <= now) return { kind: "expired" };
    if (c.attempts >= AUTH.otp.maxAttempts) return { kind: "exhausted" };
    const attempts = c.attempts + 1;
    await tx.update(idnOtpChallenges).set({ attempts }).where(eq(idnOtpChallenges.id, c.id));
    if (!sameHex(hmac(code, c.id), c.codeHash)) return { kind: "wrong", phone: c.phone, left: AUTH.otp.maxAttempts - attempts };
    const matches = await membersByPhone(tx, c.phone, now);
    if (matches.length === 0) return { kind: "no_account" };
    if (matches.length === 1) await tx.update(idnOtpChallenges).set({ consumedAt: now }).where(eq(idnOtpChallenges.id, c.id));
    else await tx.update(idnOtpChallenges).set({ verifiedAt: now }).where(eq(idnOtpChallenges.id, c.id));
    return { kind: "ok", phone: c.phone, matches };
  });

  switch (outcome.kind) {
    case "restart":
      throw restart();
    case "locked":
      throw new ValidationError(lockedMessage(outcome.until, now), "locked");
    case "expired":
      throw new ValidationError("This code has expired. Ask for a new code.", "code_expired");
    case "exhausted":
      throw new ValidationError("Too many wrong tries for this code. Ask for a new code.", "too_many_attempts");
    case "no_account":
      throw new ValidationError("There's no account with this number at this institute any more. Sign in with your email instead.", "no_account");
    case "wrong": {
      const f = await recordFailure(phoneLockKey(outcome.phone), LIMITS.codePerPhone, now);
      if (f.lockedUntil) throw new ValidationError(lockedMessage(f.lockedUntil, now), "locked");
      if (outcome.left <= 0) throw new ValidationError("That code is wrong, and that was the last try for it. Ask for a new code.", "too_many_attempts");
      throw new ValidationError(`That code is wrong. You have ${outcome.left} ${outcome.left === 1 ? "try" : "tries"} left.`, "wrong_code");
    }
    case "ok":
      await clearThrottle(phoneLockKey(outcome.phone));
      return outcome.matches.length === 1 ? { status: "signed_in", userId: outcome.matches[0].id } : { status: "choose" };
  }
}

/** After the right code, when several accounts share the number: sign in as one of them. */
export async function choosePhoneAccount(input: { ref: string | null | undefined; userId: string; now?: Date }): Promise<{ userId: string }> {
  const now = input.now ?? new Date();
  const r = parseRef(input.ref);
  const restart = () => new ValidationError("This sign-in has timed out. Enter your mobile number again to get a new code.", "restart");
  if (!r) throw restart();
  return withTenant(systemActorFor(r.universityId), async (tx) => {
    const c = await loadChallenge(tx, r, true);
    if (!c || stale(c, now) || !c.verifiedAt) throw restart();
    const matches = await membersByPhone(tx, c.phone, now);
    if (!matches.some((m) => m.id === input.userId)) throw new ValidationError("Choose one of the accounts listed.", "invalid_choice");
    await tx.update(idnOtpChallenges).set({ consumedAt: now }).where(eq(idnOtpChallenges.id, c.id));
    return { userId: input.userId };
  });
}

/** A new code for the same sign-in, at most every AUTH.otp.resendAfterMs. */
export async function resendPhoneCode(input: {
  ref: string | null | undefined;
  ip: string | null;
  now?: Date;
  defer?: Defer;
}): Promise<{ resendAt: Date; expiresAt: Date; demoCode?: string }> {
  const now = input.now ?? new Date();
  const r = parseRef(input.ref);
  const restart = () => new ValidationError("This sign-in has timed out. Enter your mobile number again to get a new code.", "restart");
  if (!r) throw restart();

  const step = await withTenant(systemActorFor(r.universityId), async (tx) => {
    const c = await loadChallenge(tx, r, true);
    if (!c || stale(c, now) || c.verifiedAt) return { kind: "restart" as const };
    const wait = c.sentAt.getTime() + AUTH.otp.resendAfterMs - now.getTime();
    if (wait > 0) return { kind: "wait" as const, seconds: Math.ceil(wait / 1000) };
    if (c.sends >= AUTH.otp.maxSendsPerChallenge) return { kind: "too_many" as const };
    return { kind: "go" as const, phone: c.phone };
  });
  if (step.kind === "restart") throw restart();
  if (step.kind === "wait") {
    throw new ValidationError(`Wait ${step.seconds} second${step.seconds === 1 ? "" : "s"} before asking for a new code.`, "too_soon");
  }
  if (step.kind === "too_many") throw new ValidationError("That's the most codes we can send for one sign-in. Enter your number again to start over.", "too_many_sends");
  await assertSendAllowed(step.phone, input.ip, now);

  const code = sixDigitCode();
  const expiresAt = new Date(now.getTime() + AUTH.otp.validMs);
  const { matches, institute } = await withTenant(systemActorFor(r.universityId), async (tx) => {
    await tx
      .update(idnOtpChallenges)
      .set({ codeHash: hmac(code, r.challengeId), attempts: 0, sends: sql`${idnOtpChallenges.sends} + 1`, sentAt: now, expiresAt })
      .where(eq(idnOtpChallenges.id, r.challengeId));
    return { matches: await membersByPhone(tx, step.phone, now), institute: (await universityLite(tx)).name };
  });
  if (matches.length > 0) {
    (input.defer ?? deferAfterResponse)(async () => {
      await sendSms({ to: step.phone, text: signInCodeSms({ code, institute, validMinutes: AUTH.otp.validMs / 60_000 }), kind: "security.otp", universityId: r.universityId });
    });
  }
  return { resendAt: new Date(now.getTime() + AUTH.otp.resendAfterMs), expiresAt, ...(matches.length > 0 && demoCodesShown() ? { demoCode: code } : {}) };
}

/** The phone cookie's lifetime: the whole sign-in, resends included. */
export const PHONE_COOKIE_MS = AUTH.otp.challengeMs;

/* ───────────────────────────── Housekeeping ───────────────────────────── */

/**
 * Deletes what has ended: sessions, throttles, and tokens a week after they expired.
 * Runs from the daily job once a day across all universities (the first university's run
 * claims it), since these tables belong to no university.
 */
export async function pruneGlobal(now = new Date()): Promise<{ sessions: number; throttles: number; tokens: number } | null> {
  const claim = await consume("housekeeping:identity-global", { limit: 1, windowMs: 20 * 3_600_000 }, now);
  if (!claim.ok) return null;
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const tokens = await systemDb()
    .delete(idnTokens)
    .where(sql`${idnTokens.expiresAt} < ${weekAgo.toISOString()}::timestamptz`)
    .returning({ id: idnTokens.id });
  return { sessions: await pruneSessions(now), throttles: await pruneThrottles(now), tokens: tokens.length };
}

/* ───────────────────────────── Demo data (seed only) ───────────────────────────── */

/** Seed only: a demo person's mobile number (users.phone, within the brief's exception). */
export async function seedSetPhone(userId: string, phone: string) {
  const e164 = normalizePhone(phone);
  if (!e164) throw new Error(`Not a mobile number: ${phone}`);
  await systemDb().update(users).set({ phone: e164 }).where(eq(users.id, userId));
}

/** Seed only: a person who hasn't accepted their invitation yet has no password. */
export async function seedWithoutPassword(userId: string) {
  await systemDb().update(users).set({ passwordHash: null }).where(eq(users.id, userId));
  await systemDb().delete(sessions).where(eq(sessions.userId, userId));
}

/** Seed only: forget a demo person's earlier sessions, so re-seeding doesn't pile them up. */
export async function seedClearSessions(userId: string) {
  await systemDb().delete(sessions).where(eq(sessions.userId, userId));
}

/** Seed only: a past sign-in on another device, so the sessions list looks lived in. */
export async function seedSession(userId: string, o: { method: "password" | "phone"; ip: string; userAgent: string; createdAt: Date; lastSeenAt: Date }) {
  const { idnSessions } = await import("./schema");
  const expiresAt = new Date(o.lastSeenAt.getTime() + AUTH.session.idleMs);
  await systemDb().transaction(async (tx) => {
    const [s] = await tx.insert(sessions).values({ tokenHash: sha256(randomToken()), userId, expiresAt, createdAt: o.createdAt }).returning({ id: sessions.id });
    await tx.insert(idnSessions).values({ sessionId: s.id, userId, method: o.method, ip: o.ip, userAgent: o.userAgent, lastSeenAt: o.lastSeenAt });
  });
}
