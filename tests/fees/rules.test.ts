/**
 * Fee rules (v2 fees, part 1): every number, list and schedule fees follow is data. The Super
 * Admin and Zinny's Finance role change Zinny's own; an institute changes its own only where
 * Zinny allows; `feeRulesFor` says what is in force.
 *
 * Zinny's rules are one row every test file shares, so the one test here that changes them
 * puts them back before it ends. Lists are changed only through items this file names itself.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, feeInstituteRules } from "@/db/schema";
import {
  createConcessionType,
  createFeeTemplate,
  feeRulesFor,
  listFeeRuleInstitutes,
  getInstituteFeeRules,
  listConcessionTypes,
  listFeeTemplates,
  moveFeeListItem,
  readFeeDefaults,
  saveFeeDefaults,
  saveInstituteFeeRules,
  setConcessionTypeArchived,
  setFeeTemplateArchived,
  updateConcessionType,
  updateFeeTemplate,
  type Actor,
  type FeeDefaults,
} from "@/server/core";
import { loadActor } from "@/server/actor";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { expectTenantIsolated } from "../helpers/isolation";
import { grant, makeUser, person, setupCourse } from "../fixtures";

afterAll(() => closeDb());

let n = 0;
const uniq = (p: string) => `${p} ${Date.now().toString(36)}${++n}`;

async function zinnyTeamRole(role: "support_agent"): Promise<Actor> {
  const u = await makeUser(`Zinny ${role} ${++n}`);
  await grant(u.id, role);
  return loadActor(u.id, null);
}

async function zinnyTeam(role: "super_admin" | "finance_admin" | "account_manager"): Promise<Actor> {
  const u = await makeUser(`Zinny ${role} ${++n}`);
  await grant(u.id, role);
  return loadActor(u.id, null);
}

type Shop = Awaited<ReturnType<typeof setupCourse>>;
let superAdmin: Actor;
let finance: Actor;
let accountManager: Actor;
let s: Shop;
let other: Shop;
let accounts: Actor;

beforeAll(async () => {
  [superAdmin, finance, accountManager] = await Promise.all([zinnyTeam("super_admin"), zinnyTeam("finance_admin"), zinnyTeam("account_manager")]);
  s = await setupCourse({ name: "Fee Rules A" });
  other = await setupCourse({ name: "Fee Rules B" });
  accounts = await (await person("Accounts Asha", "accounts_fees", { universityId: s.uni.id })).actor();
});

const lastAudit = async (action: string) => (await systemDb().select().from(auditLog).where(eq(auditLog.action, action)).orderBy(desc(auditLog.at)).limit(1))[0];

describe("Zinny's own rules", () => {
  it("start from the backfill, not from code", async () => {
    const d = await readFeeDefaults();
    expect(d.reminders).toMatchObject({ on: true, daysBefore: [3], onDueDate: true });
    expect(d.lateFees.on).toBe(false);
    expect(d.limits).toMatchObject({ maxInstalments: 12 });
    expect(d.institutesMay).toEqual({ reminders: true, lateFees: true });
    expect((await listFeeTemplates()).map((t) => t.name)).toEqual(expect.arrayContaining(["Pay in full", "Two parts", "Three parts"]));
    expect((await listConcessionTypes()).map((c) => c.name)).toEqual(expect.arrayContaining(["Sibling", "Merit scholarship", "Staff ward"]));
  });

  it("are changed by the Super Admin and Zinny's Finance role, checked, audited, and in force at once", async () => {
    const before: FeeDefaults = await readFeeDefaults();
    try {
      const after = await saveFeeDefaults(superAdmin, { reminders: { on: true, daysBefore: [1, 7, 7], onDueDate: false, everyDaysAfter: 5, maxAfter: 2 } });
      // Days are kept once each, furthest first.
      expect(after.reminders).toEqual({ on: true, daysBefore: [7, 1], onDueDate: false, everyDaysAfter: 5, maxAfter: 2 });
      expect((await feeRulesFor(other.uni.id)).reminders.daysBefore).toEqual([7, 1]);
      const row = await lastAudit("fees.defaults_update");
      expect(row).toMatchObject({ universityId: null, actorUserId: superAdmin.userId });
      expect(row.data).toMatchObject({ changed: ["reminders"], before: { reminders: before.reminders } });

      await saveFeeDefaults(finance, { lateFees: { on: true, graceDays: 5, kind: "percent", flatPaise: 0, percentBp: 150, repeatDays: 30, capPaise: 100_000 } });
      expect((await readFeeDefaults()).lateFees).toMatchObject({ on: true, kind: "percent", percentBp: 150 });

      // Nonsense is refused with a sentence, and nothing changes.
      await expect(saveFeeDefaults(superAdmin, { limits: { maxInstalments: 0, minInstalmentPaise: 0, maxConcessionBp: 0 } })).rejects.toThrow(/Limits: The most instalments can't be less than 1/);
      await expect(saveFeeDefaults(superAdmin, { lateFees: { ...before.lateFees, on: true, kind: "flat", flatPaise: 0 } })).rejects.toBeInstanceOf(ValidationError);
      await expect(saveFeeDefaults(superAdmin, { reminders: { ...before.reminders, extra: 1 } })).rejects.toBeInstanceOf(ValidationError);

      // Anyone else: refused.
      for (const actor of [accountManager, s.admin, accounts]) await expect(saveFeeDefaults(actor, { reminders: before.reminders })).rejects.toBeInstanceOf(ForbiddenError);
    } finally {
      await saveFeeDefaults(superAdmin, { reminders: before.reminders, lateFees: before.lateFees, limits: before.limits, institutesMay: before.institutesMay });
    }
    expect(await readFeeDefaults()).toMatchObject({ reminders: before.reminders, lateFees: before.lateFees });
  });
});

describe("instalment templates", () => {
  it("are added, changed, ordered and archived by Zinny, with parts that make the whole fee", async () => {
    const name = uniq("Quarterly");
    const t = await createFeeTemplate(superAdmin, { name, parts: [2500, 2500, 2500, 2500].map((shareBp, i) => ({ shareBp, afterDays: i * 90 })) });
    expect(t).toMatchObject({ name, archived: false, parts: [{ shareBp: 2500, afterDays: 0 }, { shareBp: 2500, afterDays: 90 }, { shareBp: 2500, afterDays: 180 }, { shareBp: 2500, afterDays: 270 }] });
    expect((await listFeeTemplates()).at(-1)?.id).toBe(t.id);
    expect((await lastAudit("fees.template_create")).entityId).toBe(t.id);

    await expect(createFeeTemplate(superAdmin, { name: uniq("Broken"), parts: [{ shareBp: 5000, afterDays: 0 }] })).rejects.toThrow("The parts must add up to 100%. They add up to 50%.");
    await expect(createFeeTemplate(superAdmin, { name: uniq("Backwards"), parts: [{ shareBp: 5000, afterDays: 30 }, { shareBp: 5000, afterDays: 0 }] })).rejects.toThrow(/in order/);
    await expect(createFeeTemplate(superAdmin, { name: name.toUpperCase(), parts: [{ shareBp: 10000, afterDays: 0 }] })).rejects.toMatchObject({ code: "name_taken" });

    const changed = await updateFeeTemplate(finance, t.id, { parts: [{ shareBp: 6000, afterDays: 0 }, { shareBp: 4000, afterDays: 45 }] });
    expect(changed.parts).toEqual([{ shareBp: 6000, afterDays: 0 }, { shareBp: 4000, afterDays: 45 }]);
    expect((await lastAudit("fees.template_update")).data).toMatchObject({ before: { name }, after: { parts: changed.parts } });

    await moveFeeListItem(superAdmin, "templates", t.id, "up");
    const live = await listFeeTemplates();
    expect(live.at(-2)?.id).toBe(t.id);
    await moveFeeListItem(superAdmin, "templates", t.id, "down");

    await setFeeTemplateArchived(superAdmin, t.id, true);
    expect((await listFeeTemplates()).map((x) => x.id)).not.toContain(t.id);
    expect((await listFeeTemplates({ includeArchived: true })).find((x) => x.id === t.id)?.archived).toBe(true);
    await setFeeTemplateArchived(superAdmin, t.id, false);
    expect((await listFeeTemplates()).map((x) => x.id)).toContain(t.id);
    await setFeeTemplateArchived(superAdmin, t.id, true);
  });

  it("are refused to anyone but Zinny's Super Admin and Finance", async () => {
    const t = (await listFeeTemplates())[0];
    for (const actor of [accountManager, s.admin, accounts]) {
      await expect(createFeeTemplate(actor, { name: uniq("Nope"), parts: [{ shareBp: 10000, afterDays: 0 }] })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(updateFeeTemplate(actor, t.id, { name: "Renamed" })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(setFeeTemplateArchived(actor, t.id, true)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(moveFeeListItem(actor, "templates", t.id, "down")).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect((await listFeeTemplates())[0]).toEqual(t);
  });
});

describe("concession types", () => {
  it("are a percent or a fixed amount, with a usual value no more than the most", async () => {
    const name = uniq("Early bird");
    const c = await createConcessionType(superAdmin, { name, kind: "flat", defaultValue: 100_000, maxValue: 500_000 });
    expect(c).toMatchObject({ name, kind: "flat", defaultValue: 100_000, maxValue: 500_000 });
    await expect(createConcessionType(superAdmin, { name: uniq("Too much"), kind: "percent", defaultValue: 2000, maxValue: 1000 })).rejects.toThrow("The usual value can't be more than the most.");
    await expect(createConcessionType(superAdmin, { name: uniq("Over all"), kind: "percent", defaultValue: 0, maxValue: 20_000 })).rejects.toBeInstanceOf(ValidationError);
    await expect(createConcessionType(superAdmin, { name: uniq("Odd"), kind: "voucher", defaultValue: 0, maxValue: 1 })).rejects.toBeInstanceOf(ValidationError);
    const changed = await updateConcessionType(finance, c.id, { kind: "percent", defaultValue: 500, maxValue: 1500 });
    expect(changed).toMatchObject({ kind: "percent", defaultValue: 500, maxValue: 1500 });
    await setConcessionTypeArchived(superAdmin, c.id, true);
    expect((await listConcessionTypes()).map((x) => x.id)).not.toContain(c.id);
    for (const actor of [accountManager, s.admin, accounts]) {
      await expect(createConcessionType(actor, { name: uniq("Nope"), kind: "percent", defaultValue: 0, maxValue: 100 })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(updateConcessionType(actor, c.id, { maxValue: 9000 })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(setConcessionTypeArchived(actor, c.id, false)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(moveFeeListItem(actor, "concessions", c.id, "up")).rejects.toBeInstanceOf(ForbiddenError);
    }
    // Restored by Zinny's Finance role, and moved: the audit says from where to where.
    await setConcessionTypeArchived(finance, c.id, false);
    await moveFeeListItem(finance, "concessions", c.id, "up");
    expect((await lastAudit("fees.reorder")).data).toMatchObject({ direction: "up", before: { position: expect.any(Number) }, after: { position: expect.any(Number) } });
  });
});

describe("saving what is already there", () => {
  it("changes and logs nothing", async () => {
    const count = async () => (await systemDb().select().from(auditLog).where(eq(auditLog.action, "fees.defaults_update"))).length;
    const now = await readFeeDefaults();
    const before = await count();
    await saveFeeDefaults(superAdmin, { reminders: now.reminders, lateFees: now.lateFees, limits: now.limits, institutesMay: now.institutesMay });
    expect(await count()).toBe(before);
  });
});

describe("an institute's own rules", () => {
  const ownReminders = { on: true, daysBefore: [2], onDueDate: true, everyDaysAfter: 3, maxAfter: 5 };

  it("are set by its own accounts staff where Zinny allows, and win over Zinny's", async () => {
    const shop = await setupCourse({ name: uniq("Own Rules") });
    const staff = await (await person("Accounts Own", "accounts_fees", { universityId: shop.uni.id })).actor();
    const view = await saveInstituteFeeRules(staff, shop.uni.id, { reminders: ownReminders });
    expect(view.own.reminders).toEqual(ownReminders);
    expect(view.inForce.reminders).toEqual(ownReminders);
    expect(view.inForce.source.reminders).toBe("institute");
    expect(view.mayChange).toEqual({ reminders: true, lateFees: true, limits: false });
    expect(await lastAudit("fees.institute_rules_update")).toMatchObject({ universityId: shop.uni.id, actorUserId: staff.userId });
    // Another institute is untouched.
    expect((await feeRulesFor(other.uni.id)).source.reminders).toBe("zinny");
    // Back to Zinny's.
    const back = await saveInstituteFeeRules(staff, shop.uni.id, { reminders: null });
    expect(back.inForce.source.reminders).toBe("zinny");
  });

  it("never include the limits, which only Zinny sets for an institute", async () => {
    const shop = await setupCourse({ name: uniq("Limits") });
    await expect(saveInstituteFeeRules(shop.admin, shop.uni.id, { limits: { maxInstalments: 36, minInstalmentPaise: 0, maxConcessionBp: 10000 } })).rejects.toThrow("Only Zinny sets an institute's fee limits.");
    const set = await saveInstituteFeeRules(superAdmin, shop.uni.id, { limits: { maxInstalments: 4, minInstalmentPaise: 500_000, maxConcessionBp: 3000 } });
    expect(set.inForce.limits).toEqual({ maxInstalments: 4, minInstalmentPaise: 500_000, maxConcessionBp: 3000 });
    expect(set.inForce.source.limits).toBe("institute");
    // The Super Admin acting on an institute is in that institute's log.
    expect(await lastAudit("fees.institute_rules_update")).toMatchObject({ universityId: shop.uni.id, actorUserId: superAdmin.userId, data: expect.objectContaining({ byZinny: true }) });
  });

  it("stop counting, and can't be set, once Zinny stops letting institutes set them", async () => {
    const shop = await setupCourse({ name: uniq("Not Allowed") });
    await saveInstituteFeeRules(shop.admin, shop.uni.id, { reminders: ownReminders });
    const before = await readFeeDefaults();
    // Changing Zinny's rules in the middle of other files' tests would be unfair to them: this checks the merge itself.
    const merged = { ...before, institutesMay: { reminders: false, lateFees: true } };
    try {
      await saveFeeDefaults(superAdmin, { institutesMay: merged.institutesMay });
      expect((await feeRulesFor(shop.uni.id)).source.reminders).toBe("zinny");
      await expect(saveInstituteFeeRules(shop.admin, shop.uni.id, { reminders: ownReminders })).rejects.toBeInstanceOf(ForbiddenError);
      expect((await getInstituteFeeRules(shop.admin, shop.uni.id)).mayChange.reminders).toBe(false);
    } finally {
      await saveFeeDefaults(superAdmin, { institutesMay: before.institutesMay });
    }
    expect((await feeRulesFor(shop.uni.id)).source.reminders).toBe("institute");
  });

  it("set by Zinny for one institute count even where institutes may not set them, and the institute can't change them", async () => {
    const shop = await setupCourse({ name: uniq("Zinny Set") });
    const before = await readFeeDefaults();
    try {
      await saveFeeDefaults(superAdmin, { institutesMay: { reminders: false, lateFees: before.institutesMay.lateFees } });
      const set = await saveInstituteFeeRules(superAdmin, shop.uni.id, { reminders: ownReminders });
      expect(set.own.setByZinny).toEqual(["reminders"]);
      expect(set.inForce.reminders).toEqual(ownReminders);
      expect(set.inForce.source.reminders).toBe("institute");
      // Even once institutes may set reminders again, the institute can't change the ones Zinny set for it.
      await saveFeeDefaults(superAdmin, { institutesMay: { reminders: true, lateFees: before.institutesMay.lateFees } });
      const theirs = await getInstituteFeeRules(shop.admin, shop.uni.id);
      expect(theirs.mayChange.reminders).toBe(false);
      await expect(saveInstituteFeeRules(shop.admin, shop.uni.id, { reminders: null })).rejects.toThrow("Zinny set your reminders. Ask Zinny to change them.");
      // Zinny putting it back to the default hands the group back to the institute.
      const back = await saveInstituteFeeRules(finance, shop.uni.id, { reminders: null });
      expect(back.own.setByZinny).toEqual([]);
      expect(back.inForce.source.reminders).toBe("zinny");
      expect((await getInstituteFeeRules(shop.admin, shop.uni.id)).mayChange.reminders).toBe(true);
      expect(await lastAudit("fees.institute_rules_update")).toMatchObject({ data: expect.objectContaining({ setByZinny: { before: ["reminders"], after: [] } }) });
    } finally {
      await saveFeeDefaults(superAdmin, { institutesMay: before.institutesMay });
    }
  });

  it("are read by Zinny and by the institute's people who see Finance, and nobody else", async () => {
    await expect(getInstituteFeeRules(superAdmin, s.uni.id)).resolves.toMatchObject({ mayChange: { limits: true } });
    await expect(getInstituteFeeRules(accounts, s.uni.id)).resolves.toMatchObject({ mayChange: { limits: false } });
    await expect(getInstituteFeeRules(s.hod, s.uni.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getInstituteFeeRules(other.admin, s.uni.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getInstituteFeeRules(accountManager, s.uni.id)).rejects.toBeInstanceOf(ForbiddenError);
    // Changing: refused to a HOD, another institute, a limited session.
    await expect(saveInstituteFeeRules(s.hod, s.uni.id, { reminders: ownReminders })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveInstituteFeeRules(other.admin, s.uni.id, { reminders: ownReminders })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveInstituteFeeRules({ ...s.admin, limitedSession: "phone" }, s.uni.id, { reminders: ownReminders })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await systemDb().select().from(feeInstituteRules).where(and(eq(feeInstituteRules.universityId, s.uni.id)))).toEqual([]);
  });

  it("are listed, institute by institute, for Zinny's fee team only", async () => {
    const shop = await setupCourse({ name: uniq("Listed") });
    await saveInstituteFeeRules(superAdmin, shop.uni.id, { limits: { maxInstalments: 3, minInstalmentPaise: 0, maxConcessionBp: 5000 } });
    const row = (await listFeeRuleInstitutes(finance)).find((u) => u.id === shop.uni.id);
    expect(row).toMatchObject({ name: shop.uni.name, own: { reminders: false, lateFees: false, limits: true } });
    for (const actor of [accountManager, s.admin, accounts]) await expect(listFeeRuleInstitutes(actor)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("are read, not changed, by people who only see Finance, and not changed by Zinny roles without Finance", async () => {
    const board = await (await person("Board Rules", "board_owner", { universityId: s.uni.id })).actor();
    const view = await getInstituteFeeRules(board, s.uni.id);
    expect(view.mayChange).toEqual({ reminders: false, lateFees: false, limits: false });
    await expect(saveInstituteFeeRules(board, s.uni.id, { reminders: ownReminders })).rejects.toBeInstanceOf(ForbiddenError);
    const support = await zinnyTeamRole("support_agent");
    for (const actor of [accountManager, support]) {
      await expect(saveInstituteFeeRules(actor, s.uni.id, { reminders: ownReminders })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(saveInstituteFeeRules(actor, s.uni.id, { limits: { maxInstalments: 2, minInstalmentPaise: 0, maxConcessionBp: 0 } })).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect(await systemDb().select().from(feeInstituteRules).where(eq(feeInstituteRules.universityId, s.uni.id))).toEqual([]);
  });

  it("set by a Super Admin working inside the institute are the institute's own, with the institute's rights", async () => {
    const shop = await setupCourse({ name: uniq("Inside") });
    // A Super Admin who also holds the institute's admin role, as in support mode.
    const u = await makeUser(uniq("Inside Super"));
    await grant(u.id, "super_admin");
    await grant(u.id, "institute_admin", { universityId: shop.uni.id });
    const inside = await loadActor(u.id, shop.uni.id);
    const view = await getInstituteFeeRules(inside, shop.uni.id);
    expect(view.mayChange).toEqual({ reminders: true, lateFees: true, limits: false });
    await expect(saveInstituteFeeRules(inside, shop.uni.id, { limits: { maxInstalments: 2, minInstalmentPaise: 0, maxConcessionBp: 0 } })).rejects.toThrow("Only Zinny sets an institute's fee limits.");
    const set = await saveInstituteFeeRules(inside, shop.uni.id, { reminders: ownReminders });
    expect(set.own.setByZinny).toEqual([]);
    expect(await lastAudit("fees.institute_rules_update")).toMatchObject({ universityId: shop.uni.id, data: expect.objectContaining({ byZinny: false }) });
    // So the institute's own staff can still change them.
    await expect(saveInstituteFeeRules(shop.admin, shop.uni.id, { reminders: null })).resolves.toMatchObject({ own: { reminders: null } });
  });

  it("keep their values when a group is turned off with values that don't make sense", async () => {
    const shop = await setupCourse({ name: uniq("Off") });
    await saveInstituteFeeRules(shop.admin, shop.uni.id, { lateFees: { on: true, graceDays: 5, kind: "flat", flatPaise: 30_000, percentBp: 0, repeatDays: 0, capPaise: null } });
    const off = await saveInstituteFeeRules(shop.admin, shop.uni.id, { lateFees: { on: false, graceDays: Number.NaN, kind: "flat", flatPaise: -1, percentBp: 0, repeatDays: 0, capPaise: null } });
    expect(off.own.lateFees).toEqual({ on: false, graceDays: 5, kind: "flat", flatPaise: 30_000, percentBp: 0, repeatDays: 0, capPaise: null });
    // Turned on, the same values are refused with a sentence.
    await expect(saveInstituteFeeRules(shop.admin, shop.uni.id, { lateFees: { on: true, graceDays: Number.NaN, kind: "flat", flatPaise: 100, percentBp: 0, repeatDays: 0, capPaise: null } })).rejects.toThrow("Late fees: Days of grace");
  });

  it("are kept apart between institutes", async () => {
    await saveInstituteFeeRules(superAdmin, other.uni.id, { lateFees: { on: true, graceDays: 3, kind: "flat", flatPaise: 20_000, percentBp: 0, repeatDays: 0, capPaise: null } });
    await expectTenantIsolated(feeInstituteRules, (u) => ({ universityId: u.id, reminders: { on: false, daysBefore: [], onDueDate: false, everyDaysAfter: 0, maxAfter: 0 } }));
  });
});
