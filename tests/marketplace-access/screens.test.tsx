/**
 * What the marketplace pages say in each seller state (admin redesign, part 1, the review's
 * screen and copy findings). Nothing reads as on sale that buyers can't see: not while Zinny has
 * paused the institute, not a seat in a live batch Zinny hasn't allowed, and not a listing the
 * institute paused itself, which says when it can go back on sale. A locked page gives
 * Zinny's whole reason and says whether Zinny declined the application or ended selling. Seller
 * status keeps the application, the terms agreed to and the live seats once Zinny has decided,
 * in the institute's own words, and the paused screen says it once; Zinny's page says "they" and
 * "To review". Locked buttons keep their icons, choices inside a card are plain rows, and the
 * dashboard offers people only what they can do.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { eq } from "drizzle-orm";
import { prerenderToNodeStream } from "react-dom/static.node";
import type { UniversityLite } from "@/contracts/core";
import { closeDb, systemDb } from "@/db/client";
import { batches } from "@/db/schema";
import { marketplaceAccessOf, type Actor } from "@/server/core";
import { todayIn } from "@/server/lib/dates";
import { NO_LIVE_SEATS_REASON, OFF_SALE_NOTE, STATE_NOTE, offSaleBecause, putOnSaleRefusal, whereListingStands } from "@/modules/marketplace/components/admin";
import { marketplaceMonthLines } from "@/modules/marketplace/components/dashboard-card";
import { PAUSED_REASON, RadioRows } from "@/modules/marketplace/components/seller";
import { salesSummary, setListingStatus } from "@/modules/marketplace/listings";
import { applyToSell, decideSeller, type ApplicationInput } from "@/modules/marketplace/seller";
import { person } from "../fixtures";
import { cast, setSeller, shop } from "./helpers";

// The pages read the signed-in person from the session; tests hand them an actor directly.
const session = vi.hoisted(() => ({ current: null as null | { actor: unknown; university: unknown } }));
vi.mock("@/server/context", async (original) => ({
  ...(await original<typeof import("@/server/context")>()),
  spaceContext: async () => {
    if (!session.current) throw new Error("no session");
    return { ...session.current, isAdminUser: true, isLearner: false, isParent: false };
  },
  platformContext: async () => {
    if (!session.current) throw new Error("no session");
    return session.current.actor;
  },
}));
// The area's lists hold small browser parts (filter bar, table, menus) that ask for the router; a server render has none.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
// React in tests has no ViewTransition (Next ships its own build): the row-to-page morphs render their children.
vi.mock("@/modules/marketplace/components/seller-motion", async (original) => ({
  ...(await original<typeof import("@/modules/marketplace/components/seller-motion")>()),
  SellerMorph: ({ children }: { children: ReactNode }) => children,
  SellerRowMotion: ({ children }: { children: ReactNode }) => children,
}));

const { universityBySlug } = await import("@/server/context");
const { default: MarketplaceLayout } = await import("@/app/[uni]/admin/marketplace/layout");
const { default: Listings } = await import("@/app/[uni]/admin/marketplace/listings/page");
const { default: Orders } = await import("@/app/[uni]/admin/marketplace/orders/page");
const { default: Codes } = await import("@/app/[uni]/admin/marketplace/codes/page");
const { default: ListingPage } = await import("@/app/[uni]/admin/marketplace/listings/[id]/page");
const { default: SellerStatus } = await import("@/app/[uni]/admin/marketplace/seller/page");
const { default: ZinnySeller } = await import("@/app/platform/marketplace/sellers/[universityId]/page");
const { marketplaceCourseLines } = await import("@/modules/marketplace/components/course-summary");

afterAll(closeDb);

const ANSWERS: ApplicationInput = {
  storefrontName: "Screens College",
  about: "We teach accounting, GST and Tally to shop owners and accountants in training. ".repeat(2),
  sells: "recorded",
  subjects: "GST, Tally",
  contactName: "Kavita Menon",
  contactPhone: "98200 55555",
  contactEmail: "kavita@screens.edu",
  agreed: true,
};

const PAUSE = "Buyers report missing lessons in two courses";

async function html(node: ReactNode) {
  const { prelude } = await prerenderToNodeStream(<>{node}</>);
  let out = "";
  for await (const chunk of prelude) out += chunk.toString();
  return out.replaceAll("<!-- -->", "").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("&quot;", '"');
}

/** Renders a page as this person, signed in at this institute. */
async function as(actor: Actor, university: UniversityLite | null, render: () => Promise<ReactNode>) {
  session.current = { actor, university };
  try {
    return await html(await render());
  } finally {
    session.current = null;
  }
}

const count = (page: string, text: string) => page.split(text).length - 1;
/** Every disabled button on the page, as HTML. */
const disabledButtons = (page: string) => page.match(/<button[^>]*disabled=""[^>]*>.*?<\/button>/g) ?? [];

type Shop = Awaited<ReturnType<typeof shop>>;
let s: Shop;
let shopUni: UniversityLite;
const params = () => Promise.resolve({ uni: s.uni.slug });

beforeAll(async () => {
  s = await shop("Screens College");
  shopUni = (await universityBySlug(s.uni.slug))!;
});

describe("while Zinny has paused the institute's selling", () => {
  beforeAll(async () => {
    await setSeller(s.uni.id, "paused", { note: PAUSE });
    // A closed batch: Selling, its listing would say why it left the marketplace on its own.
    await systemDb().update(batches).set({ status: "closed" }).where(eq(batches.id, s.batch.id));
  });
  afterAll(async () => {
    await systemDb().update(batches).set({ status: "open" }).where(eq(batches.id, s.batch.id));
  });

  it("Listings shows every listing Off sale, with no note that says otherwise, and its locked buttons keep their icons", async () => {
    const page = await as(s.hod, shopUni, () => Listings({ params: params() }));
    expect(count(page, 'truncate">Off sale')).toBe(2);
    expect(page).not.toContain('truncate">On sale<');
    expect(page).not.toContain(STATE_NOTE.closed);
    // Nothing new can go on sale: the New listing sheet isn't offered (part 7), and any locked button keeps its icon.
    expect(page).not.toContain("sheet=new-listing");
    for (const b of disabledButtons(page)) expect(b, b).toContain("<svg");
  });

  it("a listing's page says it is off the marketplace until selling resumes", async () => {
    for (const id of [s.live.id, s.recorded.id]) {
      const page = await as(s.hod, shopUni, () => ListingPage({ params: Promise.resolve({ uni: s.uni.slug, id }) }));
      expect(page).toContain("Off the marketplace while Zinny has paused your selling. Your changes show when selling resumes.");
      expect(page).not.toContain("Changes show on the marketplace straight away");
      expect(page).toContain('truncate">Off sale');
      expect(page).not.toContain(STATE_NOTE.closed);
      expect(page).not.toContain("See this listing on the marketplace");
    }
  });

  it("the course's Marketplace line says so, and points to the listings rather than selling", async () => {
    const lines = await marketplaceCourseLines({
      uni: s.uni.slug,
      actor: s.hod,
      course: { id: s.course.id, title: s.course.title, departmentId: s.dept.id, programId: null, status: "published", certificateEnabled: false, pricePaise: 500_000 },
      href: (p) => `/${s.uni.slug}${p}`,
      university: shopUni,
      target: { universityId: s.uni.id, departmentIds: [s.dept.id] },
    });
    expect(lines).toEqual([expect.objectContaining({ key: "marketplace", value: "2 listings, off sale", hint: "Zinny has paused your selling.", link: "See listings" })]);
  });

  it("says it once: the banner explains the pause with Zinny's reason, and Seller status only says since when", async () => {
    const banner = await as(s.admin, shopUni, async () => MarketplaceLayout({ children: <p>Seller status</p>, params: params() }));
    expect(banner).toContain("Zinny paused your selling, so your listings are off the marketplace and nothing new can go on sale.");
    expect(banner).toContain(PAUSE);
    expect(banner).not.toContain("paused your selling on");
    const page = await as(s.admin, shopUni, () => SellerStatus({ params: params(), searchParams: Promise.resolve({}) }));
    expect(count(page, "Paused since")).toBe(1);
    expect(page).not.toContain("off the marketplace");
    expect(page).not.toContain(PAUSE);
  });

  it("nothing can go back on sale, and a listing the institute paused itself still says Paused", () => {
    expect(putOnSaleRefusal({ paused: true, access: { liveAllowed: true } }, "course")).toBe(PAUSED_REASON);
    expect(offSaleBecause({ paused: true, access: { liveAllowed: true } }, { kind: "course", status: "live" })).toBe("paused");
    // A listing the institute paused itself says Paused, as it would while Selling.
    expect(offSaleBecause({ paused: true, access: { liveAllowed: true } }, { kind: "course", status: "paused" })).toBeNull();
  });
});

describe("while Zinny doesn't allow seats in live batches", () => {
  beforeAll(async () => {
    await setSeller(s.uni.id, "approved", { liveAllowed: false });
  });

  it("a seat in a live batch reads Off sale, with the reason, and leaves the On sale figure", async () => {
    const page = await as(s.hod, shopUni, () => Listings({ params: params() }));
    expect(count(page, 'truncate">Off sale')).toBe(1);
    expect(count(page, 'truncate">On sale<')).toBe(1);
    expect(page).toContain("Off sale: live seats not allowed");
    expect(await salesSummary(s.admin, todayIn("Asia/Kolkata"))).toMatchObject({ live: 2, liveBatches: 1 });

    const listing = await as(s.hod, shopUni, () => ListingPage({ params: Promise.resolve({ uni: s.uni.slug, id: s.live.id }) }));
    expect(listing).toContain('truncate">Off sale');
    expect(listing).not.toContain("See this listing on the marketplace");

    const status = await as(s.admin, shopUni, () => SellerStatus({ params: params(), searchParams: Promise.resolve({}) }));
    expect(status).toContain("Recordings only: Zinny hasn't allowed seats in live batches");
    expect(status).toContain("1 live batch off sale");
  });

  it("refuses putting a seat in a live batch back on sale, but not a recording", () => {
    const selling = { paused: false, access: { liveAllowed: false } };
    expect(offSaleBecause(selling, { kind: "batch", status: "live" })).toBe("no_live_seats");
    expect(offSaleBecause(selling, { kind: "course", status: "live" })).toBeNull();
    expect(putOnSaleRefusal(selling, "batch")).toBe(NO_LIVE_SEATS_REASON);
    expect(putOnSaleRefusal(selling, "lecture")).toBeNull();
  });
});

describe("a listing the institute paused itself", () => {
  const STRAIGHT_AWAY = "Changes show on the marketplace straight away";
  let p: Shop;
  let pUni: UniversityLite;
  const listingPage = (id: string) => as(p.hod, pUni, () => ListingPage({ params: Promise.resolve({ uni: p.uni.slug, id }) }));

  beforeAll(async () => {
    p = await shop("Self Paused College");
    pUni = (await universityBySlug(p.uni.slug))!;
    for (const l of [p.recorded, p.live]) await setListingStatus(p.hod, l.id, "paused");
  });

  it("says when it can go back on sale while Zinny's decision keeps it off, never that changes show straight away", async () => {
    await setSeller(p.uni.id, "paused", { note: PAUSE });
    for (const id of [p.recorded.id, p.live.id]) {
      const page = await listingPage(id);
      expect(page, id).not.toContain(STRAIGHT_AWAY);
      expect(page, id).toContain("Paused by you. It can go back on sale once Zinny resumes your selling.");
    }
    expect(disabledButtons(await listingPage(p.live.id)).join()).toContain("Put back on sale");

    // Selling again, without seats in live batches: the batch can't go back on sale, a recording can.
    await setSeller(p.uni.id, "approved", { liveAllowed: false });
    const batch = await listingPage(p.live.id);
    expect(batch).not.toContain(STRAIGHT_AWAY);
    expect(batch).toContain("Paused by you. It can't go back on sale: Zinny hasn't allowed seats in live batches for your institute.");
    expect(disabledButtons(batch).join()).toContain("Put back on sale");
    const recording = await listingPage(p.recorded.id);
    expect(recording).not.toContain(STRAIGHT_AWAY);
    expect(recording).toContain("Paused by you, so buyers can't see it. Changes show on the marketplace once it's back on sale.");
  });

  it("says changes show straight away only once it is back on sale", async () => {
    await setSeller(p.uni.id, "approved");
    const paused = await listingPage(p.live.id);
    expect(paused).toContain("Paused by you, so buyers can't see it.");
    expect(disabledButtons(paused)).toEqual([]);
    await setListingStatus(p.hod, p.live.id, "live");
    expect(await listingPage(p.live.id)).toContain(`${STRAIGHT_AWAY}. People who already bought a seat keep it.`);

    // Live, but its batch closed, so it left the marketplace on its own: the note says why.
    await systemDb().update(batches).set({ status: "closed" }).where(eq(batches.id, p.batch.id));
    try {
      const closed = await listingPage(p.live.id);
      expect(closed).not.toContain(STRAIGHT_AWAY);
      expect(closed).toContain("Changes show on the marketplace once it's back on sale.");
      expect(closed).toContain(STATE_NOTE.closed);
    } finally {
      await systemDb().update(batches).set({ status: "open" }).where(eq(batches.id, p.batch.id));
    }
  });

  it("in words, for each seller state", () => {
    const selling = (paused: boolean, liveAllowed = true) => ({ paused, access: { liveAllowed } });
    const pausedBatch = { kind: "batch" as const, status: "paused" as const, batch: { state: "paused" as const } };
    expect(whereListingStands(selling(true), pausedBatch)).toMatch(/^Paused by you\. It can go back on sale once Zinny resumes/);
    expect(whereListingStands(selling(false, false), pausedBatch)).toMatch(/^Paused by you\. It can't go back on sale: Zinny hasn't allowed seats/);
    expect(whereListingStands(selling(false), pausedBatch)).toMatch(/^Paused by you, so buyers can't see it\./);
    expect(whereListingStands(selling(false, false), { kind: "course", status: "paused" })).toMatch(/^Paused by you, so buyers can't see it\./);
    expect(whereListingStands(selling(true), { kind: "course", status: "live" })).toBe(OFF_SALE_NOTE.paused);
    expect(whereListingStands(selling(false, false), { kind: "batch", status: "live", batch: { state: "on_sale" } })).toBe(OFF_SALE_NOTE.no_live_seats);
    expect(whereListingStands(selling(false, false), { kind: "combo", status: "live" })).toBe(`${STRAIGHT_AWAY}.`);
    expect(whereListingStands(selling(false), { kind: "batch", status: "live", batch: { state: "full" } })).toBe(`${STRAIGHT_AWAY}.`);
    expect(whereListingStands(selling(false), { kind: "batch", status: "live", batch: { state: "ended" } })).toBe("Changes show on the marketplace once it's back on sale.");
  });
});

describe("a page locked because Zinny said no", () => {
  type Cast = Awaited<ReturnType<typeof cast>>;
  let c: Cast;
  let uni: UniversityLite;
  // Longer than two lines of the locked panel: shown whole, never cut short.
  const LONG =
    "Two of your recorded courses have lessons with no video, and buyers of Data Analytics wrote that the live batch started a week late without notice. " +
    "Fix the missing lessons, tell your buyers what changed and when the next batch starts, add your GSTIN under Settings, and then apply again. " +
    "We will look at it within three working days of your new application.";

  beforeAll(async () => {
    c = await cast("Locked U");
    uni = (await universityBySlug(c.uni.slug))!;
    await applyToSell(c.admin, ANSWERS);
  });

  it("gives Zinny's whole reason, however long, and says Zinny didn't approve", async () => {
    expect(LONG.length).toBeGreaterThan(300);
    await decideSeller(c.superAdmin, c.uni.id, { from: "applied", to: "declined", note: LONG });
    const page = await as(c.admin, uni, () => Listings({ params: Promise.resolve({ uni: c.uni.slug }) }));
    expect(page).toContain("Zinny didn't approve your institute to sell.");
    expect(page).toContain(LONG);
    expect(page).not.toContain("line-clamp");
    expect(page).not.toContain("ended your selling");
  });

  it("says Zinny ended the selling, once it did, on every locked page", async () => {
    await decideSeller(c.superAdmin, c.uni.id, { from: "declined", to: "approved" });
    const ENDED = "Ending selling while we check the refunds your buyers asked for.";
    await decideSeller(c.superAdmin, c.uni.id, { from: "approved", to: "declined", note: ENDED, confirm: c.uni.slug });
    expect(await marketplaceAccessOf(c.uni.id)).toMatchObject({ state: "declined", ended: true });
    for (const [name, render] of [
      ["Listings", () => Listings({ params: Promise.resolve({ uni: c.uni.slug }) })],
      ["Orders", () => Orders({ params: Promise.resolve({ uni: c.uni.slug }) })],
      ["Codes", () => Codes({ params: Promise.resolve({ uni: c.uni.slug }) })],
    ] as const) {
      const page = await as(c.admin, uni, render);
      expect(page, name).toContain("Zinny ended your selling.");
      expect(page, name).toContain(ENDED);
      expect(page, name).not.toContain("didn't approve");
    }
    // Applying again and being declined is a decline again.
    await applyToSell(c.admin, ANSWERS);
    await decideSeller(c.superAdmin, c.uni.id, { from: "applied", to: "declined", note: "Not yet, add a recorded course first." });
    expect(await marketplaceAccessOf(c.uni.id)).toMatchObject({ state: "declined", ended: false });
  });
});

describe("Seller status once Zinny has decided, and Zinny's own page", () => {
  type Cast = Awaited<ReturnType<typeof cast>>;
  let c: Cast;
  let uni: UniversityLite;
  const status = () => as(c.admin, uni, () => SellerStatus({ params: Promise.resolve({ uni: c.uni.slug }), searchParams: Promise.resolve({}) }));

  beforeAll(async () => {
    c = await cast("Status U");
    uni = (await universityBySlug(c.uni.slug))!;
    await applyToSell(c.admin, ANSWERS);
  });

  it("keep the application and the seller terms agreed to, in the institute's own words, with whether live seats are allowed", async () => {
    await decideSeller(c.superAdmin, c.uni.id, { from: "applied", to: "approved", liveAllowed: false });
    const pausing = "Paused while we check two lessons with no video.";
    const steps: [string, () => Promise<unknown>][] = [
      ["Selling since", async () => undefined],
      ["Paused since", () => decideSeller(c.superAdmin, c.uni.id, { from: "approved", to: "paused", note: pausing, confirm: c.uni.slug })],
      ["Zinny ended your selling", () => decideSeller(c.superAdmin, c.uni.id, { from: "paused", to: "declined", note: "Ended after refund complaints.", confirm: c.uni.slug })],
    ];
    for (const [title, decide] of steps) {
      await decide();
      const page = await status();
      expect(page, title).toContain(title);
      expect(page, title).toContain("Your application");
      expect(page, title).toContain("About your institute");
      expect(page, title).toContain("What you'll sell");
      expect(page, title).toMatch(/Seller terms<\/dt><dd[^>]*>Agreed, version \d{4}-\d{2}/);
      expect(page, title).not.toContain("What they'll sell");
      if (title !== "Zinny ended your selling") expect(page, title).toContain("Recordings only: Zinny hasn't allowed seats in live batches");
    }
  });

  it("Zinny's page reads the answers as Zinny's, and says To review for an application waiting", async () => {
    await applyToSell(c.admin, ANSWERS);
    const page = await as(c.superAdmin, null, () =>
      ZinnySeller({ params: Promise.resolve({ universityId: c.uni.id }), searchParams: Promise.resolve({}) }),
    );
    expect(page).toContain("About the institute");
    expect(page).toContain("What they'll sell");
    expect(page).not.toContain("About your institute");
    expect(page).toMatch(/Seller state<\/dt><dd[^>]*>To review<\/dd>/);
    // The top bar's back button and trail lead back to the list: no third way back on the page.
    expect(page).not.toContain("All sellers");
  });
});

describe("the dashboard's This month line", () => {
  const line = async (actor: Actor, university: UniversityLite) =>
    (await marketplaceMonthLines({ uni: university.slug, actor, university, today: todayIn("Asia/Kolkata"), href: (p) => `/${university.slug}${p}` }))[0];

  it("offers to manage listings only to people who sell, and to see them to people who see sales", async () => {
    await setSeller(s.uni.id, "approved");
    const board = await (await person("Board Bharat", "board_owner", { universityId: s.uni.id })).actor();
    const accounts = await (await person("Accounts Arun", "accounts_fees", { universityId: s.uni.id })).actor();
    expect(await line(s.hod, shopUni)).toMatchObject({ link: "Manage listings", href: `/${s.uni.slug}/admin/marketplace` });
    for (const who of [board, accounts]) expect(await line(who, shopUni)).toMatchObject({ link: "See listings" });
  });

  it("offers to list something only while the institute may, and says why nothing is on sale while paused", async () => {
    const c = await cast("Month U");
    const uni = (await universityBySlug(c.uni.slug))!;
    await setSeller(c.uni.id, "approved");
    expect(await line(c.admin, uni)).toMatchObject({ value: "None", hint: "Nothing on sale yet", link: "List something" });
    expect(await line(c.board, uni)).toMatchObject({ link: "See listings" });
    await setSeller(c.uni.id, "paused", { note: PAUSE });
    expect(await line(c.admin, uni)).toMatchObject({ value: "None", hint: "Zinny has paused your selling", link: "See listings" });
  });
});

describe("a form inside a card", () => {
  it("offers its choices as plain rows, never as boxes of their own", async () => {
    const rows = await html(
      <RadioRows
        name="review"
        defaultValue="first"
        options={[
          { value: "first", label: "Zinny reviews the first listing", hint: "Recommended" },
          { value: "none", label: "No review" },
        ]}
      />,
    );
    expect(count(rows, 'type="radio"')).toBe(2);
    expect(rows).toContain("Recommended");
    expect(rows).not.toMatch(/border|rounded|bg-/);
  });
});
