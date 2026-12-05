/**
 * Only institutes Zinny lets sell are on the marketplace (admin redesign, part 1, spec 3.4):
 * a seller that isn't approved is missing from every buyer surface, checked on the server.
 * Home, recorded, live, the directory, the storefront, the listing page, buy now, the cart's add
 * and view, checkout, code quotes, the landing page shelf and the institute website shelf.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { sellerAccess, type SellerState } from "@/db/schema";
import { addToCart, cartView, checkoutCart } from "@/modules/marketplace/cart";
import {
  browseLive,
  browseMarketplace,
  instituteShelves,
  listingDetail,
  marketplaceDirectory,
  marketplaceInstitute,
  marketplaceInstitutes,
  quoteCode,
  startPurchase,
} from "@/modules/marketplace/service";
import { approveSeller } from "../fixtures";
import { learner, setSeller, shop } from "./helpers";

afterAll(closeDb);

type Shop = Awaited<ReturnType<typeof shop>>;
let s: Shop;

beforeAll(async () => {
  s = await shop("Surface College");
});

/** Where this institute shows on every buyer surface, as each page and action asks for it. */
async function surfaces(x: Shop, buyer: string) {
  const mine = (items: { universityId: string }[]) => items.some((i) => i.universityId === x.uni.id);
  const attempt = async (p: Promise<unknown>) => p.then(() => "ok", (e: { status?: number }) => e.status ?? "error");
  return {
    // The marketplace home asks for everything, recorded and live.
    home: mine(await browseMarketplace({ format: "all" })),
    recorded: mine(await browseMarketplace()),
    live: mine(await browseLive()),
    directory: (await marketplaceDirectory()).some((i) => i.id === x.uni.id),
    shelves: (await marketplaceInstitutes()).some((i) => i.id === x.uni.id),
    storefront: (await instituteShelves(x.uni.slug)) !== null,
    institute: (await marketplaceInstitute(x.uni.slug)) !== null,
    recordedPage: (await listingDetail(x.recorded.id, null)) !== null,
    livePage: (await listingDetail(x.live.id, buyer)) !== null,
    buyNow: await attempt(startPurchase(buyer, x.recorded.id)),
    codeQuote: await attempt(quoteCode(x.recorded.id, x.code.code)),
    cartAdd: await attempt(addToCart(buyer, x.live.id)),
    // The landing page's shelf (src/app/page.tsx) and the institute's own website (src/app/site/[uni]/page.tsx).
    landing: mine(await browseMarketplace()),
    website: (await browseMarketplace({ institute: x.uni.slug, limit: 6 })).length > 0,
  };
}

const ALL_THERE = {
  home: true,
  recorded: true,
  live: true,
  directory: true,
  shelves: true,
  storefront: true,
  institute: true,
  recordedPage: true,
  livePage: true,
  buyNow: "ok",
  codeQuote: "ok",
  cartAdd: "ok",
  landing: true,
  website: true,
};

const ALL_GONE = {
  home: false,
  recorded: false,
  live: false,
  directory: false,
  shelves: false,
  storefront: false,
  institute: false,
  recordedPage: false,
  livePage: false,
  buyNow: 404,
  codeQuote: 404,
  cartAdd: 404,
  landing: false,
  website: false,
};

describe("a seller Zinny approved", () => {
  it("is on every buyer surface", async () => {
    await approveSeller(s.uni.id);
    expect(await surfaces(s, await learner())).toEqual(ALL_THERE);
  });
});

describe("a seller that isn't approved is missing from every buyer surface", () => {
  for (const state of ["off", "applied", "paused", "declined"] as SellerState[]) {
    it(`when ${state}`, async () => {
      await setSeller(s.uni.id, state, { note: state === "paused" || state === "declined" ? "Zinny's reason for this." : null });
      expect(await surfaces(s, await learner())).toEqual(ALL_GONE);
    });
  }

  it("when it has no seller row at all (it never applied)", async () => {
    await systemDb().delete(sellerAccess).where(eq(sellerAccess.universityId, s.uni.id));
    expect(await surfaces(s, await learner())).toEqual(ALL_GONE);
  });

  it("including a cart filled while it was selling: the items drop out, and checkout can't start", async () => {
    await approveSeller(s.uni.id);
    const buyer = await learner("cart");
    await addToCart(buyer, s.recorded.id);
    await addToCart(buyer, s.live.id);
    expect((await cartView(buyer)).lines).toHaveLength(2);

    await setSeller(s.uni.id, "paused", { note: "Paused while Zinny checks refunds." });
    const view = await cartView(buyer);
    expect(view.lines).toEqual([]);
    expect(view.dropped).toBe(2);
    await expect(checkoutCart(buyer)).rejects.toMatchObject({ status: 422 });

    // Back on sale, the cart is empty: dropped items don't come back by themselves.
    await approveSeller(s.uni.id);
    expect((await cartView(buyer)).lines).toEqual([]);
  });
});

describe("seats in live batches need Zinny's live seats too", () => {
  it("hides the live batch but keeps the recordings when live seats aren't allowed", async () => {
    await approveSeller(s.uni.id, { liveAllowed: false });
    const buyer = await learner("live");
    expect((await browseMarketplace({ format: "all" })).filter((i) => i.universityId === s.uni.id).map((i) => i.kind)).toEqual(["course"]);
    expect(await browseLive()).not.toEqual(expect.arrayContaining([expect.objectContaining({ universityId: s.uni.id })]));
    expect(await listingDetail(s.live.id, buyer)).toBeNull();
    expect(await listingDetail(s.recorded.id, buyer)).not.toBeNull();
    await expect(startPurchase(buyer, s.live.id)).rejects.toMatchObject({ status: 404 });
    // The storefront and directory still show the institute: it sells its recordings.
    expect(await marketplaceInstitute(s.uni.slug)).not.toBeNull();
    await approveSeller(s.uni.id);
  });
});
