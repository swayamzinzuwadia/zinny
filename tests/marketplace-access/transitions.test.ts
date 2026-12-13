/**
 * Who moves an institute between seller states (admin redesign, part 1, spec 3.1 and 3.3):
 * the institute applies and withdraws (its Institute Admin only, as themselves: never the Zinny
 * team in support mode or signed in as the admin); Zinny approves, declines, pauses, resumes,
 * ends and turns on (Super Admin only, for now). Every move is checked against where the
 * institute stands, locked, logged in its own audit log and announced.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, type SellerState } from "@/db/schema";
import { loadActor } from "@/server/actor";
import { marketplaceAccessOf, marketplaceRequestRefusal, reach, requestMarketplaceAccess, setMarketplaceAccess, type Actor } from "@/server/core";
import { enterSupportMode, exitSupportMode } from "@/server/services/support";
import { eventsOfType } from "../helpers/events";
import { cast, sellerRow, setSeller } from "./helpers";

afterAll(closeDb);

type Cast = Awaited<ReturnType<typeof cast>>;
let c: Cast;

beforeAll(async () => {
  c = await cast("Transitions U");
});

/** The institute's people who may not apply, and the Zinny team, who act outside any institute. */
const notTheInstitutesAdmin = (x: Cast): [string, Actor][] => [
  ["HOD", x.hod],
  ["Board / Owner", x.board],
  ["a student", x.student],
  ["Super Admin", x.superAdmin],
  ["Account Manager", x.accountManager],
  ["Support Agent", x.supportAgent],
  // A Zinny team member pointed at the institute holds no institute role there.
  ["Super Admin pointed at the institute", { ...x.superAdmin, universityId: x.uni.id }],
];

/** Everyone but the Super Admin, for Zinny's decisions. */
const notZinnysDecider = (x: Cast): [string, Actor][] => [
  ["Institute Admin", x.admin],
  ["HOD", x.hod],
  ["Board / Owner", x.board],
  ["a student", x.student],
  ["Account Manager", x.accountManager],
  ["Support Agent", x.supportAgent],
];

describe("the institute applies", () => {
  it("is allowed for the Institute Admin only, from Not selling", async () => {
    await setSeller(c.uni.id, "off");
    for (const [who, actor] of notTheInstitutesAdmin(c)) {
      await expect(requestMarketplaceAccess(actor, { to: "applied" }), who).rejects.toMatchObject({ status: 403 });
    }
    expect((await marketplaceAccessOf(c.uni.id)).state).toBe("off");
    const r = await requestMarketplaceAccess(c.admin, { to: "applied" });
    expect(r).toMatchObject({ from: "off", state: "applied", move: "apply" });
  });

  it("works with no row at all: no row is Not selling", async () => {
    const other = await cast("No Row U");
    expect(await sellerRow(other.uni.id)).toBeNull();
    expect((await marketplaceAccessOf(other.uni.id)).state).toBe("off");
    await expect(requestMarketplaceAccess(other.admin, { to: "applied" })).resolves.toMatchObject({ from: "off", state: "applied" });
  });

  it("is refused for the website connection's keys, their dry runs, and while viewing as someone", async () => {
    await setSeller(c.uni.id, "off");
    await expect(requestMarketplaceAccess({ ...c.admin, apiKey: { id: "k", name: "Website" } }, { to: "applied" })).rejects.toMatchObject({ status: 403 });
    await expect(requestMarketplaceAccess({ ...c.admin, dryRun: true }, { to: "applied" })).rejects.toMatchObject({ status: 403 });
    await expect(requestMarketplaceAccess({ ...c.admin, viewedBy: { userId: c.superAdmin.userId, name: "Zara" } }, { to: "applied" })).rejects.toMatchObject({ status: 403 });
    expect((await marketplaceAccessOf(c.uni.id)).state).toBe("off");
  });

  it("is refused to the Zinny team inside the institute: in support mode, or signed in as its admin", async () => {
    // Applying accepts the Zinny seller terms for the institute, so the institute does it itself (final plan 7.4).
    await setSeller(c.uni.id, "off");
    for (const [who, staff] of [
      ["Support Agent", c.supportAgent],
      ["Super Admin", c.superAdmin],
    ] as const) {
      const session = await enterSupportMode(staff, c.uni.id, "Helping them get ready to sell");
      // Support mode acts as an Institute Admin there, so only this rule stands in the way.
      const inside = await loadActor(staff.userId, c.uni.id, { session: null });
      expect(inside.supportSessionId, who).toBe(session.id);
      expect(reach(inside, "marketplace.manage", c.uni.id).all, who).toBe(true);
      for (const to of ["applied", "off"] as const) {
        await expect(requestMarketplaceAccess(inside, { to }), who).rejects.toMatchObject({ status: 403, message: expect.stringContaining("support mode") });
      }
      await exitSupportMode(staff, session.id);
    }
    const signedInAs = await loadActor(c.admin.userId, c.uni.id, { session: { userId: c.admin.userId, impersonatorUserId: c.superAdmin.userId } });
    expect(signedInAs.impersonatedBy?.userId).toBe(c.superAdmin.userId);
    await expect(requestMarketplaceAccess(signedInAs, { to: "applied" })).rejects.toMatchObject({ status: 403, message: expect.stringContaining("signed in as") });
    expect((await marketplaceAccessOf(c.uni.id)).state).toBe("off");
    expect(marketplaceRequestRefusal(c.admin)).toBeNull();
  });

  it("again after Not approved only when Zinny allowed it", async () => {
    await setSeller(c.uni.id, "declined", { mayReapply: false, note: "Not enough recordings yet." });
    await expect(requestMarketplaceAccess(c.admin, { to: "applied" })).rejects.toMatchObject({ status: 409, code: "seller_state" });
    await setSeller(c.uni.id, "declined", { mayReapply: true, note: "Not enough recordings yet." });
    const r = await requestMarketplaceAccess(c.admin, { to: "applied" });
    expect(r).toMatchObject({ from: "declined", state: "applied", note: null });
  });

  it("is refused while applied, selling or paused", async () => {
    for (const state of ["applied", "approved", "paused"] as SellerState[]) {
      await setSeller(c.uni.id, state);
      await expect(requestMarketplaceAccess(c.admin, { to: "applied" }), state).rejects.toMatchObject({ status: 409 });
      expect((await sellerRow(c.uni.id))?.state).toBe(state);
    }
  });
});

describe("the institute withdraws", () => {
  it("is allowed for the Institute Admin only, while applied", async () => {
    await setSeller(c.uni.id, "applied");
    for (const [who, actor] of notTheInstitutesAdmin(c)) {
      await expect(requestMarketplaceAccess(actor, { to: "off" }), who).rejects.toMatchObject({ status: 403 });
    }
    await expect(requestMarketplaceAccess(c.admin, { to: "off" })).resolves.toMatchObject({ from: "applied", state: "off", move: "withdraw" });
  });

  it("is refused when there's no application", async () => {
    for (const state of ["off", "approved", "paused", "declined"] as SellerState[]) {
      await setSeller(c.uni.id, state);
      await expect(requestMarketplaceAccess(c.admin, { to: "off" }), state).rejects.toMatchObject({ status: 409 });
    }
  });
});

/** Zinny's decisions: from where, to where, and what each needs. */
const DECISIONS: { move: string; from: SellerState; to: SellerState; input: Record<string, unknown> }[] = [
  { move: "approve", from: "applied", to: "approved", input: { review: "every", liveAllowed: false, note: "Welcome." } },
  { move: "decline", from: "applied", to: "declined", input: { note: "Please add recordings first.", mayReapply: true } },
  { move: "pause", from: "approved", to: "paused", input: { note: "Buyers report missing lessons." } },
  { move: "resume", from: "paused", to: "approved", input: {} },
  { move: "end", from: "approved", to: "declined", input: { note: "Repeated refund complaints.", mayReapply: false } },
  { move: "end", from: "paused", to: "declined", input: { note: "Repeated refund complaints." } },
  { move: "turn_on", from: "off", to: "approved", input: { review: "none" } },
  { move: "turn_on", from: "declined", to: "approved", input: {} },
];

describe("Zinny decides", () => {
  for (const d of DECISIONS) {
    it(`${d.move} (${d.from} to ${d.to}) is the Super Admin's alone`, async () => {
      await setSeller(c.uni.id, d.from);
      for (const [who, actor] of notZinnysDecider(c)) {
        await expect(setMarketplaceAccess(actor, c.uni.id, { to: d.to, ...d.input }), who).rejects.toMatchObject({ status: 403 });
      }
      expect((await sellerRow(c.uni.id))?.state).toBe(d.from);
      const r = await setMarketplaceAccess(c.superAdmin, c.uni.id, { to: d.to, ...d.input });
      expect(r).toMatchObject({ from: d.from, state: d.to, move: d.move });
      const row = await sellerRow(c.uni.id);
      expect(row).toMatchObject({ state: d.to, changedBy: c.superAdmin.userId });
    });
  }

  it("keeps what Zinny chose: review, live seats, the note, and whether they may apply again", async () => {
    await setSeller(c.uni.id, "applied");
    await setMarketplaceAccess(c.superAdmin, c.uni.id, { to: "approved", review: "every", liveAllowed: false, note: "  Welcome aboard.  " });
    expect(await sellerRow(c.uni.id)).toMatchObject({ state: "approved", review: "every", liveAllowed: false, note: "Welcome aboard." });
    await setMarketplaceAccess(c.superAdmin, c.uni.id, { to: "declined", note: "Ended after complaints.", mayReapply: false });
    expect(await sellerRow(c.uni.id)).toMatchObject({ state: "declined", note: "Ended after complaints.", mayReapply: false });
  });

  it("refuses moves that don't fit where the institute stands", async () => {
    const cases: [SellerState, SellerState][] = [
      ["off", "paused"],
      ["off", "declined"],
      ["applied", "paused"],
      ["approved", "approved"],
      ["paused", "paused"],
      ["declined", "paused"],
      ["approved", "applied"],
      ["approved", "off"],
    ];
    for (const [from, to] of cases) {
      await setSeller(c.uni.id, from);
      await expect(setMarketplaceAccess(c.superAdmin, c.uni.id, { to, note: "A reason that is long enough." }), `${from} to ${to}`).rejects.toMatchObject({ status: 409 });
      expect((await sellerRow(c.uni.id))?.state).toBe(from);
    }
  });

  it("needs a reason of 10 to 500 characters to decline, pause or end, and no more than 500 for a note", async () => {
    for (const [from, to] of [["applied", "declined"], ["approved", "paused"], ["approved", "declined"]] as [SellerState, SellerState][]) {
      await setSeller(c.uni.id, from);
      await expect(setMarketplaceAccess(c.superAdmin, c.uni.id, { to })).rejects.toMatchObject({ status: 422, code: "reason" });
      await expect(setMarketplaceAccess(c.superAdmin, c.uni.id, { to, note: "Too short" })).rejects.toMatchObject({ status: 422 });
      await expect(setMarketplaceAccess(c.superAdmin, c.uni.id, { to, note: "x".repeat(501) })).rejects.toMatchObject({ status: 422 });
      expect((await sellerRow(c.uni.id))?.state).toBe(from);
    }
    await setSeller(c.uni.id, "applied");
    await expect(setMarketplaceAccess(c.superAdmin, c.uni.id, { to: "approved", note: "x".repeat(501) })).rejects.toMatchObject({ status: 422 });
    await expect(setMarketplaceAccess(c.superAdmin, c.uni.id, { to: "approved", review: "sometimes" as never })).rejects.toMatchObject({ status: 422, code: "review" });
  });

  it("refuses an institute that doesn't exist", async () => {
    await expect(setMarketplaceAccess(c.superAdmin, "00000000-0000-4000-8000-000000000000", { to: "approved" })).rejects.toMatchObject({ status: 404 });
    await expect(setMarketplaceAccess(c.superAdmin, "not-an-id", { to: "approved" })).rejects.toMatchObject({ status: 404 });
  });

  it("lets only one of two decisions made at once on the same application through", async () => {
    await setSeller(c.uni.id, "applied");
    const results = await Promise.allSettled([
      setMarketplaceAccess(c.superAdmin, c.uni.id, { from: "applied", to: "approved" }),
      setMarketplaceAccess(c.superAdmin, c.uni.id, { from: "applied", to: "declined", note: "Declined at the same moment." }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected").map((r) => (r as PromiseRejectedResult).reason)).toEqual([
      expect.objectContaining({ status: 409, code: "seller_state_changed" }),
    ]);
  });

  it("refuses a decision made on a state the institute has left", async () => {
    // Zinny opened "Approve seller", but the institute withdrew meanwhile: approving now would turn selling on.
    await setSeller(c.uni.id, "off");
    await expect(setMarketplaceAccess(c.superAdmin, c.uni.id, { from: "applied", to: "approved" })).rejects.toMatchObject({ status: 409, code: "seller_state_changed" });
    expect((await sellerRow(c.uni.id))?.state).toBe("off");
  });
});

describe("every move is logged in the institute's own log and announced", () => {
  it("as the person who made it, with where it came from and where it went", async () => {
    const x = await cast("Logged U");
    await requestMarketplaceAccess(x.admin, { to: "applied" });
    await setMarketplaceAccess(x.superAdmin, x.uni.id, { to: "approved", review: "first", liveAllowed: true });
    await setMarketplaceAccess(x.superAdmin, x.uni.id, { to: "paused", note: "Buyers report missing lessons." });

    const log = await systemDb()
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.universityId, x.uni.id), eq(auditLog.action, "marketplace.access")))
      .orderBy(auditLog.at);
    expect(log.map((l) => [l.actorUserId, (l.data as Record<string, unknown>).action, (l.data as Record<string, unknown>).to])).toEqual([
      [x.admin.userId, "apply", "applied"],
      [x.superAdmin.userId, "approve", "approved"],
      [x.superAdmin.userId, "pause", "paused"],
    ]);
    expect(log[1].data).toMatchObject({ from: "applied", review: "first", liveAllowed: true });
    expect(log[2].data).toMatchObject({ from: "approved", note: "Buyers report missing lessons." });

    const events = await eventsOfType("marketplace.access_changed", x.uni.id);
    expect(events.map((e) => e.payload).reverse()).toEqual([
      { from: "off", to: "applied", note: null },
      { from: "applied", to: "approved", note: null },
      { from: "approved", to: "paused", note: "Buyers report missing lessons." },
    ]);
  });

  it("nothing is logged or announced when a move is refused", async () => {
    const x = await cast("Refused U");
    await expect(setMarketplaceAccess(x.superAdmin, x.uni.id, { to: "paused", note: "A reason that is long enough." })).rejects.toMatchObject({ status: 409 });
    await expect(requestMarketplaceAccess(x.hod, { to: "applied" })).rejects.toMatchObject({ status: 403 });
    expect(await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, x.uni.id), eq(auditLog.action, "marketplace.access")))).toEqual([]);
    expect(await eventsOfType("marketplace.access_changed", x.uni.id)).toEqual([]);
    // The refused move left no row behind either.
    expect(await sellerRow(x.uni.id)).toBeNull();
  });
});
