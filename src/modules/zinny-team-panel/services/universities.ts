/**
 * Universities (platform.manage_universities): the list, creating one, editing its basics,
 * and suspending or reactivating it. University rows change only through the core API
 * (`createUniversity`, `updateUniversity`).
 */
import { and, asc, count, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { courses, departments, enrolments, sellerAccess, universities, users, type SellerState } from "@/db/schema";
import { RESERVED_SLUGS, assertCan, assertPlatform, canPlatform, createUniversity, updateUniversity, withTenant, type Actor } from "@/server/core";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { platAlerts, platContentFlags, platLicences } from "../schema";
import { checkNewPassword } from "@/server/auth/passwords";
import { addDays, daysBetween, todayIST } from "../lib/format";
import { rankInstitutes } from "../components/institute-rank";
import { reminderLevel, type ReminderLevel } from "../components/licence-reminder";
import { setPersonPassword } from "./accounts";
import { planForLicence, saveLicence, syncAlertsFor, validateLicence, type LicenceInput } from "./licences";
import { planNameFallback, planNames } from "./plans";
import { isSuperAdmin, type PlatformAction } from "../lib/access";
import { db, EMAIL_RE, emptyUsage, isUuid, logAction, universityOrThrow, usageFor } from "./shared";

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

export function checkSlug(raw: string) {
  const slug = raw.trim().toLowerCase();
  if (slug.length < 2 || !SLUG_RE.test(slug)) {
    throw new ValidationError("The web address can use a to z, 0 to 9 and hyphens, 2 to 40 characters, and can't start or end with a hyphen.");
  }
  if (RESERVED_SLUGS.has(slug)) throw new ValidationError(`"${slug}" is reserved by Zinny. Pick another web address.`);
  return slug;
}

function suggestPrefix(slug: string) {
  return (slug.replace(/[^a-z0-9]/g, "").slice(0, 4) || "UNI").toUpperCase();
}

export type UniversityListRow = {
  id: string;
  name: string;
  slug: string;
  status: string;
  createdAt: Date;
  /** Set for an institute that signed itself up: the last day of its free trial. */
  trialEndsAt: string | null;
  students: number;
  staff: number;
  /** The licence's plan key, and what that plan is called. */
  plan: string | null;
  planName: string | null;
  studentCap: number | null;
  staffCap: number | null;
  endDate: string | null;
  daysLeft: number | null;
  openAlerts: number;
  /** Whether it sells on the marketplace (core seller_access; no row is "off"). */
  sellerState: SellerState;
};

/** Every university with its status, people, plan and renewal date. */
export async function listUniversities(actor: Actor, today = todayIST()): Promise<UniversityListRow[]> {
  assertPlatform(actor, "platform.manage_universities");
  const conn = db();
  const [unis, usage, lics, alerts, names, sellers] = await Promise.all([
    conn
      .select({ id: universities.id, name: universities.name, slug: universities.slug, status: universities.status, createdAt: universities.createdAt, trialEndsAt: universities.trialEndsAt })
      .from(universities)
      .orderBy(asc(universities.name)),
    usageFor(conn),
    conn.select().from(platLicences),
    conn
      .select({ universityId: platAlerts.universityId, n: count() })
      .from(platAlerts)
      .where(isNull(platAlerts.resolvedAt))
      .groupBy(platAlerts.universityId),
    planNames(conn),
    conn.select({ universityId: sellerAccess.universityId, state: sellerAccess.state }).from(sellerAccess),
  ]);
  const licOf = new Map(lics.map((l) => [l.universityId, l]));
  const alertsOf = new Map(alerts.map((a) => [a.universityId, a.n]));
  const sellerOf = new Map(sellers.map((x) => [x.universityId, x.state]));
  return unis.map((u) => {
    const l = licOf.get(u.id);
    const use = usage.get(u.id) ?? emptyUsage();
    return {
      ...u,
      ...use,
      plan: l?.plan ?? null,
      planName: l ? (names[l.plan] ?? planNameFallback(l.plan)) : null,
      studentCap: l?.studentCap ?? null,
      staffCap: l?.staffCap ?? null,
      endDate: l?.endDate ?? null,
      daysLeft: l ? daysBetween(today, l.endDate) : null,
      openAlerts: alertsOf.get(u.id) ?? 0,
      sellerState: sellerOf.get(u.id) ?? "off",
    };
  });
}

/** How many institutes wait for Zinny to decide on their application to sell (the Home row). */
export async function sellerApplicationsToReview(actor: Actor): Promise<number> {
  assertPlatform(actor, "platform.marketplace");
  const [row] = await db()
    .select({ n: count() })
    .from(sellerAccess)
    .innerJoin(universities, eq(universities.id, sellerAccess.universityId))
    .where(eq(sellerAccess.state, "applied"));
  return row?.n ?? 0;
}

/** One institute's seller state, for the Marketplace card on its page (core seller_access). */
export async function sellerStateOf(actor: Actor, universityId: string) {
  assertPlatform(actor, "platform.manage_universities");
  const [row] = await db().select().from(sellerAccess).where(eq(sellerAccess.universityId, universityId));
  const [by] = row?.changedBy ? await db().select({ name: users.name }).from(users).where(eq(users.id, row.changedBy)) : [];
  return {
    state: (row?.state ?? "off") as SellerState,
    note: row?.note ?? null,
    review: row?.review ?? "first",
    liveAllowed: row?.liveAllowed ?? true,
    changedAt: row?.changedAt ?? null,
    changedBy: by?.name ?? null,
  };
}

/** One university: its basics, people, licence, activity and open content flags. */
export async function getUniversity(actor: Actor, universityId: string, today = todayIST()) {
  assertPlatform(actor, "platform.manage_universities");
  if (!isUuid(universityId)) throw new NotFoundError("Institute");
  const conn = db();
  const university = await universityOrThrow(conn, universityId);
  const [[licence], usage, [counts], flags, alerts, [admin], names] = await Promise.all([
    conn.select().from(platLicences).where(eq(platLicences.universityId, universityId)),
    usageFor(conn, [universityId]),
    conn
      .select({
        departments: sql<number>`(select count(*) from ${departments} where ${departments.universityId} = ${universityId})`.mapWith(Number),
        courses: sql<number>`(select count(*) from ${courses} where ${courses.universityId} = ${universityId})`.mapWith(Number),
        published: sql<number>`(select count(*) from ${courses} where ${courses.universityId} = ${universityId} and ${courses.status} = 'published')`.mapWith(Number),
        activeEnrolments: sql<number>`(select count(*) from ${enrolments} where ${enrolments.universityId} = ${universityId} and ${enrolments.status} = 'active')`.mapWith(Number),
      })
      .from(universities)
      .where(eq(universities.id, universityId)),
    conn
      .select({ id: platContentFlags.id, courseId: platContentFlags.courseId, courseTitle: courses.title, category: platContentFlags.category, note: platContentFlags.note, createdAt: platContentFlags.createdAt })
      .from(platContentFlags)
      .innerJoin(courses, eq(courses.id, platContentFlags.courseId))
      .where(and(eq(platContentFlags.universityId, universityId), eq(platContentFlags.status, "open"))),
    conn.select().from(platAlerts).where(and(eq(platAlerts.universityId, universityId), isNull(platAlerts.resolvedAt))),
    conn.execute<{ id: string; name: string; email: string; invited: boolean }>(sql`
      select u.id, u.name, u.email, (u.password_hash is null) as invited
      from role_assignments ra join ${users} u on u.id = ra.user_id
      where ra.university_id = ${universityId} and ra.role = 'institute_admin' and ra.revoked_at is null
      order by ra.created_at asc limit 1`),
    planNames(conn),
  ]);
  return {
    university,
    licence: licence ?? null,
    planName: licence ? (names[licence.plan] ?? planNameFallback(licence.plan)) : null,
    daysLeft: licence ? daysBetween(today, licence.endDate) : null,
    usage: usage.get(universityId) ?? emptyUsage(),
    counts,
    flags,
    alerts,
    admin: (admin as { id: string; name: string; email: string; invited: boolean } | undefined) ?? null,
  };
}

export type NewUniversityInput = {
  name: string;
  slug: string;
  adminName: string;
  adminEmail: string;
  /**
   * Give the first admin this password straight away, instead of only the invitation
   * email (Super Admins only). They can sign in at once and change it in their profile.
   */
  adminPassword?: string | null;
  invoicePrefix?: string;
  /** Set up the licence at the same time (needs platform.licences). */
  licence?: LicenceInput | null;
};

/**
 * Creates a university through core `createUniversity`, which gives its admin the
 * Institute Admin role and invites them (`user.invited`). With a licence and the
 * platform.licences permission, the licence is saved straight after, and with it the
 * invoice for the plan's price (see `saveLicence`).
 */
export async function createUniversityWithLicence(actor: Actor, input: NewUniversityInput) {
  assertPlatform(actor, "platform.manage_universities");
  const name = input.name.trim();
  if (name.length < 2) throw new ValidationError("Enter the institute's name.");
  if (name.length > 120) throw new ValidationError("Keep the name under 120 characters.");
  const slug = checkSlug(input.slug);
  const adminName = input.adminName.trim();
  const adminEmail = input.adminEmail.trim().toLowerCase();
  if (adminName.length < 2) throw new ValidationError("Enter the Institute Admin's name.");
  if (!EMAIL_RE.test(adminEmail)) throw new ValidationError("Enter a valid email for the Institute Admin.");
  const prefix = (input.invoicePrefix?.trim() || suggestPrefix(slug)).toUpperCase();
  if (!/^[A-Z0-9]{1,4}$/.test(prefix)) throw new ValidationError("Invoice prefix is 1 to 4 letters or numbers, like NMIM.");
  const withLicence = !!input.licence && canPlatform(actor, "platform.licences");
  // Check the licence before anything is created, so a mistake there doesn't leave a half-made university.
  if (withLicence) {
    const clean = validateLicence(input.licence!);
    const plan = await planForLicence(db(), clean.plan);
    const price = input.licence!.pricePaise ?? plan.pricePaise;
    const discount = input.licence!.discountPaise ?? 0;
    if (discount > price) throw new ValidationError("The discount can't be more than the price.");
    if (discount > 0 && !input.licence!.discountNote?.trim()) throw new ValidationError("Write why the discount was given, so finance can see it later.");
  }
  const adminPassword = input.adminPassword || null;
  if (adminPassword) {
    if (!isSuperAdmin(actor)) throw new ForbiddenError("Only a Super Admin can set someone's password. Leave it empty to send the invitation only.");
    checkNewPassword(adminPassword, { email: adminEmail, name: adminName });
    const [existing] = await db()
      .select({ hasPassword: sql<boolean>`${users.passwordHash} is not null` })
      .from(users)
      .where(sql`lower(${users.email}) = ${adminEmail}`);
    if (existing?.hasPassword) {
      throw new ValidationError(`${adminEmail} already has a Zinny account with a password. Leave the password empty: they can sign in with the one they have.`);
    }
  }

  const [taken] = await db().select({ id: universities.id }).from(universities).where(eq(universities.slug, slug));
  if (taken) throw new ConflictError("Another institute already uses that web address.");

  const uni = await createUniversity(actor, { name, slug, adminName, adminEmail, invoicePrefix: prefix });
  if (adminPassword) {
    const [admin] = await db().select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${adminEmail}`);
    if (admin) await setPersonPassword(actor, admin.id, { password: adminPassword, signOutEverywhere: false });
  }
  if (withLicence) await saveLicence(actor, uni.id, input.licence!);
  return uni;
}

export type BasicsInput = {
  name: string;
  slug: string;
  timezone: string;
  gstin: string;
  legalName: string;
  address: string;
  stateCode: string;
  invoicePrefix: string;
};

/** Edits name, web address, time zone, GSTIN, legal name, address, state and invoice prefix (core `updateUniversity`). */
export async function updateBasics(actor: Actor, universityId: string, input: BasicsInput) {
  assertPlatform(actor, "platform.manage_universities");
  if (!isUuid(universityId)) throw new NotFoundError("Institute");
  const before = await universityOrThrow(db(), universityId);
  const slug = input.slug.trim().toLowerCase() === before.slug ? before.slug : checkSlug(input.slug);
  if (slug !== before.slug) {
    const [taken] = await db().select({ id: universities.id }).from(universities).where(eq(universities.slug, slug));
    if (taken) throw new ConflictError("Another institute already uses that web address.");
  }
  if (input.legalName.trim().length > 200) throw new ValidationError("Keep the legal name under 200 characters.");
  if (input.address.trim().length > 500) throw new ValidationError("Keep the address under 500 characters.");
  return updateUniversity(actor, universityId, {
    name: input.name,
    slug,
    timezone: input.timezone.trim(),
    gstin: input.gstin,
    legalName: input.legalName,
    address: input.address,
    stateCode: input.stateCode.trim(),
    invoicePrefix: input.invoicePrefix,
  });
}

/**
 * Suspends or reactivates a university (core `updateUniversity`). Suspending needs a
 * reason, which goes into the university's audit log with who did it.
 */
export async function setUniversityStatus(actor: Actor, universityId: string, status: "active" | "suspended", reason: string) {
  assertPlatform(actor, "platform.manage_universities");
  if (status !== "active" && status !== "suspended") throw new ValidationError("Status is active or suspended.");
  if (!isUuid(universityId)) throw new NotFoundError("Institute");
  const why = reason.trim();
  if (status === "suspended" && why.length < 5) throw new ValidationError("Write why you are suspending this institute.");
  const before = await universityOrThrow(db(), universityId);
  if (before.status === status) {
    throw new ConflictError(status === "suspended" ? "This institute is already suspended." : "This institute is already active.");
  }
  const after = await updateUniversity(actor, universityId, { status });
  await db().transaction(async (tx) => {
    await logAction(tx, actor, { universityId, inUniversityLog: true }, status === "suspended" ? "plat.university.suspend" : "plat.university.reactivate", "university", universityId, {
      reason: why || null,
    });
    // A suspended university has no licence warnings; a reactivated one gets them back.
    await syncAlertsFor(tx, actor, universityId, todayIST());
  });
  return after;
}

const PICKER_ACTIONS: PlatformAction[] = ["platform.manage_universities", "platform.support_mode", "platform.licences", "platform.finance", "platform.view_analytics"];

/** id, name and slug of every university, for pickers in the sections that work across universities. */
export async function universityOptions(actor: Actor) {
  if (!PICKER_ACTIONS.some((a) => canPlatform(actor, a))) assertPlatform(actor, "platform.manage_universities");
  return db()
    .select({ id: universities.id, name: universities.name, slug: universities.slug, status: universities.status })
    .from(universities)
    .orderBy(asc(universities.name));
}

/* ─────────────────────────── Search and licence reminders ─────────────────────────── */

export type InstituteHit = { id: string; name: string; slug: string; status: string; planName: string | null };

/**
 * The best matches for what is typed in the institute search: names that start with it
 * first, then words that start with it, then anything that contains it. The database does
 * the narrowing (so this stays quick with thousands of institutes); the ranking is shared
 * with the dropdown and the tests.
 */
export async function searchUniversities(actor: Actor, query: string, limit = 8): Promise<InstituteHit[]> {
  assertPlatform(actor, "platform.manage_universities");
  const term = query.trim().slice(0, 80);
  if (!term) return [];
  const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`).toLowerCase()}%`;
  const conn = db();
  const rows = await conn
    .select({ id: universities.id, name: universities.name, slug: universities.slug, status: universities.status, trialEndsAt: universities.trialEndsAt })
    .from(universities)
    .where(or(sql`lower(${universities.name}) like ${like}`, sql`${universities.slug} like ${like}`))
    .orderBy(asc(universities.name))
    .limit(200);
  const best = rankInstitutes(rows, term, Math.min(Math.max(limit, 1), 20));
  const ids = best.map((r) => r.id);
  const [lics, names] = ids.length
    ? await Promise.all([
        conn.select({ universityId: platLicences.universityId, plan: platLicences.plan }).from(platLicences).where(inArray(platLicences.universityId, ids)),
        planNames(conn),
      ])
    : [[], {} as Record<string, string>];
  const planOf = new Map(lics.map((l) => [l.universityId, l.plan]));
  return best.map((r) => {
    const plan = planOf.get(r.id);
    // A self-signed institute with no licence yet is on its free trial.
    const status = r.status === "active" && r.trialEndsAt && !plan ? "trial" : r.status;
    return { id: r.id, name: r.name, slug: r.slug, status, planName: plan ? (names[plan] ?? planNameFallback(plan)) : null };
  });
}

export type EndingLicence = {
  universityId: string;
  name: string;
  slug: string;
  planName: string;
  endDate: string;
  daysLeft: number;
  level: ReminderLevel;
};

/**
 * Active institutes whose licence ends within `withinDays` (or has already ended), soonest
 * first. Feeds the "Licences ending soon" list on the platform overview.
 */
export async function licencesEndingSoon(actor: Actor, withinDays = 30, today = todayIST()): Promise<EndingLicence[]> {
  assertPlatform(actor, "platform.licences");
  const conn = db();
  const [rows, names] = await Promise.all([
    conn
      .select({ universityId: universities.id, name: universities.name, slug: universities.slug, plan: platLicences.plan, endDate: platLicences.endDate })
      .from(platLicences)
      .innerJoin(universities, eq(universities.id, platLicences.universityId))
      .where(and(eq(universities.status, "active"), sql`${platLicences.endDate} <= ${addDays(today, withinDays)}`))
      .orderBy(asc(platLicences.endDate), asc(universities.name)),
    planNames(conn),
  ]);
  return rows.flatMap((r) => {
    const daysLeft = daysBetween(today, r.endDate);
    const level = reminderLevel(daysLeft);
    return level
      ? [{ universityId: r.universityId, name: r.name, slug: r.slug, planName: names[r.plan] ?? planNameFallback(r.plan), endDate: r.endDate, daysLeft, level }]
      : [];
  });
}

export type OwnLicenceReminder = { endDate: string; daysLeft: number; level: ReminderLevel };

/**
 * An institute's own licence end date, for the reminder banner in its admin panel. Needs
 * settings.manage (owners and admins) and runs under the institute's row-level security.
 * Null when there is no licence or it ends more than 30 days from now.
 */
export async function ownLicenceReminder(actor: Actor, universityId: string, today = todayIST()): Promise<OwnLicenceReminder | null> {
  assertCan(actor, "settings.manage", { universityId });
  const [lic] = await withTenant(actor, (tx) =>
    tx.select({ endDate: platLicences.endDate }).from(platLicences).where(eq(platLicences.universityId, universityId)),
  );
  if (!lic) return null;
  const daysLeft = daysBetween(today, lic.endDate);
  const level = reminderLevel(daysLeft);
  return level ? { endDate: lic.endDate, daysLeft, level } : null;
}
