/**
 * Seeing the marketplace is not selling on it (admin redesign, part 1, spec 3.3, from the
 * review). Board / Owner and Accounts & Fees hold marketplace.view: they read the listings, the
 * sales figures, the codes and a listing's page, and every change is refused them (prices,
 * pausing and relisting, removing a live batch, codes, a new listing). A student reads none of it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import type { Actor } from "@/server/core";
import { todayIn } from "@/server/lib/dates";
import { sellerGate } from "@/modules/marketplace/gate";
import {
  createCode,
  createListing,
  getListing,
  listCodes,
  listListings,
  removeBatchListing,
  salesSummary,
  setCodeStatus,
  setListingStatus,
  updateListing,
} from "@/modules/marketplace/listings";
import { person, uniqueCode } from "../fixtures";
import { addVideo, shop } from "./helpers";

afterAll(closeDb);

type Shop = Awaited<ReturnType<typeof shop>>;
let s: Shop;
let viewers: [string, Actor][];
let student: Actor;
const today = todayIn("Asia/Kolkata");

beforeAll(async () => {
  s = await shop("Viewing College");
  viewers = [
    ["Board / Owner", await (await person("Board Bharat", "board_owner", { universityId: s.uni.id })).actor()],
    ["Accounts & Fees", await (await person("Accounts Arun", "accounts_fees", { universityId: s.uni.id })).actor()],
  ];
  student = await s.student("Student Riya");
});

describe("Board / Owner and Accounts & Fees", () => {
  it("see every listing, the sales figures, the codes and a listing's page", async () => {
    for (const [who, actor] of viewers) {
      expect((await listListings(actor)).map((l) => l.id).sort(), who).toEqual([s.recorded.id, s.live.id].sort());
      expect(await salesSummary(actor, today), who).toMatchObject({ live: 2, paused: 0 });
      expect((await listCodes(actor)).map((c) => c.id), who).toEqual([s.code.id]);
      expect(await getListing(actor, s.recorded.id), who).toMatchObject({ id: s.recorded.id, title: "Data Analytics, recorded", pricePaise: 100_000 });
      expect(await getListing(actor, s.live.id), who).toMatchObject({ id: s.live.id, batch: expect.objectContaining({ state: "on_sale" }) });
      // The pages open, unlocked, without anything to sell with.
      expect(await sellerGate(actor), who).toMatchObject({ locked: null, paused: false, canSell: false, canApply: false });
    }
  });

  it("can't change anything: prices, pausing or relisting, removing, codes, or a new listing", async () => {
    for (const [who, actor] of viewers) {
      await expect(updateListing(actor, s.recorded.id, { title: "Cheaper", description: "", pricePaise: 50_000 }), who).rejects.toMatchObject({ status: 403 });
      await expect(setListingStatus(actor, s.recorded.id, "paused"), who).rejects.toMatchObject({ status: 403 });
      await expect(setListingStatus(actor, s.live.id, "live"), who).rejects.toMatchObject({ status: 403 });
      await expect(removeBatchListing(actor, s.live.id), who).rejects.toMatchObject({ status: 403 });
      await expect(createCode(actor, { code: `NO${uniqueCode("")}`, kind: "percent", value: 10, listingId: s.recorded.id }), who).rejects.toMatchObject({ status: 403 });
      await expect(createCode(actor, { code: `ALL${uniqueCode("")}`, kind: "percent", value: 10 }), who).rejects.toMatchObject({ status: 403 });
      await expect(setCodeStatus(actor, s.code.id, "paused"), who).rejects.toMatchObject({ status: 403 });
      const lesson = await addVideo(s.uni.id, s.course.id, `Lecture for ${who}`);
      await expect(createListing(actor, { kind: "lecture", sourceId: lesson.id, title: "One lecture", description: "", pricePaise: 20_000 }), who).rejects.toMatchObject({
        status: 403,
      });
    }
    // Nothing changed.
    expect(await getListing(s.hod, s.recorded.id)).toMatchObject({ title: "Data Analytics, recorded", pricePaise: 100_000, status: "live" });
    expect(await getListing(s.hod, s.live.id)).toMatchObject({ status: "live" });
    expect((await listCodes(s.hod)).map((c) => [c.id, c.status])).toEqual([[s.code.id, "active"]]);
    expect(await listListings(s.hod)).toHaveLength(2);
  });
});

describe("a student", () => {
  it("reads none of it", async () => {
    expect(await listListings(student)).toEqual([]);
    expect(await salesSummary(student, today)).toEqual({ live: 0, liveBatches: 0, paused: 0, buyers: 0, earnedPaise: 0, earnedThisMonthPaise: 0 });
    expect(await listCodes(student)).toEqual([]);
    await expect(getListing(student, s.recorded.id)).rejects.toMatchObject({ status: 403 });
    await expect(sellerGate(student)).rejects.toMatchObject({ status: 403 });
  });
});
