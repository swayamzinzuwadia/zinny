/**
 * Insights › Activity log (admin redesign 4.10, part 12c): the institute's own audit log, for
 * whoever holds `audit.view` across the institute (Institute Admin by default; others only if
 * their role is given it, appendix B 22). Filters: person, kind of change, record, dates.
 * Zinny's visits (support mode, look inside, sign in as, view as, and any `plat.*` entry Zinny
 * wrote into this institute's log) carry a "Zinny" badge, their reason and how long they lasted.
 *
 * Read only, inside the institute's row-level security; cursor paging on (at, id), newest first.
 */
import { and, desc, eq, gte, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { auditLog, users } from "@/db/schema";
import { assertCan, can, withTenant, type Actor } from "@/server/core";

export const ACTIVITY_KINDS = {
  people: { label: "People and roles", prefixes: ["role.", "user.", "invite.", "department.", "student.", "profile.", "password.", "session."] },
  classes: { label: "Classes and batches", prefixes: ["batch.", "enrolment.", "switch.", "attendance.", "live."] },
  courses: { label: "Courses and tests", prefixes: ["course.", "program.", "content.", "lesson.", "assess.", "assignment.", "poll.", "certificate.", "gamification."] },
  money: { label: "Money", prefixes: ["payment.", "order.", "sales.", "fees.", "manual_invoice.", "invoice", "finance.", "connect."] },
  marketplace: { label: "Marketplace", prefixes: ["marketplace."] },
  website: { label: "Website", prefixes: ["site."] },
  settings: { label: "Settings", prefixes: ["university.", "settings.", "notifications.", "privacy.", "api_key.", "onboarding."] },
  zinny: { label: "Zinny's visits", prefixes: ["plat.", "support."] },
} as const;
export type ActivityKind = keyof typeof ACTIVITY_KINDS;

/** Plain words for the entries people meet most. Anything else falls back to its key, in words. */
const LABELS: Record<string, string> = {
  "support.enter": "Zinny entered support mode",
  "support.exit": "Zinny left support mode",
  "support.extend": "Zinny added 60 minutes to a support session",
  "support.force_end": "Zinny ended a support session",
  "plat.inspect.start": "Zinny started looking inside, read only",
  "plat.inspect.stop": "Zinny stopped looking inside",
  "plat.impersonate.start": "Zinny signed in as someone",
  "plat.impersonate.stop": "Zinny stopped being signed in as someone",
  "plat.view_as.start": "Zinny started viewing as a student, read only",
  "plat.view_as.stop": "Zinny stopped viewing as a student",
  "plat.person.view": "Zinny viewed a person's details",
  "plat.person.edit": "Zinny edited a person's details",
  "plat.password.set": "Zinny set someone's password",
  "plat.licence.create": "Zinny set up the licence",
  "plat.licence.update": "Zinny changed the licence",
  "plat.university.suspend": "Zinny suspended the institute",
  "plat.university.reactivate": "Zinny reactivated the institute",
  "plat.data.insert": "Zinny added a row in the database",
  "plat.data.update": "Zinny changed a row in the database",
  "plat.data.delete": "Zinny deleted a row in the database",
  "university.update": "Changed the institute's details",
  "role.assign": "Gave a role",
  "role.revoke": "Removed a role",
  "role.change": "Changed a role",
  "role.set_end": "Changed when a role ends",
  "role.create": "Created a role",
  "role.update": "Changed a role's permissions",
  "user.add": "Added a person",
  "user.import": "Imported people",
  "user.graduate": "Moved a student to alumni",
  "user.link_parent": "Linked a parent",
  "student.create": "Added a student record",
  "student.update": "Changed a student's details",
  "student.status": "Changed a student's status",
  "batch.create": "Created a batch",
  "batch.update": "Changed a batch",
  "batch.announce": "Sent an announcement",
  "enrolment.add_by_staff": "Added a student to a batch",
  "enrolment.move": "Moved a student to another batch",
  "enrolment.remove": "Removed a student from a batch",
  "course.create": "Created a course",
  "course.update": "Changed a course",
  "attendance.mark": "Took attendance",
  "attendance.lock": "Locked a register",
  "payment.confirmed": "A payment came in",
  "payment.refund_request": "Sent a refund",
  "payment.refund_processed": "A refund went through",
  "fees.due_paid": "Recorded a fee payment",
  "manual_invoice.create": "Created an invoice",
  "manual_invoice.paid": "Marked an invoice paid",
  "finance.gst_setting": "Changed the GST setting",
  "payment.settings_update": "Changed the invoice settings",
  "settings.student_no_prefix": "Changed the student ID format",
  "settings.join_code_new": "Made a new joining code",
  "sales.export": "Downloaded orders",
  "report.exported": "Downloaded a report",
};

/** "course.add_lesson" as "Course add lesson", for entries without a label. */
export function activityLabel(action: string): string {
  return LABELS[action] ?? (action.charAt(0).toUpperCase() + action.slice(1)).replace(/[._]/g, " ");
}

const kindOf = (action: string): ActivityKind | null => {
  for (const [k, def] of Object.entries(ACTIVITY_KINDS) as [ActivityKind, (typeof ACTIVITY_KINDS)[ActivityKind]][]) if (def.prefixes.some((p) => action.startsWith(p))) return k;
  return null;
};

export type ActivityFilters = {
  /** Whose changes: a person's user id. */
  person?: string;
  kind?: ActivityKind;
  /** The kind of record ("student", "batch") and, optionally, which one. */
  entity?: string;
  entityId?: string;
  /** "YYYY-MM-DD", inclusive, in the institute's time zone. */
  from?: string;
  to?: string;
  /** Older than this entry: the cursor "at|id". */
  before?: string;
};

export type ActivityEntry = {
  id: string;
  at: Date;
  action: string;
  label: string;
  kind: ActivityKind | null;
  entity: string;
  entityId: string | null;
  who: string | null;
  whoId: string | null;
  /** Zinny's work in this institute: support mode, look inside, sign in as, view as, or a `plat.*` entry. */
  zinny: null | {
    /** How they were here: "Support mode", "Looking inside", "Signed in as them", "Viewing as", "Zinny team". */
    how: string;
    reason: string | null;
    /** For the start of a visit: how long it lasted, in minutes (null while it is still open). */
    minutes: number | null;
    open: boolean;
  };
  /** Details worth a line: before and after for changes that keep them. */
  data: Record<string, unknown>;
};

export type ActivityPage = { entries: ActivityEntry[]; next: string | null; people: { id: string; name: string }[]; timezone: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whether this person may open the activity log. */
export function canSeeActivity(actor: Actor): boolean {
  return !!actor.universityId && can(actor, "audit.view", { universityId: actor.universityId });
}

/** Reads the log, newest first, `limit` at a time. Needs `audit.view` across the institute. */
export async function instituteActivity(actor: Actor, f: ActivityFilters = {}, limit = 50): Promise<ActivityPage> {
  const universityId = actor.universityId!;
  assertCan(actor, "audit.view", { universityId });
  const size = Math.min(Math.max(limit, 1), 200);
  return withTenant(actor, async (tx) => {
    const tz = (await tx.execute<{ timezone: string }>(sql`select timezone from universities where id = ${universityId}`))[0]?.timezone ?? "Asia/Kolkata";
    const day = sql`(${auditLog.at} at time zone ${tz})::date`;
    const conds: (SQL | undefined)[] = [eq(auditLog.universityId, universityId)];
    if (f.person && UUID.test(f.person)) conds.push(eq(auditLog.actorUserId, f.person));
    if (f.kind && f.kind in ACTIVITY_KINDS) {
      const kind = ACTIVITY_KINDS[f.kind];
      const prefixed = or(...kind.prefixes.map((p) => sql`${auditLog.action} like ${`${p.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}`));
      conds.push(f.kind === "zinny" ? or(prefixed, sql`${auditLog.supportSessionId} is not null`, sql`${auditLog.data} ? 'impersonatedBy'`) : prefixed);
    }
    if (f.entity && /^[a-z_]{1,40}$/.test(f.entity)) conds.push(eq(auditLog.entity, f.entity));
    if (f.entityId && f.entityId.length <= 80) conds.push(eq(auditLog.entityId, f.entityId));
    if (f.from && DAY.test(f.from)) conds.push(sql`${day} >= ${f.from}::date`);
    if (f.to && DAY.test(f.to)) conds.push(sql`${day} <= ${f.to}::date`);
    if (f.before) {
      const [at, id] = f.before.split("|");
      const t = Date.parse(at ?? "");
      if (!Number.isNaN(t) && id && UUID.test(id)) conds.push(or(lt(auditLog.at, new Date(t)), and(eq(auditLog.at, new Date(t)), lt(auditLog.id, id))));
    }
    const rows = await tx
      .select({ id: auditLog.id, at: auditLog.at, action: auditLog.action, entity: auditLog.entity, entityId: auditLog.entityId, data: auditLog.data, supportSessionId: auditLog.supportSessionId, whoId: auditLog.actorUserId, who: users.name })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.actorUserId))
      .where(and(...conds))
      .orderBy(desc(auditLog.at), desc(auditLog.id))
      .limit(size + 1);
    const page = rows.slice(0, size);

    // How long each visit that starts on this page lasted: its end entry, wherever it is.
    const starts = page.filter((r) => ["support.enter", "plat.inspect.start", "plat.impersonate.start", "plat.view_as.start"].includes(r.action));
    const ends = starts.length
      ? await tx
          .select({ action: auditLog.action, at: auditLog.at, entityId: auditLog.entityId, whoId: auditLog.actorUserId })
          .from(auditLog)
          .where(
            and(
              eq(auditLog.universityId, universityId),
              inArray(auditLog.action, ["support.exit", "support.force_end", "plat.inspect.stop", "plat.impersonate.stop", "plat.view_as.stop"]),
              gte(auditLog.at, starts.reduce((m, s) => (s.at < m ? s.at : m), starts[0].at)),
            ),
          )
          .orderBy(auditLog.at)
      : [];
    const END: Record<string, string[]> = {
      "support.enter": ["support.exit", "support.force_end"],
      "plat.inspect.start": ["plat.inspect.stop"],
      "plat.impersonate.start": ["plat.impersonate.stop"],
      "plat.view_as.start": ["plat.view_as.stop"],
    };
    const lasted = (r: (typeof page)[number]) => {
      const end = ends.find((e) => END[r.action]?.includes(e.action) && e.at >= r.at && (r.action === "support.enter" ? e.entityId === r.entityId : e.whoId === r.whoId && (r.action === "plat.inspect.start" || e.entityId === r.entityId)));
      if (end) return { minutes: Math.max(1, Math.round((end.at.getTime() - r.at.getTime()) / 60_000)), open: false };
      // A look inside ends by itself when its time runs out.
      const expires = typeof (r.data as { expiresAt?: unknown }).expiresAt === "string" ? Date.parse((r.data as { expiresAt: string }).expiresAt) : NaN;
      if (!Number.isNaN(expires) && expires < Date.now()) return { minutes: Math.max(1, Math.round((expires - r.at.getTime()) / 60_000)), open: false };
      return { minutes: null, open: true };
    };

    const entries: ActivityEntry[] = page.map((r) => {
      const data = (r.data ?? {}) as Record<string, unknown>;
      const plat = r.action.startsWith("plat.") || r.action.startsWith("support.");
      const how = r.action.startsWith("plat.inspect")
        ? "Looking inside"
        : r.action.startsWith("plat.impersonate") || data.impersonatedBy
          ? "Signed in as them"
          : r.action.startsWith("plat.view_as")
            ? "Viewing as"
            : r.supportSessionId || r.action.startsWith("support.")
              ? "Support mode"
              : plat
                ? "Zinny team"
                : null;
      const start = starts.includes(r);
      const visit = start ? lasted(r) : null;
      return {
        id: r.id,
        at: r.at,
        action: r.action,
        label: activityLabel(r.action),
        kind: kindOf(r.action) ?? (how ? "zinny" : null),
        entity: r.entity,
        entityId: r.entityId,
        who: r.who,
        whoId: r.whoId,
        zinny: how ? { how, reason: typeof data.reason === "string" ? data.reason : null, minutes: visit?.minutes ?? null, open: visit?.open ?? false } : null,
        data,
      };
    });
    const last = page[page.length - 1];
    const people = await tx
      .selectDistinct({ id: users.id, name: users.name })
      .from(auditLog)
      .innerJoin(users, eq(users.id, auditLog.actorUserId))
      .where(and(eq(auditLog.universityId, universityId), sql`${auditLog.at} > now() - interval '180 days'`))
      .orderBy(users.name)
      .limit(300);
    return { entries, next: rows.length > size && last ? `${last.at.toISOString()}|${last.id}` : null, people, timezone: tz };
  });
}
