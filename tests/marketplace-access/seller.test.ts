/**
 * The application to sell and the pages that read it (admin redesign, part 1, spec 3.5 and 3.6):
 * applying saves the answers and moves the institute to Applied; they can be changed until Zinny
 * decides, or withdrawn; Zinny's decision closes the application. The institute's Seller status
 * is for anyone who sees the marketplace there; Zinny's queue and seller page are the Super Admin's.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { mktSellerApplications } from "@/modules/marketplace/schema";
import {
  applyToSell,
  canApplyToSell,
  cleanApplication,
  decideSeller,
  sellerDetail,
  sellerQueue,
  sellerStatus,
  updateApplication,
  withdrawApplication,
  type ApplicationInput,
} from "@/modules/marketplace/seller";
import { loadActor } from "@/server/actor";
import { marketplaceAccessOf } from "@/server/core";
import { enterSupportMode, exitSupportMode } from "@/server/services/support";
import { cast, sellerRow, setSeller } from "./helpers";

afterAll(closeDb);

const ANSWERS: ApplicationInput = {
  storefrontName: "  Riverside   College ",
  about: "We teach accounting, GST and Tally to shop owners and accountants in training. ".repeat(2),
  sells: "both",
  subjects: "GST, Tally, gst , Bookkeeping",
  contactName: "Kavita Menon",
  contactPhone: "98200 55555",
  contactEmail: "Kavita@Riverside.EDU",
  agreed: true,
};

type Cast = Awaited<ReturnType<typeof cast>>;
let c: Cast;

beforeAll(async () => {
  c = await cast("Application U");
});

const applications = (universityId: string) => systemDb().select().from(mktSellerApplications).where(eq(mktSellerApplications.universityId, universityId)).orderBy(mktSellerApplications.submittedAt);

describe("the answers", () => {
  it("are tidied: names trimmed, subjects split and deduplicated, the email in lower case", () => {
    expect(cleanApplication(ANSWERS)).toMatchObject({
      storefrontName: "Riverside College",
      subjects: ["GST", "Tally", "Bookkeeping"],
      contactEmail: "kavita@riverside.edu",
    });
  });

  it("say what to fix when one isn't right", () => {
    const bad = (over: Partial<ApplicationInput>) => () => cleanApplication({ ...ANSWERS, ...over });
    expect(bad({ storefrontName: "AB" })).toThrow(/3 to 60 characters/);
    expect(bad({ about: "Too short." })).toThrow(/120 to 600 characters. This has 10/);
    expect(bad({ about: "x".repeat(601) })).toThrow(/120 to 600/);
    expect(bad({ sells: "everything" })).toThrow(/what you'll sell/);
    expect(bad({ subjects: Array.from({ length: 11 }, (_, i) => `Subject ${i}`).join(",") })).toThrow(/up to 10/);
    expect(bad({ contactName: "" })).toThrow(/name of the person/);
    expect(bad({ contactPhone: "12345" })).toThrow(/mobile number/);
    expect(bad({ contactEmail: "not an email" })).toThrow(/email address/);
    expect(bad({ agreed: false })).toThrow(/seller terms/);
  });

  it("count characters as the table does, so an emoji is one", () => {
    const smile = "\u{1F600}";
    expect(smile.length).toBe(2);
    const bad = (over: Partial<ApplicationInput>) => () => cleanApplication({ ...ANSWERS, ...over });
    // 118 letters and an emoji: 120 for String.length, 119 characters for char_length.
    expect(bad({ about: `${"x".repeat(118)}${smile}` })).toThrow(/This has 119\./);
    expect(cleanApplication({ ...ANSWERS, about: `${"x".repeat(119)}${smile}` }).about).toHaveLength(121);
    // 600 emoji are 600 characters, though String.length says 1,200.
    expect(() => cleanApplication({ ...ANSWERS, about: smile.repeat(600) })).not.toThrow();
    expect(bad({ about: smile.repeat(601) })).toThrow(/This has 601\./);
    expect(bad({ storefrontName: `A${smile}` })).toThrow(/3 to 60 characters/);
    expect(bad({ storefrontName: smile.repeat(61) })).toThrow(/3 to 60 characters/);
    expect(cleanApplication({ ...ANSWERS, storefrontName: `AB${smile}` }).storefrontName).toBe(`AB${smile}`);
  });

  it("refuse a hidden character, saying which answer has it, and keep the line breaks and tabs people type", () => {
    const refusal = (over: Partial<ApplicationInput>) => {
      try {
        cleanApplication({ ...ANSWERS, ...over });
        return null;
      } catch (e) {
        return e;
      }
    };
    const cases: [keyof ApplicationInput, Partial<ApplicationInput>][] = [
      ["storefrontName", { storefrontName: "Riverside\u0000College" }],
      ["about", { about: `${ANSWERS.about}\u0000` }],
      ["about", { about: `${ANSWERS.about}\u000bA vertical tab, from a pasted document.` }],
      ["subjects", { subjects: "GST, Tal\u0000ly" }],
      ["subjects", { subjects: ["GST", "Tally\u0085"] }],
      ["contactName", { contactName: "Kavita\u0007Menon" }],
      ["contactPhone", { contactPhone: "98200\u000055555" }],
      ["contactEmail", { contactEmail: "kavita\u0000@riverside.edu" }],
    ];
    for (const [field, over] of cases) {
      expect(refusal(over), field).toMatchObject({ status: 422, details: { field }, message: expect.stringMatching(/has a hidden character that can't be saved\. Type it again rather than pasting it\.$/) });
    }
    const typed = cleanApplication({ ...ANSWERS, storefrontName: "Riverside\tCollege", about: `${ANSWERS.about.trim()}\r\n\n\tFees include GST.` });
    expect(typed.storefrontName).toBe("Riverside College");
    expect(typed.about.endsWith("\r\n\n\tFees include GST.")).toBe(true);
  });

  it("that fit the form always fit the table: the longest and shortest in emoji are saved", async () => {
    const x = await cast("Emoji U");
    const smile = "\u{1F600}";
    const app = await applyToSell(x.admin, { ...ANSWERS, storefrontName: smile.repeat(60), about: smile.repeat(600) });
    expect(app).toMatchObject({ status: "submitted", storefrontName: smile.repeat(60), about: smile.repeat(600) });
    await updateApplication(x.admin, { ...ANSWERS, storefrontName: `AB${smile}`, about: `${"x".repeat(119)}${smile}` });
    expect((await applications(x.uni.id)).map((a) => a.storefrontName)).toEqual([`AB${smile}`]);
  });
});

describe("applying, changing and withdrawing", () => {
  it("only an Institute Admin may apply; the answers are saved and the institute is Applied", async () => {
    expect(canApplyToSell(c.admin)).toBe(true);
    for (const who of [c.hod, c.board, c.accounts, c.student]) {
      expect(canApplyToSell(who)).toBe(false);
      await expect(applyToSell(who, ANSWERS)).rejects.toMatchObject({ status: 403 });
    }
    expect(await applications(c.uni.id)).toEqual([]);

    const app = await applyToSell(c.admin, ANSWERS);
    expect(app).toMatchObject({ status: "submitted", storefrontName: "Riverside College", submittedBy: c.admin.userId, termsVersion: "2026-12" });
    expect((await marketplaceAccessOf(c.uni.id)).state).toBe("applied");
  });

  it("can be changed while Zinny reviews it, by the Institute Admin only", async () => {
    await expect(updateApplication(c.hod, { ...ANSWERS, storefrontName: "Riverside" })).rejects.toMatchObject({ status: 403 });
    await updateApplication(c.admin, { ...ANSWERS, storefrontName: "Riverside Commerce" });
    const apps = await applications(c.uni.id);
    expect(apps).toHaveLength(1);
    expect(apps[0]).toMatchObject({ status: "submitted", storefrontName: "Riverside Commerce" });
  });

  it("is withdrawn by the Institute Admin: Not selling again, and the answers kept", async () => {
    await expect(withdrawApplication(c.hod)).rejects.toMatchObject({ status: 403 });
    await withdrawApplication(c.admin);
    expect((await marketplaceAccessOf(c.uni.id)).state).toBe("off");
    expect((await applications(c.uni.id)).map((a) => a.status)).toEqual(["withdrawn"]);
    await expect(updateApplication(c.admin, ANSWERS)).rejects.toMatchObject({ status: 409 });
  });

  it("closes with Zinny's decision, and a second application starts fresh after Not approved", async () => {
    await applyToSell(c.admin, ANSWERS);
    await decideSeller(c.superAdmin, c.uni.id, { from: "applied", to: "declined", note: "Please add a few recorded lessons first." });
    expect((await applications(c.uni.id)).map((a) => a.status)).toEqual(["withdrawn", "declined"]);

    await applyToSell(c.admin, { ...ANSWERS, storefrontName: "Riverside, again" });
    await decideSeller(c.superAdmin, c.uni.id, { from: "applied", to: "approved", review: "first" });
    expect((await applications(c.uni.id)).map((a) => a.status)).toEqual(["withdrawn", "declined", "approved"]);
    expect(await sellerRow(c.uni.id)).toMatchObject({ state: "approved", note: null });
  });

  it("is refused while the institute already sells, and leaves nothing behind", async () => {
    const before = (await applications(c.uni.id)).length;
    await expect(applyToSell(c.admin, ANSWERS)).rejects.toMatchObject({ status: 409 });
    expect(await applications(c.uni.id)).toHaveLength(before);
  });
});

describe("the institute's Seller status", () => {
  it("is for anyone who sees the marketplace there; Zinny's team shows as Zinny", async () => {
    for (const who of [c.admin, c.hod, c.board, c.accounts]) {
      const s = await sellerStatus(who);
      expect(s.access.state).toBe("approved");
      expect(s.application?.storefrontName).toBe("Riverside, again");
      expect(s.canApply).toBe(who === c.admin);
    }
    await expect(sellerStatus(c.student)).rejects.toMatchObject({ status: 403 });
    const { history } = await sellerStatus(c.admin);
    expect(history[0]).toMatchObject({ action: "approve", zinny: true, by: null });
    expect(history.find((h) => h.action === "apply")).toMatchObject({ zinny: false, by: "Admin Asha" });
    expect(history.find((h) => h.action === "decline")).toMatchObject({ note: "Please add a few recorded lessons first." });
  });

  it("says when Zinny ended selling rather than declined an application", async () => {
    await decideSeller(c.superAdmin, c.uni.id, { from: "approved", to: "declined", note: "Ended after refund complaints.", confirm: c.uni.slug });
    expect((await sellerStatus(c.admin)).ended).toBe(true);
    await setSeller(c.uni.id, "approved");
  });
});

describe("Zinny's decisions that stop an institute selling", () => {
  it("need its web address typed: Pause selling and End selling", async () => {
    await setSeller(c.uni.id, "approved");
    const pause = { from: "approved" as const, to: "paused" as const, note: "Buyers report missing lessons." };
    for (const confirm of [undefined, "", "riverside", "zinny.app/other"]) {
      await expect(decideSeller(c.superAdmin, c.uni.id, { ...pause, confirm })).rejects.toMatchObject({ status: 422, code: "confirm" });
    }
    expect(await sellerRow(c.uni.id)).toMatchObject({ state: "approved" });
    // The web address, as typed by a person: any case, with or without zinny.app/.
    await decideSeller(c.superAdmin, c.uni.id, { ...pause, confirm: ` ZINNY.APP/${c.uni.slug.toUpperCase()} ` });
    expect(await sellerRow(c.uni.id)).toMatchObject({ state: "paused" });

    const end = { from: "paused" as const, to: "declined" as const, note: "Ended after refund complaints." };
    await expect(decideSeller(c.superAdmin, c.uni.id, end)).rejects.toMatchObject({ status: 422, code: "confirm" });
    await decideSeller(c.superAdmin, c.uni.id, { ...end, confirm: c.uni.slug });
    expect(await sellerRow(c.uni.id)).toMatchObject({ state: "declined" });
  });

  it("ask nothing extra to decline, approve, resume or turn on", async () => {
    // With no `from`, the decision is made on the state now, as the seed makes it: here Turn on selling.
    expect(await decideSeller(c.superAdmin, c.uni.id, { to: "approved" })).toMatchObject({ move: "turn_on", from: "declined" });
    await decideSeller(c.superAdmin, c.uni.id, { from: "approved", to: "paused", note: "Paused for a check.", confirm: c.uni.slug });
    await decideSeller(c.superAdmin, c.uni.id, { from: "paused", to: "approved" });
    expect(await sellerRow(c.uni.id)).toMatchObject({ state: "approved" });
  });

  it("check who decides before the web address, and refuse a decision on a state the institute has left", async () => {
    await expect(decideSeller(c.accountManager, c.uni.id, { from: "approved", to: "paused", note: "Paused for a check." })).rejects.toMatchObject({ status: 403 });
    // Zara saw it Paused, but it is Selling again: End selling is refused, not made from Selling.
    await expect(decideSeller(c.superAdmin, c.uni.id, { from: "paused", to: "declined", note: "Ended after a check.", confirm: c.uni.slug })).rejects.toMatchObject({
      status: 409,
      code: "seller_state_changed",
    });
    expect(await sellerRow(c.uni.id)).toMatchObject({ state: "approved" });
  });
});

describe("the Zinny team inside the institute", () => {
  // Applying accepts the Zinny seller terms on the institute's behalf: the institute does it itself (final plan 7.4).
  it("can read Seller status in support mode, but not apply, change the answers or withdraw", async () => {
    const x = await cast("Support Seller U");
    const session = await enterSupportMode(x.supportAgent, x.uni.id, "Helping them get ready to sell");
    const inside = await loadActor(x.supportAgent.userId, x.uni.id, { session: null });
    expect(inside.supportSessionId).toBe(session.id);
    expect(canApplyToSell(inside)).toBe(false);
    expect(await sellerStatus(inside)).toMatchObject({ access: { state: "off" }, canApply: false });
    await expect(applyToSell(inside, ANSWERS)).rejects.toMatchObject({ status: 403, message: expect.stringContaining("support mode") });
    expect(await applications(x.uni.id)).toEqual([]);

    // The institute's own admin applies; support mode can't change or take back their answers.
    await applyToSell(x.admin, ANSWERS);
    await expect(updateApplication(inside, { ...ANSWERS, storefrontName: "Changed in support mode" })).rejects.toMatchObject({ status: 403 });
    await expect(withdrawApplication(inside)).rejects.toMatchObject({ status: 403 });
    expect(await applications(x.uni.id)).toEqual([expect.objectContaining({ status: "submitted", storefrontName: "Riverside College", submittedBy: x.admin.userId })]);
    expect((await marketplaceAccessOf(x.uni.id)).state).toBe("applied");
    await exitSupportMode(x.supportAgent, session.id);
  });

  it("can't apply as the admin while signed in as them, and a Super Admin can't apply and approve alone", async () => {
    const x = await cast("Signed In Seller U");
    const asAdmin = await loadActor(x.admin.userId, x.uni.id, { session: { userId: x.admin.userId, impersonatorUserId: x.superAdmin.userId } });
    expect(canApplyToSell(asAdmin)).toBe(false);
    await expect(applyToSell(asAdmin, ANSWERS)).rejects.toMatchObject({ status: 403, message: expect.stringContaining("signed in as") });
    const session = await enterSupportMode(x.superAdmin, x.uni.id, "Setting them up to sell");
    const superInside = await loadActor(x.superAdmin.userId, x.uni.id, { session: null });
    await expect(applyToSell(superInside, ANSWERS)).rejects.toMatchObject({ status: 403 });
    await exitSupportMode(x.superAdmin, session.id);
    expect(await sellerRow(x.uni.id)).toBeNull();
    expect(await applications(x.uni.id)).toEqual([]);
  });
});

describe("Zinny's queue and seller page", () => {
  it("are the Super Admin's alone", async () => {
    for (const who of [c.accountManager, c.supportAgent, c.admin]) {
      await expect(sellerQueue(who)).rejects.toMatchObject({ status: 403 });
      await expect(sellerDetail(who, c.uni.id)).rejects.toMatchObject({ status: 403 });
    }
  });

  it("put applications to review first, the oldest first, with counts per state", async () => {
    const first = await cast("Queue First");
    const second = await cast("Queue Second");
    await applyToSell(first.admin, ANSWERS);
    await applyToSell(second.admin, ANSWERS);
    const { rows, counts } = await sellerQueue(c.superAdmin);
    const waiting = rows.filter((r) => r.state === "applied").map((r) => r.id);
    expect(waiting.indexOf(first.uni.id)).toBeLessThan(waiting.indexOf(second.uni.id));
    expect(rows.slice(0, waiting.length).every((r) => r.state === "applied")).toBe(true);
    expect(counts.applied).toBe(waiting.length);
    expect(rows.find((r) => r.id === first.uni.id)).toMatchObject({ application: expect.objectContaining({ storefrontName: "Riverside College", status: "submitted" }) });
  });

  it("show one institute with its application, readiness, numbers and history, naming the Zinny team member", async () => {
    const d = await sellerDetail(c.superAdmin, c.uni.id);
    expect(d.university.id).toBe(c.uni.id);
    expect(d.application?.storefrontName).toBe("Riverside, again");
    // Test institutes have a legal name and GSTIN but no address; nobody has a mobile number on file.
    expect(d.readiness).toMatchObject({ details: false, missingDetails: ["address"], sellable: false, contact: false });
    expect(d.numbers).toMatchObject({ live: 0, buyers: 0, salesPaise: 0 });
    expect(d.history.find((h) => h.action === "approve")).toMatchObject({ by: "Zara Zinny" });
    await expect(sellerDetail(c.superAdmin, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ status: 404 });
  });
});
