/**
 * Insights › Activity log (admin redesign 4.10, part 12c): the institute's own audit log, for
 * whoever holds `audit.view` across the institute (Institute Admin by default; others only if
 * their role is given it, appendix B 22). Filters: person, kind of change, record, dates.
 * Zinny's work carries a "Zinny" badge, its reason and how long a visit lasted. An entry is Zinny's
 * only when the person behind it is on the Zinny team, or it was made in a support session, or by
 * a Zinny team member signed in as someone (`impersonatedBy`); never because of its action's name.
 *
 * Read only, inside the institute's row-level security; cursor paging on (at, id), newest first.
 */
import { and, desc, eq, gte, inArray, or, sql, type SQL } from "drizzle-orm";
import { formatMoney } from "@/components/format";
import { auditLog, users } from "@/db/schema";
import { ROLE_LABELS } from "@/server/authz/roles";
import { assertCan, can, holdsTeamRole, withTenant, type Actor } from "@/server/core";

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
  "course.duplicate": "Duplicated a course",
  "course.move": "Moved a course to another department",
  "course.delete": "Deleted a course",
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
  "gamification.award": "Gave XP",
  "gamification.rule_create": "Created an XP rule",
  "gamification.badge_create": "Created a badge",
  "gamification.challenge_create": "Started a challenge",
  "live.join": "Joined a live class",
  "live.start": "Started a live class",
  "live.update_links": "Changed a class's links",
  "lesson.complete": "Finished a lesson",
  "content.lesson_add": "Added a lesson",
  "content.lesson_update": "Changed a lesson",
  "content.lesson_text": "Wrote a lesson's text",
  "content.lesson_pdf": "Added a PDF to a lesson",
  "content.lesson_link": "Added a link to a lesson",
  "content.section_add": "Added a section",
  "content.upload_start": "Uploaded a video",
  "assess.question.create": "Added a question",
  "assess.test.create": "Created a test",
  "assess.test.publish": "Published a test",
  "assess.test.proctoring": "Changed a test's proctoring",
  "assess.test.add_draw_rule": "Added questions drawn from a pool",
  "assess.attempt.start": "Started a test",
  "assess.attempt.submit": "Submitted a test",
  "assignment.create": "Set an assignment",
  "assignment.submit": "Handed in an assignment",
  "assignment.file_upload": "Uploaded a file for an assignment",
  "assignment.grade": "Graded an assignment",
  "poll.vote": "Answered a poll",
  "batch.section_create": "Added a section to a batch",
  "batch.assign_faculty": "Put a teacher on a batch",
  "batch.incharge": "Made a teacher in charge of a batch",
  "enrolment.create": "Gave a seat in a batch",
  "enrolment.hold": "Held a seat while someone pays",
  "student.website_sign_in": "Signed in from the website",
  "invite.send": "Sent an invitation",
  "profile.update_photo": "Changed a profile photo",
  "site.upload_image": "Uploaded an image to the website",
  "site.edit_section": "Changed a website section",
  "site.update_gallery": "Changed the website's gallery",
  "site.create_team": "Added someone to the website's team",
  "site.review_received": "A review came in",
  "site.approve_review": "Approved a review",
  "site.enquiry_received": "An enquiry came in",
  "notifications.direct_send": "Sent a message",
  "fees.dues_create": "Set up fee instalments",
  "invoice.emailed": "Emailed an invoice",
  "invoice.pdf_rendered": "Made an invoice's PDF",
  "invoice_category.create": "Created an invoice category",
  "marketplace.list": "Listed a course on the marketplace",
  "marketplace.buyer_joined": "A marketplace buyer joined",
  "certificate.template_signature": "Added a signature to a certificate design",
  "connect.student": "A student came from your website",
  "connect.order": "A payment came from your website",
  "order.external_record": "Recorded a payment made on your website",
};

/** "course.add_lesson" as "Course add lesson", for entries without a label. */
export function activityLabel(action: string): string {
  return LABELS[action] ?? (action.charAt(0).toUpperCase() + action.slice(1)).replace(/[._]/g, " ");
}

/** The kinds of record in plain words. */
const RECORD_WORDS: Record<string, string> = {
  role_assignment: "Role",
  user: "Person",
  student: "Student",
  batch: "Batch",
  course: "Course",
  enrolment: "Seat in a batch",
  order: "Order",
  university: "Institute",
  support_session: "Support visit",
  department: "Department",
  invoice: "Invoice",
  manual_invoice: "Invoice",
  fee_due: "Fee due",
  announcement: "Announcement",
  custom_role: "Custom role",
  join_request: "Request to join",
  site_page: "Website page",
  report: "Report",
  certificate: "Certificate",
  assess_test: "Test",
  assess_attempt: "Test attempt",
  assess_question: "Question",
  idn_invite: "Invitation",
  idn_settings: "Sign-in settings",
  live_attendance: "Attendance",
  live_session: "Live class",
  lesson: "Lesson",
  asgn_submission: "Assignment",
  asgn_file: "Assignment file",
  site_media: "Website image",
  site_enquiry: "Enquiry",
  site_review: "Review",
  pay_manual_invoice: "Invoice",
  pay_invoice_category: "Invoice category",
  pay_fee_plan: "Fee plan",
  notif_delivery: "Message",
  gam_xp_rule: "XP rule",
  mkt_listing: "Listing",
  mkt_code: "Discount code",
  conn_order: "Website payment",
  conn_course: "Website course",
  cert_template: "Certificate design",
  plat_invoice: "Zinny invoice",
  seller_access: "Selling",
  dpdp_requests: "Data request",
};

/** Modules' table prefixes, dropped from a record's name: "gam_badge" reads as "Badge". */
const MODULE_PREFIX = /^(gam|asgn|pay|mkt|site|idn|notif|conn|cert|assess|plat|live|dpdp)_/;

/** "role_assignment" as "Role"; anything unknown as its key in words, without its module's prefix ("pay_fee_plan" as "Fee plan"). */
export function recordLabel(entity: string): string {
  if (RECORD_WORDS[entity]) return RECORD_WORDS[entity];
  const bare = entity.replace(MODULE_PREFIX, "") || entity;
  return (bare.charAt(0).toUpperCase() + bare.slice(1)).replace(/[._]/g, " ");
}

/** The record kinds the filter offers. */
export const RECORD_FILTERS = ["student", "user", "role_assignment", "batch", "course", "enrolment", "order", "university", "support_session"] as const;

/** A role key ("permanent_faculty") as its name ("Permanent Faculty"). */
function roleWords(v: unknown): string | null {
  return typeof v === "string" ? (ROLE_LABELS[v as keyof typeof ROLE_LABELS] ?? v.replace(/_/g, " ")) : null;
}

/** Role entries say whose role and what changed: "Changed Tara Teacher's role from Permanent Faculty to Visiting Faculty". */
function roleSentence(action: string, data: Record<string, unknown>, name: string): string | null {
  const from = data.from as { role?: unknown } | null | undefined;
  const to = data.to as { role?: unknown } | null | undefined;
  switch (action) {
    case "role.change": {
      const a = roleWords(from?.role);
      const b = roleWords(to?.role);
      return a && b ? `Changed ${name}'s role from ${a} to ${b}` : `Changed ${name}'s role`;
    }
    case "role.assign":
      return roleWords(data.role) ? `Gave ${name} the ${roleWords(data.role)} role` : null;
    case "role.revoke":
      return roleWords(data.role) ? `Took back ${name}'s ${roleWords(data.role)} role` : null;
    case "role.set_end":
      return roleWords(data.role) ? `Changed when ${name}'s ${roleWords(data.role)} role ends` : null;
    default:
      return null;
  }
}

/** A short line of what changed, from the entry's own details: the fields changed, or the title, name, role and amount. */
function detailOf(data: Record<string, unknown>): string | null {
  if (Array.isArray(data.fields)) return `Changed ${(data.fields as string[]).map((f) => f.replace(/([A-Z])/g, " $1").toLowerCase()).join(", ")}`;
  const parts: string[] = [];
  for (const k of ["title", "name", "role", "institute", "amountPaise", "students"]) {
    const v = data[k];
    if (v === undefined || v === null || typeof v === "object") continue;
    parts.push(k === "amountPaise" ? formatMoney(Number(v)) : k === "students" ? `${v} students` : k === "role" ? roleWords(v)! : String(v));
  }
  return parts.length ? parts.join(" · ") : null;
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
  /** The record's kind in plain words: "Role", "Student". */
  record: string;
  /** A short line of what changed, when the entry keeps one. */
  detail: string | null;
  /** Zinny's work in this institute: by a Zinny team member, in a support session, or signed in as someone. */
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
const CURSOR_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;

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
    // Who is on the Zinny team, asked once per person (core's holdsTeamRole).
    const team = new Map<string, boolean>();
    const checkTeam = async (ids: (string | null)[]) => {
      for (const id of new Set(ids)) if (id && !team.has(id)) team.set(id, await holdsTeamRole(id));
    };
    const teamIds = () => [...team].filter(([, on]) => on).map(([id]) => id);
    if (f.person && UUID.test(f.person)) conds.push(eq(auditLog.actorUserId, f.person));
    if (f.kind && f.kind in ACTIVITY_KINDS) {
      const kind = ACTIVITY_KINDS[f.kind];
      const prefixed = or(...kind.prefixes.map((p) => sql`${auditLog.action} like ${`${p.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}`));
      if (f.kind === "zinny") {
        // Zinny's work, by who did it: the people behind Zinny's own entries here, if on the team.
        const candidates = await tx
          .selectDistinct({ id: auditLog.actorUserId })
          .from(auditLog)
          .where(and(eq(auditLog.universityId, universityId), prefixed))
          .limit(200);
        await checkTeam(candidates.map((c) => c.id));
        const ids = teamIds();
        conds.push(or(sql`${auditLog.supportSessionId} is not null`, sql`${auditLog.data} ? 'impersonatedBy'`, ids.length ? inArray(auditLog.actorUserId, ids) : undefined));
      } else conds.push(prefixed);
    }
    if (f.entity && /^[a-z_]{1,40}$/.test(f.entity)) conds.push(eq(auditLog.entity, f.entity));
    if (f.entityId && f.entityId.length <= 80) conds.push(eq(auditLog.entityId, f.entityId));
    if (f.from && DAY.test(f.from)) conds.push(sql`${day} >= ${f.from}::date`);
    if (f.to && DAY.test(f.to)) conds.push(sql`${day} <= ${f.to}::date`);
    if (f.before) {
      // The cursor keeps the time to the microsecond, as the database stores it: a time cut to
      // milliseconds would skip the entries written in the same millisecond as the last one shown.
      const [at, id] = f.before.split("|");
      if (at && CURSOR_AT.test(at) && id && UUID.test(id)) conds.push(sql`(${auditLog.at}, ${auditLog.id}) < (${at}::timestamptz, ${id}::uuid)`);
    }
    const rows = await tx
      .select({ id: auditLog.id, at: auditLog.at, cursorAt: sql<string>`to_char(${auditLog.at} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`, action: auditLog.action, entity: auditLog.entity, entityId: auditLog.entityId, data: auditLog.data, supportSessionId: auditLog.supportSessionId, whoId: auditLog.actorUserId, who: users.name })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.actorUserId))
      .where(and(...conds))
      .orderBy(desc(auditLog.at), desc(auditLog.id))
      .limit(size + 1);
    const page = rows.slice(0, size);
    await checkTeam(page.map((r) => r.whoId));
    const isZinny = (r: (typeof page)[number]) => !!r.supportSessionId || !!(r.data as { impersonatedBy?: unknown } | null)?.impersonatedBy || (!!r.whoId && team.get(r.whoId) === true);

    // Whose role a role entry is about, by name (row-level security shows the institute's people).
    const roleUserIds = [...new Set(page.filter((r) => r.action.startsWith("role.")).map((r) => (r.data as { userId?: unknown })?.userId).filter((v): v is string => typeof v === "string" && UUID.test(v)))];
    const names = new Map(
      roleUserIds.length ? (await tx.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, roleUserIds))).map((u) => [u.id, u.name]) : [],
    );

    // How long each visit that starts on this page lasted: its end entry, wherever it is.
    const starts = page.filter((r) => isZinny(r) && ["support.enter", "plat.inspect.start", "plat.impersonate.start", "plat.view_as.start"].includes(r.action));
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
      const how = !isZinny(r)
        ? null
        : r.action.startsWith("plat.inspect")
        ? "Looking inside"
        : r.action.startsWith("plat.impersonate") || data.impersonatedBy
          ? "Signed in as them"
          : r.action.startsWith("plat.view_as")
            ? "Viewing as"
            : r.supportSessionId || r.action.startsWith("support.")
              ? "Support mode"
              : "Zinny team";
      const start = starts.includes(r);
      const visit = start ? lasted(r) : null;
      const kind = kindOf(r.action);
      const whose = typeof data.userId === "string" ? (names.get(data.userId) ?? "someone") : "someone";
      return {
        id: r.id,
        at: r.at,
        action: r.action,
        label: roleSentence(r.action, data, whose) ?? activityLabel(r.action),
        kind: kind === "zinny" && !how ? null : (kind ?? (how ? "zinny" : null)),
        record: recordLabel(r.entity),
        detail: r.action.startsWith("role.") ? null : detailOf(data),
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
    return { entries, next: rows.length > size && last ? `${last.cursorAt}|${last.id}` : null, people, timezone: tz };
  });
}
