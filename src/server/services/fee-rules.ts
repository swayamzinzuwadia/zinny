/**
 * Fee rules (v2 fees, part 1): every number, list and schedule fees follow, held as data.
 *
 *  - Zinny's own rules (`fee_defaults`): reminders, late fees and limits, and which of the
 *    first two an institute may set for itself. Edited in /platform/fees.
 *  - An institute's own rules (`fee_institute_rules`): any group set here wins over Zinny's;
 *    an empty group means "Zinny's default". The Super Admin may set any group for any
 *    institute; the institute's own staff (finance.manage) only the groups Zinny allows,
 *    and never the limits.
 *  - Instalment templates and concession types: Zinny-wide lists.
 *
 * Zinny-wide tables have no university_id, so only the system connection can read them
 * (src/db/policies.sql). That is why this lives in core: modules ask `feeRulesFor` and the
 * list functions here, never the tables. Every change is audited with the values before.
 * Platform changes need `platform.finance` (the Super Admin and Zinny's Finance role).
 */
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { systemDb, type Tx } from "@/db/client";
import { auditLog, feeConcessionTypes, feeDefaults, feeInstituteRules, feeTemplates, universities } from "@/db/schema";
import { can, canPlatform, type Actor } from "../authz/engine";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { audit, auditData, withTenant } from "../tenant";

/* ─────────────────────────── Shapes ─────────────────────────── */

const int = (min: number, max: number, what: string) =>
  z
    .number({ message: `${what} must be a whole number.` })
    .int(`${what} must be a whole number.`)
    .min(min, `${what} can't be less than ${min.toLocaleString("en-IN")}.`)
    .max(max, `${what} can't be more than ${max.toLocaleString("en-IN")}.`);

/** When reminders go out for a due. */
export const remindersSchema = z.strictObject({
  on: z.boolean(),
  /** Days before the due date, each its own reminder. */
  daysBefore: z.array(int(1, 60, "Days before the due date")).max(5, "Send at most five reminders before a due date."),
  onDueDate: z.boolean(),
  /** Every so many days after the due date; 0 sends none after. */
  everyDaysAfter: int(0, 60, "Days between reminders after the due date"),
  /** The most reminders after the due date. */
  maxAfter: int(0, 20, "Reminders after the due date"),
});
export type Reminders = z.infer<typeof remindersSchema>;

/** What a due costs once it is late. */
export const lateFeesSchema = z.strictObject({
  on: z.boolean(),
  graceDays: int(0, 90, "Days of grace"),
  kind: z.enum(["flat", "percent"], { message: "A late fee is a fixed amount or a percent of what is overdue." }),
  /** For "flat": the amount each time it is charged. */
  flatPaise: int(0, 10_000_000, "The late fee"),
  /** For "percent": basis points of what is overdue (200 is 2%). */
  percentBp: int(0, 5_000, "The late fee percent"),
  /** Charged again every so many days while still unpaid; 0 charges it once. */
  repeatDays: int(0, 365, "Days between late fees"),
  /** The most late fee one due can carry. */
  capPaise: int(0, 100_000_000, "The most late fee").nullable(),
});
export type LateFees = z.infer<typeof lateFeesSchema>;

/** Zinny's guardrails for every institute's plans and concessions. */
export const limitsSchema = z.strictObject({
  maxInstalments: int(1, 36, "The most instalments"),
  minInstalmentPaise: int(0, 100_000_000, "The smallest instalment"),
  /** The most a concession may take off a fee, in basis points (10,000 is all of it). */
  maxConcessionBp: int(0, 10_000, "The most a concession may take off"),
});
export type Limits = z.infer<typeof limitsSchema>;

export const institutesMaySchema = z.strictObject({ reminders: z.boolean(), lateFees: z.boolean() });
export type InstitutesMay = z.infer<typeof institutesMaySchema>;

export type FeeGroups = { reminders: Reminders; lateFees: LateFees; limits: Limits };
export type FeeDefaults = FeeGroups & { institutesMay: InstitutesMay; updatedAt: Date | null };

/** One part of a template: its share of the fee (basis points) and the days after the seat it falls due. */
export const templatePartSchema = z.strictObject({
  /** Basis points of the fee (2,500 is 25%). */
  shareBp: z
    .number({ message: "Give each part its share of the fee." })
    .int("Give each part's share with at most two decimals.")
    .min(1, "Give each part its share of the fee.")
    .max(10_000, "A part can't be more than 100% of the fee."),
  afterDays: int(0, 730, "Days after the seat"),
});
export type TemplatePart = z.infer<typeof templatePartSchema>;

export type FeeTemplate = { id: string; name: string; parts: TemplatePart[]; position: number; archived: boolean };
export type ConcessionKind = "percent" | "flat";
export type ConcessionType = { id: string; name: string; kind: ConcessionKind; defaultValue: number; maxValue: number; position: number; archived: boolean };

/**
 * What applies when the database holds no rules at all (it was never set up): nothing is
 * sent and nothing is charged. The values Zinny really starts with are in backfill.sql.
 */
const NOTHING_SET: FeeDefaults = {
  reminders: { on: false, daysBefore: [], onDueDate: false, everyDaysAfter: 0, maxAfter: 0 },
  lateFees: { on: false, graceDays: 0, kind: "flat", flatPaise: 0, percentBp: 0, repeatDays: 0, capPaise: 0 },
  limits: { maxInstalments: 1, minInstalmentPaise: 0, maxConcessionBp: 0 },
  institutesMay: { reminders: false, lateFees: false },
  updatedAt: null,
};

/** A stored group, read safely: a row someone broke by hand counts as "nothing set" for that group. */
function readGroup<T>(schema: z.ZodType<T>, value: unknown, fallback: T): T {
  const r = schema.safeParse(value);
  return r.success ? r.data : fallback;
}

/** Checks a group someone sent, with the first problem as a sentence. */
function checkGroup<T>(schema: z.ZodType<T>, value: unknown, group: string): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new ValidationError(`${group}: ${r.error.issues[0]?.message ?? "check the values"}`);
  return r.data;
}

function checkReminders(value: unknown) {
  const r = checkGroup(remindersSchema, value, "Reminders");
  return { ...r, daysBefore: [...new Set(r.daysBefore)].sort((a, b) => b - a) };
}

function checkLateFees(value: unknown) {
  const l = checkGroup(lateFeesSchema, value, "Late fees");
  if (l.on && l.kind === "flat" && l.flatPaise === 0) throw new ValidationError("Late fees: set the amount, or turn late fees off.");
  if (l.on && l.kind === "percent" && l.percentBp === 0) throw new ValidationError("Late fees: set the percent, or turn late fees off.");
  return l;
}

const checkLimits = (value: unknown) => checkGroup(limitsSchema, value, "Limits");

/**
 * A group being turned off keeps the values it had when what was sent with it doesn't make
 * sense: those fields are folded away, so nobody can fix them.
 */
function checkSwitchedOff<T extends { on: boolean }>(check: (v: unknown) => T, value: unknown, before: T): T {
  const off = !!value && typeof value === "object" && (value as { on?: unknown }).on === false;
  if (!off) return check(value);
  try {
    return check(value);
  } catch (e) {
    if (e instanceof ValidationError) return { ...before, on: false };
    throw e;
  }
}

/** A clash on a unique name that slipped past the check (two saves at once) reads as the same refusal. */
const nameClash = (what: string, name: string) => (e: unknown) => {
  const code = (e as { code?: string; cause?: { code?: string } })?.cause?.code ?? (e as { code?: string })?.code;
  if (code === "23505") throw new ConflictError(`There is already a ${what} called ${name}.`, "name_taken");
  throw e;
};

/** Equal by value. Stored groups come back from jsonb with their keys in another order, so text won't do. */
function same(a: unknown, b: unknown): boolean {
  const norm = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(norm) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([x], [y]) => x.localeCompare(y)).map(([k, x]) => [k, norm(x)])) : v;
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/* ─────────────────────────── Reading ─────────────────────────── */

/** Zinny's rules as they stand. No permission check: the values are not secret, and jobs and services need them. */
export async function readFeeDefaults(): Promise<FeeDefaults> {
  const [row] = await systemDb().select().from(feeDefaults).where(eq(feeDefaults.id, "zinny"));
  return defaultsFromRow(row);
}

function defaultsFromRow(row: typeof feeDefaults.$inferSelect | undefined): FeeDefaults {
  if (!row) return NOTHING_SET;
  return {
    reminders: readGroup(remindersSchema, row.reminders, NOTHING_SET.reminders),
    lateFees: readGroup(lateFeesSchema, row.lateFees, NOTHING_SET.lateFees),
    limits: readGroup(limitsSchema, row.limits, NOTHING_SET.limits),
    institutesMay: readGroup(institutesMaySchema, row.institutesMay, NOTHING_SET.institutesMay),
    updatedAt: row.updatedAt,
  };
}

export type RuleGroup = "reminders" | "lateFees" | "limits";
const GROUPS = ["reminders", "lateFees", "limits"] as const;

/** An institute's own groups; null where it follows Zinny. `setByZinny`: the groups the Super Admin set for it. */
export type InstituteOwn = { reminders: Reminders | null; lateFees: LateFees | null; limits: Limits | null; setByZinny: RuleGroup[]; updatedAt: Date | null };

async function readOwn(universityId: string): Promise<InstituteOwn> {
  const [row] = await systemDb().select().from(feeInstituteRules).where(eq(feeInstituteRules.universityId, universityId));
  return ownFromRow(row);
}

function ownFromRow(row: typeof feeInstituteRules.$inferSelect | undefined): InstituteOwn {
  return {
    reminders: row?.reminders ? readGroup(remindersSchema, row.reminders, null as unknown as Reminders) : null,
    lateFees: row?.lateFees ? readGroup(lateFeesSchema, row.lateFees, null as unknown as LateFees) : null,
    limits: row?.limits ? readGroup(limitsSchema, row.limits, null as unknown as Limits) : null,
    setByZinny: GROUPS.filter((g) => row?.setByZinny?.includes(g)),
    updatedAt: row?.updatedAt ?? null,
  };
}

/** The rules in force at an institute: its own groups where it has them, Zinny's otherwise. */
export type FeeRules = FeeGroups & { source: { reminders: "zinny" | "institute"; lateFees: "zinny" | "institute"; limits: "zinny" | "institute" } };

/**
 * The fee rules in force at one institute. No permission check, like `readFeeDefaults`: the
 * caller has checked its own. Values the Super Admin set for the institute always count
 * (limits are only ever theirs); reminders or late fees the institute set itself count only
 * while Zinny allows institutes to set them.
 */
export async function feeRulesFor(universityId: string): Promise<FeeRules> {
  const [d, own] = await Promise.all([readFeeDefaults(), readOwn(universityId)]);
  const counts = (g: "reminders" | "lateFees") => own.setByZinny.includes(g) || d.institutesMay[g];
  const reminders = own.reminders && counts("reminders") ? own.reminders : null;
  const lateFees = own.lateFees && counts("lateFees") ? own.lateFees : null;
  return {
    reminders: reminders ?? d.reminders,
    lateFees: lateFees ?? d.lateFees,
    limits: own.limits ?? d.limits,
    source: { reminders: reminders ? "institute" : "zinny", lateFees: lateFees ? "institute" : "zinny", limits: own.limits ? "institute" : "zinny" },
  };
}

const toTemplate = (r: typeof feeTemplates.$inferSelect): FeeTemplate => ({
  id: r.id,
  name: r.name,
  parts: readGroup(z.array(templatePartSchema), r.parts, []),
  position: r.position,
  archived: !!r.archivedAt,
});

const toConcession = (r: typeof feeConcessionTypes.$inferSelect): ConcessionType => ({
  id: r.id,
  name: r.name,
  kind: r.kind === "flat" ? "flat" : "percent",
  defaultValue: r.defaultValue,
  maxValue: r.maxValue,
  position: r.position,
  archived: !!r.archivedAt,
});

/** The instalment templates, in order. Archived ones only when asked. */
export async function listFeeTemplates(opts: { includeArchived?: boolean } = {}): Promise<FeeTemplate[]> {
  const rows = await systemDb()
    .select()
    .from(feeTemplates)
    .where(opts.includeArchived ? undefined : isNull(feeTemplates.archivedAt))
    .orderBy(asc(feeTemplates.position), asc(feeTemplates.name));
  return rows.map(toTemplate);
}

/** The concession types, in order. Archived ones only when asked. */
export async function listConcessionTypes(opts: { includeArchived?: boolean } = {}): Promise<ConcessionType[]> {
  const rows = await systemDb()
    .select()
    .from(feeConcessionTypes)
    .where(opts.includeArchived ? undefined : isNull(feeConcessionTypes.archivedAt))
    .orderBy(asc(feeConcessionTypes.position), asc(feeConcessionTypes.name));
  return rows.map(toConcession);
}

/* ─────────────────────────── Who may change what ─────────────────────────── */

/** The Super Admin and Zinny's Finance role. */
export function canManageFeeRules(actor: Actor): boolean {
  return canPlatform(actor, "platform.finance");
}

function assertManageFeeRules(actor: Actor) {
  if (!canManageFeeRules(actor)) throw new ForbiddenError("Only the Super Admin or Zinny's Finance team can change Zinny's fee rules.");
}

/** An audit entry written on the system connection: Zinny's own rules belong to no institute, an institute's to that institute. */
async function auditTx(tx: Tx, actor: Actor, universityId: string | null, action: string, entity: string, entityId: string | null, data: Record<string, unknown>) {
  await tx.insert(auditLog).values({
    universityId,
    actorUserId: actor.userId || null,
    supportSessionId: actor.supportSessionId ?? null,
    action,
    entity,
    entityId,
    data: auditData(actor, data),
  });
}

/* ─────────────────────────── Zinny's rules ─────────────────────────── */

export type FeeDefaultsPatch = Partial<{ reminders: unknown; lateFees: unknown; limits: unknown; institutesMay: unknown }>;

/**
 * Changes Zinny's own rules, group by group. Needs `platform.finance`. Zinny's row is locked
 * while it changes, so two saves at once each build on the other's.
 */
export async function saveFeeDefaults(actor: Actor, patch: FeeDefaultsPatch): Promise<FeeDefaults> {
  assertManageFeeRules(actor);
  return systemDb().transaction(async (tx) => {
    const empty = { reminders: NOTHING_SET.reminders, lateFees: NOTHING_SET.lateFees, limits: NOTHING_SET.limits, institutesMay: NOTHING_SET.institutesMay };
    await tx.insert(feeDefaults).values({ id: "zinny", ...empty }).onConflictDoNothing();
    const [row] = await tx.select().from(feeDefaults).where(eq(feeDefaults.id, "zinny")).for("update");
    const before = defaultsFromRow(row);
    const next: FeeDefaults = {
      reminders: patch.reminders !== undefined ? checkSwitchedOff(checkReminders, patch.reminders, before.reminders) : before.reminders,
      lateFees: patch.lateFees !== undefined ? checkSwitchedOff(checkLateFees, patch.lateFees, before.lateFees) : before.lateFees,
      limits: patch.limits !== undefined ? checkLimits(patch.limits) : before.limits,
      institutesMay: patch.institutesMay !== undefined ? checkGroup(institutesMaySchema, patch.institutesMay, "What institutes may change") : before.institutesMay,
      updatedAt: new Date(),
    };
    const changed = (["reminders", "lateFees", "limits", "institutesMay"] as const).filter((k) => !same(before[k], next[k]));
    if (changed.length === 0) return before;
    await tx
      .update(feeDefaults)
      .set({ reminders: next.reminders, lateFees: next.lateFees, limits: next.limits, institutesMay: next.institutesMay, updatedAt: next.updatedAt!, updatedBy: actor.userId || null })
      .where(eq(feeDefaults.id, "zinny"));
    await auditTx(tx, actor, null, "fees.defaults_update", "fee_defaults", "zinny", {
      changed,
      before: Object.fromEntries(changed.map((k) => [k, before[k]])),
      after: Object.fromEntries(changed.map((k) => [k, next[k]])),
    });
    return next;
  });
}

/* ─────────────────────────── Templates ─────────────────────────── */

const cleanName = (name: unknown, what: string) => {
  const n = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  if (n.length < 2 || n.length > 60) throw new ValidationError(`Give the ${what} a name of 2 to 60 characters.`);
  return n;
};

/** Parts that make a whole fee, falling due in order. */
function checkParts(value: unknown): TemplatePart[] {
  const parts = checkGroup(z.array(templatePartSchema).min(1, "Add at least one part.").max(36, "A template has at most 36 parts."), value, "Parts");
  const total = parts.reduce((n, p) => n + p.shareBp, 0);
  if (total !== 10_000) throw new ValidationError(`The parts must add up to 100%. They add up to ${(total / 100).toLocaleString("en-IN")}%.`);
  for (let i = 1; i < parts.length; i++) {
    if (parts[i].afterDays <= parts[i - 1].afterDays) throw new ValidationError("Each part falls due after the one before it. Put the days in order.");
  }
  return parts;
}

async function nameTaken(tx: Tx, table: typeof feeTemplates | typeof feeConcessionTypes, name: string, exceptId?: string) {
  const [row] = await tx
    .select({ id: table.id })
    .from(table)
    .where(and(sql`lower(${table.name}) = lower(${name})`, isNull(table.archivedAt), exceptId ? sql`${table.id} <> ${exceptId}` : undefined));
  return !!row;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Adds an instalment template at the end of the list. Needs `platform.finance`. */
export async function createFeeTemplate(actor: Actor, input: { name: unknown; parts: unknown }): Promise<FeeTemplate> {
  assertManageFeeRules(actor);
  const name = cleanName(input.name, "template");
  const parts = checkParts(input.parts);
  return systemDb().transaction(async (tx) => {
    if (await nameTaken(tx, feeTemplates, name)) throw new ConflictError(`There is already a template called ${name}.`, "name_taken");
    const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${feeTemplates.position}), 0)::int` }).from(feeTemplates);
    const [row] = await tx.insert(feeTemplates).values({ name, parts, position: last + 1, updatedBy: actor.userId || null }).returning();
    await auditTx(tx, actor, null, "fees.template_create", "fee_template", row.id, { name, parts });
    return toTemplate(row);
  }).catch(nameClash("template", name));
}

/** Changes a template's name or parts. Plans already made from it keep their own parts. Needs `platform.finance`. */
export async function updateFeeTemplate(actor: Actor, id: string, input: { name?: unknown; parts?: unknown }): Promise<FeeTemplate> {
  assertManageFeeRules(actor);
  if (!UUID_RE.test(id)) throw new NotFoundError("Template");
  return systemDb().transaction(async (tx) => {
    const [before] = await tx.select().from(feeTemplates).where(eq(feeTemplates.id, id)).for("update");
    if (!before) throw new NotFoundError("Template");
    const name = input.name !== undefined ? cleanName(input.name, "template") : before.name;
    const parts = input.parts !== undefined ? checkParts(input.parts) : (before.parts as TemplatePart[]);
    if (!before.archivedAt && (await nameTaken(tx, feeTemplates, name, id))) throw new ConflictError(`There is already a template called ${name}.`, "name_taken");
    const [row] = await tx.update(feeTemplates).set({ name, parts, updatedAt: new Date(), updatedBy: actor.userId || null }).where(eq(feeTemplates.id, id)).returning();
    await auditTx(tx, actor, null, "fees.template_update", "fee_template", id, { before: { name: before.name, parts: before.parts }, after: { name, parts } });
    return toTemplate(row);
  }).catch(nameClash("template", typeof input.name === "string" ? input.name.trim() : "that name"));
}

/** Archives a template (it stops being offered) or brings it back. Needs `platform.finance`. */
export async function setFeeTemplateArchived(actor: Actor, id: string, archived: boolean): Promise<FeeTemplate> {
  assertManageFeeRules(actor);
  if (!UUID_RE.test(id)) throw new NotFoundError("Template");
  return systemDb().transaction(async (tx) => {
    const [before] = await tx.select().from(feeTemplates).where(eq(feeTemplates.id, id)).for("update");
    if (!before) throw new NotFoundError("Template");
    if (!!before.archivedAt === archived) return toTemplate(before);
    if (!archived && (await nameTaken(tx, feeTemplates, before.name, id))) throw new ConflictError(`Another template is called ${before.name}. Rename one of them first.`, "name_taken");
    const [row] = await tx.update(feeTemplates).set({ archivedAt: archived ? new Date() : null, updatedAt: new Date(), updatedBy: actor.userId || null }).where(eq(feeTemplates.id, id)).returning();
    await auditTx(tx, actor, null, archived ? "fees.template_archive" : "fees.template_restore", "fee_template", id, { name: before.name });
    return toTemplate(row);
  }).catch(nameClash("template", "that name"));
}

/* ─────────────────────────── Concession types ─────────────────────────── */

function checkConcession(input: { kind?: unknown; defaultValue?: unknown; maxValue?: unknown }, before?: ConcessionType) {
  const kind = input.kind !== undefined ? input.kind : before?.kind;
  if (kind !== "percent" && kind !== "flat") throw new ValidationError("A concession is a percent of the fee or a fixed amount.");
  const top = kind === "percent" ? 10_000 : 100_000_000;
  const what = kind === "percent" ? "percent" : "amount";
  const value = (v: unknown, fallback: number | undefined, label: string) => {
    const n = v !== undefined ? v : fallback;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > top) throw new ValidationError(`Give the ${label} ${what} as a number from 0 to ${kind === "percent" ? "100%" : "₹10,00,000"}.`);
    return n;
  };
  const maxValue = value(input.maxValue, before?.maxValue, "most");
  const defaultValue = value(input.defaultValue, before?.defaultValue, "usual");
  if (defaultValue > maxValue) throw new ValidationError("The usual value can't be more than the most.");
  if (maxValue === 0) throw new ValidationError(`Set the most ${what} this concession may take off.`);
  return { kind: kind as ConcessionKind, defaultValue, maxValue };
}

/** Adds a concession type at the end of the list. Needs `platform.finance`. */
export async function createConcessionType(actor: Actor, input: { name: unknown; kind: unknown; defaultValue: unknown; maxValue: unknown }): Promise<ConcessionType> {
  assertManageFeeRules(actor);
  const name = cleanName(input.name, "concession");
  const v = checkConcession(input);
  return systemDb().transaction(async (tx) => {
    if (await nameTaken(tx, feeConcessionTypes, name)) throw new ConflictError(`There is already a concession called ${name}.`, "name_taken");
    const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${feeConcessionTypes.position}), 0)::int` }).from(feeConcessionTypes);
    const [row] = await tx.insert(feeConcessionTypes).values({ name, ...v, position: last + 1, updatedBy: actor.userId || null }).returning();
    await auditTx(tx, actor, null, "fees.concession_type_create", "fee_concession_type", row.id, { name, ...v });
    return toConcession(row);
  }).catch(nameClash("concession", name));
}

/** Changes a concession type. Concessions already given keep their amounts. Needs `platform.finance`. */
export async function updateConcessionType(actor: Actor, id: string, input: { name?: unknown; kind?: unknown; defaultValue?: unknown; maxValue?: unknown }): Promise<ConcessionType> {
  assertManageFeeRules(actor);
  if (!UUID_RE.test(id)) throw new NotFoundError("Concession");
  return systemDb().transaction(async (tx) => {
    const [row0] = await tx.select().from(feeConcessionTypes).where(eq(feeConcessionTypes.id, id)).for("update");
    if (!row0) throw new NotFoundError("Concession");
    const before = toConcession(row0);
    const name = input.name !== undefined ? cleanName(input.name, "concession") : before.name;
    const v = checkConcession(input, before);
    if (!before.archived && (await nameTaken(tx, feeConcessionTypes, name, id))) throw new ConflictError(`There is already a concession called ${name}.`, "name_taken");
    const [row] = await tx.update(feeConcessionTypes).set({ name, ...v, updatedAt: new Date(), updatedBy: actor.userId || null }).where(eq(feeConcessionTypes.id, id)).returning();
    await auditTx(tx, actor, null, "fees.concession_type_update", "fee_concession_type", id, { before: { name: before.name, kind: before.kind, defaultValue: before.defaultValue, maxValue: before.maxValue }, after: { name, ...v } });
    return toConcession(row);
  }).catch(nameClash("concession", typeof input.name === "string" ? input.name.trim() : "that name"));
}

/** Archives a concession type or brings it back. Needs `platform.finance`. */
export async function setConcessionTypeArchived(actor: Actor, id: string, archived: boolean): Promise<ConcessionType> {
  assertManageFeeRules(actor);
  if (!UUID_RE.test(id)) throw new NotFoundError("Concession");
  return systemDb().transaction(async (tx) => {
    const [before] = await tx.select().from(feeConcessionTypes).where(eq(feeConcessionTypes.id, id)).for("update");
    if (!before) throw new NotFoundError("Concession");
    if (!!before.archivedAt === archived) return toConcession(before);
    if (!archived && (await nameTaken(tx, feeConcessionTypes, before.name, id))) throw new ConflictError(`Another concession is called ${before.name}. Rename one of them first.`, "name_taken");
    const [row] = await tx.update(feeConcessionTypes).set({ archivedAt: archived ? new Date() : null, updatedAt: new Date(), updatedBy: actor.userId || null }).where(eq(feeConcessionTypes.id, id)).returning();
    await auditTx(tx, actor, null, archived ? "fees.concession_type_archive" : "fees.concession_type_restore", "fee_concession_type", id, { name: before.name });
    return toConcession(row);
  }).catch(nameClash("concession", "that name"));
}

/** Moves a template or a concession type one place up or down. Needs `platform.finance`. */
export async function moveFeeListItem(actor: Actor, list: "templates" | "concessions", id: string, direction: "up" | "down"): Promise<void> {
  assertManageFeeRules(actor);
  if (!UUID_RE.test(id)) throw new NotFoundError("Item");
  const table = list === "templates" ? feeTemplates : feeConcessionTypes;
  await systemDb().transaction(async (tx) => {
    const rows = await tx.select({ id: table.id, position: table.position }).from(table).where(isNull(table.archivedAt)).orderBy(asc(table.position), asc(table.name)).for("update");
    const i = rows.findIndex((r) => r.id === id);
    if (i < 0) throw new NotFoundError("Item");
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= rows.length) return;
    const order = rows.map((r) => r.id);
    [rows[i], rows[j]] = [rows[j], rows[i]];
    for (const [k, r] of rows.entries()) await tx.update(table).set({ position: k + 1 }).where(eq(table.id, r.id));
    await auditTx(tx, actor, null, "fees.reorder", list === "templates" ? "fee_template" : "fee_concession_type", id, {
      direction,
      before: { position: i + 1, order },
      after: { position: j + 1, order: rows.map((r) => r.id) },
    });
  });
}

/* ─────────────────────────── An institute's rules ─────────────────────────── */

/** One institute as the panel's fees page lists it: which groups it sets itself. */
export type FeeRuleInstitute = { id: string; name: string; slug: string; own: { reminders: boolean; lateFees: boolean; limits: boolean } };

/** Every institute, by name, with the groups each sets itself. For the panel's fees page. Needs `platform.finance`. */
export async function listFeeRuleInstitutes(actor: Actor): Promise<FeeRuleInstitute[]> {
  assertManageFeeRules(actor);
  const rows = await systemDb()
    .select({
      id: universities.id,
      name: universities.name,
      slug: universities.slug,
      reminders: sql<boolean>`${feeInstituteRules.reminders} is not null`,
      lateFees: sql<boolean>`${feeInstituteRules.lateFees} is not null`,
      limits: sql<boolean>`${feeInstituteRules.limits} is not null`,
    })
    .from(universities)
    .leftJoin(feeInstituteRules, eq(feeInstituteRules.universityId, universities.id))
    .orderBy(asc(universities.name));
  return rows.map((r) => ({ id: r.id, name: r.name, slug: r.slug, own: { reminders: !!r.reminders, lateFees: !!r.lateFees, limits: !!r.limits } }));
}


export type InstituteFeeRules = {
  institute: { id: string; name: string; slug: string };
  zinny: FeeDefaults;
  own: InstituteOwn;
  inForce: FeeRules;
  /** The groups this viewer may change here. */
  mayChange: { reminders: boolean; lateFees: boolean; limits: boolean };
};

/**
 * Whether the actor speaks for Zinny here: the Super Admin or Zinny's Finance role on the
 * panel's own screens. Inside an institute (support mode, or holding a role there too) they
 * act with the institute's rights, so nothing they do there locks the institute out.
 */
function actsForZinny(actor: Actor) {
  return canManageFeeRules(actor) && !actor.universityId;
}

/**
 * What this actor may change: Zinny (any institute) every group; the institute itself the
 * groups Zinny allows institutes, except one the Super Admin set for it.
 */
function institutePower(actor: Actor, universityId: string, defaults: FeeDefaults, own: InstituteOwn): InstituteFeeRules["mayChange"] {
  if (actsForZinny(actor)) return { reminders: true, lateFees: true, limits: true };
  const self = actor.universityId === universityId && !actor.limitedSession && can(actor, "finance.manage", { universityId });
  const may = (g: "reminders" | "lateFees") => self && defaults.institutesMay[g] && !own.setByZinny.includes(g);
  return { reminders: may("reminders"), lateFees: may("lateFees"), limits: false };
}

/**
 * An institute's fee rules: Zinny's, its own, and those in force. For the Super Admin and
 * Zinny's Finance role (any institute), and for the institute's people who see Finance.
 */
export async function getInstituteFeeRules(actor: Actor, universityId: string): Promise<InstituteFeeRules> {
  if (!UUID_RE.test(universityId)) throw new NotFoundError("Institute");
  const sees = actsForZinny(actor) || (actor.universityId === universityId && can(actor, "finance.view", { universityId }));
  if (!sees) throw new ForbiddenError();
  const [[institute], zinny, own, inForce] = await Promise.all([
    systemDb().select({ id: universities.id, name: universities.name, slug: universities.slug }).from(universities).where(eq(universities.id, universityId)),
    readFeeDefaults(),
    readOwn(universityId),
    feeRulesFor(universityId),
  ]);
  if (!institute) throw new NotFoundError("Institute");
  return { institute, zinny, own, inForce, mayChange: institutePower(actor, universityId, zinny, own) };
}

/** Each group: its own values, or null for "Zinny's default". Groups left out stay as they are. */
export type InstituteRulesPatch = Partial<{ reminders: unknown; lateFees: unknown; limits: unknown }>;

/**
 * Sets an institute's own fee rules. The Super Admin and Zinny's Finance role (on the panel)
 * may set any group, limits included, and what they set stays theirs until they put it back
 * to Zinny's default; the institute's own `finance.manage` only reminders and late fees, only
 * while Zinny allows it, and not a group Zinny set for it. A limited session can't.
 *
 * The institute's row is locked while it changes. Zinny's saves run on the system connection;
 * the institute's own run under its row-level security (and a test key's roll back).
 */
export async function saveInstituteFeeRules(actor: Actor, universityId: string, patch: InstituteRulesPatch): Promise<InstituteFeeRules> {
  if (!UUID_RE.test(universityId)) throw new NotFoundError("Institute");
  const byZinny = actsForZinny(actor);
  if (!byZinny && actor.universityId !== universityId) throw new ForbiddenError();
  const zinny = await readFeeDefaults();
  const groups = GROUPS.filter((g) => patch[g] !== undefined);
  const run = <T>(fn: (tx: Tx) => Promise<T>) => (byZinny ? systemDb().transaction(fn) : withTenant(actor, fn));
  await run(async (tx) => {
    const [uni] = await tx.select({ id: universities.id }).from(universities).where(eq(universities.id, universityId));
    if (!uni) throw new NotFoundError("Institute");
    await tx.insert(feeInstituteRules).values({ universityId }).onConflictDoNothing();
    const [row] = await tx.select().from(feeInstituteRules).where(eq(feeInstituteRules.universityId, universityId)).for("update");
    const before = ownFromRow(row);
    const may = institutePower(actor, universityId, zinny, before);
    for (const g of groups) {
      if (!may[g]) {
        const what = g === "reminders" ? "reminders" : "late fees";
        throw new ForbiddenError(
          g === "limits"
            ? "Only Zinny sets an institute's fee limits."
            : before.setByZinny.includes(g)
              ? `Zinny set your ${what}. Ask Zinny to change them.`
              : `Zinny sets the ${what} for every institute. Ask Zinny to change them.`,
        );
      }
    }
    const next: Partial<InstituteOwn> = {};
    if (patch.reminders !== undefined) next.reminders = patch.reminders === null ? null : checkSwitchedOff(checkReminders, patch.reminders, before.reminders ?? zinny.reminders);
    if (patch.lateFees !== undefined) next.lateFees = patch.lateFees === null ? null : checkSwitchedOff(checkLateFees, patch.lateFees, before.lateFees ?? zinny.lateFees);
    if (patch.limits !== undefined) next.limits = patch.limits === null ? null : checkLimits(patch.limits);
    // Who holds each group after this save: Zinny for what it set (and not for "Zinny's default").
    const setByZinny = GROUPS.filter((g) => (groups.includes(g) ? byZinny && next[g] !== null : before.setByZinny.includes(g)));
    const changed = groups.filter((g) => !same(before[g], next[g]) || before.setByZinny.includes(g) !== setByZinny.includes(g));
    if (changed.length === 0) return;
    await tx
      .update(feeInstituteRules)
      .set({ ...Object.fromEntries(changed.map((g) => [g, next[g]])), setByZinny, updatedAt: new Date(), updatedBy: actor.userId || null })
      .where(eq(feeInstituteRules.universityId, universityId));
    const data = {
      changed,
      byZinny,
      before: Object.fromEntries(changed.map((g) => [g, before[g]])),
      after: Object.fromEntries(changed.map((g) => [g, next[g]])),
      setByZinny: { before: before.setByZinny, after: setByZinny },
    };
    if (byZinny) await auditTx(tx, actor, universityId, "fees.institute_rules_update", "fee_institute_rules", universityId, data);
    else await audit(tx, actor, "fees.institute_rules_update", "fee_institute_rules", universityId, data);
  });
  return getInstituteFeeRules(actor, universityId);
}
