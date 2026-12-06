/**
 * White label, part 1, push 3: what the chrome's client parts render, on an institute's own
 * address (the app at /learn, /admin, the website at /) and on Zinny's (slug paths, unchanged).
 * No database: the layouts' own decisions are checked in chrome.test.tsx.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

const nav = vi.hoisted(() => ({ path: "/", params: {} as Record<string, string> }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => nav.path,
  useParams: () => nav.params,
  useRouter: () => ({ push() {}, back() {}, replace() {}, refresh() {}, prefetch() {} }),
}));
// next/font only works inside Next's compiler.
vi.mock("@/modules/marketing/fonts", () => ({ display: { variable: "" } }));
// The website layout's data and chrome, for checking its root element alone.
vi.mock("@/modules/website-builder/cached", () => ({ getSite: async (slug: string) => ({ name: `Site ${slug}`, palette: { primary: "#0b5e4c" } }) }));
vi.mock("@/modules/website-builder/components/site/chrome", () => ({ SiteHeader: () => null, SiteFooter: () => null }));

const { AppBaseProvider } = await import("@/components/app-base");
const { LearnTrail } = await import("@/app/[uni]/learn/trail");
const { shortAppPath } = await import("@/server/site/paths");
const { cookieNoticeShows, PUBLIC_PAGE_ATTRIBUTE } = await import("@/modules/privacy/components/cookie-banner");
const { learnAccountLinks, learnTabProps } = await import("@/app/[uni]/learn/chrome");
const { LearnBottomBar, LearnTabs } = await import("@/app/[uni]/learn/nav");
const { ZINNY_SHOP } = await import("@/app/[uni]/learn/shop");
const { default: AdminNotFound } = await import("@/app/[uni]/admin/not-found");
const { default: AdminError } = await import("@/app/[uni]/admin/error");
const { default: LearnError } = await import("@/app/[uni]/learn/error");
const { default: RootError } = await import("@/app/error");
const { default: SiteLayout } = await import("@/app/site/[uni]/layout");

beforeEach(() => {
  nav.path = "/";
  nav.params = {};
});

const hrefsIn = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
const at = (base: string, el: ReactElement) => renderToStaticMarkup(<AppBaseProvider base={base}>{el}</AppBaseProvider>);

describe("the learner app's links", () => {
  const props = (o: { shop: typeof ZINNY_SHOP | null; base?: string }) => learnTabProps({ base: o.base ?? "/learn", view: "student", shop: o.shop, shopper: true });

  it("have no marketplace for a white-label institute's student, in the tabs, the tab bar and the account menu", () => {
    // marketplaceFor answers null inside a white-label institute's app (chrome.test.tsx).
    const tabs = props({ shop: null });
    expect(tabs.canShop).toBe(false);
    const html = renderToStaticMarkup(
      <>
        <LearnTabs {...tabs} />
        <LearnBottomBar {...tabs} />
      </>,
    );
    const menu = learnAccountLinks(tabs, { invoices: true, isAdminUser: true, profile: "/profile", admin: "/admin" }).map((l) => l.href);
    for (const href of [...hrefsIn(html), ...menu]) expect(href).not.toContain("marketplace");
    expect(hrefsIn(html)).toContain("/learn/timetable");
    expect(menu).toEqual(expect.arrayContaining(["/learn/invoices", "/profile", "/admin"]));
  });

  it("keep My library and Marketplace for a shared institute's student on Zinny's address", () => {
    const tabs = props({ shop: ZINNY_SHOP, base: "/demo/learn" });
    expect(tabs.canShop).toBe(true);
    const html = renderToStaticMarkup(<LearnTabs {...tabs} />);
    expect(hrefsIn(html)).toEqual(expect.arrayContaining(["/marketplace/library", "/marketplace"]));
    const menu = learnAccountLinks(tabs, { invoices: false, isAdminUser: false, profile: "/demo/profile", admin: "/demo/admin" });
    expect(menu.filter((l) => l.href.startsWith("/marketplace")).map((l) => l.label)).toEqual(["My library", "Marketplace"]);
  });

  it("give no marketplace to someone the marketplace itself won't let shop", () => {
    expect(learnTabProps({ base: "/demo/learn", view: "student", shop: ZINNY_SHOP, shopper: false }).canShop).toBe(false);
  });
});

describe("the error and not-found pages inside the app", () => {
  const pages = () => ({
    admin404: <AdminNotFound />,
    adminError: <AdminError error={new Error("x")} reset={() => {}} />,
    learnError: <LearnError reset={() => {}} />,
  });

  it("link to the short paths on the institute's own address", () => {
    const p = pages();
    expect(hrefsIn(at("", p.admin404))).toContain("/admin");
    expect(hrefsIn(at("", p.adminError))).toContain("/admin");
    expect(hrefsIn(at("", p.learnError))).toContain("/learn");
  });

  it("link to the slug paths on Zinny's address", () => {
    const p = pages();
    expect(hrefsIn(at("/x", p.admin404))).toContain("/x/admin");
    expect(hrefsIn(at("/x", p.adminError))).toContain("/x/admin");
    expect(hrefsIn(at("/x", p.learnError))).toContain("/x/learn");
  });
});

describe("the root error page", () => {
  it("carries no one's name or logo, and leads to this address's home", () => {
    const html = renderToStaticMarkup(<RootError error={new Error("x")} reset={() => {}} />);
    expect(html).not.toMatch(/zinny/i);
    expect(html).not.toContain("/marketplace");
    expect(hrefsIn(html)).toEqual(["/"]);
  });
});

describe("the chrome on a slug path the browser was left on", () => {
  // A server action's redirect, or an old link, can leave the browser at /<slug>/… on the
  // institute's own address: the trail and the menus still match it.
  it("reads a slug path as its short form only where the app has short paths", () => {
    expect(shortAppPath("/sun/admin/products/courses/1", "sun")).toBe("/admin/products/courses/1");
    expect(shortAppPath("/sun", "sun")).toBe("/");
    expect(shortAppPath("/admin/x", "sun")).toBe("/admin/x");
    expect(shortAppPath("/sunny/admin", "sun")).toBe("/sunny/admin");
    expect(shortAppPath("/site/sun/courses", "sun")).toBe("/site/sun/courses");
    expect(shortAppPath("/sun/admin", undefined)).toBe("/sun/admin");
  });

  // The learner app's way back (the admin panels have the shell's crumbs instead).
  const trail = (base: string) => <LearnTrail base={base} parents={[{ prefix: "/courses", href: "/courses", label: "Courses" }]} />;

  it("keeps the trail on the institute's own address", () => {
    nav.params = { uni: "sun" };
    nav.path = "/sun/learn/courses/abc";
    expect(hrefsIn(at("", trail("/learn")))).toEqual(["/learn/courses"]);
    nav.path = "/learn/courses/abc";
    expect(hrefsIn(at("", trail("/learn")))).toEqual(["/learn/courses"]);
  });

  it("is unchanged on Zinny's address", () => {
    nav.params = { uni: "sun" };
    nav.path = "/sun/learn/courses/abc";
    expect(hrefsIn(at("/sun", trail("/sun/learn")))).toEqual(["/sun/learn/courses"]);
    expect(hrefsIn(renderToStaticMarkup(trail("/sun/learn")))).toEqual(["/sun/learn/courses"]);
  });

  it("highlights the learner tab", () => {
    nav.params = { uni: "sun" };
    nav.path = "/sun/learn/timetable";
    const html = at("", <LearnTabs {...learnTabProps({ base: "/learn", view: "student", shop: null, shopper: false })} />);
    expect(html).toMatch(/aria-current="page"[^>]*href="\/learn\/timetable"|href="\/learn\/timetable"[^>]*aria-current="page"/);
  });
});

describe("the cookie notice", () => {
  it("shows on public paths, and on any path of a page marked public", () => {
    expect(cookieNoticeShows("/", false)).toBe(true);
    expect(cookieNoticeShows("/site/x/courses/1", false)).toBe(true);
    // An institute's website at its own address's root.
    expect(cookieNoticeShows("/courses/1", false)).toBe(false);
    expect(cookieNoticeShows("/courses/1", true)).toBe(true);
    expect(cookieNoticeShows("/missing-page", true)).toBe(true);
    // Signed-in pages stay without it.
    expect(cookieNoticeShows("/learn", false)).toBe(false);
  });

  it("is marked public by the website's layout, at every path", async () => {
    const el = (await SiteLayout({ children: null, params: Promise.resolve({ uni: "sun" }) })) as ReactElement<Record<string, unknown>>;
    expect(el.props[PUBLIC_PAGE_ATTRIBUTE]).toBe(true);
    expect(renderToStaticMarkup(el)).toMatch(new RegExp(`^<div ${PUBLIC_PAGE_ATTRIBUTE}=`));
  });
});

describe("the root not-found page", () => {
  // Next renders it into every page's tree: a request read there would turn every static and
  // ISR page (the institutes' websites) dynamic, and they fail in production. `next dev` and
  // these tests can't see that, so the source is checked.
  const source = (path: string) => readFileSync(fileURLToPath(new URL(`../../src/${path}`, import.meta.url)), "utf8");
  // The website's pages are ISR too; only its draft preview is per request.
  const site = (dir: string): string[] =>
    readdirSync(fileURLToPath(new URL(`../../src/${dir}`, import.meta.url)), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (e.name === "preview" ? [] : site(`${dir}/${e.name}`)) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : [],
    );
  it.each(["app/not-found.tsx", "app/layout.tsx", "components/not-found-page.tsx", ...site("app/site/[uni]")])("%s reads nothing of the request", (path) => {
    const text = source(path);
    for (const banned of ["next/headers", "@/server/site/context", "@/server/context", "@/db/", "systemDb"]) expect(text).not.toContain(banned);
  });
});

describe("the core app's server actions", () => {
  // A redirect from a server action keeps the address it names (Next follows the proxy's 308
  // on the server), so on an institute's own address it must name the short path: hrefs().
  const source = (path: string) => readFileSync(fileURLToPath(new URL(`../../src/${path}`, import.meta.url)), "utf8");
  it.each(["app/[uni]/learn/actions.ts", "app/[uni]/learn/welcome/actions.ts", "app/[uni]/admin/actions.ts", "app/[uni]/admin/daily-actions.ts", "app/[uni]/learn/view.ts"])(
    "%s redirects through hrefs(), never to a slug path",
    (path) => {
      const text = source(path);
      expect(text).not.toMatch(/redirect\(\s*`\/\$\{uni\}/);
      expect(text).not.toMatch(/next = `\/\$\{uni\}/);
    },
  );
});
