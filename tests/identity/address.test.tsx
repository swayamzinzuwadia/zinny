/**
 * White label, part 1, push 2: signing in, signing up and joining on an institute's own web
 * address. There, the address is the institute: ?uni= and the remembered institute (zinny_uni)
 * don't count, landings are short paths, and an invitation, joining code, phone sign-in or
 * website sign-in link of any other institute is "not found", never followed, never named.
 * On Zinny's address nothing changes (the rest of tests/identity).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { randomUUID } from "node:crypto";
import { prerenderToNodeStream } from "react-dom/static.node";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { roleAssignments, signInLinks, users } from "@/db/schema";
import { loadActor, systemActorFor } from "@/server/actor";
import type { Actor } from "@/server/authz/engine";
import { hashPassword } from "@/server/auth/passwords";
import { createSession, sessionCookieName } from "@/server/auth/session";
import { createSignInLink, emailedSignInLink, redeemSignInLink } from "@/server/auth/sign-in-links";
import { compactUuid } from "@/server/auth/tokens";
import { allowWebsiteSignInTx, ensureStudentRecordTx } from "@/server/core";
import { addPerson } from "@/server/services/users";
import { setTestModules } from "@/server/registry";
import { SITE_HEADERS } from "@/server/site/hosts";
import { APP_SEGMENTS } from "@/server/site/paths";
import { clearSiteCache } from "@/server/site/resolve";
import type { SiteContext } from "@/server/site/context";
import { withTenant } from "@/server/tenant";
import {
  acceptInvite,
  inspectInvite,
  landingAfterPhoneSignIn,
  landingAfterSignIn,
  phoneRefHere,
  safeNext,
  signUpWithCode,
  startPhoneSignIn,
} from "@/modules/identity/auth";
import { setPhoneSignIn } from "@/modules/identity/settings";
import { findInstituteByCode, getJoinSettings, joinWithCode, myJoinRequests } from "@/modules/identity/joining";
import { idnJoinRequests } from "@/modules/identity/schema";
import { PHONE_COOKIE, UNI_COOKIE } from "@/modules/identity/cookies";
import { drainEvents } from "../helpers/events";
import { grant, makeUser, setupCourse, uniqueCode } from "../fixtures";
import { makeWhiteLabel, zinnyTeam } from "../site/fixtures";
import { codeIn, cookieJar, inlineDefer, linkIn, resetOutbox, setPhone, useIdentityOnly } from "./helpers";

const browser = vi.hoisted(() => ({
  jar: null as null | ReturnType<typeof import("./helpers").cookieJar>,
  site: null as null | Record<string, string>,
  ip: "10.47.0.1",
}));
vi.mock("next/headers", () => ({
  cookies: async () => browser.jar,
  headers: async () => new Headers({ "x-forwarded-for": browser.ip, "user-agent": "Mozilla/5.0 Chrome/141.0", ...(browser.site ?? {}) }),
}));
// next/font only works inside Next's compiler.
vi.mock("@/modules/marketing/fonts", () => ({ display: { variable: "" } }));
vi.mock("@/modules/onboarding/components/fonts", () => ({ display: { variable: "", className: "" } }));

const { acceptInviteAction, passwordSignInAction, phoneVerifyAction, signUpAction } = await import("@/app/login/actions");
const { default: LoginPage } = await import("@/app/login/page");
const { GET: openSignInLink } = await import("@/app/enter/[token]/route");
const { openEmailedLinkAction } = await import("@/app/enter/email/[token]/actions");
const { default: EmailedLinkPage } = await import("@/app/enter/email/[token]/page");
const { default: InvitePage } = await import("@/app/invite/[token]/page");
const { joinAction } = await import("@/app/join/actions");
const { default: JoinPage } = await import("@/app/join/page");
const { default: SignUpPage } = await import("@/app/signup/page");
const { OnboardingShell } = await import("@/modules/onboarding/components/shell");
const { default: FrozenPage } = await import("@/app/frozen/page");
const { default: SuspendedPage } = await import("@/app/suspended/page");
const { default: SuspendedHerePage } = await import("@/app/suspended/institute/page");

const PW = "a quiet green field";
const PLATFORM: SiteContext = { kind: "platform" };

let team: Actor;
beforeAll(async () => {
  team = await zinnyTeam();
  useIdentityOnly();
});
beforeEach(() => {
  browser.jar = cookieJar();
  browser.site = null;
  browser.ip = `10.47.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  resetOutbox();
  clearSiteCache();
});
afterAll(async () => {
  setTestModules([]);
  clearSiteCache();
  await closeDb();
});

async function html(node: ReactNode) {
  const { prelude } = await prerenderToNodeStream(<>{node}</>);
  let out = "";
  for await (const chunk of prelude) out += chunk.toString();
  return out.replaceAll("<!-- -->", "").replaceAll("&#x27;", "'");
}

/** Where a redirect went, or "rendered" / the error. */
async function outcome<T>(run: () => Promise<T>): Promise<string | T> {
  try {
    return await run();
  } catch (e) {
    const digest = String((e as { digest?: string }).digest ?? e);
    if (digest.startsWith("NEXT_HTTP_ERROR_FALLBACK;404")) return "not found";
    return digest.startsWith("NEXT_REDIRECT") ? digest.split(";")[2] : digest;
  }
}

const here = (universityId: string, host = "sun.localhost"): SiteContext => ({ kind: "institute", universityId, host, purpose: "both" });

function atAddress(site: SiteContext) {
  if (site.kind !== "institute") return;
  browser.site = { [SITE_HEADERS.university]: site.universityId, [SITE_HEADERS.host]: site.host, [SITE_HEADERS.purpose]: site.purpose };
}

async function withPassword(name: string) {
  const u = await makeUser(name);
  await systemDb().update(users).set({ passwordHash: await hashPassword(PW) }).where(eq(users.id, u.id));
  return u;
}

/** A white-label institute with an admin and a student, and a shared one with its own admin. */
async function scene() {
  const wl = await makeWhiteLabel(team, "Sunrise Academy");
  const other = await setupCourse({ name: "Lakeside College" });
  const admin = await withPassword("Sun Admin");
  await grant(admin.id, "institute_admin", { universityId: wl.uni.id });
  const learner = await withPassword("Sun Learner");
  await grant(learner.id, "student", { universityId: wl.uni.id });
  const outsider = await withPassword("Lake Teacher");
  await grant(outsider.id, "institute_admin", { universityId: other.uni.id });
  return { wl: wl.uni, site: here(wl.uni.id, wl.address.hostname), other, admin, learner, outsider, adminActor: await loadActor(admin.id, wl.uni.id) };
}

function form(fields: Record<string, string>) {
  const d = new FormData();
  for (const [k, v] of Object.entries(fields)) d.set(k, v);
  return d;
}

describe("safeNext on an institute's own address", () => {
  const site = here(randomUUID());

  it("keeps the short paths, which are real pages there", () => {
    for (const p of ["/learn", "/admin", "/profile", "/learn/courses/1", "/admin/users?tab=staff", "/courses"]) expect(safeNext(p, site)).toBe(p);
  });

  it("still refuses other sites and the sign-in pages", () => {
    expect(safeNext("//evil.example", site)).toBeNull();
    expect(safeNext("/\\evil.example", site)).toBeNull();
    expect(safeNext("https://evil.example", site)).toBeNull();
    expect(safeNext("/login?next=/learn", site)).toBe("/");
    expect(safeNext("/reset/x", site)).toBe("/");
  });

  it("is unchanged on Zinny's address, where a single segment is a slug", () => {
    expect(safeNext("/learn")).toBe("/");
    expect(safeNext("/demo", PLATFORM)).toBe("/");
    expect(safeNext("/demo/learn", PLATFORM)).toBe("/demo/learn");
    expect(safeNext("/marketplace", PLATFORM)).toBe("/marketplace");
  });
});

describe("where signing in lands on an institute's own address", () => {
  it("goes to next, else that institute's app by role, as short paths", async () => {
    const s = await scene();
    expect(await landingAfterSignIn(s.learner.id, "/learn", s.site)).toBe("/learn");
    expect(await landingAfterSignIn(s.learner.id, null, s.site)).toBe("/learn");
    expect(await landingAfterSignIn(s.admin.id, "/", s.site)).toBe("/admin");
    // Zinny's address, as before.
    expect(await landingAfterSignIn(s.admin.id, null)).toBe(`/${s.wl.slug}/admin`);
  });

  it("never lands in another institute's app", async () => {
    const s = await scene();
    // Deny: someone of another institute only, with nothing better: no access here.
    expect(await landingAfterSignIn(s.outsider.id, null, s.site)).toBe("/login");
    // Deny: next naming the other institute's slug is not followed into it.
    expect(await landingAfterSignIn(s.outsider.id, `/${s.other.uni.slug}`, s.site)).toBe(`/${s.other.uni.slug}`);
    // (That path is the address's own not-found page: the proxy refuses another slug there.)
  });

  it("sends someone with no role here who signs in from a deep link to the no-access page, not on to the website", async () => {
    const s = await scene();
    for (const seg of APP_SEGMENTS) {
      expect(await landingAfterSignIn(s.outsider.id, `/${seg}`, s.site), seg).toBe("/login");
      expect(await landingAfterSignIn(s.outsider.id, `/${seg}/x?y=1`, s.site), seg).toBe("/login");
    }
    // Website pages stay open to anyone (signing in to enrol on a course).
    expect(await landingAfterSignIn(s.outsider.id, "/courses/c1/enrol", s.site)).toBe("/courses/c1/enrol");
    // Someone with a role here still goes where they were going.
    expect(await landingAfterSignIn(s.learner.id, "/learn/x", s.site)).toBe("/learn/x");
  });

  it("a password sign-in with next=/learn lands on /learn", async () => {
    const s = await scene();
    atAddress(s.site);
    // The admin would otherwise land on /admin, so this is next at work.
    expect(await landingAfterSignIn(s.admin.id, null, s.site)).toBe("/admin");
    const to = await outcome(() => passwordSignInAction(null, form({ email: s.admin.email, password: PW, next: "/learn" })));
    expect(to).toBe("/learn");
    // And a deeper page for the learner, whose own landing is /learn.
    browser.jar = cookieJar();
    expect(await outcome(() => passwordSignInAction(null, form({ email: s.learner.email, password: PW, next: "/learn/courses?tab=done" })))).toBe("/learn/courses?tab=done");
    // The address is the institute: no institute is remembered on this device.
    expect(browser.jar!.values.has(UNI_COOKIE)).toBe(false);
    // Zinny's address keeps its slug paths.
    browser.site = null;
    browser.jar = cookieJar();
    expect(await outcome(() => passwordSignInAction(null, form({ email: s.learner.email, password: PW, next: `/${s.wl.slug}/learn` })))).toBe(`/${s.wl.slug}/learn`);
  });

  it("a phone sign-in lands in that institute, and only there", async () => {
    const s = await scene();
    expect(await landingAfterPhoneSignIn(s.learner.id, s.wl.id, null, s.site)).toEqual({ slug: s.wl.slug, landing: "/learn" });
    expect(await landingAfterPhoneSignIn(s.admin.id, s.wl.id, "/admin/users", s.site)).toEqual({ slug: s.wl.slug, landing: "/admin/users" });
    // Deny: a code from another institute doesn't land at this address.
    expect((await landingAfterPhoneSignIn(s.outsider.id, s.other.uni.id, null, s.site)).landing).toBe("/login");
    // Its website, and an old slug link of its own, are its pages too.
    expect((await landingAfterPhoneSignIn(s.learner.id, s.wl.id, "/courses", s.site)).landing).toBe("/courses");
    expect((await landingAfterPhoneSignIn(s.learner.id, s.wl.id, `/${s.wl.slug}/learn/timetable`, s.site)).landing).toBe(`/${s.wl.slug}/learn/timetable`);
    // Deny: a shared page, where a phone session doesn't count, would only send them back to
    // sign in again, so they land in the app instead. So does a page that isn't there.
    for (const next of ["/join", "/privacy/my", "/privacy/my?tab=data", "/signup", "/verify/ABC", "/marketplace", `/${s.other.uni.slug}/learn`]) {
      expect((await landingAfterPhoneSignIn(s.learner.id, s.wl.id, next, s.site)).landing, next).toBe("/learn");
      expect((await landingAfterPhoneSignIn(s.admin.id, s.wl.id, next, s.site)).landing, next).toBe("/admin");
    }
    // Zinny's address, as before.
    expect((await landingAfterPhoneSignIn(s.learner.id, s.wl.id, null)).landing).toBe(`/${s.wl.slug}/learn`);
  });

  it("continues a phone sign-in only if it was started at this institute", () => {
    const mine = randomUUID();
    const ref = (uni: string) => `${compactUuid(uni)}.${compactUuid(randomUUID())}.${"a".repeat(43)}`;
    const ours = ref(mine);
    const theirs = ref(randomUUID());
    expect(phoneRefHere(ours, here(mine))).toBe(ours);
    // Deny: started at another institute.
    expect(phoneRefHere(theirs, here(mine))).toBeNull();
    expect(phoneRefHere("junk", here(mine))).toBeNull();
    // Zinny's address: as before (the code's own checks decide).
    expect(phoneRefHere(theirs, PLATFORM)).toBe(theirs);
  });
});

describe("the sign-in page on an institute's own address", () => {
  it("is for that institute, whatever ?uni= and the remembered institute say", async () => {
    const s = await scene();
    atAddress(s.site);
    browser.jar = cookieJar({ [UNI_COOKIE]: s.other.uni.slug });
    const page = await html(await LoginPage({ searchParams: Promise.resolve({ uni: s.other.uni.slug, tab: "phone" }) }));
    expect(page).toContain("Sunrise Academy");
    expect(page).not.toContain("Lakeside College");
    expect(page).not.toContain(s.other.uni.slug);
    // There's no other institute to choose, and no Zinny account to make.
    expect(page).not.toContain("Not your institute?");
    expect(page).not.toContain("New to Zinny?");
    expect(page).toContain('href="/signup"');
    // Zinny's address: ?uni= decides, as before.
    browser.site = null;
    const zinny = await html(await LoginPage({ searchParams: Promise.resolve({ uni: s.other.uni.slug }) }));
    expect(zinny).toContain("Lakeside College");
    expect(zinny).toContain("Not your institute?");
  });

  it("ignores the remembered institute there, even with no ?uni= and no next", async () => {
    const s = await scene();
    browser.jar = cookieJar({ [UNI_COOKIE]: s.other.uni.slug });
    // Allow: on Zinny's address the remembered institute decides, as before.
    expect(await html(await LoginPage({ searchParams: Promise.resolve({}) }))).toContain("Lakeside College");
    // Deny: at Sunrise's address it counts for nothing.
    atAddress(s.site);
    const page = await html(await LoginPage({ searchParams: Promise.resolve({}) }));
    expect(page).toContain("Sunrise Academy");
    expect(page).not.toContain("Lakeside College");
    expect(page).not.toContain(s.other.uni.slug);
  });

  it("doesn't continue a phone sign-in started at another institute", async () => {
    const s = await scene();
    // Phone sign-in is on at both; a code was asked for at Lakeside, so this browser holds its cookie.
    await setPhoneSignIn(s.adminActor, true);
    await setPhoneSignIn(s.other.admin, true);
    const phone = `+9197${String(Date.now() % 1_000_000).padStart(6, "0")}${String(Math.floor(Math.random() * 100)).padStart(2, "0")}`;
    await setPhone(s.outsider.id, phone);
    const sending = inlineDefer();
    const started = await startPhoneSignIn({ universityId: s.other.uni.id, phone, ip: browser.ip, defer: sending.defer });
    await sending.flush();
    browser.jar = cookieJar({ [PHONE_COOKIE]: started.ref });

    // Allow: on Zinny's address, at Lakeside, the code step shows.
    expect(await html(await LoginPage({ searchParams: Promise.resolve({ uni: s.other.uni.slug, tab: "phone" }) }))).toContain("Enter your code");
    // Deny: at Sunrise's address it starts over with the number.
    atAddress(s.site);
    const page = await html(await LoginPage({ searchParams: Promise.resolve({ tab: "phone" }) }));
    expect(page).not.toContain("Enter your code");
    expect(page).toContain("Sunrise Academy");
    // Deny: and its code is refused there, without using an attempt at Lakeside.
    const verify = await outcome(() => phoneVerifyAction(null, form({ code: codeIn(phone), next: "/learn" })));
    expect(verify).toMatchObject({ code: "restart" });
    browser.site = null;
    browser.jar = cookieJar({ [PHONE_COOKIE]: started.ref });
    expect(await outcome(() => phoneVerifyAction(null, form({ code: codeIn(phone), uni: s.other.uni.slug })))).toBe(`/${s.other.uni.slug}/admin`);
  });

  it("sends someone signed in with a role here into the app", async () => {
    const s = await scene();
    atAddress(s.site);
    const session = await createSession(s.admin.id, "password", { ip: browser.ip, userAgent: "vitest" });
    browser.jar = cookieJar({ [sessionCookieName()]: session.token });
    expect(await outcome(() => LoginPage({ searchParams: Promise.resolve({}) }))).toBe("/admin");
  });

  it("tells someone signed in with no role here that the account has no access, without a loop or another institute's name", async () => {
    const s = await scene();
    atAddress(s.site);
    const session = await createSession(s.outsider.id, "password", { ip: browser.ip, userAgent: "vitest" });
    browser.jar = cookieJar({ [sessionCookieName()]: session.token });
    const page = await html(await LoginPage({ searchParams: Promise.resolve({}) }));
    expect(page).toContain("This account has no access here");
    expect(page).toContain("Sunrise Academy");
    expect(page).toContain(s.outsider.email);
    expect(page).toContain("Sign out");
    expect(page).not.toContain("Lakeside College");
  });
});

describe("invitations on an institute's own address", () => {
  it("only that institute's invitation works there; another's is not valid, and says nothing of whose it is", async () => {
    const s = await scene();
    const email = `invitee.${uniqueCode("").toLowerCase()}@lakeside.test`;
    await addPerson(s.other.admin, { name: "Ira Invitee", email, role: "permanent_faculty", departmentId: s.other.dept.id });
    await drainEvents();
    const token = linkIn(email, "invite");

    // Deny: at Sunrise's address, Lakeside's invitation doesn't exist.
    expect(await inspectInvite(token, new Date(), s.site)).toEqual({ state: "invalid" });
    await expect(acceptInvite({ token, password: PW, confirm: PW, site: s.site })).rejects.toMatchObject({ code: "invalid_link" });
    // Deny: nor does a Zinny team invitation.
    expect(await inspectInvite(`team.${"c".repeat(43)}`, new Date(), s.site)).toEqual({ state: "invalid" });

    // Allow: at Lakeside's own address (and on Zinny's), it is what it was.
    const lakeside = here(s.other.uni.id, "lakeside.localhost");
    expect(await inspectInvite(token, new Date(), lakeside)).toMatchObject({ state: "valid", institute: "Lakeside College" });
    expect(await inspectInvite(token)).toMatchObject({ state: "valid" });
    await expect(acceptInvite({ token, password: PW, confirm: PW, site: lakeside })).resolves.toMatchObject({ landing: expect.stringMatching(new RegExp(`^/${s.other.uni.slug}/`)) });
  });

  it("the invitation page and its form, at the address, take the institute from the address", async () => {
    const s = await scene();
    const email = `invitee.${uniqueCode("").toLowerCase()}@lakeside.test`;
    await addPerson(s.other.admin, { name: "Ira Invitee", email, role: "permanent_faculty", departmentId: s.other.dept.id });
    await drainEvents();
    const token = linkIn(email, "invite");
    const params = Promise.resolve({ token });

    // Deny: at Sunrise's address the page says the link isn't valid, and names nobody.
    atAddress(s.site);
    const page = await html(await InvitePage({ params }));
    expect(page).toContain("This invitation link isn't valid");
    expect(page).not.toContain("Lakeside College");
    expect(page).not.toContain("Ira");
    // Deny: and its form sets no password.
    expect(await outcome(() => acceptInviteAction(null, form({ token, password: PW, confirm: PW })))).toMatchObject({ code: "invalid_link" });
    const [invitee] = await systemDb().select({ passwordHash: users.passwordHash }).from(users).where(eq(users.email, email));
    expect(invitee.passwordHash).toBeNull();

    // Allow: on Zinny's address, as before.
    browser.site = null;
    expect(await html(await InvitePage({ params }))).toContain("Join Lakeside College");
  });
});

describe("joining codes on an institute's own address", () => {
  it("works with that institute's code and refuses any other like a wrong code", async () => {
    const s = await scene();
    const ours = (await getJoinSettings(s.adminActor)).code;
    const theirs = (await getJoinSettings(s.other.admin)).code;

    expect(await findInstituteByCode(ours, s.wl.id)).toMatchObject({ id: s.wl.id });
    // Deny: the other institute's code finds nothing here.
    expect(await findInstituteByCode(theirs, s.wl.id)).toBeNull();
    // On Zinny's address both work, as before.
    expect(await findInstituteByCode(theirs)).toMatchObject({ id: s.other.uni.id });

    const joiner = await makeUser("Joiner Jo");
    await expect(joinWithCode(joiner.id, { code: theirs, ip: browser.ip, only: s.wl.id })).rejects.toMatchObject({ code: "unknown_code" });
    await expect(
      signUpWithCode({ name: "New Nia", email: `nia.${uniqueCode("").toLowerCase()}@sun.test`, password: PW, confirm: PW, ip: browser.ip, code: theirs, only: s.wl.id }),
    ).rejects.toMatchObject({ code: "unknown_code" });
    // Allow: its own code.
    await expect(joinWithCode(joiner.id, { code: ours, ip: browser.ip, only: s.wl.id })).resolves.toMatchObject({ institute: "Sunrise Academy" });
    // Only this institute's requests are listed there.
    await joinWithCode(joiner.id, { code: theirs, ip: browser.ip });
    expect((await myJoinRequests(joiner.id, s.wl.id)).map((r) => r.institute)).toEqual(["Sunrise Academy"]);
    expect(await myJoinRequests(joiner.id)).toHaveLength(2);
  });

  it("the join page and form, at the address, refuse another institute's code without naming it", async () => {
    const s = await scene();
    const ours = (await getJoinSettings(s.adminActor)).code;
    const theirs = (await getJoinSettings(s.other.admin)).code;
    const joiner = await makeUser("Joiner Jai");
    const session = await createSession(joiner.id, "password", { ip: browser.ip, userAgent: "vitest" });
    browser.jar = cookieJar({ [sessionCookieName()]: session.token });
    atAddress(s.site);

    // Deny: the page doesn't find it.
    const page = await html(await JoinPage({ searchParams: Promise.resolve({ code: theirs }) }));
    expect(page).not.toContain("Lakeside College");
    expect(page).not.toContain("Not your institute?");
    // Deny: the form doesn't file a request there.
    expect(await outcome(() => joinAction(null, form({ code: theirs })))).toMatchObject({ error: expect.stringContaining("We can't find an institute with that code") });
    expect(await systemDb().select().from(idnJoinRequests).where(eq(idnJoinRequests.userId, joiner.id))).toHaveLength(0);
    // Allow: its own code is found, and joining works.
    expect(await html(await JoinPage({ searchParams: Promise.resolve({ code: ours }) }))).toContain("Sunrise Academy");
    expect(typeof (await outcome(() => joinAction(null, form({ code: ours }))))).toBe("string");
    const places = await systemDb().select({ universityId: idnJoinRequests.universityId }).from(idnJoinRequests).where(eq(idnJoinRequests.userId, joiner.id));
    const roles = await systemDb().select({ universityId: roleAssignments.universityId }).from(roleAssignments).where(eq(roleAssignments.userId, joiner.id));
    expect([...places, ...roles].map((r) => r.universityId)).toContain(s.wl.id);

    // Zinny's address: another institute's code is found, as before.
    browser.site = null;
    expect(await html(await JoinPage({ searchParams: Promise.resolve({ code: theirs }) }))).toContain("Lakeside College");
  });

  it("the sign-up page and form, at the address, refuse another institute's code without naming it", async () => {
    const s = await scene();
    const ours = (await getJoinSettings(s.adminActor)).code;
    const theirs = (await getJoinSettings(s.other.admin)).code;
    atAddress(s.site);

    // Deny: the page doesn't name it, and offers no other institute.
    const page = await html(await SignUpPage({ searchParams: Promise.resolve({ code: theirs }) }));
    expect(page).not.toContain("Lakeside College");
    expect(page).not.toContain("Not your institute?");
    // Deny: the form makes no account for it.
    const email = `code.${uniqueCode("").toLowerCase()}@sun.test`;
    expect(await outcome(() => signUpAction(null, form({ name: "Cora Code", email, password: PW, confirm: PW, code: theirs })))).toMatchObject({ code: "unknown_code" });
    expect(await systemDb().select().from(users).where(eq(users.email, email))).toHaveLength(0);
    // Allow: its own code.
    expect(await html(await SignUpPage({ searchParams: Promise.resolve({ code: ours }) }))).toContain("Sunrise Academy");

    // Zinny's address: another institute's code is found, as before.
    browser.site = null;
    const zinny = await html(await SignUpPage({ searchParams: Promise.resolve({ code: theirs }) }));
    expect(zinny).toContain("Lakeside College");
    expect(zinny).toContain("Not your institute?");
  });

  it("the sign-up page at an address whose institute isn't there is not found, never another institute's", async () => {
    const s = await scene();
    const theirs = (await getJoinSettings(s.other.admin)).code;
    atAddress(here(randomUUID()));
    expect(await outcome(() => SignUpPage({ searchParams: Promise.resolve({ code: theirs }) }))).toBe("not found");
    expect(await outcome(() => SignUpPage({ searchParams: Promise.resolve({}) }))).toBe("not found");
    browser.site = null;
  });

  it("the sign-up page at the address is that institute's, whatever ?uni= says", async () => {
    const s = await scene();
    const ours = (await getJoinSettings(s.adminActor)).code;
    const text = async (sp: Record<string, string>) => (await html(await SignUpPage({ searchParams: Promise.resolve(sp) }))).replace(/<[^>]+>/g, "");
    atAddress(s.site);

    // With nothing in the address: a student account at Sunrise, not Zinny's two choices.
    expect(((await SignUpPage({ searchParams: Promise.resolve({}) })) as { type: unknown }).type).not.toBe(OnboardingShell);
    const bare = await text({});
    expect(bare).toContain("Joining Sunrise Academy");
    expect(bare).not.toContain("Sign up as institute");
    expect(bare).not.toContain("Sign up as student");
    expect(bare).not.toContain("Not your institute?");
    // Deny: ?uni= naming another institute counts for nothing.
    const other = await text({ uni: s.other.uni.slug });
    expect(other).toContain("Joining Sunrise Academy");
    expect(other).not.toContain("Lakeside College");
    expect(other).not.toContain("Not your institute?");
    // Its own code: no other institute to choose, and no marketplace to wait in.
    const coded = await text({ code: ours });
    expect(coded).toContain("Joining Sunrise Academy");
    expect(coded).toContain("They accept each new student. We'll let you know when they answer.");
    expect(coded).not.toContain("use the marketplace while you wait");
    expect(coded).not.toContain("Not your institute?");

    // Zinny's address: ?uni= decides, as before.
    browser.site = null;
    const zinny = await text({ uni: s.other.uni.slug });
    expect(zinny).toContain("Joining Lakeside College");
    expect(zinny).toContain("Not your institute?");
    // Bare /signup is Zinny's two choices there, as before (rendered by the onboarding shell).
    expect(((await SignUpPage({ searchParams: Promise.resolve({}) })) as { type: unknown }).type).toBe(OnboardingShell);
    expect(await text({ code: ours })).toContain("you can use the marketplace while you wait");
  });

  it("a sign-up there joins that institute, whatever ?uni= the form carries", async () => {
    const s = await scene();
    atAddress(s.site);
    const email = `signup.${uniqueCode("").toLowerCase()}@sun.test`;
    const to = await outcome(() => signUpAction(null, form({ name: "Sana Sign", email, password: PW, confirm: PW, uni: s.other.uni.slug })));
    expect(typeof to).toBe("string");
    const [u] = await systemDb().select({ id: users.id }).from(users).where(eq(users.email, email));
    const requests = await systemDb().select({ universityId: idnJoinRequests.universityId }).from(idnJoinRequests).where(eq(idnJoinRequests.userId, u.id));
    const roles = await systemDb().select({ universityId: roleAssignments.universityId }).from(roleAssignments).where(eq(roleAssignments.userId, u.id));
    const places = [...requests, ...roles].map((r) => r.universityId);
    expect(places).toContain(s.wl.id);
    expect(places).not.toContain(s.other.uni.id);
  });
});

describe("website sign-in links on an institute's own address", () => {
  async function linkAt(uniId: string) {
    const learner = await makeUser("Web Learner");
    await grant(learner.id, "student", { universityId: uniId });
    const sys = systemActorFor(uniId);
    const { student } = await withTenant(sys, async (tx) => {
      const made = await ensureStudentRecordTx(tx, sys, learner.id, { source: "website" });
      await allowWebsiteSignInTx(tx, sys, made.student.id);
      return made;
    });
    const link = await createSignInLink(sys, student.id);
    return { token: link.path.split("/").pop()!, learner };
  }

  it("refuses another institute's link as not valid, and leaves it unused", async () => {
    const s = await scene();
    const { token } = await linkAt(s.other.uni.id);
    const client = { ip: browser.ip, userAgent: "vitest" };
    // Deny: opened at Sunrise's address.
    expect(await redeemSignInLink(token, { jar: cookieJar(), client, only: s.wl.id })).toEqual({ status: "invalid" });
    const [row] = await systemDb().select({ usedAt: signInLinks.usedAt }).from(signInLinks).where(eq(signInLinks.universityId, s.other.uni.id));
    expect(row.usedAt).toBeNull();
    // Allow: at its own institute it still works.
    expect(await redeemSignInLink(token, { jar: cookieJar(), client, only: s.other.uni.id })).toMatchObject({ status: "signed_in" });
  });

  it("GET /enter/<token> at the address refuses another institute's link and leaves it unused", async () => {
    const s = await scene();
    const theirs = await linkAt(s.other.uni.id);
    const ours = await linkAt(s.wl.id);
    const open = (token: string) => openSignInLink(new Request(`http://${s.site.kind === "institute" ? s.site.host : ""}/enter/${token}`), { params: Promise.resolve({ token }) });
    atAddress(s.site);

    // Deny: Lakeside's link is "not valid" at Sunrise's address, and is not used up.
    const refused = await open(theirs.token);
    expect(refused.status).toBe(404);
    expect(browser.jar!.values.has(sessionCookieName())).toBe(false);
    const [row] = await systemDb().select({ usedAt: signInLinks.usedAt }).from(signInLinks).where(eq(signInLinks.universityId, s.other.uni.id));
    expect(row.usedAt).toBeNull();
    // Allow: Sunrise's own link signs in and lands on the short path.
    const ok = await open(ours.token);
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toBe("/learn");
    expect(browser.jar!.values.has(sessionCookieName())).toBe(true);
  });

  it("an emailed link of another institute can't be opened at the address", async () => {
    const s = await scene();
    const { token } = await linkAt(s.other.uni.id);
    await systemDb().update(signInLinks).set({ emailed: true }).where(eq(signInLinks.universityId, s.other.uni.id));
    atAddress(s.site);

    // Deny: the page says it isn't valid and names nobody; pressing the button uses nothing up.
    const page = await html(await EmailedLinkPage({ params: Promise.resolve({ token }), searchParams: Promise.resolve({}) }));
    expect(page).toContain("This sign-in link isn't valid");
    expect(page).not.toContain("Lakeside College");
    expect(await outcome(() => openEmailedLinkAction(form({ token })))).toBe(`/enter/email/${token}?r=invalid`);
    const [row] = await systemDb().select({ usedAt: signInLinks.usedAt }).from(signInLinks).where(eq(signInLinks.universityId, s.other.uni.id));
    expect(row.usedAt).toBeNull();
    // Allow: on Zinny's address, as before.
    browser.site = null;
    expect(await html(await EmailedLinkPage({ params: Promise.resolve({ token }), searchParams: Promise.resolve({}) }))).toContain("Sign in to Lakeside College");
  });

  it("doesn't show another institute's emailed link there", async () => {
    const s = await scene();
    const { token } = await linkAt(s.other.uni.id);
    await systemDb().update(signInLinks).set({ emailed: true }).where(and(eq(signInLinks.universityId, s.other.uni.id)));
    expect(await emailedSignInLink(token, new Date(), s.wl.id)).toBeNull();
    expect(await emailedSignInLink(token, new Date(), s.other.uni.id)).toMatchObject({ institute: "Lakeside College", state: "ready" });
    expect(await emailedSignInLink(token)).toMatchObject({ institute: "Lakeside College" });
  });
});

describe("the paused pages on an institute's own address", () => {
  it("/frozen names the address's institute, whatever ?uni= says, and offers nothing of Zinny's", async () => {
    const s = await scene();
    atAddress(s.site);
    const page = await html(await FrozenPage({ searchParams: Promise.resolve({ uni: s.other.uni.slug }) }));
    expect(page).toContain("Sunrise Academy is paused for now");
    expect(page).not.toContain("Lakeside College");
    expect(page).not.toContain('href="/marketplace"');
    expect(page).not.toContain("Sign in to another institute");
    // Its words name nothing of Zinny's (the logo is Part 4's brand).
    expect(page).not.toContain("Zinny space");
    // Zinny's address: as before.
    browser.site = null;
    const zinny = await html(await FrozenPage({ searchParams: Promise.resolve({ uni: s.other.uni.slug }) }));
    expect(zinny).toContain("Lakeside College is paused for now");
    expect(zinny).toContain('href="/marketplace"');
    expect(zinny).toContain("Sign in to another institute");
  });

  it("/suspended there is the institute's own page; Zinny's stays one that reads nothing of the request", async () => {
    // The proxy serves /suspended/institute for /suspended there (tests/site/paths.test.ts).
    const here = await html(SuspendedHerePage());
    expect(here).toContain("This space is paused");
    expect(here).not.toContain("Sign in to another institute");
    expect(here).not.toContain("Zinny space");
    expect(here).not.toContain("Zinny support");
    // Zinny's: unchanged, and not async, so it is prerendered (src/server/security/csp.ts STATIC_ROUTES).
    const zinny = SuspendedPage();
    expect(zinny).not.toBeInstanceOf(Promise);
    const out = await html(zinny);
    expect(out).toContain("Zinny space is suspended");
    expect(out).toContain("Sign in to another institute");
  });
});
