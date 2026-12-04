/**
 * White label, part 1, push 3: the app's chrome on short paths, and no marketplace inside a
 * white-label institute's portal.
 *
 *  - Links in the chrome come from hrefs(): short on the institute's own address, slug paths
 *    on Zinny's (unchanged there).
 *  - The learn and admin layouts never send someone with no role here to the website on an
 *    institute's address: they say this account has no access.
 *  - marketplaceVisible: false for a white-label institute; its own people get no marketplace
 *    links, buyers keep theirs (on Zinny's address).
 *  - A slug rename forgets the institute's addresses and expires its website under both slugs.
 *  - The app's not-found shows nothing of Zinny's on an institute's own address; the root one
 *    stays Zinny's and reads nothing of the request (it is in every page's tree).
 *  - Redirects built by the layouts and the core actions use the address's own paths.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { closeDb } from "@/db/client";
import { loadActor } from "@/server/actor";
import type { Actor } from "@/server/authz/engine";
import { createSession, sessionCookieName } from "@/server/auth/session";
import { ensureStudentRecordTx, markStudentLeft, systemActorFor, updateUniversity, withTenant } from "@/server/core";
import { SITE_HEADERS } from "@/server/site/hosts";
import { hrefsFor } from "@/server/site/context";
import { platformOrigin, siteAddressTag } from "@/server/site/links";
import { websiteHome } from "@/server/site/paths";
import { websiteTag } from "@/server/site/revalidate";
import { clearSiteCache } from "@/server/site/resolve";
import { siteTag } from "@/modules/website-builder/cached";
import { NoAccessHere } from "@/modules/identity/components/no-access";
import { LeftNotice } from "@/app/[uni]/learn/left-notice";
import { LibraryHomeCard } from "@/modules/marketplace/components/library";
import { learnSections } from "@/app/[uni]/learn/nav";
import { ZINNY_SHOP } from "@/app/[uni]/learn/shop";
import { grant, makeUniversity, makeUser } from "../fixtures";
import { cookieJar } from "../identity/helpers";
import { makeWhiteLabel, zinnyTeam } from "./fixtures";

const browser = vi.hoisted(() => ({
  jar: null as null | { get(name: string): { value: string } | undefined },
  site: null as null | Record<string, string>,
}));
vi.mock("next/headers", () => ({
  cookies: async () => browser.jar ?? { get: () => undefined },
  headers: async () => new Headers(browser.site ?? {}),
}));
// next/font only works inside Next's compiler.
vi.mock("@/modules/marketing/fonts", () => ({ display: { variable: "" } }));
const expired = vi.hoisted(() => [] as string[]);
vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  revalidateTag: (tag: string) => void expired.push(tag),
}));
const cleared = vi.hoisted(() => [] as unknown[]);
vi.mock("@/server/site/resolve", async (original) => {
  const real = await original<typeof import("@/server/site/resolve")>();
  return { ...real, clearSiteCache: (which?: unknown) => (cleared.push(which), real.clearSiteCache(which as never)) };
});

const { marketplaceVisible, universityById } = await import("@/server/context");
const { buyerShop, marketplaceFor } = await import("@/app/[uni]/learn/view");
const { default: LearnLayout } = await import("@/app/[uni]/learn/layout");
const { default: AdminLayout } = await import("@/app/[uni]/admin/layout");
const { default: ProfileLayout } = await import("@/app/[uni]/profile/layout");
const { LearnBottomBar, LearnTabs } = await import("@/app/[uni]/learn/nav");
const { AccountMenu } = await import("@/app/[uni]/learn/account-menu");
const { AppBaseProvider } = await import("@/components/app-base");
const { default: RootNotFound } = await import("@/app/not-found");
const { default: AppNotFound } = await import("@/app/[uni]/not-found");
const { sendParentsHome } = await import("@/app/[uni]/learn/view");

const client = { ip: "10.47.0.1", userAgent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0" };

let team: Actor;
beforeAll(async () => {
  team = await zinnyTeam();
});
beforeEach(() => {
  browser.jar = null;
  browser.site = null;
  clearSiteCache();
  expired.length = 0;
  cleared.length = 0;
});
afterAll(async () => {
  clearSiteCache();
  await closeDb();
});

function atAddress(universityId: string, host: string) {
  browser.site = { [SITE_HEADERS.university]: universityId, [SITE_HEADERS.host]: host, [SITE_HEADERS.purpose]: "both" };
}

async function signIn(userId: string) {
  const s = await createSession(userId, "password", client);
  browser.jar = cookieJar({ [sessionCookieName()]: s.token });
}

/** What a layout did: rendered an element, or where it redirected. */
async function layoutOutcome(run: () => Promise<unknown>): Promise<ReactElement | string> {
  try {
    const out = await run();
    if (!isValidElement(out)) throw new Error("The layout returned no element.");
    return out;
  } catch (e) {
    const digest = String((e as { digest?: string }).digest ?? e);
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw e;
  }
}

const params = (uni: string) => Promise.resolve({ uni });

/** Every element of this type in a layout's returned tree (not rendered: the props as given). */
function elementsOf<P>(node: unknown, type: unknown): ReactElement<P>[] {
  if (Array.isArray(node)) return node.flatMap((n) => elementsOf<P>(n, type));
  if (!isValidElement(node)) return [];
  const el = node as ReactElement<{ children?: unknown }>;
  return [...(el.type === type ? [el as unknown as ReactElement<P>] : []), ...elementsOf<P>(el.props.children, type)];
}

type TabProps = Parameters<typeof learnSections>;
/** Every link the learner chrome in this tree renders: the tabs, the tab bar and the account menu. */
function learnerHrefs(tree: ReactElement): string[] {
  const tabs = [...elementsOf<Record<string, unknown>>(tree, LearnTabs), ...elementsOf<Record<string, unknown>>(tree, LearnBottomBar)].flatMap((el) => {
    const p = el.props;
    const { primary, more } = learnSections(...([p.base, p.view, p.canShop, p.buyerLive, p.shop] as TabProps));
    return [...primary, ...more].map((i) => i.href);
  });
  const menu = elementsOf<{ links: { href: string }[] }>(tree, AccountMenu).flatMap((el) => el.props.links.map((l) => l.href));
  return [...tabs, ...menu];
}
const shown = (o: ReactElement | string) => (typeof o === "string" ? o : o.type);

describe("links in the chrome", () => {
  it("are short on the institute's own address and slug paths on Zinny's", () => {
    const own = hrefsFor({ kind: "institute", universityId: "00000000-0000-4000-8000-000000000001", host: "sun.localhost", purpose: "both" }, "sun");
    expect([own.base, own.app("/admin"), own.app("/learn"), own.app("/profile")]).toEqual(["", "/admin", "/learn", "/profile"]);
    const zinny = hrefsFor({ kind: "platform" }, "sun");
    expect([zinny.base, zinny.app("/admin"), zinny.app("/learn"), zinny.app("/profile")]).toEqual(["/sun", "/sun/admin", "/sun/learn", "/sun/profile"]);
  });

  it("send the website's not-found home to the address's own home", () => {
    // The page is cached once for both addresses; the browser's path tells which one it is on.
    expect(websiteHome("/site/sun/courses/1", "sun")).toBe("/site/sun");
    expect(websiteHome("/site/sun", "sun")).toBe("/site/sun");
    expect(websiteHome("/courses/1", "sun")).toBe("/");
    expect(websiteHome("/site/sunny/x", "sun")).toBe("/");
    expect(websiteHome("/missing", "")).toBe("/");
  });
});

describe("the learn and admin layouts, for someone with no role here", () => {
  async function nobody() {
    const wl = await makeWhiteLabel(team, "Sunrise Academy");
    const shared = await makeUniversity("Lakeside College");
    const stranger = await makeUser("No Role");
    // A role somewhere else, so the account is a real one with nothing here.
    await grant(stranger.id, "student", { universityId: shared.id });
    return { wl, shared, stranger };
  }

  it("show the no-access page on the institute's own address, never its website", async () => {
    const s = await nobody();
    atAddress(s.wl.uni.id, s.wl.address.hostname);
    await signIn(s.stranger.id);
    expect(shown(await layoutOutcome(() => LearnLayout({ children: null, params: params(s.wl.uni.slug) })))).toBe(NoAccessHere);
    expect(shown(await layoutOutcome(() => AdminLayout({ children: null, params: params(s.wl.uni.slug) })))).toBe(NoAccessHere);
  });

  it("send them on as before on Zinny's address", async () => {
    const s = await nobody();
    await signIn(s.stranger.id);
    // A shared institute where they have no role: the space picker, and from the admin panel the learner app.
    const other = await makeUniversity("Hillside School");
    expect(await layoutOutcome(() => LearnLayout({ children: null, params: params(other.slug) }))).toBe("/");
    expect(await layoutOutcome(() => AdminLayout({ children: null, params: params(other.slug) }))).toBe(`/${other.slug}/learn`);
  });

  it("send a student marked as left from the admin panel to the learner app, which tells them", async () => {
    const s = await nobody();
    const admin = await makeUser("Wl Admin");
    await grant(admin.id, "institute_admin", { universityId: s.wl.uni.id });
    const leaver = await makeUser("Wl Leaver");
    await grant(leaver.id, "student", { universityId: s.wl.uni.id });
    const sys = systemActorFor(s.wl.uni.id);
    const { student } = await withTenant(sys, (tx) => ensureStudentRecordTx(tx, sys, leaver.id, { source: "staff" }));
    await markStudentLeft(await loadActor(admin.id, s.wl.uni.id), student.id);
    atAddress(s.wl.uni.id, s.wl.address.hostname);
    await signIn(leaver.id);
    expect(await layoutOutcome(() => AdminLayout({ children: null, params: params(s.wl.uni.slug) }))).toBe("/learn");
    // The learner app shows the left notice and never sends them back to the admin panel.
    expect(shown(await layoutOutcome(() => LearnLayout({ children: null, params: params(s.wl.uni.slug) })))).toBe(LeftNotice);
  });

  it("send a learner from the admin panel to the learner app at the short path", async () => {
    const s = await nobody();
    const learner = await makeUser("Wl Student");
    await grant(learner.id, "student", { universityId: s.wl.uni.id });
    atAddress(s.wl.uni.id, s.wl.address.hostname);
    await signIn(learner.id);
    expect(await layoutOutcome(() => AdminLayout({ children: null, params: params(s.wl.uni.slug) }))).toBe("/learn");
  });
});

describe("the app's root for the error and not-found pages", () => {
  it("is the short paths' root on the institute's own address and the slug path on Zinny's", async () => {
    const wl = await makeWhiteLabel(team);
    const shared = await makeUniversity("Lakeside College");
    const admin = await makeUser("Base Admin");
    await grant(admin.id, "institute_admin", { universityId: wl.uni.id });
    await grant(admin.id, "institute_admin", { universityId: shared.id });
    await signIn(admin.id);
    const base = async (layout: typeof AdminLayout, slug: string) => {
      const tree = await layoutOutcome(() => layout({ children: null, params: params(slug) }));
      if (typeof tree === "string") throw new Error(`The layout redirected to ${tree}.`);
      expect(tree.type).toBe(AppBaseProvider);
      return (tree.props as { base: string }).base;
    };
    expect(await base(AdminLayout, shared.slug)).toBe(`/${shared.slug}`);
    atAddress(wl.uni.id, wl.address.hostname);
    expect(await base(AdminLayout, wl.uni.slug)).toBe("");
    const student = await makeUser("Base Student");
    await grant(student.id, "student", { universityId: wl.uni.id });
    await signIn(student.id);
    expect(await base(LearnLayout, wl.uni.slug)).toBe("");
    expect(await base(ProfileLayout, wl.uni.slug)).toBe("");
  });
});

describe("the marketplace inside an institute's portal", () => {
  it("shows for a shared institute and not for a white-label one", async () => {
    const shared = await makeUniversity("Lakeside College");
    const wl = await makeWhiteLabel(team);
    expect(await marketplaceVisible(shared)).toBe(true);
    expect(await marketplaceVisible(wl.uni)).toBe(false);
  });

  it("gives a white-label institute's own people no links to it, on either address", async () => {
    const wl = await makeWhiteLabel(team);
    expect(await marketplaceFor(wl.uni, "student")).toBeNull();
    expect(await marketplaceFor(wl.uni, "parent")).toBeNull();
    atAddress(wl.uni.id, wl.address.hostname);
    expect(await marketplaceFor(wl.uni, "student")).toBeNull();
    // Without them, the student's sections have no My library or Marketplace.
    const { primary, more } = learnSections("/learn", "student", false);
    expect([...primary, ...more].map((i) => i.label)).not.toContain("Marketplace");
  });

  it("hides the marketplace's learner home card inside a white-label institute's app", async () => {
    const wl = await makeWhiteLabel(team);
    const student = await makeUser("Wl Card Student");
    await grant(student.id, "student", { universityId: wl.uni.id });
    const actor = await loadActor(student.id, wl.uni.id);
    const university = (await universityById(wl.uni.id))!;
    expect(await LibraryHomeCard({ uni: wl.uni.slug, href: (p) => p, actor, university, today: "2030-01-01" })).toBeNull();
  });

  it("keeps it for a shared institute's people, as today", async () => {
    const shared = await makeUniversity("Lakeside College");
    expect(await marketplaceFor(shared, "student")).toEqual(ZINNY_SHOP);
    const { more } = learnSections("/x/learn", "student", true, false, ZINNY_SHOP);
    expect(more.slice(-2)).toEqual([
      { href: "/marketplace/library", label: "My library" },
      { href: "/marketplace", label: "Marketplace" },
    ]);
  });

  it("leaves it out of what the learn and profile layouts render for a white-label institute's student", async () => {
    const wl = await makeWhiteLabel(team);
    const student = await makeUser("Wl Nav Student");
    await grant(student.id, "student", { universityId: wl.uni.id });
    atAddress(wl.uni.id, wl.address.hostname);
    await signIn(student.id);
    for (const layout of [LearnLayout, ProfileLayout]) {
      const tree = await layoutOutcome(() => layout({ children: null, params: params(wl.uni.slug) }));
      if (typeof tree === "string") throw new Error(`The layout redirected to ${tree}.`);
      const hrefs = learnerHrefs(tree);
      expect(hrefs).toContain("/learn/timetable");
      for (const href of hrefs) expect(href).not.toContain("marketplace");
    }
  });

  it("keeps it in what the learn and profile layouts render for a shared institute's student", async () => {
    const shared = await makeUniversity("Lakeside College");
    const student = await makeUser("Shared Nav Student");
    await grant(student.id, "student", { universityId: shared.id });
    await signIn(student.id);
    for (const layout of [LearnLayout, ProfileLayout]) {
      const tree = await layoutOutcome(() => layout({ children: null, params: params(shared.slug) }));
      if (typeof tree === "string") throw new Error(`The layout redirected to ${tree}.`);
      expect(learnerHrefs(tree)).toEqual(expect.arrayContaining([`/${shared.slug}/learn/timetable`, "/marketplace/library", "/marketplace"]));
    }
  });

  it("keeps it for people who only bought there: on Zinny's address, from either address", async () => {
    const wl = await makeWhiteLabel(team);
    expect(await buyerShop(wl.uni)).toEqual(ZINNY_SHOP);
    atAddress(wl.uni.id, wl.address.hostname);
    const zinny = platformOrigin();
    expect(await buyerShop(wl.uni)).toEqual({ library: `${zinny}/marketplace/library`, browse: `${zinny}/marketplace` });
    const { primary } = learnSections("/learn", "buyer", false, false, await buyerShop(wl.uni));
    expect(primary.map((i) => i.href)).toEqual([`${zinny}/marketplace/library`, `${zinny}/marketplace`]);
  });
});

describe("a slug rename", () => {
  it("forgets the institute's addresses and expires its website under both slugs", async () => {
    const wl = await makeWhiteLabel(team);
    const renamed = `${wl.uni.slug}-new`;
    cleared.length = 0;
    await updateUniversity(team, wl.uni.id, { slug: renamed });
    expect(cleared).toContainEqual({ universityId: wl.uni.id });
    expect(expired.sort()).toEqual([siteAddressTag(wl.uni.id), siteTag(wl.uni.slug), siteTag(renamed)].sort());
  });

  it("expires nothing when the slug stays", async () => {
    const uni = await makeUniversity("Lakeside College");
    cleared.length = 0;
    await updateUniversity(team, uni.id, { name: "Lakeside College of Arts" });
    await updateUniversity(team, uni.id, { slug: uni.slug });
    expect(expired).toEqual([]);
    expect(cleared).toEqual([]);
  });

  it("names the website builder's own tag", () => {
    expect(websiteTag("sun")).toBe(siteTag("sun"));
  });
});

describe("the not-found pages", () => {
  it("show nothing of Zinny's inside an institute's app on its own address", async () => {
    const wl = await makeWhiteLabel(team, "Sunrise Academy");
    atAddress(wl.uni.id, wl.address.hostname);
    const page = renderToStaticMarkup(await AppNotFound());
    expect(page).toContain("This page isn&#x27;t here");
    expect(page).toContain('href="/"');
    expect(page).not.toMatch(/zinny/i);
    expect(page).not.toContain("/marketplace");
  });

  it("are today's page on Zinny's address, inside an institute's app and at the root", async () => {
    const today = renderToStaticMarkup(RootNotFound());
    expect(today).toContain("Zinny home");
    expect(today).toContain('href="/marketplace"');
    expect(renderToStaticMarkup(await AppNotFound())).toBe(today);
  });
});

describe("redirects to the learner home", () => {
  it("send a parent to the short path on the institute's address and the slug path on Zinny's", async () => {
    const wl = await makeWhiteLabel(team);
    const parent = await makeUser("Wl Parent");
    await grant(parent.id, "parent", { universityId: wl.uni.id });
    const actor = await loadActor(parent.id, wl.uni.id);
    expect(await layoutOutcome(() => sendParentsHome(actor, wl.uni.slug).then(() => null))).toBe(`/${wl.uni.slug}/learn`);
    atAddress(wl.uni.id, wl.address.hostname);
    expect(await layoutOutcome(() => sendParentsHome(actor, wl.uni.slug).then(() => null))).toBe("/learn");
  });
});
