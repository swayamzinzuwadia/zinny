/**
 * Every account on Zinny, for Super Admins only: institute admins, staff, students,
 * parents, the Zinny team, and people who only signed up to buy on the marketplace. Institutes can't see each
 * other's people; this is the one place that looks across them, so each view is logged in
 * the activity log. Password hashes are never selected: only whether one is set.
 */
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { auditLog, batches, courses, customRoles, departments, enrolments, invoices, orders, roleAssignments, universities, users, type RoleName } from "@/db/schema";
import type { Actor } from "@/server/core";
import { storeProfileFor } from "@/server/auth/admin";
import { normalizePhone } from "@/server/auth/phone";
import { ROLE_LABELS } from "@/server/authz/roles";
import { NotFoundError, ConflictError, ValidationError } from "@/server/errors";
import { assertSuperAdmin } from "../lib/access";
import { AUTOMATED_ACTIONS, PLATFORM_ROLES, PLATFORM_ROLE_LABELS, STAFF_ROLES } from "../lib/constants";
import { EMAIL_RE, db, isUniqueViolation, isUuid, logAction } from "./shared";

// "Learners", not "Students": the licence and the other pages count only the student role,
// and this group also holds alumni and individual learners.
export const PEOPLE_GROUPS = {
  all: { label: "Everyone", roles: null },
  students: { label: "Learners", roles: ["student", "alumni", "individual_learner"] },
  staff: { label: "Staff", roles: [...STAFF_ROLES] },
  parents: { label: "Parents", roles: ["parent"] },
  team: { label: "Zinny team", roles: [...PLATFORM_ROLES, "custom_platform"] },
} as const satisfies Record<string, { label: string; roles: readonly RoleName[] | null }>;

export type PeopleGroup = keyof typeof PEOPLE_GROUPS;
export const isPeopleGroup = (v: string): v is PeopleGroup => v in PEOPLE_GROUPS;

export const PEOPLE_PAGE_SIZE = 50;
/** Page sizes the list offers (the Pagination component's 25, 50 and 100). */
export const PEOPLE_PAGE_SIZES = [25, 50, 100] as const;

export type PersonRow = {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  canSignIn: boolean;
  joinedAt: Date;
  /** Null for the Zinny team's own roles, and for an account that isn't at any institute. */
  universityId: string | null;
  universityName: string | null;
  universitySlug: string | null;
  /** Empty for someone with no role anywhere: a marketplace account. */
  roles: RoleName[];
  /** Names of the custom roles among `roles`, which only say "custom_institute" and the like. */
  customRoleNames: string[];
};

export const PEOPLE_SORTS = {
  name: "Name",
  email: "Email",
  institute: "Institute",
  joined: "Joined",
  account: "Account",
} as const;
export type PeopleSort = keyof typeof PEOPLE_SORTS;
export const isPeopleSort = (v: string): v is PeopleSort => v in PEOPLE_SORTS;
export type SortDir = "asc" | "desc";

export const ACCOUNT_STATES = { active: "Active", invited: "Invited" } as const;
export type AccountState = keyof typeof ACCOUNT_STATES;
export const isAccountState = (v: string): v is AccountState => v in ACCOUNT_STATES;

/** Roles a user can be filtered by: the built-in roles. */
// The three custom roles all read "Custom role" and mean different things per institute, so they
// aren't offered; filter by the built-in roles instead.
export const FILTER_ROLES = (Object.keys(ROLE_LABELS) as RoleName[]).filter((r) => !r.startsWith("custom_"));
export const isFilterRole = (v: string): v is RoleName => (FILTER_ROLES as string[]).includes(v);

const isDay = (v: string | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export type PeopleFilters = {
  q?: string;
  universityId?: string;
  group?: PeopleGroup;
  /** One specific role, on top of the group. */
  role?: RoleName;
  /** Whether the account has a password yet. */
  account?: AccountState;
  /** "yes" keeps people with a mobile number, "no" those without. */
  phone?: "yes" | "no";
  /** Joined Zinny on or after / on or before, as YYYY-MM-DD. */
  joinedFrom?: string;
  joinedTo?: string;
  sort?: PeopleSort;
  dir?: SortDir;
  page?: number;
  /** Rows a page: 25, 50 or 100. Anything else is 50. */
  pageSize?: number;
};

/**
 * One row per person per institute, by name. A person in two institutes shows twice; the
 * Zinny team's roles are a row of their own; an account with no role anywhere (someone
 * who signed up for the marketplace) shows once, with no institute.
 */
const SEARCH_FILLER = new Set(["all", "every", "the", "of", "at", "in"]);

/**
 * Roles whose label the search words describe, so "admin", "institute admins" or "all
 * institute's admins" find Institute Admins. Every remaining word (plural or possessive
 * dropped) must appear in the label.
 */
export function rolesMatching(term: string): RoleName[] {
  const words = term
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .split(/[^a-z0-9/&]+/)
    .filter((w) => w && !SEARCH_FILLER.has(w))
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));
  if (words.length === 0) return [];
  const labels: Record<string, string> = { ...ROLE_LABELS, ...PLATFORM_ROLE_LABELS };
  return (Object.keys(labels) as RoleName[]).filter((r) => !r.startsWith("custom_") && words.every((w) => labels[r].toLowerCase().includes(w)));
}

/**
 * The search box: name, email or phone, the institute's name, a role by its label, or a
 * custom role by its name. Role matches look at the person's roles in this row's institute
 * (or on the Zinny team), so the row still lists all of that person's roles there.
 */
function searchMatch(term: string, like: string) {
  const roleKeys = rolesMatching(term);
  const sameRow = sql`ra.user_id = ${users.id} and ra.revoked_at is null and ra.university_id is not distinct from ${universities.id}`;
  return or(
    ilike(users.name, like),
    ilike(users.email, like),
    ilike(users.phone, like),
    ilike(universities.name, like),
    roleKeys.length
      ? sql`exists (select 1 from ${roleAssignments} ra where ${sameRow} and ra.role::text in (${sql.join(
          roleKeys.map((r) => sql`${r}`),
          sql`, `,
        )}))`
      : undefined,
    sql`exists (select 1 from ${roleAssignments} ra join ${customRoles} cr on cr.id = ra.custom_role_id where ${sameRow} and cr.name ilike ${like})`,
  );
}

export async function listPeople(
  actor: Actor,
  filters: PeopleFilters,
): Promise<{ rows: PersonRow[]; hasMore: boolean; page: number; /** Rows matching across every page. */ total: number; pageSize: number }> {
  assertSuperAdmin(actor);
  const page = Math.max(1, filters.page ?? 1);
  const size = (PEOPLE_PAGE_SIZES as readonly number[]).includes(filters.pageSize ?? 0) ? filters.pageSize! : PEOPLE_PAGE_SIZE;
  const term = (filters.q ?? "").trim().slice(0, 80);
  const universityId = filters.universityId && isUuid(filters.universityId) ? filters.universityId : undefined;
  const group = filters.group ?? "all";
  const roles = PEOPLE_GROUPS[group].roles;
  const like = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
  const from = isDay(filters.joinedFrom) ? filters.joinedFrom : undefined;
  const to = isDay(filters.joinedTo) ? filters.joinedTo : undefined;
  const sort: PeopleSort = filters.sort ?? "name";
  const dirFn = filters.dir === "desc" ? desc : asc;
  const order = {
    name: [dirFn(sql`lower(${users.name})`)],
    email: [dirFn(sql`lower(${users.email})`)],
    institute: [dirFn(sql`lower(${universities.name})`), asc(sql`lower(${users.name})`)],
    joined: [dirFn(users.createdAt)],
    account: [dirFn(sql`(${users.passwordHash} is not null)`), asc(sql`lower(${users.name})`)],
  }[sort];
  const where = and(
    universityId ? eq(roleAssignments.universityId, universityId) : undefined,
    roles ? inArray(roleAssignments.role, [...roles]) : undefined,
    filters.role ? eq(roleAssignments.role, filters.role) : undefined,
    term ? searchMatch(term, like) : undefined,
    filters.account === "active" ? isNotNull(users.passwordHash) : filters.account === "invited" ? isNull(users.passwordHash) : undefined,
    filters.phone === "yes" ? isNotNull(users.phone) : filters.phone === "no" ? isNull(users.phone) : undefined,
    from ? gte(users.createdAt, sql`${from}::date`) : undefined,
    to ? lt(users.createdAt, sql`(${to}::date + 1)`) : undefined,
  );

  const found = await db()
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
      canSignIn: sql<boolean>`${users.passwordHash} is not null`,
      joinedAt: users.createdAt,
      universityId: universities.id,
      universityName: universities.name,
      universitySlug: universities.slug,
      roles: sql<RoleName[]>`coalesce(array_agg(distinct ${roleAssignments.role}) filter (where ${roleAssignments.role} is not null), '{}')`,
      customRoleNames: sql<string[]>`coalesce(array_agg(distinct ${customRoles.name}) filter (where ${customRoles.name} is not null), '{}')`,
      // Every matching row across the pages, counted with the page (one row per person per institute).
      total: sql<number>`count(*) over ()`.mapWith(Number),
    })
    .from(users)
    .leftJoin(roleAssignments, and(eq(roleAssignments.userId, users.id), isNull(roleAssignments.revokedAt)))
    .leftJoin(universities, eq(universities.id, roleAssignments.universityId))
    .leftJoin(customRoles, eq(customRoles.id, roleAssignments.customRoleId))
    .where(where)
    .groupBy(users.id, universities.id)
    .orderBy(...order, asc(users.id))
    .limit(size)
    .offset((page - 1) * size);

  let total = found[0]?.total ?? 0;
  if (found.length === 0 && page > 1) {
    // Past the last page: count on its own.
    const [c] = await db()
      .select({ n: sql<number>`count(distinct (${users.id}, ${universities.id}))`.mapWith(Number) })
      .from(users)
      .leftJoin(roleAssignments, and(eq(roleAssignments.userId, users.id), isNull(roleAssignments.revokedAt)))
      .leftJoin(universities, eq(universities.id, roleAssignments.universityId))
      .leftJoin(customRoles, eq(customRoles.id, roleAssignments.customRoleId))
      .where(where);
    total = c?.n ?? 0;
  }
  const rows = found.map((r) => {
    const row: Partial<typeof r> = { ...r };
    delete row.total;
    return row as PersonRow;
  });

  await db().transaction((tx) => logAction(tx, actor, { universityId }, "plat.people.view", "user", null, { q: term, group, page, sort, dir: filters.dir ?? "asc", role: filters.role ?? null, account: filters.account ?? null }));
  return { rows, hasMore: page * size < total, page, total, pageSize: size };
}

export type InstitutePerson = { userId: string; name: string; email: string; phone: string | null; canSignIn: boolean; roles: RoleName[] };

/**
 * The people of one institute for its page in the panel: admins and staff first, then
 * learners, with how many there are in all. Logged like any other look at the people list.
 */
export async function institutePeople(actor: Actor, universityId: string, limit = 8): Promise<{ rows: InstitutePerson[]; total: number }> {
  assertSuperAdmin(actor);
  if (!isUuid(universityId)) return { rows: [], total: 0 };
  const at = and(eq(roleAssignments.universityId, universityId), isNull(roleAssignments.revokedAt));
  const staffFirst = sql`min(case when ${roleAssignments.role} = 'institute_admin' then 0 when ${inArray(roleAssignments.role, [...STAFF_ROLES])} then 1 else 2 end)`;
  const [rows, [{ total }]] = await Promise.all([
    db()
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        canSignIn: sql<boolean>`${users.passwordHash} is not null`,
        roles: sql<RoleName[]>`array_agg(distinct ${roleAssignments.role})`,
      })
      .from(roleAssignments)
      .innerJoin(users, eq(users.id, roleAssignments.userId))
      .where(at)
      .groupBy(users.id)
      .orderBy(staffFirst, asc(sql`lower(${users.name})`))
      .limit(Math.min(Math.max(limit, 1), 50)),
    db().select({ total: sql<number>`count(distinct ${roleAssignments.userId})`.mapWith(Number) }).from(roleAssignments).where(at),
  ]);
  await db().transaction((tx) => logAction(tx, actor, { universityId }, "plat.people.view", "user", null, { group: "all", page: 1, from: "institute" }));
  return { rows, total };
}

/** How many rows each group holds, for the filter tabs. Counts what `listPeople` lists. */
export async function peopleCounts(actor: Actor, universityId?: string): Promise<Record<PeopleGroup, number>> {
  assertSuperAdmin(actor);
  const scope = universityId && isUuid(universityId) ? universityId : undefined;
  const n = async (roles: readonly RoleName[] | null) => {
    const [r] = await db()
      .select({ n: sql<number>`count(distinct (${users.id}, ${roleAssignments.universityId}))`.mapWith(Number) })
      .from(users)
      .leftJoin(roleAssignments, and(eq(roleAssignments.userId, users.id), isNull(roleAssignments.revokedAt)))
      .where(and(scope ? eq(roleAssignments.universityId, scope) : undefined, roles ? inArray(roleAssignments.role, [...roles]) : undefined));
    return r.n;
  };
  const [all, students, staff, parents, team] = await Promise.all([
    n(PEOPLE_GROUPS.all.roles),
    n(PEOPLE_GROUPS.students.roles),
    n(PEOPLE_GROUPS.staff.roles),
    n(PEOPLE_GROUPS.parents.roles),
    n(PEOPLE_GROUPS.team.roles),
  ]);
  return { all, students, staff, parents, team };
}

/** Everything Zinny holds about one person, across every institute they belong to. */
export async function personDetail(actor: Actor, userId: string) {
  assertSuperAdmin(actor);
  if (!isUuid(userId)) throw new NotFoundError("Person");
  const conn = db();
  const [person] = await conn
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
      canSignIn: sql<boolean>`${users.passwordHash} is not null`,
      joinedAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId));
  if (!person) throw new NotFoundError("Person");

  const [roles, courseRows, payments, activity] = await Promise.all([
    conn
      .select({
        id: roleAssignments.id,
        role: roleAssignments.role,
        scopeType: roleAssignments.scopeType,
        universityId: universities.id,
        universityName: universities.name,
        universitySlug: universities.slug,
        universityStatus: universities.status,
        departmentName: departments.name,
        batchName: batches.name,
        startsAt: roleAssignments.startsAt,
        endsAt: roleAssignments.endsAt,
        revokedAt: roleAssignments.revokedAt,
        customRoleName: customRoles.name,
      })
      .from(roleAssignments)
      .leftJoin(customRoles, eq(customRoles.id, roleAssignments.customRoleId))
      .leftJoin(universities, eq(universities.id, roleAssignments.universityId))
      .leftJoin(departments, eq(departments.id, roleAssignments.departmentId))
      .leftJoin(batches, eq(batches.id, roleAssignments.batchId))
      .where(eq(roleAssignments.userId, userId))
      .orderBy(asc(universities.name), desc(roleAssignments.createdAt)),
    conn
      .select({
        id: enrolments.id,
        status: enrolments.status,
        enrolledAt: enrolments.enrolledAt,
        courseTitle: courses.title,
        batchName: batches.name,
        universityName: universities.name,
      })
      .from(enrolments)
      .innerJoin(courses, eq(courses.id, enrolments.courseId))
      .innerJoin(batches, eq(batches.id, enrolments.batchId))
      .innerJoin(universities, eq(universities.id, enrolments.universityId))
      .where(eq(enrolments.userId, userId))
      .orderBy(desc(enrolments.createdAt)),
    conn
      .select({
        id: orders.id,
        status: orders.status,
        totalPaise: orders.totalPaise,
        paidAt: orders.paidAt,
        createdAt: orders.createdAt,
        courseTitle: courses.title,
        invoiceNumber: invoices.number,
        universityName: universities.name,
      })
      .from(orders)
      .innerJoin(courses, eq(courses.id, orders.courseId))
      .innerJoin(universities, eq(universities.id, orders.universityId))
      .leftJoin(invoices, eq(invoices.orderId, orders.id))
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.createdAt)),
    conn
      .select({ id: auditLog.id, action: auditLog.action, at: auditLog.at, universityName: universities.name })
      .from(auditLog)
      .leftJoin(universities, eq(universities.id, auditLog.universityId))
      .where(and(eq(auditLog.actorUserId, userId), notInArray(auditLog.action, [...AUTOMATED_ACTIONS])))
      .orderBy(desc(auditLog.at))
      .limit(15),
  ]);

  // The view lands in each institute's own log, so an institute can see that it happened.
  const institutes = [...new Set(roles.map((r) => r.universityId).filter((id): id is string => !!id))];
  await conn.transaction(async (tx) => {
    for (const universityId of institutes) {
      await logAction(tx, actor, { universityId, inUniversityLog: true }, "plat.person.view", "user", userId);
    }
    if (institutes.length === 0) await logAction(tx, actor, {}, "plat.person.view", "user", userId);
  });

  return { person, roles, courses: courseRows, payments, activity };
}

export type PersonEdit = { name: string; email: string; phone: string };

/**
 * Edits a user's name, email and mobile. Super Admins only. Email must stay unique (the
 * database says so, case-insensitively); the mobile is stored as E.164 or cleared. The log
 * entry, here and in each institute the person belongs to, records what changed.
 */
export async function updatePerson(actor: Actor, userId: string, input: PersonEdit) {
  assertSuperAdmin(actor);
  if (!isUuid(userId)) throw new NotFoundError("Person");
  const name = input.name.trim().replace(/\s+/g, " ");
  const email = input.email.trim();
  if (name.length < 2 || name.length > 120) throw new ValidationError("Enter the person's name, between 2 and 120 characters.");
  if (!EMAIL_RE.test(email) || email.length > 254) throw new ValidationError("Enter a valid email address, like name@example.com.");
  const rawPhone = input.phone.trim();
  const phone = rawPhone ? normalizePhone(rawPhone) : null;
  if (rawPhone && !phone) throw new ValidationError("Enter a valid mobile number, like 98200 11001 or +44 7700 900123, or leave it empty.");

  const [before] = await db().select({ name: users.name, email: users.email, phone: users.phone }).from(users).where(eq(users.id, userId));
  if (!before) throw new NotFoundError("Person");
  const changed = (["name", "email", "phone"] as const).filter((k) => before[k] !== { name, email, phone }[k]);
  if (changed.length === 0) return { name, changed };

  try {
    await storeProfileFor(userId, { name, email, phone });
  } catch (e) {
    if (isUniqueViolation(e)) throw new ConflictError("Another account already uses that email. Use a different one, or edit the other account.");
    throw e;
  }

  const institutes = await db()
    .selectDistinct({ universityId: roleAssignments.universityId })
    .from(roleAssignments)
    .where(and(eq(roleAssignments.userId, userId), isNull(roleAssignments.revokedAt), isNotNull(roleAssignments.universityId)));
  await db().transaction(async (tx) => {
    const data = { changed, from: { name: before.name, email: before.email, phone: before.phone }, to: { name, email, phone } };
    await logAction(tx, actor, {}, "plat.person.edit", "user", userId, data);
    for (const i of institutes) await logAction(tx, actor, { universityId: i.universityId, inUniversityLog: true }, "plat.person.edit", "user", userId, data);
  });
  return { name, changed };
}
