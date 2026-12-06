/**
 * White label, part 1, push 2: spaceContext follows the web address (src/server/context.ts).
 *
 *  - On an institute's own address only that institute is there: another slug is not found,
 *    signed in or not, and the redirects use the address's short paths.
 *  - On Zinny's address a white-label institute's people go to its own address; the Zinny team
 *    and people who only bought its courses on the marketplace stay. Shared institutes, and
 *    a white-label one with no live app address, are as before.
 *  - SpaceHome never sends someone with no role back to itself.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { sessions, supportSessions, tenantDomains, universities } from "@/db/schema";
import type { Actor } from "@/server/authz/engine";
import { createSession, sessionCookieName } from "@/server/auth/session";
import { SITE_HEADERS } from "@/server/site/hosts";
import { originFor } from "@/server/site/links";
import { clearSiteCache } from "@/server/site/resolve";
import { hrefsFor, spaceHomeTarget, type SiteContext } from "@/server/site/context";
import { sealCookie } from "@/server/auth/view-as";
import { grant, makeUniversity, makeUser } from "../fixtures";
import { cookieJar } from "../identity/helpers";
import { makeWhiteLabel, zinnyTeam } from "./fixtures";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";

// Next gives its request store a real AsyncLocalStorage only inside its own server; this lets a
// test run code as part of a request (asRequestFor), before Next's modules load.
vi.hoisted(() => {
  const g = globalThis as { AsyncLocalStorage?: unknown };
  g.AsyncLocalStorage ??= process.getBuiltinModule("node:async_hooks").AsyncLocalStorage;
});

const browser = vi.hoisted(() => ({
  jar: null as null | { get(name: string): { value: string } | undefined },
  site: null as null | Record<string, string>,
}));
vi.mock("next/headers", () => ({
  cookies: async () => browser.jar ?? { get: () => undefined },
  headers: async () => new Headers(browser.site ?? {}),
}));

const { frozenRedirect, ownAddressRedirect, signInRedirect, spaceContext } = await import("@/server/context");

const client = { ip: "10.46.0.1", userAgent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0" };

let team: Actor;
beforeAll(async () => {
  team = await zinnyTeam();
});
beforeEach(() => {
  browser.jar = null;
  browser.site = null;
  clearSiteCache();
});
afterAll(async () => {
  clearSiteCache();
  await closeDb();
});

/** A view-as cookie a Super Admin opened (sealed and bound to them, admin redesign part 9). */
const viewAs = (universityId: string, learnerId: string, viewerId: string) => sealCookie("view_as", [universityId, learnerId, viewerId], new Date(Date.now() + 30 * 60_000));

/** "in", "not found", or where the request was sent instead. */
async function outcome(run: () => Promise<unknown>) {
  try {
    await run();
    return "in";
  } catch (e) {
    const digest = String((e as { digest?: string }).digest ?? e);
    if (digest.startsWith("NEXT_HTTP_ERROR_FALLBACK;404")) return "not found";
    return digest.startsWith("NEXT_REDIRECT") ? digest.split(";")[2] : digest;
  }
}

/** This browser, signed in as `userId` (password session), with any other cookies it holds. */
async function signIn(userId: string, cookies: Record<string, string> = {}) {
  const s = await createSession(userId, "password", client);
  browser.jar = cookieJar({ [sessionCookieName()]: s.token, ...cookies });
  return s;
}

/** Runs `run` as Next runs a request for `path` (with its query), so requestedPath() sees it. */
function asRequestFor<T>(path: string, run: () => Promise<T>): Promise<T> {
  const url = new URL(path, "http://x.invalid");
  return workUnitAsyncStorage.run({ type: "request", url: { pathname: url.pathname, search: url.search } } as never, run);
}

/** The request came to this institute's own address. */
function atAddress(universityId: string, host: string, purpose: "app" | "site" | "both" = "both") {
  browser.site = { [SITE_HEADERS.university]: universityId, [SITE_HEADERS.host]: host, [SITE_HEADERS.purpose]: purpose };
}

async function scene() {
  const wl = await makeWhiteLabel(team, "Sunrise Academy");
  const shared = await makeUniversity("Lakeside College");
  const admin = await makeUser("Wl Admin");
  await grant(admin.id, "institute_admin", { universityId: wl.uni.id });
  const learner = await makeUser("Wl Learner");
  await grant(learner.id, "student", { universityId: wl.uni.id });
  const buyer = await makeUser("Wl Buyer");
  await grant(buyer.id, "individual_learner", { universityId: wl.uni.id });
  const sharedAdmin = await makeUser("Shared Admin");
  await grant(sharedAdmin.id, "institute_admin", { universityId: shared.id });
  // Someone at both: a student of the white-label institute and an admin of the shared one.
  const both = await makeUser("Two Place");
  await grant(both.id, "student", { universityId: wl.uni.id });
  await grant(both.id, "institute_admin", { universityId: shared.id });
  return { wl: wl.uni, host: wl.address.hostname, shared, admin, learner, buyer, sharedAdmin, both };
}

describe("on an institute's own address", () => {
  it("lets that institute's people into its spaces", async () => {
    const s = await scene();
    atAddress(s.wl.id, s.host);
    await signIn(s.admin.id);
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe("in");
  });

  it("finds no other institute there, signed in or not", async () => {
    const s = await scene();
    atAddress(s.wl.id, s.host);
    // Deny: signed out, another institute's slug is not found (not a sign-in page).
    expect(await outcome(() => spaceContext(s.shared.slug))).toBe("not found");
    // Deny: signed in as that other institute's own admin, still not found here.
    await signIn(s.sharedAdmin.id);
    expect(await outcome(() => spaceContext(s.shared.slug))).toBe("not found");
    // Deny: someone who belongs to both doesn't reach the other one through this address.
    await signIn(s.both.id);
    expect(await outcome(() => spaceContext(s.shared.slug))).toBe("not found");
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe("in");
  });

  it("sends signed-out people to its own sign-in page, with a short path to come back to", async () => {
    const s = await scene();
    atAddress(s.wl.id, s.host);
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe("/login");
    expect(signInRedirect({ kind: "institute", universityId: s.wl.id, host: s.host, purpose: "both" }, s.wl.slug, `/${s.wl.slug}/learn/courses?tab=done`)).toBe(
      `/login?${new URLSearchParams({ next: "/learn/courses?tab=done" })}`,
    );
    expect(signInRedirect({ kind: "institute", universityId: s.wl.id, host: s.host, purpose: "both" }, s.wl.slug, "/admin/users")).toBe(
      `/login?${new URLSearchParams({ next: "/admin/users" })}`,
    );
    // The bare institute is "/" here, which needs no next.
    expect(signInRedirect({ kind: "institute", universityId: s.wl.id, host: s.host, purpose: "both" }, s.wl.slug, `/${s.wl.slug}`)).toBe("/login");
    // Zinny's address: exactly as before.
    expect(signInRedirect({ kind: "platform" }, "demo", "/demo/learn/x")).toBe("/login?next=/demo");
  });

  it("sends people of a suspended institute to /suspended without naming it in the address", async () => {
    const s = await scene();
    await systemDb().update(universities).set({ status: "suspended" }).where(eq(universities.id, s.wl.id));
    atAddress(s.wl.id, s.host);
    await signIn(s.learner.id);
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe("/suspended");
  });

  it("sends a frozen institute's student to /frozen, without naming it in the address", async () => {
    const s = await scene();
    await systemDb().update(universities).set({ status: "frozen" }).where(eq(universities.id, s.wl.id));
    atAddress(s.wl.id, s.host);
    await signIn(s.learner.id);
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe("/frozen");
    // Zinny's address: as before (a shared institute, frozen).
    await systemDb().update(universities).set({ status: "frozen" }).where(eq(universities.id, s.shared.id));
    browser.site = null;
    await signIn(s.both.id);
    // Its admin can choose a plan; the route is unknown outside Next, so they are let in.
    expect(await outcome(() => spaceContext(s.shared.slug))).toBe("in");
    const student = await makeUser("Lake Student");
    await grant(student.id, "student", { universityId: s.shared.id });
    await signIn(student.id);
    expect(await outcome(() => spaceContext(s.shared.slug))).toBe(`/frozen?uni=${s.shared.slug}`);
  });

  it("sends signed-out people back to the page they asked for, read from the request", async () => {
    const s = await scene();
    atAddress(s.wl.id, s.host);
    // The proxy rewrote /learn/courses to the slug path; Next's own ?_rsc= is not kept.
    const asked = () => asRequestFor(`/${s.wl.slug}/learn/courses?tab=done&_rsc=abc`, () => outcome(() => spaceContext(s.wl.slug)));
    expect(await asked()).toBe(`/login?${new URLSearchParams({ next: "/learn/courses?tab=done" })}`);
    // Zinny's address: as before, the institute's slug.
    browser.site = null;
    expect(await asRequestFor(`/${s.shared.slug}/learn/courses?tab=done`, () => outcome(() => spaceContext(s.shared.slug)))).toBe(`/login?next=/${s.shared.slug}`);
  });

  it("sends a frozen institute's people to its own short paths", async () => {
    const base = { slug: "sunrise", route: "/[uni]/learn", zinnyTeam: false, ownAddress: true };
    expect(frozenRedirect({ ...base, canChoosePlan: false })).toBe("/frozen");
    expect(frozenRedirect({ ...base, canChoosePlan: true })).toBe("/admin/choose-plan");
    expect(frozenRedirect({ ...base, route: "/[uni]/admin/choose-plan", canChoosePlan: true })).toBeNull();
    // Zinny's address: as before.
    expect(frozenRedirect({ ...base, ownAddress: false, canChoosePlan: false })).toBe("/frozen?uni=sunrise");
    expect(frozenRedirect({ ...base, ownAddress: false, canChoosePlan: true })).toBe("/sunrise/admin/choose-plan");
  });
});

describe("a white-label institute on Zinny's address", () => {
  it("sends its people to its own address", async () => {
    const s = await scene();
    const origin = await originFor(s.wl.id, "app");
    expect(origin).toContain(s.host);
    // Deny: its admin and its student don't stay on Zinny's address.
    await signIn(s.admin.id);
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe(`${origin}/login`);
    await signIn(s.learner.id);
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe(`${origin}/login`);
    // Deny: a Super Admin outside support mode is sent there too.
    await signIn(team.userId);
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe(`${origin}/login`);
  });

  it("goes to the same page on its own address when the page is known", async () => {
    const s = await scene();
    const origin = await originFor(s.wl.id, "app");
    expect(await ownAddressRedirect(s.wl, `/${s.wl.slug}/learn/courses/9?tab=notes`)).toBe(`${origin}/learn/courses/9?tab=notes`);
    expect(await ownAddressRedirect(s.wl, `/${s.wl.slug}/admin`)).toBe(`${origin}/admin`);
    // The bare institute, or a page outside its app, signs in there.
    expect(await ownAddressRedirect(s.wl, `/${s.wl.slug}`)).toBe(`${origin}/login`);
    expect(await ownAddressRedirect(s.wl, `/site/${s.wl.slug}/preview`)).toBe(`${origin}/login`);
    expect(await ownAddressRedirect(s.wl, null)).toBe(`${origin}/login`);
    // A path that tries to leave the address stays on it.
    expect(await ownAddressRedirect(s.wl, `/${s.wl.slug}//evil.example/x`)).toBe(`${origin}/evil.example/x`);
  });

  it("sends people of a suspended one straight to its paused page there, which needs no sign-in", async () => {
    const s = await scene();
    const origin = await originFor(s.wl.id, "app");
    await systemDb().update(universities).set({ status: "suspended" }).where(eq(universities.id, s.wl.id));
    await signIn(s.learner.id);
    expect(await asRequestFor(`/${s.wl.slug}/learn`, () => outcome(() => spaceContext(s.wl.slug)))).toBe(`${origin}/suspended`);
    await signIn(s.admin.id);
    expect(await asRequestFor(`/${s.wl.slug}/admin`, () => outcome(() => spaceContext(s.wl.slug)))).toBe(`${origin}/suspended`);
    // The Zinny team still gets in, and a marketplace buyer stays on Zinny's address, as before.
    await signIn(team.userId, { zinny_view_as: viewAs(s.wl.id, s.learner.id, team.userId) });
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe("in");
    await signIn(s.buyer.id);
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe(`/suspended?uni=${encodeURIComponent(s.wl.slug)}`);
  });

  it("sends a frozen one's students straight to its paused page there, and its admins to choose a plan there", async () => {
    const s = await scene();
    const origin = await originFor(s.wl.id, "app");
    await systemDb().update(universities).set({ status: "frozen" }).where(eq(universities.id, s.wl.id));
    await signIn(s.learner.id);
    expect(await asRequestFor(`/${s.wl.slug}/learn`, () => outcome(() => spaceContext(s.wl.slug)))).toBe(`${origin}/frozen`);
    // The admin signs in on the address, then chooses a plan in its app.
    await signIn(s.admin.id);
    expect(await asRequestFor(`/${s.wl.slug}/admin/choose-plan`, () => outcome(() => spaceContext(s.wl.slug)))).toBe(`${origin}/admin/choose-plan`);
  });

  it("keeps the Zinny team on Zinny's address through support mode", async () => {
    const s = await scene();
    const agent = await makeUser("Support Sam");
    await grant(agent.id, "support_agent");
    await systemDb().insert(supportSessions).values({ staffUserId: agent.id, universityId: s.wl.id, reason: "Helping the admin", expiresAt: new Date(Date.now() + 3_600_000) });
    await signIn(agent.id);
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe("in");
  });

  it("keeps the Zinny team on Zinny's address while looking inside, and only then", async () => {
    const s = await scene();
    const agent = await makeUser("Looking Lena");
    await grant(agent.id, "support_agent");
    await signIn(agent.id, { zinny_inspect: sealCookie("inspect", [s.wl.id, agent.id], new Date(Date.now() + 30 * 60_000)) });
    // The proxy passes the method on while a look-inside cookie is present.
    browser.site = { "x-site-method": "GET" };
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe("in");
    // Deny: the same cookie in the institute admin's browser counts for nothing.
    await signIn(s.admin.id, { zinny_inspect: sealCookie("inspect", [s.wl.id, agent.id], new Date(Date.now() + 30 * 60_000)) });
    expect(await outcome(() => spaceContext(s.wl.slug))).toContain(s.host);
  });

  it("keeps the Zinny team on Zinny's address while viewing as one of its learners", async () => {
    const s = await scene();
    await signIn(team.userId, { zinny_view_as: viewAs(s.wl.id, s.learner.id, team.userId) });
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe("in");
    // Deny: the same cookie held by someone who isn't a Super Admin counts for nothing.
    await signIn(s.admin.id, { zinny_view_as: viewAs(s.wl.id, s.learner.id, team.userId) });
    expect(await outcome(() => spaceContext(s.wl.slug))).toContain(s.host);
  });

  it("keeps the Zinny team on Zinny's address while signed in as one of its people", async () => {
    const s = await scene();
    const session = await signIn(s.admin.id);
    await systemDb().update(sessions).set({ impersonatorUserId: team.userId }).where(eq(sessions.id, session.sessionId));
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe("in");
  });

  it("goes to the page they asked for, read from the request", async () => {
    const s = await scene();
    const origin = await originFor(s.wl.id, "app");
    await signIn(s.admin.id);
    expect(await asRequestFor(`/${s.wl.slug}/learn/courses?tab=done&_rsc=abc`, () => outcome(() => spaceContext(s.wl.slug)))).toBe(`${origin}/learn/courses?tab=done`);
    expect(await asRequestFor(`/${s.wl.slug}/admin/users`, () => outcome(() => spaceContext(s.wl.slug)))).toBe(`${origin}/admin/users`);
  });

  it("keeps people who only bought its courses on the marketplace", async () => {
    const s = await scene();
    await signIn(s.buyer.id);
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe("in");
    // Deny: a buyer who is also its student is one of its people.
    await grant(s.buyer.id, "student", { universityId: s.wl.id });
    expect(await outcome(() => spaceContext(s.wl.slug))).toContain(s.host);
  });

  it("stays on Zinny's address while it has no live app address", async () => {
    const s = await scene();
    await systemDb().update(tenantDomains).set({ status: "removed", isPrimary: false }).where(eq(tenantDomains.universityId, s.wl.id));
    clearSiteCache();
    await signIn(s.admin.id);
    expect(await outcome(() => spaceContext(s.wl.slug))).toBe("in");
  });

  it("reads an institute's status and mode in one query", async () => {
    const s = await scene();
    const db = systemDb();
    const select = vi.spyOn(db, "select");
    try {
      const reads = () =>
        select.mock.calls.filter(([fields]) => {
          const f = (fields ?? {}) as Record<string, unknown>;
          return f.status === universities.status || f.mode === universities.mode;
        }).length;
      // A shared institute's admin on Zinny's address.
      await signIn(s.sharedAdmin.id);
      select.mockClear();
      expect(await outcome(() => spaceContext(s.shared.slug))).toBe("in");
      expect(reads()).toBe(1);
      // A white-label institute's admin, sent on to its address.
      await signIn(s.admin.id);
      select.mockClear();
      expect(await outcome(() => spaceContext(s.wl.slug))).toContain(s.host);
      expect(reads()).toBe(1);
    } finally {
      select.mockRestore();
    }
  });

  it("leaves shared institutes exactly as they were", async () => {
    const s = await scene();
    await signIn(s.sharedAdmin.id);
    expect(await outcome(() => spaceContext(s.shared.slug))).toBe("in");
    browser.jar = null;
    expect(await outcome(() => spaceContext(s.shared.slug))).toBe(`/login?next=/${s.shared.slug}`);
    expect(await ownAddressRedirect(s.shared, `/${s.shared.slug}/admin`)).toBeNull();
  });
});

describe("an institute's bare address (SpaceHome)", () => {
  const platform: SiteContext = { kind: "platform" };
  const both: SiteContext = { kind: "institute", universityId: "00000000-0000-4000-8000-000000000001", host: "sun.localhost", purpose: "both" };
  const app: SiteContext = { ...both, purpose: "app" };

  it("sends people into their app: slug paths on Zinny's address, short ones on its own", () => {
    expect(spaceHomeTarget(platform, "sun", { isAdminUser: true, isLearner: false })).toBe("/sun/admin");
    expect(spaceHomeTarget(platform, "sun", { isAdminUser: false, isLearner: true })).toBe("/sun/learn");
    expect(spaceHomeTarget(both, "sun", { isAdminUser: true, isLearner: true })).toBe("/admin");
    expect(spaceHomeTarget(app, "sun", { isAdminUser: false, isLearner: true })).toBe("/learn");
  });

  it("never sends someone with no role back to itself", () => {
    // Zinny's address: the space picker, as before.
    expect(spaceHomeTarget(platform, "sun", { isAdminUser: false, isLearner: false })).toBe("/");
    // On an app-only address "/" is SpaceHome itself; the page says "no access here" instead.
    expect(spaceHomeTarget(app, "sun", { isAdminUser: false, isLearner: false })).toBeNull();
    expect(spaceHomeTarget(both, "sun", { isAdminUser: false, isLearner: false })).toBeNull();
  });
});

describe("hrefs().fromLegacy", () => {
  const both: SiteContext = { kind: "institute", universityId: "00000000-0000-4000-8000-000000000001", host: "sun.localhost", purpose: "both" };

  it("makes an institute's old slug paths the address's own, and leaves other paths alone", () => {
    expect(hrefsFor(both, "sun").fromLegacy("/sun/learn/x?tab=1")).toBe("/learn/x?tab=1");
    expect(hrefsFor(both, "sun").fromLegacy("/site/sun/courses/2")).toBe("/courses/2");
    expect(hrefsFor(both, "sun").fromLegacy("/join?sent=1")).toBe("/join?sent=1");
    expect(hrefsFor(both, "sun").fromLegacy("/other/learn")).toBe("/other/learn");
    // Zinny's address: unchanged.
    expect(hrefsFor({ kind: "platform" }, "sun").fromLegacy("/sun/learn/x")).toBe("/sun/learn/x");
    expect(hrefsFor({ kind: "platform" }, "sun").fromLegacy("/site/sun")).toBe("/site/sun");
  });
});
