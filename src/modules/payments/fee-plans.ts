/**
 * Fee plans (v2 fees, part 2): how a course's fee is paid, for the whole course or one batch.
 *
 * A plan holds the fee before GST, the GST rate the institute charges on it (the course's
 * rate when the institute charges GST, none otherwise), and its instalments. Instalments
 * come from one of Zinny's templates or are set by hand, and always keep to the limits in
 * force at the institute (`feeRulesFor`): how many, how small, and they add up to the fee.
 *
 * Reading needs `finance.view`; adding, changing and stopping a plan `finance.manage`.
 * Changing a plan never changes dues already set from it. Every write is audited.
 */
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { batches, courses } from "@/db/schema";
import { assertCan, audit, feeRulesFor, listFeeTemplates, withTenant, type Actor, type Limits, type TemplatePart } from "@/server/core";
import { ConflictError, NotFoundError, ValidationError, isUniqueViolation } from "@/server/errors";
import { UUID_RE, uni, universityRow } from "./internal";
import { inr } from "./money";
import { payFeePlans, type FeePlanInstalment } from "./schema";

export type FeeSchedule = "after_seat" | "dates";

export type FeePlan = {
  id: string;
  courseId: string;
  courseTitle: string;
  batchId: string | null;
  batchName: string | null;
  feePaise: number;
  gstRateBp: number;
  schedule: FeeSchedule;
  instalments: FeePlanInstalment[];
  templateName: string | null;
  archived: boolean;
  updatedAt: Date;
};

export type FeePlanInput = {
  courseId: string;
  /** Empty for the whole course. */
  batchId?: string | null;
  feePaise: number;
  schedule: string;
  instalments: { amountPaise: unknown; afterDays?: unknown; dueOn?: unknown }[];
  /** The template it started from, if any. */
  templateId?: string | null;
};

/** Fixed dates suit one batch; a whole course's later batches would owe everything on their first day. */
const DATES_NEED_A_BATCH = "Fixed dates are for one batch. Pick the batch, or use days after the seat for the whole course.";

/** The most a fee may be: ₹1 crore (a sanity bound, like the 730 days below, not a fee rule). */
const MAX_FEE = 1_000_000_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** A real day, this century (a typo like 0000-01-01 or 20270-… is refused here, not by the database later). */
const isDate = (v: string) =>
  DATE_RE.test(v) && v >= "2000-01-01" && v <= "2099-12-31" && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/**
 * A fee split by a template's shares, in whole paise. What rounding leaves over goes on
 * the first instalment, so the parts always add up to the fee exactly.
 */
export function splitByTemplate(feePaise: number, parts: TemplatePart[]): FeePlanInstalment[] {
  const amounts = parts.map((p) => Math.floor((feePaise * p.shareBp) / 10_000));
  const left = feePaise - amounts.reduce((n, a) => n + a, 0);
  if (amounts.length) amounts[0] += left;
  return parts.map((p, i) => ({ amountPaise: amounts[i], afterDays: p.afterDays, dueOn: null }));
}

/** Checks a plan's instalments against the fee and the limits in force; the first problem as a sentence. */
export function checkInstalments(feePaise: number, schedule: string, raw: FeePlanInput["instalments"], limits: Limits): { schedule: FeeSchedule; instalments: FeePlanInstalment[] } {
  if (schedule !== "after_seat" && schedule !== "dates") throw new ValidationError("Choose when instalments fall due: days after the seat, or on dates.");
  if (!Array.isArray(raw) || raw.length === 0) throw new ValidationError("Add at least one instalment.");
  if (raw.length > limits.maxInstalments) throw new ValidationError(`A plan has at most ${limits.maxInstalments} ${limits.maxInstalments === 1 ? "instalment" : "instalments"}. Use fewer.`);
  const instalments: FeePlanInstalment[] = raw.map((r, i) => {
    const n = i + 1;
    const amount = r.amountPaise;
    if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0) throw new ValidationError(`Instalment ${n}: enter its amount, like 25000.`);
    if (schedule === "after_seat") {
      const d = r.afterDays;
      if (typeof d !== "number" || !Number.isInteger(d) || d < 0 || d > 730) throw new ValidationError(`Instalment ${n}: give the days after the seat, from 0 to 730.`);
      return { amountPaise: amount, afterDays: d, dueOn: null };
    }
    const on = typeof r.dueOn === "string" ? r.dueOn.trim() : "";
    if (!isDate(on)) throw new ValidationError(`Instalment ${n}: pick the date it falls due.`);
    return { amountPaise: amount, afterDays: null, dueOn: on };
  });
  for (let i = 1; i < instalments.length; i++) {
    const a = instalments[i - 1];
    const b = instalments[i];
    const inOrder = schedule === "after_seat" ? b.afterDays! > a.afterDays! : b.dueOn! > a.dueOn!;
    if (!inOrder) throw new ValidationError("Each instalment falls due after the one before it. Put them in order.");
  }
  const total = instalments.reduce((n, x) => n + x.amountPaise, 0);
  if (total !== feePaise) throw new ValidationError(`The instalments add up to ${inr(total)} but the fee is ${inr(feePaise)}. Make them match.`);
  if (instalments.length > 1 && limits.minInstalmentPaise > 0) {
    const small = instalments.findIndex((x) => x.amountPaise < limits.minInstalmentPaise);
    if (small >= 0) throw new ValidationError(`Instalment ${small + 1} is less than ${inr(limits.minInstalmentPaise)}, the smallest allowed. Use fewer instalments.`);
  }
  return { schedule, instalments };
}

const planColumns = {
  id: payFeePlans.id,
  courseId: payFeePlans.courseId,
  courseTitle: courses.title,
  batchId: payFeePlans.batchId,
  batchName: batches.name,
  feePaise: payFeePlans.feePaise,
  gstRateBp: payFeePlans.gstRateBp,
  schedule: payFeePlans.schedule,
  instalments: payFeePlans.instalments,
  templateName: payFeePlans.templateName,
  archivedAt: payFeePlans.archivedAt,
  updatedAt: payFeePlans.updatedAt,
};

type PlanRow = { [K in keyof typeof planColumns]: unknown } & Record<string, unknown>;
const toPlan = (r: PlanRow): FeePlan => ({
  id: r.id as string,
  courseId: r.courseId as string,
  courseTitle: r.courseTitle as string,
  batchId: (r.batchId as string | null) ?? null,
  batchName: (r.batchName as string | null) ?? null,
  feePaise: r.feePaise as number,
  gstRateBp: r.gstRateBp as number,
  schedule: r.schedule as FeeSchedule,
  instalments: r.instalments as FeePlanInstalment[],
  templateName: (r.templateName as string | null) ?? null,
  archived: !!r.archivedAt,
  updatedAt: r.updatedAt as Date,
});

function plansQuery(tx: Tx) {
  return tx.select(planColumns).from(payFeePlans).innerJoin(courses, eq(courses.id, payFeePlans.courseId)).leftJoin(batches, eq(batches.id, payFeePlans.batchId));
}

/** The institute's fee plans: live ones, or stopped ones too. Optionally one course's. Needs `finance.view`. */
export async function listFeePlans(actor: Actor, opts: { courseId?: string; includeStopped?: boolean } = {}): Promise<FeePlan[]> {
  assertCan(actor, "finance.view", { universityId: uni(actor) });
  if (opts.courseId && !UUID_RE.test(opts.courseId)) return [];
  return withTenant(actor, async (tx) => {
    const rows = await plansQuery(tx)
      .where(and(opts.includeStopped ? undefined : isNull(payFeePlans.archivedAt), opts.courseId ? eq(payFeePlans.courseId, opts.courseId) : undefined))
      .orderBy(asc(courses.title), sql`${batches.name} nulls first`, asc(payFeePlans.createdAt));
    return rows.map(toPlan);
  });
}

/** One fee plan. Needs `finance.view`. */
export async function getFeePlan(actor: Actor, id: string): Promise<FeePlan> {
  assertCan(actor, "finance.view", { universityId: uni(actor) });
  if (!UUID_RE.test(id)) throw new NotFoundError("Fee plan");
  return withTenant(actor, async (tx) => {
    const [row] = await plansQuery(tx).where(eq(payFeePlans.id, id));
    if (!row) throw new NotFoundError("Fee plan");
    return toPlan(row);
  });
}

/** The live plan for a seat in this batch: the batch's own, or else the course's. Null when there is none. */
export async function feePlanForSeatTx(tx: Tx, courseId: string, batchId: string): Promise<FeePlan | null> {
  const rows = await plansQuery(tx)
    .where(and(eq(payFeePlans.courseId, courseId), isNull(payFeePlans.archivedAt), sql`(${payFeePlans.batchId} = ${batchId} or ${payFeePlans.batchId} is null)`))
    .orderBy(sql`${payFeePlans.batchId} nulls last`)
    .limit(1);
  return rows[0] ? toPlan(rows[0]) : null;
}

/** What a form needs to start a plan: the institute's courses with their batches and prices, the templates, and the limits. Needs `finance.view`. */
export async function feePlanChoices(actor: Actor) {
  assertCan(actor, "finance.view", { universityId: uni(actor) });
  const [rules, templates, picks] = await Promise.all([
    feeRulesFor(uni(actor)),
    listFeeTemplates(),
    withTenant(actor, async (tx) => {
      const u = await universityRow(tx);
      const cs = await tx
        .select({ id: courses.id, title: courses.title, pricePaise: courses.pricePaise, gstRateBp: courses.gstRateBp })
        .from(courses)
        .where(sql`${courses.status} <> 'archived'`)
        .orderBy(asc(courses.title));
      const bs = await tx
        .select({ id: batches.id, courseId: batches.courseId, name: batches.name, startDate: batches.startDate })
        .from(batches)
        .where(and(eq(batches.recorded, false), sql`${batches.status} <> 'archived'`))
        .orderBy(asc(batches.startDate), asc(batches.name));
      return {
        gstEnabled: u.gstEnabled,
        courses: cs.map((c) => ({ ...c, gstRateBp: u.gstEnabled ? c.gstRateBp : 0, batches: bs.filter((b) => b.courseId === c.id).map(({ id, name, startDate }) => ({ id, name, startDate })) })),
      };
    }),
  ]);
  return { limits: rules.limits, templates, ...picks };
}

/**
 * Adds a fee plan, or changes one (`id`). A plan's course and batch stay as they were made.
 * Students already on the plan keep their dues. Needs `finance.manage`.
 */
export async function saveFeePlan(actor: Actor, input: FeePlanInput & { id?: string | null }): Promise<FeePlan> {
  assertCan(actor, "finance.manage", { universityId: uni(actor) });
  if (!Number.isSafeInteger(input.feePaise) || input.feePaise <= 0) throw new ValidationError("Enter the fee, like 45000.");
  if (input.feePaise > MAX_FEE) throw new ValidationError(`A fee can't be more than ${inr(MAX_FEE)}.`);
  const { limits } = await feeRulesFor(uni(actor));
  const checked = checkInstalments(input.feePaise, input.schedule, input.instalments, limits);
  // A plan is "from" a template only while its instalments are that template's split of the fee.
  const template = input.templateId ? (await listFeeTemplates()).find((x) => x.id === input.templateId) : undefined;
  // By value: jsonb keeps keys in its own order, so the stored rows can't be compared as text.
  const key = (xs: FeePlanInstalment[]) => xs.map((x) => `${x.amountPaise}|${x.afterDays ?? ""}|${x.dueOn ?? ""}`).join(",");
  const sameAs = (a: FeePlanInstalment[], b: FeePlanInstalment[]) => key(a) === key(b);
  const fromTemplate = template && checked.schedule === "after_seat" && sameAs(checked.instalments, splitByTemplate(input.feePaise, template.parts)) ? template.name : null;
  const exists = (batchId: string | null) =>
    new ConflictError(batchId ? "This batch already has a fee plan. Change that one instead." : "This course already has a fee plan. Change that one instead.", "plan_exists");
  let wantedBatch: string | null = null;
  const id = await withTenant(actor, async (tx) => {
    const u = await universityRow(tx);
    if (input.id) {
      if (!UUID_RE.test(input.id)) throw new NotFoundError("Fee plan");
      const [before] = await tx.select().from(payFeePlans).where(eq(payFeePlans.id, input.id)).for("update");
      if (!before) throw new NotFoundError("Fee plan");
      if (before.archivedAt) throw new ConflictError("This plan was stopped. Add a new plan instead.", "plan_stopped");
      if (checked.schedule === "dates" && !before.batchId) throw new ValidationError(DATES_NEED_A_BATCH);
      const [course] = await tx.select({ gstRateBp: courses.gstRateBp }).from(courses).where(eq(courses.id, before.courseId));
      const gstRateBp = u.gstEnabled ? (course?.gstRateBp ?? 0) : 0;
      const unchanged = before.feePaise === input.feePaise && before.schedule === checked.schedule && sameAs(before.instalments, checked.instalments);
      const templateName = fromTemplate ?? (unchanged ? before.templateName : null);
      const next = { feePaise: input.feePaise, gstRateBp, schedule: checked.schedule, instalments: checked.instalments, templateName };
      await tx.update(payFeePlans).set({ ...next, updatedBy: actor.userId || null, updatedAt: new Date() }).where(eq(payFeePlans.id, before.id));
      await audit(tx, actor, "fees.plan_update", "pay_fee_plan", before.id, {
        before: { feePaise: before.feePaise, gstRateBp: before.gstRateBp, schedule: before.schedule, instalments: before.instalments, templateName: before.templateName },
        after: next,
      });
      return before.id;
    }
    if (!UUID_RE.test(input.courseId)) throw new ValidationError("Pick the course this plan is for.");
    const [course] = await tx.select({ id: courses.id, gstRateBp: courses.gstRateBp, status: courses.status }).from(courses).where(eq(courses.id, input.courseId));
    if (!course) throw new ValidationError("Pick the course this plan is for.");
    if (course.status === "archived") throw new ValidationError("This course is archived. Restore it before adding a fee plan.");
    let batchId: string | null = null;
    if (input.batchId) {
      const [b] = UUID_RE.test(input.batchId)
        ? await tx.select({ id: batches.id, courseId: batches.courseId, status: batches.status, recorded: batches.recorded }).from(batches).where(eq(batches.id, input.batchId))
        : [];
      if (!b || b.courseId !== course.id || b.recorded) throw new ValidationError("Pick a batch of this course, or the whole course.");
      if (b.status === "archived") throw new ValidationError("This batch is archived. Pick another batch, or the whole course.");
      batchId = b.id;
    }
    wantedBatch = batchId;
    if (checked.schedule === "dates" && !batchId) throw new ValidationError(DATES_NEED_A_BATCH);
    // One live plan per course and per batch; the unique indexes back this up when two saves race.
    const [taken] = await tx
      .select({ id: payFeePlans.id })
      .from(payFeePlans)
      .where(and(eq(payFeePlans.courseId, course.id), isNull(payFeePlans.archivedAt), batchId ? eq(payFeePlans.batchId, batchId) : isNull(payFeePlans.batchId)));
    if (taken) throw exists(batchId);
    const gstRateBp = u.gstEnabled ? course.gstRateBp : 0;
    const [row] = await tx
      .insert(payFeePlans)
      .values({
        universityId: u.id,
        courseId: course.id,
        batchId,
        feePaise: input.feePaise,
        gstRateBp,
        schedule: checked.schedule,
        instalments: checked.instalments,
        templateName: fromTemplate,
        createdBy: actor.userId || null,
        updatedBy: actor.userId || null,
      })
      .returning({ id: payFeePlans.id });
    await audit(tx, actor, "fees.plan_create", "pay_fee_plan", row.id, { courseId: course.id, batchId, feePaise: input.feePaise, gstRateBp, schedule: checked.schedule, instalments: checked.instalments, templateName: fromTemplate });
    return row.id;
  }).catch((e) => {
    if (isUniqueViolation(e)) throw exists(wantedBatch);
    throw e;
  });
  return getFeePlan(actor, id);
}

/** Stops a plan: students seated from now on get no dues from it. Dues already set stay. Needs `finance.manage`. */
export async function stopFeePlan(actor: Actor, id: string): Promise<FeePlan> {
  assertCan(actor, "finance.manage", { universityId: uni(actor) });
  if (!UUID_RE.test(id)) throw new NotFoundError("Fee plan");
  await withTenant(actor, async (tx) => {
    const [before] = await tx.select().from(payFeePlans).where(eq(payFeePlans.id, id)).for("update");
    if (!before) throw new NotFoundError("Fee plan");
    if (before.archivedAt) return;
    await tx.update(payFeePlans).set({ archivedAt: new Date(), updatedBy: actor.userId || null, updatedAt: new Date() }).where(eq(payFeePlans.id, id));
    await audit(tx, actor, "fees.plan_stop", "pay_fee_plan", id, { courseId: before.courseId, batchId: before.batchId });
  });
  return getFeePlan(actor, id);
}

/** "₹45,000 + 18% GST" or "₹45,000" when no GST is charged. */
export function describeFee(p: Pick<FeePlan, "feePaise" | "gstRateBp">) {
  return p.gstRateBp > 0 ? `${inr(p.feePaise)} + ${p.gstRateBp / 100}% GST` : inr(p.feePaise);
}

const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const listed = (words: string[]) => (words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

/** "₹18,000 on the day of the seat, ₹13,500 after 30 days and ₹13,500 after 60 days", or with dates. */
export function describeInstalments(p: Pick<FeePlan, "schedule" | "instalments">) {
  return listed(
    p.instalments.map((x) =>
      p.schedule === "dates" ? `${inr(x.amountPaise)} on ${shortDate(x.dueOn!)}` : `${inr(x.amountPaise)} ${x.afterDays === 0 ? "on the day of the seat" : `after ${x.afterDays} ${x.afterDays === 1 ? "day" : "days"}`}`,
    ),
  );
}
