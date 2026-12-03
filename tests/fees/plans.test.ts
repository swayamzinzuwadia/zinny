/**
 * Fee plans (v2 fees, part 2): a course's or a batch's fee and its instalments, from a
 * template or by hand, always within the limits in force at the institute.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { desc, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, batches, courses } from "@/db/schema";
import { loadActor, systemActorFor } from "@/server/actor";
import { listFeeTemplates, saveInstituteFeeRules, withTenant, type Actor } from "@/server/core";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { checkInstalments, feePlanChoices, feePlanForSeatTx, getFeePlan, listFeePlans, saveFeePlan, splitByTemplate, stopFeePlan } from "@/modules/payments/fee-plans";
import { payFeePlans } from "@/modules/payments/schema";
import { expectTenantIsolated } from "../helpers/isolation";
import { grant, makeDepartment, makeUser, person, setupCourse, uniqueCode } from "../fixtures";

afterAll(() => closeDb());

type Shop = Awaited<ReturnType<typeof setupCourse>>;
let s: Shop;
let other: Shop;
let accounts: Actor;
let board: Actor;
let superAdmin: Actor;

const lastAudit = async (action: string) => (await systemDb().select().from(auditLog).where(eq(auditLog.action, action)).orderBy(desc(auditLog.at)).limit(1))[0];
const limits = { maxInstalments: 12, minInstalmentPaise: 100_000, maxConcessionBp: 10_000 };

beforeAll(async () => {
  s = await setupCourse({ name: "Fee Plans A", pricePaise: 4_500_000 });
  other = await setupCourse({ name: "Fee Plans B", pricePaise: 3_000_000 });
  accounts = await (await person("Accounts Plans", "accounts_fees", { universityId: s.uni.id })).actor();
  board = await (await person("Board Plans", "board_owner", { universityId: s.uni.id })).actor();
  const u = await makeUser("Zinny Plans Super");
  await grant(u.id, "super_admin");
  superAdmin = await loadActor(u.id, null);
});

describe("splitting a fee by a template", () => {
  it("adds up to the fee exactly, with the rounding on the first instalment", () => {
    const parts = [
      { shareBp: 3_334, afterDays: 0 },
      { shareBp: 3_333, afterDays: 30 },
      { shareBp: 3_333, afterDays: 60 },
    ];
    const split = splitByTemplate(1_000_001, parts);
    expect(split.reduce((n, x) => n + x.amountPaise, 0)).toBe(1_000_001);
    expect(split.map((x) => x.afterDays)).toEqual([0, 30, 60]);
    expect(split[0].amountPaise).toBeGreaterThanOrEqual(split[1].amountPaise);
  });
});

describe("checking instalments", () => {
  const two = [
    { amountPaise: 2_000_000, afterDays: 0 },
    { amountPaise: 2_500_000, afterDays: 60 },
  ];
  it("accepts instalments that add up, in order, within the limits", () => {
    expect(checkInstalments(4_500_000, "after_seat", two, limits).instalments).toEqual([
      { amountPaise: 2_000_000, afterDays: 0, dueOn: null },
      { amountPaise: 2_500_000, afterDays: 60, dueOn: null },
    ]);
    expect(checkInstalments(4_500_000, "dates", [{ amountPaise: 4_500_000, dueOn: "2027-01-10" }], limits).instalments[0].dueOn).toBe("2027-01-10");
  });
  it("refuses what doesn't add up, is out of order, too many or too small", () => {
    expect(() => checkInstalments(4_000_000, "after_seat", two, limits)).toThrow("The instalments add up to ₹45,000 but the fee is ₹40,000. Make them match.");
    expect(() => checkInstalments(4_500_000, "after_seat", [two[1], two[0]], limits)).toThrow("Each instalment falls due after the one before it.");
    expect(() => checkInstalments(4_500_000, "after_seat", two, { ...limits, maxInstalments: 1 })).toThrow("A plan has at most 1 instalment. Use fewer.");
    expect(() => checkInstalments(4_500_000, "after_seat", [{ amountPaise: 50_000, afterDays: 0 }, { amountPaise: 4_450_000, afterDays: 30 }], limits)).toThrow(
      "Instalment 1 is less than ₹1,000, the smallest allowed. Use fewer instalments.",
    );
    // One instalment smaller than the smallest is fine: the fee itself is small.
    expect(checkInstalments(50_000, "after_seat", [{ amountPaise: 50_000, afterDays: 0 }], limits).instalments).toHaveLength(1);
    expect(() => checkInstalments(4_500_000, "dates", [{ amountPaise: 4_500_000, dueOn: "2027-02-30" }], limits)).toThrow("pick the date it falls due");
    expect(() => checkInstalments(4_500_000, "weekly", two, limits)).toThrow(ValidationError);
    expect(() => checkInstalments(4_500_000, "after_seat", [{ amountPaise: Number.NaN, afterDays: 0 }], limits)).toThrow("Instalment 1: enter its amount");
  });
});

describe("fee plans", () => {
  it("are added from a template by accounts staff, with the course's GST, and audited", async () => {
    const three = (await listFeeTemplates()).find((t) => t.parts.length === 3)!;
    const plan = await saveFeePlan(accounts, {
      courseId: s.course.id,
      feePaise: 4_500_000,
      schedule: "after_seat",
      instalments: splitByTemplate(4_500_000, three.parts),
      templateId: three.id,
    });
    expect(plan).toMatchObject({ courseId: s.course.id, batchId: null, feePaise: 4_500_000, gstRateBp: 1800, schedule: "after_seat", templateName: three.name, archived: false });
    expect(plan.instalments.reduce((n, x) => n + x.amountPaise, 0)).toBe(4_500_000);
    expect(await lastAudit("fees.plan_create")).toMatchObject({ universityId: s.uni.id, actorUserId: accounts.userId, entityId: plan.id });
    // One live plan per course.
    await expect(saveFeePlan(s.admin, { courseId: s.course.id, feePaise: 100_000, schedule: "after_seat", instalments: [{ amountPaise: 100_000, afterDays: 0 }] })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect((await listFeePlans(board)).map((p) => p.id)).toContain(plan.id);
  });

  it("for a batch win over the course's for a seat in that batch", async () => {
    const shop = await setupCourse({ name: "Batch Plan", pricePaise: 2_000_000 });
    const course = await saveFeePlan(shop.admin, { courseId: shop.course.id, feePaise: 2_000_000, schedule: "after_seat", instalments: [{ amountPaise: 2_000_000, afterDays: 0 }] });
    const sys = systemActorFor(shop.uni.id);
    expect((await withTenant(sys, (tx) => feePlanForSeatTx(tx, shop.course.id, shop.batch.id)))?.id).toBe(course.id);
    const batch = await saveFeePlan(shop.admin, {
      courseId: shop.course.id,
      batchId: shop.batch.id,
      feePaise: 1_800_000,
      schedule: "dates",
      instalments: [
        { amountPaise: 900_000, dueOn: "2027-01-05" },
        { amountPaise: 900_000, dueOn: "2027-03-05" },
      ],
    });
    expect(batch).toMatchObject({ batchId: shop.batch.id, batchName: shop.batch.name, schedule: "dates" });
    expect((await withTenant(sys, (tx) => feePlanForSeatTx(tx, shop.course.id, shop.batch.id)))?.id).toBe(batch.id);
    // Stopped, the course's plan applies again; the stopped one can't be changed.
    await stopFeePlan(shop.admin, batch.id);
    expect(await lastAudit("fees.plan_stop")).toMatchObject({ entityId: batch.id });
    expect((await withTenant(sys, (tx) => feePlanForSeatTx(tx, shop.course.id, shop.batch.id)))?.id).toBe(course.id);
    await expect(saveFeePlan(shop.admin, { id: batch.id, courseId: shop.course.id, feePaise: 1_000_000, schedule: "after_seat", instalments: [{ amountPaise: 1_000_000, afterDays: 0 }] })).rejects.toBeInstanceOf(
      ConflictError,
    );
    // A batch of another course isn't accepted.
    const otherCourse = await systemDb().insert(courses).values({ universityId: shop.uni.id, departmentId: shop.dept.id, title: "Other course" }).returning();
    await expect(saveFeePlan(shop.admin, { courseId: otherCourse[0].id, batchId: shop.batch.id, feePaise: 100_000, schedule: "after_seat", instalments: [{ amountPaise: 100_000, afterDays: 0 }] })).rejects.toThrow(
      "Pick a batch of this course",
    );
  });

  it("change in place, keeping their course and batch, and the change is audited", async () => {
    const shop = await setupCourse({ name: "Change Plan", pricePaise: 1_000_000 });
    const plan = await saveFeePlan(shop.admin, { courseId: shop.course.id, feePaise: 1_000_000, schedule: "after_seat", instalments: [{ amountPaise: 1_000_000, afterDays: 0 }] });
    const changed = await saveFeePlan(shop.admin, {
      id: plan.id,
      courseId: other.course.id,
      feePaise: 1_200_000,
      schedule: "after_seat",
      instalments: [
        { amountPaise: 600_000, afterDays: 0 },
        { amountPaise: 600_000, afterDays: 45 },
      ],
    });
    expect(changed).toMatchObject({ id: plan.id, courseId: shop.course.id, feePaise: 1_200_000 });
    expect((await lastAudit("fees.plan_update")).data).toMatchObject({ before: { feePaise: 1_000_000 }, after: { feePaise: 1_200_000 } });
  });

  it("keep to the limits Zinny set for the institute", async () => {
    const shop = await setupCourse({ name: "Plan Limits", pricePaise: 1_000_000 });
    await saveInstituteFeeRules(superAdmin, shop.uni.id, { limits: { maxInstalments: 2, minInstalmentPaise: 300_000, maxConcessionBp: 5_000 } });
    const four = [0, 30, 60, 90].map((d) => ({ amountPaise: 250_000, afterDays: d }));
    await expect(saveFeePlan(shop.admin, { courseId: shop.course.id, feePaise: 1_000_000, schedule: "after_seat", instalments: four })).rejects.toThrow("A plan has at most 2 instalments.");
    expect((await feePlanChoices(shop.admin)).limits).toMatchObject({ maxInstalments: 2, minInstalmentPaise: 300_000 });
  });

  it("are read with Finance and changed only with Finance in full, at the institute only", async () => {
    const input = { courseId: s.course.id, batchId: s.batch.id, feePaise: 4_000_000, schedule: "after_seat", instalments: [{ amountPaise: 4_000_000, afterDays: 0 }] };
    for (const actor of [s.hod, board]) await expect(saveFeePlan(actor, input)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listFeePlans(s.hod)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(feePlanChoices(await s.student("Plans Student"))).rejects.toBeInstanceOf(ForbiddenError);
    const plan = await saveFeePlan(accounts, input);
    await expect(stopFeePlan(board, plan.id)).rejects.toBeInstanceOf(ForbiddenError);
    // Another institute can't see it, change it or stop it, and can't make a plan for its course.
    await expect(getFeePlan(other.admin, plan.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(stopFeePlan(other.admin, plan.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(saveFeePlan(other.admin, { ...input, id: plan.id })).rejects.toBeInstanceOf(NotFoundError);
    await expect(saveFeePlan(other.admin, { ...input, batchId: null })).rejects.toThrow("Pick the course this plan is for.");
    expect((await listFeePlans(other.admin)).map((p) => p.id)).not.toContain(plan.id);
  });

  it("say they came from a template only while their instalments are its split of the fee", async () => {
    const shop = await setupCourse({ name: "Plan Template", pricePaise: 900_000 });
    const two = (await listFeeTemplates()).find((t) => t.parts.length === 2)!;
    const split = splitByTemplate(900_000, two.parts);
    const plan = await saveFeePlan(shop.admin, { courseId: shop.course.id, feePaise: 900_000, schedule: "after_seat", instalments: split, templateId: two.id });
    expect(plan.templateName).toBe(two.name);
    // Saved again unchanged (the form sends no template), it keeps the name.
    expect((await saveFeePlan(shop.admin, { id: plan.id, courseId: shop.course.id, feePaise: 900_000, schedule: "after_seat", instalments: split, templateId: null })).templateName).toBe(two.name);
    // Changed by hand, it no longer says so, even if the form still names the template.
    const byHand = [
      { amountPaise: 300_000, afterDays: 0 },
      { amountPaise: 600_000, afterDays: 45 },
    ];
    expect((await saveFeePlan(shop.admin, { id: plan.id, courseId: shop.course.id, feePaise: 900_000, schedule: "after_seat", instalments: byHand, templateId: two.id })).templateName).toBeNull();
    expect((await lastAudit("fees.plan_update")).data).toMatchObject({ before: { templateName: two.name }, after: { templateName: null } });
  });

  it("turn two adds at once into one plan and a sentence for the other", async () => {
    const shop = await setupCourse({ name: "Plan Race", pricePaise: 500_000 });
    const input = { courseId: shop.course.id, feePaise: 500_000, schedule: "after_seat", instalments: [{ amountPaise: 500_000, afterDays: 0 }] };
    const results = await Promise.allSettled([saveFeePlan(shop.admin, input), saveFeePlan(shop.admin, input)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(refused.reason).toBeInstanceOf(ConflictError);
    expect(refused.reason.message).toBe("This course already has a fee plan. Change that one instead.");
  });

  it("keep fixed dates to one batch and to real dates, and refuse archived courses and self-paced batches", async () => {
    const shop = await setupCourse({ name: "Plan Dates", pricePaise: 500_000 });
    const onDate = (dueOn: string) => [{ amountPaise: 500_000, dueOn }];
    await expect(saveFeePlan(shop.admin, { courseId: shop.course.id, feePaise: 500_000, schedule: "dates", instalments: onDate("2027-01-05") })).rejects.toThrow("Fixed dates are for one batch.");
    for (const bad of ["0000-01-01", "1999-12-31", "2027-13-01"]) {
      await expect(saveFeePlan(shop.admin, { courseId: shop.course.id, batchId: shop.batch.id, feePaise: 500_000, schedule: "dates", instalments: onDate(bad) })).rejects.toThrow("pick the date it falls due");
    }
    const sys = systemActorFor(shop.uni.id);
    const recorded = await withTenant(sys, async (tx) => {
      const [b] = await tx.select().from(batches).where(eq(batches.id, shop.batch.id));
      const [row] = await tx.insert(batches).values({ ...b, id: undefined, name: "Self-paced", recorded: true }).returning();
      return row;
    });
    await expect(saveFeePlan(shop.admin, { courseId: shop.course.id, batchId: recorded.id, feePaise: 500_000, schedule: "after_seat", instalments: [{ amountPaise: 500_000, afterDays: 0 }] })).rejects.toThrow(
      "Pick a batch of this course",
    );
    await systemDb().update(courses).set({ status: "archived" }).where(eq(courses.id, shop.course.id));
    await expect(saveFeePlan(shop.admin, { courseId: shop.course.id, feePaise: 500_000, schedule: "after_seat", instalments: [{ amountPaise: 500_000, afterDays: 0 }] })).rejects.toThrow(
      "This course is archived.",
    );
  });

  it("are kept apart between institutes", () =>
    expectTenantIsolated(payFeePlans, async (uni) => {
      const dept = await makeDepartment(uni.id, uniqueCode("FP"), "Fees");
      const [course] = await systemDb().insert(courses).values({ universityId: uni.id, departmentId: dept.id, title: "Isolated course" }).returning();
      return { universityId: uni.id, courseId: course.id, feePaise: 100_000, schedule: "after_seat" as const, instalments: [{ amountPaise: 100_000, afterDays: 0, dueOn: null }] };
    }));
});
