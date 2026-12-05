/**
 * Zinny decides on the answers it read, and applying is one step (admin redesign, part 1, from
 * the review). Approving or declining is refused when the institute changed its answers,
 * withdrew them or sent new ones after Zinny opened the page, and only the application Zinny
 * read takes the decision's word. Applying saves the answers and moves the institute to Applied
 * together: a refused application leaves nothing behind, and answers the table can't hold never
 * move the state, so an institute applying again after Not approved keeps Zinny's reason. That
 * holds even when the database refuses answers every check here passed.
 */
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog } from "@/db/schema";
import { mktSellerApplications } from "@/modules/marketplace/schema";
import { applyToSell, decideSeller, updateApplication, withdrawApplication, type ApplicationInput, type SeenApplication } from "@/modules/marketplace/seller";
import { eventsOfType } from "../helpers/events";
import { cast, sellerRow, setSeller } from "./helpers";

afterAll(closeDb);

const ANSWERS: ApplicationInput = {
  storefrontName: "Riverside College",
  about: "We teach accounting, GST and Tally to shop owners and accountants in training. ".repeat(2),
  sells: "both",
  subjects: "GST, Tally",
  contactName: "Kavita Menon",
  contactPhone: "98200 55555",
  contactEmail: "kavita@riverside.edu",
  agreed: true,
};

const applications = (universityId: string) =>
  systemDb().select().from(mktSellerApplications).where(eq(mktSellerApplications.universityId, universityId)).orderBy(mktSellerApplications.submittedAt);

/** What the decision form sends back for the application the page showed. */
const seenOf = (app: { id: string; updatedAt: Date }): SeenApplication => ({ applicationId: app.id, updatedAt: app.updatedAt.toISOString() });

const logged = async (universityId: string, action: string) =>
  systemDb()
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.universityId, universityId), eq(auditLog.action, action)));

/**
 * Until the returned undo runs, the table refuses this institute's answers after every check
 * here has passed, the way Postgres refuses a character it can't store (22021).
 */
async function refuseAnswersOf(universityId: string) {
  expect(universityId).toMatch(/^[0-9a-f-]{36}$/);
  const name = `test_refuse_answers_${randomUUID().replaceAll("-", "")}`;
  await systemDb().execute(
    sql.raw(
      `create function ${name}() returns trigger language plpgsql as $$ begin ` +
        `if new.university_id = '${universityId}' then raise exception using errcode = '22021', message = 'invalid byte sequence for encoding "UTF8": 0x00'; end if; ` +
        `return new; end $$`,
    ),
  );
  await systemDb().execute(sql.raw(`create trigger ${name} before insert on mkt_seller_applications for each row execute function ${name}()`));
  return async () => {
    await systemDb().execute(sql.raw(`drop trigger if exists ${name} on mkt_seller_applications`));
    await systemDb().execute(sql.raw(`drop function if exists ${name}()`));
  };
}

/** The database's error code, which Drizzle keeps in `cause`. */
const pgCode = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.cause?.code ?? err?.code;
};

describe("a decision is made on the answers Zinny read", () => {
  it("is refused once the institute changed its answers, and goes through on a fresh read", async () => {
    const x = await cast("Pinned U");
    const sent = await applyToSell(x.admin, ANSWERS);
    const seen = seenOf(sent);
    await updateApplication(x.admin, { ...ANSWERS, storefrontName: "Changed after Zinny read it" });
    await expect(decideSeller(x.superAdmin, x.uni.id, { from: "applied", to: "approved", seen })).rejects.toMatchObject({ status: 409, code: "seller_application_changed" });
    await expect(decideSeller(x.superAdmin, x.uni.id, { from: "applied", to: "declined", note: "Please add recordings first.", seen })).rejects.toMatchObject({
      status: 409,
      code: "seller_application_changed",
    });
    expect((await sellerRow(x.uni.id))?.state).toBe("applied");
    const [now] = await applications(x.uni.id);
    expect(now).toMatchObject({ id: sent.id, status: "submitted", storefrontName: "Changed after Zinny read it" });

    // Zinny reloads the page and reads the new answers.
    await expect(decideSeller(x.superAdmin, x.uni.id, { from: "applied", to: "approved", seen: seenOf(now) })).resolves.toMatchObject({ move: "approve", slug: x.uni.slug });
    expect((await applications(x.uni.id)).map((a) => a.status)).toEqual(["approved"]);
  });

  it("is refused once the institute withdrew and sent new answers, or sent some after Zinny saw none", async () => {
    const x = await cast("Resent U");
    const first = await applyToSell(x.admin, ANSWERS);
    await withdrawApplication(x.admin);
    await applyToSell(x.admin, { ...ANSWERS, storefrontName: "Sent again" });
    await expect(decideSeller(x.superAdmin, x.uni.id, { from: "applied", to: "approved", seen: seenOf(first) })).rejects.toMatchObject({
      status: 409,
      code: "seller_application_changed",
    });
    await expect(decideSeller(x.superAdmin, x.uni.id, { from: "applied", to: "approved", seen: { applicationId: null } })).rejects.toMatchObject({
      status: 409,
      code: "seller_application_changed",
    });
    expect((await applications(x.uni.id)).map((a) => [a.storefrontName, a.status])).toEqual([
      ["Riverside College", "withdrawn"],
      ["Sent again", "submitted"],
    ]);
    expect((await sellerRow(x.uni.id))?.state).toBe("applied");
  });

  it("says the state moved on when the institute withdrew, rather than that the answers changed", async () => {
    const x = await cast("Withdrawn U");
    const sent = await applyToSell(x.admin, ANSWERS);
    await withdrawApplication(x.admin);
    await expect(decideSeller(x.superAdmin, x.uni.id, { from: "applied", to: "approved", seen: seenOf(sent) })).rejects.toMatchObject({
      status: 409,
      code: "seller_state_changed",
    });
    expect((await applications(x.uni.id)).map((a) => a.status)).toEqual(["withdrawn"]);
  });

  it("closes only the application it was made on, and logs it in the institute's own log", async () => {
    const x = await cast("Closed U");
    const sent = await applyToSell(x.admin, ANSWERS);
    await decideSeller(x.superAdmin, x.uni.id, { from: "applied", to: "declined", note: "Please add a few recorded lessons first.", seen: seenOf(sent) });
    expect((await applications(x.uni.id)).map((a) => [a.id, a.status])).toEqual([[sent.id, "declined"]]);
    expect(await logged(x.uni.id, "marketplace.application_decide")).toEqual([
      expect.objectContaining({ entityId: sent.id, actorUserId: x.superAdmin.userId, supportSessionId: null, data: { status: "declined" } }),
    ]);
  });

  it("refused for its reason, leaves the application waiting and logs nothing", async () => {
    const x = await cast("Reasonless U");
    const sent = await applyToSell(x.admin, ANSWERS);
    await expect(decideSeller(x.superAdmin, x.uni.id, { from: "applied", to: "declined", note: "No.", seen: seenOf(sent) })).rejects.toMatchObject({ status: 422 });
    expect((await applications(x.uni.id)).map((a) => a.status)).toEqual(["submitted"]);
    expect(await logged(x.uni.id, "marketplace.application_decide")).toEqual([]);
    expect((await sellerRow(x.uni.id))?.state).toBe("applied");
  });

  it("and an edit at the same moment: one of them wins, and the other is refused", async () => {
    const x = await cast("Same Moment U");
    const sent = await applyToSell(x.admin, ANSWERS);
    const [decided, edited] = await Promise.allSettled([
      decideSeller(x.superAdmin, x.uni.id, { from: "applied", to: "approved", seen: seenOf(sent) }),
      updateApplication(x.admin, { ...ANSWERS, storefrontName: "Edited at the same moment" }),
    ]);
    expect([decided.status, edited.status].filter((s) => s === "fulfilled")).toHaveLength(1);
    const [row] = await applications(x.uni.id);
    if (decided.status === "fulfilled") {
      // Approved on the answers Zinny read; the edit came too late.
      expect(row).toMatchObject({ status: "approved", storefrontName: "Riverside College" });
      expect(edited).toMatchObject({ status: "rejected", reason: expect.objectContaining({ status: 409 }) });
      expect((await sellerRow(x.uni.id))?.state).toBe("approved");
    } else {
      // The edit came first, so Zinny reads the new answers before deciding.
      expect(decided.reason).toMatchObject({ status: 409, code: "seller_application_changed" });
      expect(row).toMatchObject({ status: "submitted", storefrontName: "Edited at the same moment" });
      expect((await sellerRow(x.uni.id))?.state).toBe("applied");
    }
  });
});

describe("applying is one step", () => {
  it("a refused application leaves nothing behind: no answers, no log entry, no event", async () => {
    const x = await cast("One Step U");
    const first = await applyToSell(x.admin, ANSWERS);
    const sends = (await logged(x.uni.id, "marketplace.application_send")).length;
    const events = (await eventsOfType("marketplace.access_changed", x.uni.id)).length;
    // Sent twice: the answers are written, then core refuses the move, and all of it is undone.
    await expect(applyToSell(x.admin, { ...ANSWERS, storefrontName: "Sent twice" })).rejects.toMatchObject({ status: 409, code: "seller_state" });
    expect(await applications(x.uni.id)).toEqual([expect.objectContaining({ id: first.id, status: "submitted", storefrontName: "Riverside College" })]);
    for (const [state, over] of [
      ["approved", {}],
      ["paused", { note: "Paused for a check." }],
      ["declined", { note: "Please add recordings first.", mayReapply: false }],
    ] as const) {
      await setSeller(x.uni.id, state, over);
      await expect(applyToSell(x.admin, ANSWERS), state).rejects.toMatchObject({ status: 409 });
      expect((await sellerRow(x.uni.id))?.state, state).toBe(state);
    }
    expect(await applications(x.uni.id)).toHaveLength(1);
    expect((await logged(x.uni.id, "marketplace.application_send")).length).toBe(sends);
    expect((await eventsOfType("marketplace.access_changed", x.uni.id)).length).toBe(events);
  });

  it("answers the table can't hold never move the state: applying again after Not approved keeps Zinny's reason", async () => {
    const x = await cast("Keeps Reason U");
    await setSeller(x.uni.id, "declined", { note: "Please add a few recorded lessons first.", mayReapply: true });
    const smile = "\u{1F600}";
    // 120 by String.length, 119 characters: the table would refuse it.
    await expect(applyToSell(x.admin, { ...ANSWERS, about: `${"x".repeat(118)}${smile}` })).rejects.toMatchObject({ status: 422, message: expect.stringContaining("This has 119.") });
    await expect(applyToSell(x.admin, { ...ANSWERS, storefrontName: `${smile}${smile}` })).rejects.toMatchObject({ status: 422 });
    expect(await sellerRow(x.uni.id)).toMatchObject({ state: "declined", note: "Please add a few recorded lessons first.", mayReapply: true });
    expect(await logged(x.uni.id, "marketplace.access")).toEqual([]);
    expect(await applications(x.uni.id)).toEqual([]);

    // With 120 characters it goes through, and says it is a second try.
    const app = await applyToSell(x.admin, { ...ANSWERS, about: `${"x".repeat(119)}${smile}` });
    expect((await sellerRow(x.uni.id))?.state).toBe("applied");
    expect(await logged(x.uni.id, "marketplace.application_send")).toEqual([expect.objectContaining({ entityId: app.id, data: expect.objectContaining({ again: true }) })]);
  });

  it("an answer with a character the table can't store says which answer to fix, and moves nothing", async () => {
    const x = await cast("Hidden Character U");
    await setSeller(x.uni.id, "declined", { note: "Please add a few recorded lessons first.", mayReapply: true });
    await expect(applyToSell(x.admin, { ...ANSWERS, about: `${ANSWERS.about}\u0000` })).rejects.toMatchObject({
      status: 422,
      details: { field: "about" },
      message: expect.stringContaining("hidden character"),
    });
    expect(await sellerRow(x.uni.id)).toMatchObject({ state: "declined", note: "Please add a few recorded lessons first.", mayReapply: true });
    expect(await applications(x.uni.id)).toEqual([]);
  });

  it("answers the database refuses after every check passed never move the state: Not approved keeps Zinny's reason", async () => {
    const x = await cast("Refused Answers U");
    await setSeller(x.uni.id, "declined", { note: "Please add a few recorded lessons first.", mayReapply: true });
    const before = await sellerRow(x.uni.id);
    const events = (await eventsOfType("marketplace.access_changed", x.uni.id)).length;

    const undo = await refuseAnswersOf(x.uni.id);
    let refusal: unknown = null;
    try {
      await applyToSell(x.admin, ANSWERS).catch((e: unknown) => {
        refusal = e;
      });
    } finally {
      await undo();
    }
    expect(pgCode(refusal)).toBe("22021");
    // The answers and the move to Applied are one step, so there was nothing to take back:
    // Zinny's reason stays, and the log and the admins hear of no application and no withdrawal.
    expect(await sellerRow(x.uni.id)).toEqual(before);
    expect(before).toMatchObject({ state: "declined", note: "Please add a few recorded lessons first.", mayReapply: true });
    expect(await logged(x.uni.id, "marketplace.access")).toEqual([]);
    expect(await logged(x.uni.id, "marketplace.application_send")).toEqual([]);
    expect(await logged(x.uni.id, "marketplace.application_withdraw")).toEqual([]);
    expect(await applications(x.uni.id)).toEqual([]);
    expect((await eventsOfType("marketplace.access_changed", x.uni.id)).length).toBe(events);

    // Once the table takes them, the same answers go through as a second try.
    const app = await applyToSell(x.admin, ANSWERS);
    expect(await sellerRow(x.uni.id)).toMatchObject({ state: "applied", note: null });
    expect(await logged(x.uni.id, "marketplace.application_send")).toEqual([expect.objectContaining({ entityId: app.id, data: expect.objectContaining({ again: true }) })]);
  });
});
