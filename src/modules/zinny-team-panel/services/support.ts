/**
 * Support (platform.support_mode): entering a university's space through support mode,
 * who is in which university right now, force-ending a session, and the full activity
 * log with filters and CSV export.
 *
 * Entering and leaving go through core (`enterSupportMode`, `exitSupportMode`), which
 * log `support.enter` and `support.exit` in the university's audit log. Everything a
 * team member does inside carries the support session id.
 */
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, sql, type SQL } from "drizzle-orm";
import { auditLog, customRoles, roleAssignments, supportSessions, universities, users } from "@/db/schema";
import { assertPlatform, enterSupportMode, exitSupportMode, extendSupportMode, supportSessionExtended, type Actor } from "@/server/core";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { ROLE_LABELS } from "@/server/authz/roles";
import { adminLanding } from "../lib/support-links";
import { FLAG_LABEL, MODULE_LABEL, PLATFORM_ROLE_LABELS, isPlatformRole } from "../lib/constants";
import { planNameFallback } from "./plans";
import { formatDate, formatDateTime, formatINR, isDate } from "../lib/format";
import { db, isUuid, logAction, universityOrThrow } from "./shared";

/* ─────────────────────────── Sessions ─────────────────────────── */

export type SessionRow = {
  id: string;
  reason: string;
  startedAt: Date;
  expiresAt: Date;
  endedAt: Date | null;
  staffUserId: string;
  staffName: string;
  staffEmail: string;
  universityId: string;
  universityName: string;
  slug: string;
  /** Changes made inside the university during the session. */
  actions: number;
  /** Who force-ended it, when someone did. */
  forcedByName: string | null;
};

const sessionCols = {
  id: supportSessions.id,
  reason: supportSessions.reason,
  startedAt: supportSessions.startedAt,
  expiresAt: supportSessions.expiresAt,
  endedAt: supportSessions.endedAt,
  staffUserId: supportSessions.staffUserId,
  staffName: users.name,
  staffEmail: users.email,
  universityId: universities.id,
  universityName: universities.name,
  slug: universities.slug,
  actions: sql<number>`(select count(*) from ${auditLog} a where a.support_session_id = ${supportSessions.id} and a.action not like 'support.%')`.mapWith(Number),
  forcedByName: sql<string | null>`(select fu.name from ${auditLog} f join ${users} fu on fu.id = f.actor_user_id
    where f.action = 'support.force_end' and f.entity_id = ${supportSessions.id}::text order by f.at desc limit 1)`,
};

/** Open sessions right now, newest first: who is in which university. */
export async function activeSessions(actor: Actor, now = new Date()): Promise<SessionRow[]> {
  assertPlatform(actor, "platform.support_mode");
  return db()
    .select(sessionCols)
    .from(supportSessions)
    .innerJoin(users, eq(users.id, supportSessions.staffUserId))
    .innerJoin(universities, eq(universities.id, supportSessions.universityId))
    .where(and(isNull(supportSessions.endedAt), gt(supportSessions.expiresAt, now)))
    .orderBy(desc(supportSessions.startedAt));
}

/** The latest sessions, open or not. */
export async function recentSessions(actor: Actor, limit = 15): Promise<SessionRow[]> {
  assertPlatform(actor, "platform.support_mode");
  return db()
    .select(sessionCols)
    .from(supportSessions)
    .innerJoin(users, eq(users.id, supportSessions.staffUserId))
    .innerJoin(universities, eq(universities.id, supportSessions.universityId))
    .orderBy(desc(supportSessions.startedAt))
    .limit(Math.min(Math.max(limit, 1), 100));
}

export function sessionState(s: Pick<SessionRow, "endedAt" | "expiresAt">, now = new Date()): "open" | "ended" | "expired" {
  if (s.endedAt) return "ended";
  return s.expiresAt <= now ? "expired" : "open";
}

/** Universities to pick from, with the one this person supported last chosen first. */
export async function supportPicker(actor: Actor) {
  assertPlatform(actor, "platform.support_mode");
  const conn = db();
  const unis = await conn
    .select({ id: universities.id, name: universities.name, slug: universities.slug, status: universities.status })
    .from(universities)
    .orderBy(asc(universities.name));
  const [last] = await conn
    .select({ universityId: supportSessions.universityId })
    .from(supportSessions)
    .where(eq(supportSessions.staffUserId, actor.userId))
    .orderBy(desc(supportSessions.startedAt))
    .limit(1);
  return { universities: unis, lastUniversityId: last?.universityId ?? unis[0]?.id ?? null };
}

/**
 * Enters a university's space (core `enterSupportMode`, which logs support.enter). Returns
 * where to go: its admin panel, or the exact admin page `to` names ("Open in institute"),
 * when that is a safe path inside the panel.
 */
export async function startSupport(actor: Actor, universityId: string, reason: string, opts: { to?: string | null } = {}) {
  assertPlatform(actor, "platform.support_mode");
  if (!universityId || !isUuid(universityId)) throw new ValidationError("Pick the institute you are helping.");
  const why = reason.trim();
  if (why.length < 5) throw new ValidationError("Pick a reason, or write a short reason of your own in 5 or more characters, like the ticket number.");
  if (why.length > 300) throw new ValidationError("Keep the reason under 300 characters.");
  const uni = await universityOrThrow(db(), universityId);
  const session = await enterSupportMode(actor, uni.id, why);
  return { sessionId: session.id, slug: uni.slug, universityName: uni.name, landing: adminLanding(uni.slug, opts.to) };
}

/** Leaves your own session (core `exitSupportMode`, which logs support.exit). */
export async function leaveSupport(actor: Actor, sessionId: string) {
  if (!isUuid(sessionId)) throw new NotFoundError("Support session");
  const [s] = await db().select().from(supportSessions).where(eq(supportSessions.id, sessionId));
  if (!s || s.staffUserId !== actor.userId) throw new NotFoundError("Support session");
  if (s.endedAt) throw new ConflictError("You have already left this session.");
  await exitSupportMode(actor, sessionId);
}

/** Adds 60 minutes to your own open session, once; Super Admins only (core `extendSupportMode`). */
export async function extendSupport(actor: Actor, sessionId: string) {
  if (!isUuid(sessionId)) throw new NotFoundError("Support session");
  return extendSupportMode(actor, sessionId);
}

/** Which of these sessions have had their hour added already. */
export async function extendedSessions(actor: Actor, ids: string[]): Promise<Set<string>> {
  assertPlatform(actor, "platform.support_mode");
  const out = new Set<string>();
  for (const id of ids) if (isUuid(id) && (await supportSessionExtended(id))) out.add(id);
  return out;
}

/* ─────────────────────────── Changes made in a session ─────────────────────────── */

/** Audit actions that give someone a role. They lead the summary of a session. */
export const ROLE_GIVEN_ACTIONS: ReadonlySet<string> = new Set(["role.assign"]);

export type SessionChange = {
  id: string;
  at: Date;
  action: string;
  /** "Gave Ravi Kumar the Institute Admin role", or the log's label for the action. */
  what: string;
  detail: string;
};

export type SessionSummary = {
  session: SessionRow;
  /** Roles given in the session, first, oldest first. */
  rolesGiven: SessionChange[];
  /** Every other change, oldest first. */
  others: SessionChange[];
};

/**
 * "Changes made in this session" (docs/v2/admin-redesign.md 3.5): every entry the session
 * wrote in the institute's log, apart from entering, leaving and adding time, with the roles
 * given first. Any holder of platform.support_mode can read any session's summary, as the
 * activity log already allows.
 */
export async function sessionChanges(actor: Actor, sessionId: string): Promise<SessionSummary> {
  assertPlatform(actor, "platform.support_mode");
  if (!isUuid(sessionId)) throw new NotFoundError("Support session");
  const conn = db();
  const [session] = await conn
    .select(sessionCols)
    .from(supportSessions)
    .innerJoin(users, eq(users.id, supportSessions.staffUserId))
    .innerJoin(universities, eq(universities.id, supportSessions.universityId))
    .where(eq(supportSessions.id, sessionId));
  if (!session) throw new NotFoundError("Support session");
  const rows = await conn
    .select({ id: auditLog.id, at: auditLog.at, action: auditLog.action, data: auditLog.data })
    .from(auditLog)
    .where(and(eq(auditLog.supportSessionId, sessionId), eq(auditLog.universityId, session.universityId), sql`${auditLog.action} not like 'support.%'`))
    .orderBy(asc(auditLog.at), asc(auditLog.id))
    .limit(500);
  // The people roles were given to, by name.
  const ids = [...new Set(rows.map((r) => (r.data as Record<string, unknown> | null)?.userId).filter((v): v is string => typeof v === "string" && isUuid(v)))];
  const names = new Map(ids.length ? (await conn.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids))).map((u) => [u.id, u.name]) : []);
  // Custom roles by their own name ("Gave Ravi the Exam Cell role"), from this institute only.
  const customIds = [...new Set(rows.map((r) => (r.data as Record<string, unknown> | null)?.customRoleId).filter((v): v is string => typeof v === "string" && isUuid(v)))];
  const customNames = new Map(
    customIds.length
      ? (
          await conn
            .select({ id: customRoles.id, name: customRoles.name })
            .from(customRoles)
            .where(and(inArray(customRoles.id, customIds), eq(customRoles.universityId, session.universityId)))
        ).map((c) => [c.id, c.name])
      : [],
  );
  const line = (r: (typeof rows)[number]): SessionChange => {
    const data = (r.data ?? {}) as Record<string, unknown>;
    if (ROLE_GIVEN_ACTIONS.has(r.action)) {
      const who = typeof data.userId === "string" ? (names.get(data.userId) ?? "someone") : "someone";
      const custom = typeof data.customRoleId === "string" ? customNames.get(data.customRoleId) : null;
      const builtIn = typeof data.role === "string" && data.role in ROLE_LABELS && !data.role.startsWith("custom_") ? ROLE_LABELS[data.role as keyof typeof ROLE_LABELS] : null;
      const role = custom ?? builtIn;
      const unnamedCustom = typeof data.role === "string" && data.role.startsWith("custom_");
      return { id: r.id, at: r.at, action: r.action, what: role ? `Gave ${who} the ${role} role` : `Gave ${who} ${unnamedCustom ? "a custom" : "a"} role`, detail: "" };
    }
    return { id: r.id, at: r.at, action: r.action, what: actionLabel(r.action), detail: describeDetails(data, { action: r.action }) };
  };
  const all = rows.map(line);
  return { session, rolesGiven: all.filter((c) => ROLE_GIVEN_ACTIONS.has(c.action)), others: all.filter((c) => !ROLE_GIVEN_ACTIONS.has(c.action)) };
}

/**
 * Ends someone else's open session now. The session's owner is out of the university
 * on their next click. Logged as `support.force_end` in the university's audit log,
 * with who ended it and why, next to core's own `support.exit`.
 */
export async function forceEndSupport(actor: Actor, sessionId: string, reason: string) {
  assertPlatform(actor, "platform.support_mode");
  if (!isUuid(sessionId)) throw new NotFoundError("Support session");
  const [s] = await db()
    .select({ session: supportSessions, name: users.name, email: users.email })
    .from(supportSessions)
    .innerJoin(users, eq(users.id, supportSessions.staffUserId))
    .where(eq(supportSessions.id, sessionId));
  if (!s) throw new NotFoundError("Support session");
  if (s.session.endedAt || s.session.expiresAt <= new Date()) throw new ConflictError("This session has already ended.");
  if (s.session.staffUserId === actor.userId) {
    await exitSupportMode(actor, sessionId);
    return { forced: false };
  }
  const why = reason.trim();
  if (why.length < 5) throw new ValidationError("Write why you are ending this session.");
  if (why.length > 300) throw new ValidationError("Keep the reason under 300 characters.");

  // Core's exitSupportMode ends only the caller's own session (it matches the session's
  // owner). Until core offers a force-end (requested in the handoff), the panel ends it on
  // the owner's behalf with a bare actor that holds no roles and can do nothing else,
  // and logs below who actually ended it.
  const owner: Actor = { userId: s.session.staffUserId, name: s.name, email: s.email, universityId: null, assignments: [], supportSessionId: null };
  await exitSupportMode(owner, sessionId);
  await db().transaction((tx) =>
    logAction(tx, actor, { universityId: s.session.universityId, inUniversityLog: true }, "support.force_end", "support_session", sessionId, {
      staffUserId: s.session.staffUserId,
      staffName: s.name,
      reason: why,
    }),
  );
  return { forced: true };
}

/* ─────────────────────────── Activity log ─────────────────────────── */

export const ACTION_LABELS: Record<string, string> = {
  "plat.demo_request": "Requested a demo on the website",
  "support.enter": "Entered support mode",
  "support.exit": "Left support mode",
  "support.force_end": "Force-ended a support session",
  "support.extend": "Added 60 minutes to a support session",
  "plat.inspect.start": "Started looking inside, read only",
  "plat.inspect.stop": "Stopped looking inside",
  "role.assign": "Gave a role",
  "role.revoke": "Removed a role",
  "user.add": "Added a person",
  "department.create": "Added a department",
  "plat.people.view": "Viewed the users list",
  "plat.person.view": "Viewed a person's details",
  "plat.person.edit": "Edited a user's details",
  "plat.view_as.start": "Started viewing as a student, read only",
  "plat.view_as.stop": "Stopped viewing as a student",
  "plat.impersonate.start": "Signed in as someone",
  "plat.impersonate.stop": "Stopped being signed in as someone",
  "plat.password.set": "Set someone's password",
  "plat.plan.create": "Created a plan",
  "plat.plan.update": "Changed a plan",
  "plat.plan.archive": "Archived a plan",
  "plat.plan.restore": "Restored a plan",
  "plat.plan.delete": "Deleted a plan",
  "university.create": "Created the institute",
  "university.update": "Changed the institute's details",
  "platform.role_grant": "Gave a Zinny team role",
  "platform.role_revoke": "Removed a Zinny team role",
  "role.create": "Created a role",
  "role.update": "Changed a role's permissions",
  "role.reset": "Reset a role to the default",
  "role.delete": "Deleted a role",
  "plat.licence.create": "Set up the licence",
  "plat.licence.update": "Changed the licence",
  "plat.alert.raise": "Licence warning raised",
  "plat.alert.resolve": "Licence warning cleared",
  "plat.alert.acknowledge": "Marked a licence warning as handled",
  "plat.university.suspend": "Suspended the institute",
  "plat.university.reactivate": "Reactivated the institute",
  "plat.review.clear": "Reviewed a course, no issues",
  "plat.flag.create": "Flagged a course",
  "plat.flag.resolve": "Resolved a content flag",
  "plat.partner.create": "Added a partner",
  "plat.partner.update": "Changed a partner",
  "plat.partner.contact_add": "Added a partner contact",
  "plat.partner.contact_remove": "Removed a partner contact",
  "plat.partner.note": "Added a partner note",
  "plat.invoice.create": "Issued a Zinny invoice",
  "plat.invoice.paid": "Marked a Zinny invoice paid",
  "plat.invoice.unpaid": "Marked a Zinny invoice unpaid",
  "plat.invoice.revise": "Revised a Zinny invoice",
  "plat.log.export": "Exported the activity log",
  "plat.data.insert": "Added a row in Data",
  "plat.data.update": "Changed a row in Data",
  "plat.data.delete": "Deleted a row in Data",
};

/** "course.add_lesson" → "Course add lesson" for actions without a label. */
export function actionLabel(action: string) {
  return ACTION_LABELS[action] ?? (action.charAt(0).toUpperCase() + action.slice(1)).replace(/[._]/g, " ");
}

/** What the log calls each detail it shows. Anything else is left out of the summary (the CSV keeps it all). */
const DETAIL_LABELS: Record<string, string> = {
  institute: "Institute",
  reason: "Reason",
  endReason: "Reason",
  name: "Name",
  email: "Email",
  title: "Course",
  number: "Invoice",
  pricePaise: "Price",
  listPricePaise: "List price",
  discountPaise: "Discount",
  discountNote: "Discount note",
  totalPaise: "Total",
  billingMonths: "Months",
  sessionsEnded: "Sessions ended",
  dueDate: "Due",
  paidOn: "Paid on",
  reference: "Reference",
  wasPaidOn: "Was paid on",
  plan: "Plan",
  studentCap: "Student cap",
  staffCap: "Staff cap",
  startDate: "Starts",
  endDate: "Ends",
  modules: "Modules",
  role: "Role",
  admin: "Admin",
  partner: "Partner",
  slug: "Web address",
  kind: "Kind",
  status: "Status",
  category: "Issue",
  note: "Note",
  q: "Search",
  rows: "Rows",
};

const sentence = (v: string) => (v.charAt(0).toUpperCase() + v.slice(1)).replace(/_/g, " ");

function detailValue(key: string, v: unknown): string | null {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
  if (key === "discountPaise" && v === 0) return null;
  if (key.endsWith("Paise") && typeof v === "number") return formatINR(v);
  if (key === "modules" && Array.isArray(v)) return `${v.length} of ${Object.keys(MODULE_LABEL).length}`;
  if (Array.isArray(v) || typeof v === "object") return null;
  const s = String(v);
  if (isDate(s)) return formatDate(s);
  if (key === "plan") return planNameFallback(s);
  if (key === "role") return isPlatformRole(s) ? PLATFORM_ROLE_LABELS[s] : s in ROLE_LABELS ? ROLE_LABELS[s as keyof typeof ROLE_LABELS] : sentence(s);
  if (key === "category") return FLAG_LABEL[s] ?? sentence(s);
  if (key === "kind" || key === "status") return sentence(s);
  return s;
}

/**
 * A short, readable summary of a log entry's details: labelled, with money and dates
 * formatted, and without ids. `skipReason` leaves out a reason already shown beside it.
 */
export function describeDetails(data: Record<string, unknown> | null | undefined, opts: { action?: string; skipReason?: string | null } = {}): string {
  // A licence warning's title says it all ("Demo Institute is at 92% of its student cap").
  if (opts.action?.startsWith("plat.alert.")) return typeof data?.title === "string" ? data.title : "";
  // A revision is its changes: "Total: ₹53,100 → ₹47,200 · Due: 12 Nov 2026 → 30 Nov 2026".
  // A data console change: the table, the row and, for an edit, the columns that changed.
  if (opts.action?.startsWith("plat.data.")) {
    const changed = Array.isArray(data?.changed) ? (data.changed as unknown[]).map(String) : [];
    return [
      typeof data?.table === "string" ? `Table: ${data.table}` : "",
      typeof data?.row === "string" ? `Row: ${data.row}` : "",
      changed.length ? `Changed: ${changed.slice(0, 6).join(", ")}${changed.length > 6 ? ` and ${changed.length - 6} more` : ""}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (opts.action === "plat.invoice.revise") return [typeof data?.number === "string" ? `Invoice: ${data.number}` : "", ...describeChanges(data?.before, data?.after)].filter(Boolean).slice(0, 5).join(" · ");
  const parts: string[] = [];
  for (const [key, raw] of Object.entries(data ?? {})) {
    const label = DETAIL_LABELS[key];
    if (!label) continue;
    if ((key === "reason" || key === "endReason") && opts.skipReason && String(raw).trim() === opts.skipReason.trim()) continue;
    const value = detailValue(key, raw);
    if (value) parts.push(`${label}: ${value}`);
    if (parts.length === 4) break;
  }
  return parts.join(" · ");
}

const CHANGE_LABELS: Record<string, string> = {
  listPricePaise: "List price",
  discountPaise: "Discount",
  discountNote: "Discount note",
  basePaise: "Net",
  totalPaise: "Total",
  description: "Description",
  periodStart: "Period from",
  periodEnd: "Period to",
  issueDate: "Invoice date",
  dueDate: "Due date",
};

function changeValue(key: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "none";
  if (key.endsWith("Paise") && typeof v === "number") return formatINR(v);
  const s = String(v);
  return isDate(s) ? formatDate(s) : s;
}

/** "Due date: 12 Nov 2026 → 30 Nov 2026" for each value a revision changed. */
export function describeChanges(before: unknown, after: unknown): string[] {
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  return Object.keys(CHANGE_LABELS)
    .filter((k) => k in a || k in b)
    .map((k) => `${CHANGE_LABELS[k]}: ${changeValue(k, b[k])} → ${changeValue(k, a[k])}`);
}

/** The Super Admin who was signed in as the entry's person when it was written, if any. */
export function impersonatorIn(data: Record<string, unknown> | null | undefined): { userId: string; name: string } | null {
  const by = data?.impersonatedBy as { userId?: unknown; name?: unknown } | undefined;
  return by && typeof by.name === "string" && typeof by.userId === "string" ? { userId: by.userId, name: by.name } : null;
}

/** "Asha Rao, by Zara (Zinny)" when a Super Admin was signed in as the person; otherwise their name. */
export function whoLabel(actorName: string | null, data: Record<string, unknown> | null | undefined): string {
  const who = actorName ?? "Zinny system";
  const by = impersonatorIn(data);
  return by ? `${who}, by ${by.name} (Zinny)` : who;
}

export type LogScope = "support" | "all";
export type LogFilters = { scope: LogScope; universityId?: string; personId?: string; action?: string; from?: string; to?: string };

/** Turns query-string values into filters, dropping anything malformed. Returns what was dropped. */
export function parseLogFilters(q: Record<string, string | string[] | undefined>): { filters: LogFilters; problems: string[] } {
  const one = (k: string) => {
    const v = q[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  };
  const problems: string[] = [];
  const filters: LogFilters = { scope: one("scope") === "all" ? "all" : "support" };
  const uni = one("university");
  if (uni) {
    if (isUuid(uni)) filters.universityId = uni;
    else problems.push("university");
  }
  const person = one("person");
  if (person) {
    if (isUuid(person)) filters.personId = person;
    else problems.push("person");
  }
  const action = one("action");
  if (action) {
    if (/^[a-z0-9_.]{2,80}$/.test(action)) filters.action = action;
    else problems.push("action");
  }
  for (const k of ["from", "to"] as const) {
    const v = one(k);
    if (!v) continue;
    if (isDate(v)) filters[k] = v;
    else problems.push(k === "from" ? "from date" : "to date");
  }
  if (filters.from && filters.to && filters.to < filters.from) {
    problems.push("date range");
    delete filters.to;
  }
  return { filters, problems };
}

/** Start of a day in India time, as a moment. */
const istStart = (date: string) => new Date(`${date}T00:00:00+05:30`);

function whereFor(f: LogFilters): SQL {
  const conds: (SQL | undefined)[] = [
    f.scope === "support"
      ? sql`(${auditLog.supportSessionId} is not null or ${auditLog.action} like 'support.%' or ${auditLog.action} like 'plat.impersonate.%' or ${auditLog.action} like 'plat.inspect.%' or ${auditLog.data} ? 'impersonatedBy')`
      : sql`(${auditLog.supportSessionId} is not null or ${auditLog.action} like 'support.%' or ${auditLog.action} like 'plat.%'
             or ${auditLog.action} like 'platform.%' or ${auditLog.action} like 'university.%' or ${auditLog.data} ? 'impersonatedBy')`,
    f.universityId ? sql`(${auditLog.universityId} = ${f.universityId} or ${auditLog.data}->>'universityId' = ${f.universityId})` : undefined,
    // A team member's entries include what they did while signed in as someone else.
    f.personId ? sql`(${auditLog.actorUserId} = ${f.personId} or ${auditLog.data}->'impersonatedBy'->>'userId' = ${f.personId})` : undefined,
    f.action ? eq(auditLog.action, f.action) : undefined,
    f.from ? gte(auditLog.at, istStart(f.from)) : undefined,
    f.to ? lt(auditLog.at, new Date(istStart(f.to).getTime() + 86_400_000)) : undefined,
  ];
  return and(...conds)!;
}

export type LogEntry = {
  id: string;
  at: Date;
  action: string;
  entity: string;
  entityId: string | null;
  data: Record<string, unknown>;
  actorName: string | null;
  actorEmail: string | null;
  universityName: string | null;
  supportSessionId: string | null;
  sessionReason: string | null;
};

function selectLog() {
  return db()
    .select({
      id: auditLog.id,
      at: auditLog.at,
      action: auditLog.action,
      entity: auditLog.entity,
      entityId: auditLog.entityId,
      data: auditLog.data,
      actorName: users.name,
      actorEmail: users.email,
      universityName: universities.name,
      supportSessionId: auditLog.supportSessionId,
      sessionReason: supportSessions.reason,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorUserId))
    .leftJoin(universities, sql`${universities.id}::text = coalesce(${auditLog.universityId}::text, ${auditLog.data}->>'universityId')`)
    .leftJoin(supportSessions, eq(supportSessions.id, auditLog.supportSessionId));
}

export const LOG_PAGE_SIZE = 50;

/** One page of the activity log, newest first. */
export async function activityLog(actor: Actor, filters: LogFilters, page = 1): Promise<{ entries: LogEntry[]; hasMore: boolean; page: number }> {
  assertPlatform(actor, "platform.support_mode");
  const p = Number.isInteger(page) && page > 0 ? Math.min(page, 10_000) : 1;
  const rows = await selectLog()
    .where(whereFor(filters))
    .orderBy(desc(auditLog.at), desc(auditLog.id))
    .limit(LOG_PAGE_SIZE + 1)
    .offset((p - 1) * LOG_PAGE_SIZE);
  return { entries: rows.slice(0, LOG_PAGE_SIZE) as LogEntry[], hasMore: rows.length > LOG_PAGE_SIZE, page: p };
}

/** People and actions to filter the log by. */
export async function activityLogOptions(actor: Actor, scope: LogScope) {
  assertPlatform(actor, "platform.support_mode");
  const conn = db();
  const [people, actions, unis] = await Promise.all([
    conn
      .selectDistinct({ id: users.id, name: users.name })
      .from(users)
      .innerJoin(roleAssignments, eq(roleAssignments.userId, users.id))
      .where(eq(roleAssignments.scopeType, "platform"))
      .orderBy(asc(users.name)),
    conn
      .selectDistinct({ action: auditLog.action })
      .from(auditLog)
      .where(whereFor({ scope }))
      .orderBy(asc(auditLog.action))
      .limit(300),
    conn.select({ id: universities.id, name: universities.name }).from(universities).orderBy(asc(universities.name)),
  ]);
  return { people, actions: actions.map((a) => a.action), universities: unis };
}

export const EXPORT_LIMIT = 50_000;

/** A spreadsheet cell: quoted, and never read as a formula. */
function cell(v: unknown): string {
  let s = v === null || v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The filtered log as CSV (up to 50,000 rows). The export itself is logged. */
export async function activityLogCsv(actor: Actor, filters: LogFilters): Promise<{ csv: string; rows: number; truncated: boolean }> {
  assertPlatform(actor, "platform.support_mode");
  const rows = (await selectLog()
    .where(whereFor(filters))
    .orderBy(desc(auditLog.at), desc(auditLog.id))
    .limit(EXPORT_LIMIT + 1)) as LogEntry[];
  const truncated = rows.length > EXPORT_LIMIT;
  const list = rows.slice(0, EXPORT_LIMIT);
  const head = ["When (IST)", "Person", "Email", "Institute", "Action", "What happened", "Record", "Record id", "Support session", "Session reason", "Details", "Signed in as them (Zinny)"];
  const lines = [head.map(cell).join(",")];
  for (const r of list) {
    lines.push(
      [
        formatDateTime(r.at),
        r.actorName ?? "Zinny system",
        r.actorEmail ?? "",
        r.universityName ?? "",
        r.action,
        actionLabel(r.action),
        r.entity,
        r.entityId ?? "",
        r.supportSessionId ?? "",
        r.sessionReason ?? "",
        r.data && Object.keys(r.data).length ? r.data : "",
        impersonatorIn(r.data)?.name ?? "",
      ]
        .map(cell)
        .join(","),
    );
  }
  await db().transaction((tx) =>
    logAction(tx, actor, { universityId: null }, "plat.log.export", "audit_log", null, { filters, rows: list.length, truncated }),
  );
  // A byte-order mark so spreadsheet apps read ₹ and names in other scripts correctly.
  return { csv: `﻿${lines.join("\r\n")}\r\n`, rows: list.length, truncated };
}
