/**
 * One-time sign-in links (v2 first release, step 1). An institute's website, which already
 * knows who its student is, sends them into Zinny without a second sign-in: it asks for a
 * link through its API key and redirects the student's browser to it.
 *
 *  - A link is tied to one student of one institute, works once, and lasts SIGN_IN_LINK_MS
 *    (a minute: long enough for a redirect, too short to be passed around).
 *  - Only its SHA-256 is stored. The link itself is returned to the caller and never logged.
 *  - Only the website connection makes one: an API key or a system job, never a person. A
 *    person holding the raw link could open it and act as the student.
 *  - Staff can have one emailed to a student (`sendStudentSignInLink` in services/students.ts).
 *    It is made by the institute's system actor and goes only to the login's own address; no
 *    member of staff ever sees it. Such a link (`emailed`) lasts a day, and opens a session
 *    whether or not the website vouched for the login: opening it proves the mailbox.
 *  - A link starts a session only for a login the website's own call made, or one whose
 *    owner has since opened the institute signed in as themselves (`students.website_sign_in`).
 *    For any other login it leads to Zinny's sign-in page: the website can't open an account
 *    somebody already had, whatever email it sends.
 *  - Opening it starts a session limited to that institute (`scopeUniversityId`, the
 *    mechanism phone-code sessions use): the institute vouched for the student, so the
 *    session proves nothing anywhere else, carries no Zinny team role, and can't change how
 *    the person signs in (src/modules/identity/profile.ts).
 *
 * Opening a link happens before anyone is signed in, so, like the rest of sign-in
 * (./session.ts), `redeemSignInLink` uses the system connection: one row of `sign_in_links`,
 * the student it names, and the session it starts.
 */
import { cookies } from "next/headers";
import { and, eq, gt, inArray, isNull, lt, or } from "drizzle-orm";
import { systemDb, type Tx } from "@/db/client";
import { auditLog, roleAssignments, signInLinks, students, universities } from "@/db/schema";
import { assertCan, type Actor } from "../authz/engine";
import { ConflictError, ForbiddenError, NotFoundError } from "../errors";
import { audit, withTenant } from "../tenant";
import { appUrl } from "./config";
import { returnCookieName } from "./impersonation";
import { clientInfo, sessionFromCookies, startSession, type ClientInfo, type CookieJar } from "./session";
import { randomToken, sha256 } from "./tokens";

/** How long a link works: about a minute. */
export const SIGN_IN_LINK_MS = 60_000;
/** How long a link emailed to the student works: a day. They open it when they next read their mail. */
export const EMAILED_SIGN_IN_LINK_MS = 24 * 60 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
/** Roles that make someone a learner at an institute; the link is for them and nobody else. */
const LEARNER_ROLES = ["student", "alumni", "individual_learner"] as const;

export type SignInLink = {
  /** Shown to the caller once and never stored. */
  token: string;
  /** "/enter/<token>" */
  path: string;
  /** The same as a full address, for the website to redirect the student to. */
  url: string;
  expiresAt: Date;
};

/**
 * Makes a one-time sign-in link for a student. `actor` must be the website connection (an
 * API key's actor, or the institute's system actor); a signed-in person is refused whatever
 * their role. A student marked as left gets none. With a test key nothing is saved, so the
 * link it returns opens nothing.
 */
export async function createSignInLink(actor: Actor, studentId: string, opts: { now?: Date } = {}): Promise<SignInLink> {
  return withTenant(actor, (tx) => createSignInLinkTx(tx, actor, studentId, opts));
}

/**
 * `createSignInLink` inside a transaction the caller already holds, so a keyed API route can
 * find the student and make the link in one `withTenant`. The same checks apply.
 */
export async function createSignInLinkTx(tx: Tx, actor: Actor, studentId: string, opts: { now?: Date; /** It will be emailed to the login's own address, and to nobody else. */ emailed?: boolean } = {}): Promise<SignInLink> {
  const universityId = actor.universityId;
  if (!universityId) throw new ForbiddenError("No institute selected.");
  if (actor.userId) throw new ForbiddenError("A sign-in link is made by the institute's website connection, not by a person.");
  // A link for the mailbox is made only by `sendStudentSignInLink`, with the system actor: never on a website key's word.
  if (opts.emailed && (actor.apiKey || actor.dryRun)) throw new ForbiddenError("A website key can't make a link to be emailed.");
  assertCan(actor, "connection.manage", { universityId });
  if (!UUID.test(studentId)) throw new NotFoundError("Student");
  const now = opts.now ?? new Date();
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + (opts.emailed ? EMAILED_SIGN_IN_LINK_MS : SIGN_IN_LINK_MS));
  const [student] = await tx.select().from(students).where(and(eq(students.universityId, universityId), eq(students.id, studentId)));
  if (!student) throw new NotFoundError("Student");
  if (student.status === "left") throw new ConflictError("This student has left the institute, so they can't be signed in.", "student_left");
  await tx.insert(signInLinks).values({ universityId, studentId: student.id, userId: student.userId, tokenHash: sha256(token), expiresAt, emailed: !!opts.emailed, createdAt: now });
  await audit(tx, actor, "student.sign_in_link", "student", student.id, { userId: student.userId, expiresAt: expiresAt.toISOString(), emailed: !!opts.emailed });
  const path = `/enter/${token}`;
  return { token, path, url: `${appUrl()}${path}`, expiresAt };
}

export type RedeemResult =
  | { status: "signed_in"; userId: string; universityId: string; universitySlug: string; /** The student's learner home. */ home: string }
  /** No such link. */
  | { status: "invalid" }
  | { status: "expired"; emailed?: boolean }
  | { status: "used"; emailed?: boolean }
  /** The link was good, but the person has left the institute or holds no learner role there now, or the institute isn't active. */
  | { status: "not_a_student" }
  /** This browser is signed in to Zinny as someone else. Nothing was changed and the link was not used up. */
  | { status: "other_session" }
  /**
   * The link was good, but the login is one the person already had, and they have not yet
   * opened this institute signed in as themselves (`students.website_sign_in`). No session is
   * started on the website's word: they sign in to Zinny the way they always do, and land here.
   */
  | { status: "sign_in_first"; universitySlug: string; home: string };

type Claim = { status: "claimed"; linkId: string; userId: string; universityId: string; universitySlug: string; studentId: string; again: boolean; vouched: boolean };

/**
 * Opens a link: marks it used and signs this browser in as the student, limited to the
 * link's institute. A link works once, also when two requests race for it. Call from a
 * route handler (it sets the session cookie).
 *
 *  - A browser signed in as someone else is left alone: a link must never be a way to sign
 *    another person out, or to put them inside an account that isn't theirs. They are told to
 *    sign out first, and the link is not used up.
 *  - A browser already signed in as the same person with a full session keeps that session:
 *    the link still counts as used, and they are simply sent home.
 *  - Opening a used link again from the browser it signed in (Back, reload) goes home too.
 *  - On an institute's own address (`only`, its id), another institute's link is "no such
 *    link": it is not used up, and nothing says whose it is.
 */
export async function redeemSignInLink(
  token: string,
  opts: { jar?: CookieJar; client?: ClientInfo; now?: Date; only?: string | null } = {},
): Promise<RedeemResult> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return { status: "invalid" };
  const now = opts.now ?? new Date();
  const db = systemDb();
  const jar = opts.jar ?? ((await cookies()) as unknown as CookieJar);
  // Who this browser is now: its session, and whether a Super Admin's own session is parked behind it.
  const existing = await sessionFromCookies(jar, now);
  const parked = !!jar.get(returnCookieName())?.value;

  const claimed = await db.transaction(async (tx): Promise<RedeemResult | Claim> => {
    const [link] = await tx.select().from(signInLinks).where(eq(signInLinks.tokenHash, sha256(token))).for("update");
    if (!link || (opts.only != null && link.universityId !== opts.only)) return { status: "invalid" };
    const sameAccount = !!existing && existing.userId === link.userId && !existing.impersonatorUserId && !parked;
    const [uni] = await tx.select({ slug: universities.slug, status: universities.status }).from(universities).where(eq(universities.id, link.universityId));
    const base = { linkId: link.id, userId: link.userId, universityId: link.universityId, universitySlug: uni?.slug ?? "", studentId: link.studentId, vouched: true };
    if (link.usedAt) {
      // The browser this link signed in, coming back to it: nothing to do but go home.
      return sameAccount && uni && existing!.scopeUniversityId === link.universityId ? { status: "claimed", ...base, again: true } : { status: "used", ...(link.emailed ? { emailed: true } : {}) };
    }
    if (link.expiresAt <= now) return { status: "expired", ...(link.emailed ? { emailed: true } : {}) };
    if ((existing || parked) && !sameAccount) return { status: "other_session" };
    // Used from here on, whatever happens next: a link is never good for a second try.
    await tx.update(signInLinks).set({ usedAt: now }).where(eq(signInLinks.id, link.id));

    const [student] = await tx
      .select({ status: students.status, websiteSignIn: students.websiteSignIn })
      .from(students)
      .where(and(eq(students.id, link.studentId), eq(students.userId, link.userId), eq(students.universityId, link.universityId)));
    const roles = await tx
      .select({ id: roleAssignments.id })
      .from(roleAssignments)
      .where(
        and(
          eq(roleAssignments.userId, link.userId),
          eq(roleAssignments.universityId, link.universityId),
          inArray(roleAssignments.role, [...LEARNER_ROLES]),
          isNull(roleAssignments.revokedAt),
          or(isNull(roleAssignments.endsAt), gt(roleAssignments.endsAt, now)),
        ),
      )
      .limit(1);
    if (!student || student.status === "left" || !uni || uni.status !== "active" || roles.length === 0) return { status: "not_a_student" };
    // An emailed link reached the login's own mailbox: that is the owner, whoever made the login.
    return { status: "claimed", ...base, again: false, vouched: student.websiteSignIn || link.emailed };
  });
  if (claimed.status !== "claimed") return claimed;
  const home = { status: "signed_in" as const, userId: claimed.userId, universityId: claimed.universityId, universitySlug: claimed.universitySlug, home: `/${claimed.universitySlug}/learn` };
  if (claimed.again) return home;

  const alreadyFull = !!existing && existing.userId === claimed.userId && !existing.scopeUniversityId;
  // A login the person already had is theirs to open, not the website's. Signed in as
  // themselves in this browser, they simply go on; otherwise they sign in first.
  if (!claimed.vouched && !alreadyFull) return { status: "sign_in_first", universitySlug: claimed.universitySlug, home: home.home };
  if (!alreadyFull) {
    await startSession(claimed.userId, "website", { jar, client: opts.client ?? (await clientInfo()), now, scopeUniversityId: claimed.universityId });
  }
  try {
    await db.insert(auditLog).values({
      universityId: claimed.universityId,
      actorUserId: claimed.userId,
      action: "session.website_sign_in",
      entity: "student",
      entityId: claimed.studentId,
      data: { linkId: claimed.linkId, keptFullSession: alreadyFull },
    });
  } catch (e) {
    // The student is signed in; a failed log entry must not turn that into an error page.
    console.error(`[auth] couldn't log a website sign-in at ${claimed.universityId}: ${(e as Error)?.name ?? "Error"}`);
  }
  return home;
}

/**
 * An emailed link, looked at without opening it: the institute it signs in to and whether it
 * can still be used. Null for any other token (a website's link, or none at all). Opening a
 * link from an email takes a press of a button on Zinny's own page, because mail programs
 * fetch the addresses in a message, and a fetch must not use the link up.
 */
export async function emailedSignInLink(
  token: string,
  now = new Date(),
  only: string | null = null,
): Promise<{ institute: string; state: "ready" | "used" | "expired" } | null> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return null;
  const [link] = await systemDb()
    .select({ emailed: signInLinks.emailed, usedAt: signInLinks.usedAt, expiresAt: signInLinks.expiresAt, institute: universities.name, universityId: signInLinks.universityId })
    .from(signInLinks)
    .innerJoin(universities, eq(universities.id, signInLinks.universityId))
    .where(eq(signInLinks.tokenHash, sha256(token)));
  // On an institute's own address (`only`), another institute's link is no link at all.
  if (!link?.emailed || (only !== null && link.universityId !== only)) return null;
  return { institute: link.institute, state: link.usedAt ? "used" : link.expiresAt <= now ? "expired" : "ready" };
}

/** Housekeeping (core's daily job): links that stopped working more than a day ago, for the actor's institute. */
export async function pruneSignInLinks(actor: Actor, now = new Date()): Promise<number> {
  const universityId = actor.universityId;
  if (!universityId) return 0;
  const gone = await withTenant(actor, (tx) =>
    tx
      .delete(signInLinks)
      // A day after it stopped working, whichever kind it was: until then a late click is told "this link has run out", not "no such link".
      .where(and(eq(signInLinks.universityId, universityId), lt(signInLinks.expiresAt, new Date(now.getTime() - 86_400_000))))
      .returning({ id: signInLinks.id }),
  );
  return gone.length;
}
