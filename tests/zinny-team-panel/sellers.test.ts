/**
 * What the Zinny team panel shows about selling on the marketplace (admin redesign, part 1, from
 * the review): the seller column and filter on All institutes, the Home row of applications to
 * review (only for whoever decides on sellers), and the Marketplace card on an institute's page
 * (for whoever manages institutes).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { count, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { sellerAccess, type SellerState } from "@/db/schema";
import type { Actor } from "@/server/core";
import { applyToSell, decideSeller, filterSellerRows, type ApplicationInput, type SellerRow } from "@/modules/marketplace/seller";
import { SELLER_FILTERS, instituteHref, parseInstituteQuery, queryInstitutes } from "@/modules/zinny-team-panel/components/institute-query";
import { listUniversities, sellerApplicationsToReview, sellerStateOf, type UniversityListRow } from "@/modules/zinny-team-panel/services/universities";
import { cast } from "../marketplace-access/helpers";
import { team } from "./helpers";

afterAll(closeDb);

const ANSWERS: ApplicationInput = {
  storefrontName: "Panel College",
  about: "We teach accounting, GST and Tally to shop owners and accountants in training. ".repeat(2),
  sells: "both",
  subjects: "GST, Tally",
  contactName: "Kavita Menon",
  contactPhone: "98200 55555",
  contactEmail: "kavita@panel.edu",
  agreed: true,
};

/** A row of the institutes list, as listUniversities returns it. */
const row = (name: string, sellerState: SellerState, over: Partial<UniversityListRow> = {}): UniversityListRow => ({
  id: name,
  name,
  slug: name.toLowerCase().replace(/\s+/g, "-"),
  status: "active",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  trialEndsAt: null,
  students: 0,
  staff: 0,
  plan: "standard",
  planName: "Standard",
  studentCap: null,
  staffCap: null,
  endDate: null,
  daysLeft: null,
  openAlerts: 0,
  sellerState,
  ...over,
});

describe("the seller filter on All institutes", () => {
  const all = [
    row("Asha Academy", "applied"),
    row("Bodhi College", "applied"),
    row("Chetna School", "approved"),
    row("Disha Institute", "paused"),
    row("Ekta Classes", "declined"),
    row("Falak Tutors", "off"),
    row("Gyan Kendra", "off", { status: "suspended" }),
  ];

  it("reads the seller state from the address, and ignores anything else", () => {
    for (const state of SELLER_FILTERS) expect(parseInstituteQuery({ seller: state }).seller).toBe(state);
    expect(parseInstituteQuery({ seller: "selling" }).seller).toBe("");
    expect(parseInstituteQuery({}).seller).toBe("");
    expect(instituteHref({ seller: "applied" })).toBe("/platform/institutes?seller=applied");
  });

  it("lists only the institutes in that state, and counts every state", () => {
    const toReview = queryInstitutes(all, parseInstituteQuery({ seller: "applied" }));
    expect(toReview.rows.map((r) => r.name)).toEqual(["Asha Academy", "Bodhi College"]);
    expect(toReview.matching).toBe(2);
    expect(toReview.sellers).toEqual({ applied: 2, approved: 1, paused: 1, declined: 1, off: 2 });
    expect(queryInstitutes(all, parseInstituteQuery({ seller: "off" })).rows.map((r) => r.name)).toEqual(["Falak Tutors", "Gyan Kendra"]);
    expect(queryInstitutes(all, parseInstituteQuery({})).matching).toBe(all.length);
  });

  it("counts follow the search and the other filters, but not the seller filter itself", () => {
    expect(queryInstitutes(all, parseInstituteQuery({ seller: "paused", status: "active" })).sellers).toEqual({ applied: 2, approved: 1, paused: 1, declined: 1, off: 1 });
    expect(queryInstitutes(all, parseInstituteQuery({ q: "college" })).sellers).toEqual({ applied: 1, approved: 0, paused: 0, declined: 0, off: 0 });
  });
});

describe("the search and state chips on Marketplace › Sellers", () => {
  /** A row of the Sellers list, as sellerQueue returns it. */
  const seller = (name: string, state: SellerState): SellerRow => ({
    id: name,
    name,
    slug: name.toLowerCase().replace(/\s+/g, "-"),
    status: "active",
    trial: false,
    state,
    changedAt: null,
    note: null,
    application: null,
    listings: 0,
    sales30Paise: 0,
  });
  const all = [
    seller("Demo Institute", "approved"),
    seller("Riverside College", "approved"),
    seller("Sunrise Academy", "applied"),
    seller("Demo Night School", "applied"),
    seller("Falak Tutors", "off"),
  ];

  it("count what matches the search, so each chip says what a click on it shows", () => {
    const demo = filterSellerRows(all, { state: "", q: " DEMO " });
    expect(demo.shown.map((r) => r.name)).toEqual(["Demo Institute", "Demo Night School"]);
    expect(demo.counts).toEqual({ off: 0, applied: 1, approved: 1, paused: 0, declined: 0 });
    // "All" counts the matches too; the summary line still says out of how many.
    expect([demo.matching, demo.total]).toEqual([2, 5]);
    // The web address matches as well as the name.
    expect(filterSellerRows(all, { state: "", q: "falak-tutors" }).shown.map((r) => r.name)).toEqual(["Falak Tutors"]);
  });

  it("filter by state inside the search, and keep counting every state", () => {
    const r = filterSellerRows(all, { state: "applied", q: "demo" });
    expect(r.shown.map((x) => x.name)).toEqual(["Demo Night School"]);
    expect(r.counts).toEqual({ off: 0, applied: 1, approved: 1, paused: 0, declined: 0 });
    expect(filterSellerRows(all, { state: "applied", q: "" }).counts).toEqual({ off: 1, applied: 2, approved: 2, paused: 0, declined: 0 });
  });
});

describe("the institutes list and an institute's Marketplace card", () => {
  let zara: Actor;
  let x: Awaited<ReturnType<typeof cast>>;

  beforeAll(async () => {
    zara = await team("Zara Sellers", "super_admin");
    x = await cast("Panel Seller U");
  });

  it("say Not selling for an institute with no seller row, Applied once it applies, and who decided", async () => {
    const listed = async () => (await listUniversities(zara)).find((u) => u.id === x.uni.id)!;
    expect((await listed()).sellerState).toBe("off");
    expect(await sellerStateOf(zara, x.uni.id)).toMatchObject({ state: "off", changedAt: null, changedBy: null });

    await applyToSell(x.admin, ANSWERS);
    expect((await listed()).sellerState).toBe("applied");
    expect(await sellerStateOf(zara, x.uni.id)).toMatchObject({ state: "applied", changedBy: "Admin Asha" });

    await decideSeller(zara, x.uni.id, { from: "applied", to: "approved", review: "every", liveAllowed: false, note: "Welcome." });
    expect((await listed()).sellerState).toBe("approved");
    expect(await sellerStateOf(zara, x.uni.id)).toMatchObject({ state: "approved", changedBy: "Zara Sellers", review: "every", liveAllowed: false, note: "Welcome." });
  });

  it("the Marketplace card is for whoever manages institutes", async () => {
    const manager = await team("Aman Card", "account_manager");
    await expect(sellerStateOf(manager, x.uni.id)).resolves.toMatchObject({ state: "approved" });
    for (const role of ["support_agent", "content_qa", "finance_admin"] as const) {
      await expect(sellerStateOf(await team(`Card ${role}`, role), x.uni.id), role).rejects.toMatchObject({ status: 403 });
    }
  });
});

describe("the Home row of applications to review", () => {
  it("counts the institutes waiting for a decision, for the Super Admin", async () => {
    const zara = await team("Zara Home", "super_admin");
    const before = await sellerApplicationsToReview(zara);
    const [waiting] = await systemDb().select({ n: count() }).from(sellerAccess).where(eq(sellerAccess.state, "applied"));
    expect(before).toBe(waiting.n);

    const x = await cast("Home Row U");
    await applyToSell(x.admin, ANSWERS);
    expect(await sellerApplicationsToReview(zara)).toBe(before + 1);
    await decideSeller(zara, x.uni.id, { from: "applied", to: "declined", note: "Please add a few recorded lessons first." });
    expect(await sellerApplicationsToReview(zara)).toBe(before);
  });

  it("is refused to every other Zinny role", async () => {
    for (const role of ["account_manager", "support_agent", "content_qa", "finance_admin"] as const) {
      await expect(sellerApplicationsToReview(await team(`Home ${role}`, role)), role).rejects.toMatchObject({ status: 403 });
    }
  });
});
