/**
 * The Marketplace area's pages as rendered (admin redesign, part 7, fixes from the build check):
 * links to the public marketplace lead to Zinny's address when the page is on an institute's own
 * address (which doesn't serve /marketplace), and stay short paths on Zinny's; the Top listings
 * rows on the Overview and Analytics grow into the listing's page with the same morph name as
 * Listings; Listings names each kind as the filter does and says its prices are before GST;
 * New listing says when every course is already listed, and opens a batch on this address.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { prerenderToNodeStream } from "react-dom/static.node";

const session = vi.hoisted(() => ({ current: null as null | { actor: unknown; university: unknown } }));
vi.mock("@/server/context", async (original) => ({
  ...(await original<typeof import("@/server/context")>()),
  spaceContext: async () => {
    if (!session.current) throw new Error("no session");
    return { ...session.current, isAdminUser: true, isLearner: false, isParent: false };
  },
}));
// Which address the request came to: Zinny's own, or an institute's own.
type Site = { kind: "platform" } | { kind: "institute"; universityId: string; host: string; purpose: "app" | "site" | "both" };
const site = vi.hoisted(() => ({ current: { kind: "platform" } as Site }));
vi.mock("@/server/site/context", async (original) => {
  const o = await original<typeof import("@/server/site/context")>();
  return { ...o, siteContext: async () => site.current, hrefs: async (slug: string) => o.hrefsFor(site.current, slug) };
});
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
// A server render has no view transitions: show each morph's name so the test can read it.
vi.mock("@/components/motion-client", async (original) => ({
  ...(await original<typeof import("@/components/motion-client")>()),
  Morph: ({ name, children }: { name: string; children: ReactNode }) => <span data-morph={name}>{children}</span>,
}));
// A closed More menu renders nothing: list its links so the test can read them.
vi.mock("@/components/menu", async (original) => ({
  ...(await original<typeof import("@/components/menu")>()),
  Menu: ({ items }: { items: { label: string; href?: string }[] }) => (
    <ul data-menu="">
      {items.map((i) => (
        <li key={i.label}>{i.href ? <a href={i.href}>{i.label}</a> : i.label}</li>
      ))}
    </ul>
  ),
}));
// A sheet opens on the client from the address; render its contents in place.
vi.mock("@/components/sheet", async (original) => ({
  ...(await original<typeof import("@/components/sheet")>()),
  Sheet: ({ children }: { children: ReactNode }) => <div data-sheet="">{children}</div>,
  SheetClose: () => null,
  SheetForm: ({ children }: { children: ReactNode }) => <form>{children}</form>,
}));
vi.mock("@/modules/marketplace/components/seller-motion", async (original) => ({
  ...(await original<typeof import("@/modules/marketplace/components/seller-motion")>()),
  SellerMorph: ({ children }: { children: ReactNode }) => children,
  SellerRowMotion: ({ children }: { children: ReactNode }) => children,
}));

const { closeDb } = await import("@/db/client");
const { confirmPayment } = await import("@/server/core");
const { universityBySlug } = await import("@/server/context");
const { platformOrigin } = await import("@/server/site/links");
const { morphName } = await import("@/components/motion");
const { newListingOptions } = await import("@/modules/marketplace/area");
const { startPurchase } = await import("@/modules/marketplace/service");
const { NewListingSheet, kindReadiness } = await import("@/modules/marketplace/components/listing-sheets");
const { learner, shop } = await import("../marketplace-access/helpers");

const { default: Overview } = await import("@/app/[uni]/admin/marketplace/page");
const { default: Listings } = await import("@/app/[uni]/admin/marketplace/listings/page");
const { default: ListingPage } = await import("@/app/[uni]/admin/marketplace/listings/[id]/page");
const { default: Storefront } = await import("@/app/[uni]/admin/marketplace/storefront/page");
const { default: SellerStatus } = await import("@/app/[uni]/admin/marketplace/seller/page");
const { default: Analytics } = await import("@/app/[uni]/admin/marketplace/analytics/page");

afterAll(closeDb);

type Shop = Awaited<ReturnType<typeof shop>>;
let s: Shop;

beforeAll(async () => {
  s = await shop("Pages College");
  session.current = { actor: s.admin, university: await universityBySlug(s.uni.slug) };
  const userId = await learner("pages");
  const { orderId } = await startPurchase(userId, s.recorded.id);
  await confirmPayment(s.uni.id, { orderId, gatewayPaymentId: `pay_${orderId.slice(0, 12)}` });
});

async function html(node: ReactNode) {
  const { prelude } = await prerenderToNodeStream(<>{node}</>);
  let out = "";
  for await (const chunk of prelude) out += chunk.toString();
  return out.replaceAll("<!-- -->", "").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("&quot;", '"');
}

const params = () => Promise.resolve({ uni: s.uni.slug });
const listingParams = (id: string) => Promise.resolve({ uni: s.uni.slug, id });

async function onAddress<T>(kind: "platform" | "institute", run: () => Promise<T>): Promise<T> {
  site.current = kind === "platform" ? { kind } : { kind, universityId: s.uni.id, host: "learn.pages-college.edu", purpose: "both" };
  try {
    return await run();
  } finally {
    site.current = { kind: "platform" };
  }
}

describe("links to the public marketplace", () => {
  it("lead to Zinny's address from an institute's own address", async () => {
    const zinny = platformOrigin();
    const storefront = `${zinny}/marketplace/institutes/${s.uni.slug}`;
    const pages = await onAddress("institute", async () => ({
      overview: await html(await Overview({ params: params() })),
      storefront: await html(await Storefront({ params: params() })),
      seller: await html(await SellerStatus({ params: params() })),
      listings: await html(await Listings({ params: params() })),
      listing: await html(await ListingPage({ params: listingParams(s.recorded.id) })),
    }));
    expect(pages.overview).toContain(`href="${storefront}"`);
    expect(pages.storefront).toContain(`href="${storefront}"`);
    expect(pages.seller).toContain(`href="${storefront}"`);
    expect(pages.listings).toContain(`href="${zinny}/marketplace/${s.recorded.id}"`);
    expect(pages.listing).toContain(`href="${zinny}/marketplace/${s.recorded.id}"`);
    for (const page of Object.values(pages)) expect(page).not.toMatch(/href="\/marketplace/);
  });

  it("stay short paths on Zinny's own address", async () => {
    const page = await onAddress("platform", async () => html(await Overview({ params: params() })));
    expect(page).toContain(`href="/marketplace/institutes/${s.uni.slug}"`);
  });
});

describe("Top listings", () => {
  it("grow into the listing's page on the Overview and in Analytics, by the name Listings uses, once per page", async () => {
    const name = morphName("listing", s.recorded.id);
    for (const page of [await html(await Overview({ params: params() })), await html(await Analytics({ params: params(), searchParams: Promise.resolve({ period: "30d" }) }))]) {
      expect(page.split(`data-morph="${name}"`).length - 1).toBe(1);
    }
    const listings = await html(await Listings({ params: params() }));
    expect(listings).toContain(`data-morph="${name}"`);
  });
});

describe("Listings' words", () => {
  it("names each kind as the Kind filter does, and says prices are before GST", async () => {
    const page = await html(await Listings({ params: params() }));
    expect(page).toMatch(/data-label="Kind"[^>]*><span[^>]*>Recorded course</);
    expect(page).toMatch(/data-label="Kind"[^>]*><span[^>]*>Seat in a live batch</);
    expect(page).not.toMatch(/data-label="Kind"[^>]*><span[^>]*>(Course|Live batch)</);
    expect(page).not.toContain("Price + GST");
    const gst = (await universityBySlug(s.uni.slug))!.gstEnabled;
    expect(page).toContain(gst ? "Price before GST" : ">Price<");
  });
});

describe("New listing, step 1", () => {
  it("says every course is already listed rather than asking for a video", async () => {
    const options = await newListingOptions(s.admin);
    expect(options.allCoursesListed).toBe(true);
    expect(kindReadiness(options, true).course).toEqual({ ready: false, text: "Every course with a ready video lesson is already listed." });
    const none = { ...options, sources: [], comboCourses: [], allCoursesListed: false };
    expect(kindReadiness(none, true).course.text).toBe("No course with a ready video lesson is left to list. Upload a video lesson to a course first.");
  });

  it("counts lessons ready to sell on their own, or on its own for one", () => {
    const lessons = (n: number) => ({ sources: [{ id: "c", title: "C", canSellWhole: false, lectures: Array.from({ length: n }, (_, i) => ({ id: `l${i}`, title: `L${i}` })) }], comboCourses: [], batches: [], allCoursesListed: true });
    expect(kindReadiness(lessons(1), true).lecture.text).toBe("1 video lesson is ready to sell on its own");
    expect(kindReadiness(lessons(3), true).lecture.text).toBe("3 video lessons are ready to sell on their own");
  });

  it("opens a batch that can't be listed at its address on this site", async () => {
    const options = await newListingOptions(s.admin);
    const problem = { ...(options.batches[0] ?? {}), id: "11111111-2222-4333-8444-555555555555", courseTitle: "Data Analytics", name: "Weekend", problem: "It has no class times yet." } as (typeof options.batches)[number];
    const page = await onAddress("institute", async () =>
      html(
        <NewListingSheet
          uni={s.uni.slug}
          listingsHref="/admin/marketplace/listings"
          batchesHref="/admin/products/batches"
          search={{ sheet: "new-listing", sell: "batch" }}
          options={{ ...options, batches: [problem] }}
          liveAllowed
          paused={false}
          institute="Pages College"
          gstRatePercent={18}
          timeZone="Asia/Kolkata"
        />,
      ),
    );
    expect(page).toContain(`href="/admin/products/batches/${problem.id}"`);
    expect(page).not.toContain(`/${s.uni.slug}/admin/products/batches`);
  });
});
