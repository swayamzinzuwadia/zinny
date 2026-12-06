/**
 * Zinny's reasons are for the institute's own marketplace people (admin redesign, part 1, from
 * the review). The paused banner and the gate every marketplace page opens with check that the
 * person may see the institute's marketplace area (marketplace.view or marketplace.manage
 * there) before they say anything about its seller state. Another institute's admin, a
 * marketplace learner, a student and staff without marketplace access get no state and no
 * reason, from the services or from the pages, even when the admin layout is skipped.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { prerenderToNodeStream } from "react-dom/static.node";
import type { UniversityLite } from "@/contracts/core";
import { closeDb } from "@/db/client";
import { loadActor } from "@/server/actor";
import type { Actor } from "@/server/core";
import { sellerBanner, sellerGate } from "@/modules/marketplace/gate";
import { person } from "../fixtures";
import { cast, learner, setSeller } from "./helpers";

// The pages read the signed-in person from the session; tests hand them an actor directly.
const session = vi.hoisted(() => ({ current: null as null | { actor: unknown; university: unknown } }));
vi.mock("@/server/context", async (original) => ({
  ...(await original<typeof import("@/server/context")>()),
  spaceContext: async () => {
    if (!session.current) throw new Error("no session");
    return { ...session.current, isAdminUser: true, isLearner: false, isParent: false };
  },
}));

const { universityBySlug } = await import("@/server/context");
const { default: MarketplaceLayout } = await import("@/app/[uni]/admin/marketplace/layout");
// Every page of the Marketplace area (admin redesign, part 7) checks for itself.
const { default: Overview } = await import("@/app/[uni]/admin/marketplace/page");
const { default: Listings } = await import("@/app/[uni]/admin/marketplace/listings/page");
const { default: Codes } = await import("@/app/[uni]/admin/marketplace/codes/page");
const { default: ListingPage } = await import("@/app/[uni]/admin/marketplace/listings/[id]/page");
const { default: Orders } = await import("@/app/[uni]/admin/marketplace/orders/page");
const { default: Buyers } = await import("@/app/[uni]/admin/marketplace/buyers/page");
const { default: Analytics } = await import("@/app/[uni]/admin/marketplace/analytics/page");
const { default: Storefront } = await import("@/app/[uni]/admin/marketplace/storefront/page");

afterAll(closeDb);

const REASON = "Buyers report missing lessons in two courses";

type Cast = Awaited<ReturnType<typeof cast>>;
let c: Cast;
let university: UniversityLite;
/** Everyone who may not see this institute's marketplace area. */
let outsiders: [string, Actor][];

beforeAll(async () => {
  c = await cast("Gate U");
  university = (await universityBySlug(c.uni.slug))!;
  const elsewhere = await cast("Elsewhere U");
  const faculty = await (await person("Faculty Farah", "permanent_faculty", { universityId: c.uni.id, departmentId: c.dept.id })).actor();
  outsiders = [
    // Signed in, then opening this institute's address: no role here at all.
    ["another institute's admin", await loadActor(elsewhere.admin.userId, c.uni.id)],
    ["a marketplace learner", await loadActor(await learner("gate"), c.uni.id)],
    ["a student", c.student],
    ["faculty", faculty],
  ];
});

async function html(node: ReactNode) {
  const { prelude } = await prerenderToNodeStream(<>{node}</>);
  let out = "";
  for await (const chunk of prelude) out += chunk.toString();
  return out.replaceAll("<!-- -->", "").replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
}

const params = () => Promise.resolve({ uni: c.uni.slug });

async function asPerson<T>(actor: Actor, fn: () => Promise<T>): Promise<T> {
  session.current = { actor, university };
  try {
    return await fn();
  } finally {
    session.current = null;
  }
}

describe("the services", () => {
  it("tell the institute's marketplace people about a pause, with Zinny's reason", async () => {
    await setSeller(c.uni.id, "paused", { note: REASON });
    for (const [who, actor] of [
      ["Institute Admin", c.admin],
      ["HOD", c.hod],
      ["Board / Owner", c.board],
      ["Accounts & Fees", c.accounts],
    ] as const) {
      expect(await sellerBanner(actor), who).toMatchObject({ note: REASON });
      expect(await sellerGate(actor), who).toMatchObject({ paused: true, access: { note: REASON } });
    }
  });

  it("say nothing to anyone else: no banner, and the gate is refused", async () => {
    for (const [state, note] of [
      ["paused", REASON],
      ["declined", "Your recordings had no sound"],
    ] as const) {
      await setSeller(c.uni.id, state, { note });
      for (const [who, actor] of outsiders) {
        expect(await sellerBanner(actor), `${who}, ${state}`).toBeNull();
        await expect(sellerGate(actor), `${who}, ${state}`).rejects.toMatchObject({ status: 403 });
      }
    }
  });
});

describe("the pages", () => {
  it("show the paused banner, with the reason, to the institute's own marketplace people", async () => {
    await setSeller(c.uni.id, "paused", { note: REASON });
    const page = await asPerson(c.board, async () => html(await MarketplaceLayout({ children: <p>Listings</p>, params: params() })));
    expect(page).toContain("Zinny paused your selling, so your listings are off the marketplace");
    expect(page).toContain(REASON);
  });

  it("show no banner, state or reason to anyone else, layout or not", async () => {
    for (const [state, note] of [
      ["paused", REASON],
      ["declined", "Your recordings had no sound"],
    ] as const) {
      await setSeller(c.uni.id, state, { note });
      for (const [who, actor] of outsiders) {
        const layout = await asPerson(actor, async () => html(await MarketplaceLayout({ children: <p>Listings</p>, params: params() })));
        expect(layout, `${who}, ${state}`).not.toContain(note);
        expect(layout, `${who}, ${state}`).not.toContain("Zinny paused");
        // Each page checks for itself: a request can skip the layouts above it.
        for (const [name, render] of [
          ["Overview", async () => Overview({ params: params() })],
          ["Listings", async () => Listings({ params: params() })],
          ["Codes", async () => Codes({ params: params() })],
          ["Orders", async () => Orders({ params: params() })],
          ["Buyers", async () => Buyers({ params: params() })],
          ["Analytics", async () => Analytics({ params: params() })],
          ["Storefront", async () => Storefront({ params: params() })],
          ["a listing", async () => ListingPage({ params: Promise.resolve({ uni: c.uni.slug, id: "00000000-0000-4000-8000-000000000000" }) })],
        ] as const) {
          const page = await asPerson(actor, async () => html(await render()));
          expect(page, `${who}, ${state}, ${name}`).toContain("You don't have access to the marketplace");
          expect(page, `${who}, ${state}, ${name}`).not.toContain(note);
          expect(page, `${who}, ${state}, ${name}`).not.toContain("Selling isn't on");
        }
      }
    }
  });
});
