/**
 * Zinny — Phase 1 data model.
 *
 * Rules that shape this file (PRD page 9):
 *  - Every tenant table carries `university_id`. Row-level security (policies.sql)
 *    makes rows from other universities invisible to the app's database role.
 *  - Permissions are stored as user + role + scope (role_assignments).
 *  - Money is stored in paise (integers), never floats.
 *  - Times of day are stored in the university's own time zone.
 */
import { sql } from "drizzle-orm";
import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  smallint,
  boolean,
  timestamp,
  date,
  time,
  jsonb,
  uniqueIndex,
  index,
  check,
  primaryKey,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const universityId = () =>
  uuid("university_id")
    .notNull()
    .references(() => universities.id, { onDelete: "cascade" });

/* ───────────────────────────── Enums ───────────────────────────── */

export const roleName = pgEnum("role_name", [
  // Zinny team (platform scope)
  "super_admin",
  "account_manager",
  "content_qa",
  "finance_admin",
  "partnerships",
  "support_agent",
  // University — administration
  "institute_admin",
  "board_owner",
  "accounts_fees",
  // University — teaching
  "hod",
  "permanent_faculty",
  "visiting_faculty",
  // University — students
  "student",
  "alumni",
  "parent",
  // Marketplace (phase 3)
  "independent_instructor",
  "sponsor",
  "corporate_partner",
  "individual_learner",
  // Made by an institute or the Zinny team: custom_roles holds the name and what it grants.
  // Separate from the roles above so nothing that looks for a real HOD finds one of these.
  "custom_institute",
  "custom_department",
  "custom_platform",
]);

export const scopeType = pgEnum("scope_type", ["platform", "university", "department", "batch"]);
export const courseStatus = pgEnum("course_status", ["draft", "published", "archived"]);
export const batchStatus = pgEnum("batch_status", ["draft", "open", "closed", "archived"]);
export const enrolmentStatus = pgEnum("enrolment_status", [
  "held", // seat held while the student pays (10 minutes)
  "active",
  "completed",
  "cancelled",
  "expired", // hold ran out before payment
  "ended", // program course removed when the student became alumni
  "requested", // waiting for the batch's faculty to accept; holds no seat
  "approved", // faculty accepted a paid seat: it is kept for the student until they pay
  // A request faculty turn down becomes "cancelled" with decided_at set (a student's own
  // withdrawal leaves it empty), so the index below never needs a value added with it.
]);
export const switchStatus = pgEnum("switch_status", ["pending", "approved", "rejected", "cancelled"]);
export const orderStatus = pgEnum("order_status", [
  "pending",
  "paid",
  "failed",
  "expired",
  "refund_due", // paid after the hold expired and the batch had filled
  "refunded",
]);
export const overrideKind = pgEnum("override_kind", ["cancelled", "rescheduled", "extra"]);
export const apiKeyMode = pgEnum("api_key_mode", ["live", "test"]);
/** Where an order was taken: the learner portal, the institute's desk, the marketplace, or the institute's own website. */
export const orderChannel = pgEnum("order_channel", ["portal", "desk", "marketplace", "website"]);
/** How a person became a student of an institute. */
export const studentSource = pgEnum("student_source", ["website", "staff", "import", "joining_code", "marketplace"]);
export const studentStatus = pgEnum("student_status", ["active", "left", "alumni"]);
/**
 * How an institute runs on Zinny (v2 README 3.1): "shared" is today's (Zinny's address, brand
 * and accounts); "white_label" answers at its own web addresses (tenant_domains). Set when the
 * institute is created and fixed after that (setUniversityModeTx).
 */
export const universityMode = pgEnum("university_mode", ["shared", "direct", "white_label", "marketplace_only"]);
/** What a web address serves: the learner app and admin panel, the public website, or both. */
export const tenantDomainPurpose = pgEnum("tenant_domain_purpose", ["app", "site", "both"]);
/** "fallback": `<slug>.<SITE_FALLBACK_DOMAIN>`, made with the institute; "custom": its own domain. */
export const tenantDomainKind = pgEnum("tenant_domain_kind", ["fallback", "custom"]);
export const tenantDomainStatus = pgEnum("tenant_domain_status", ["pending", "verifying", "active", "redirect", "failed", "removed"]);
/**
 * Whether an institute sells on Zinny's marketplace (admin redesign, part 1): never applied or
 * withdrew ("off"), waiting for Zinny ("applied"), selling ("approved"), paused by Zinny
 * ("paused"), or not approved or ended by Zinny ("declined").
 */
export const sellerState = pgEnum("seller_state", ["off", "applied", "approved", "paused", "declined"]);

/* ─────────────────────────── Platform ─────────────────────────── */

export const universities = pgTable("universities", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  /** GST details for invoices. */
  gstin: text("gstin"),
  stateCode: text("state_code").notNull().default("27"), // 27 = Maharashtra
  legalName: text("legal_name"),
  address: text("address"),
  /** Up to 4 characters, so invoice numbers stay within GST's 16-character limit. */
  invoicePrefix: text("invoice_prefix").notNull().default("ZN"),
  /** Off = the institute doesn't charge GST: new orders and invoices carry no tax (Finance → Sales → Settings). */
  gstEnabled: boolean("gst_enabled").notNull().default(true),
  branding: jsonb("branding").$type<{ primaryColor?: string; logoUrl?: string }>().notNull().default({}),
  status: text("status").notNull().default("active"),
  /** Self sign-ups: the free trial runs until this date ("YYYY-MM-DD", university time zone). Null for institutes the Zinny team set up. */
  trialEndsAt: date("trial_ends_at"),
  /** The start of this institute's student IDs ("SCC" in SCC/26/0042). Null = use the invoice prefix. */
  studentNoPrefix: text("student_no_prefix"),
  /** Shared, direct, white label or marketplace only (universityMode). Fixed once the institute exists. */
  mode: universityMode("mode").notNull().default("shared"),
  createdAt: createdAt(),
}, (t) => [
  check("invoice_prefix_len", sql`char_length(${t.invoicePrefix}) between 1 and 4`),
  check("student_no_prefix_shape", sql`${t.studentNoPrefix} is null or ${t.studentNoPrefix} ~ '^[A-Z0-9]{1,6}$'`),
]);

/** One identity per person across Zinny. What they can see is decided by role_assignments. */
export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  phone: text("phone"),
  /**
   * Set when somebody other than the person put this mobile number on their login: staff
   * adding them, or the first visit in a session an institute's website opened. The number
   * then signs them in only at that institute (and, when a website set it, with learner roles
   * only), until they confirm a number themselves from a full session. Null: their own.
   */
  phoneBoundUniversityId: uuid("phone_bound_university_id").references(() => universities.id, { onDelete: "set null" }),
  /** Who set a tied number: "staff" or "website". */
  phoneBoundBy: text("phone_bound_by"),
  passwordHash: text("password_hash"),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("users_email_lower_uq").on(sql`lower(${t.email})`),
  check("users_phone_bound_by", sql`${t.phoneBoundBy} is null or ${t.phoneBoundBy} in ('staff', 'website')`),
  check("users_phone_bound_both", sql`(${t.phoneBoundUniversityId} is null) = (${t.phoneBoundBy} is null)`),
]);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    tokenHash: text("token_hash").notNull().unique(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    /** Set when a Zinny Super Admin signed in as this person from the team panel: who they really are. */
    impersonatorUserId: uuid("impersonator_user_id").references(() => users.id, { onDelete: "set null" }),
  },
  // Identity lists and ends a person's sessions by user (wave 1 integration).
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** Zinny team entering a university's space. Always time-boxed and logged. */
export const supportSessions = pgTable("support_sessions", {
  id: id(),
  staffUserId: uuid("staff_user_id").notNull().references(() => users.id),
  universityId: universityId(),
  reason: text("reason").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
});

/* ─────────────────────── Structure of a university ─────────────────────── */

export const departments = pgTable("departments", {
  id: id(),
  universityId: universityId(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("departments_code_uq").on(t.universityId, t.code)]);

export const programs = pgTable("programs", {
  id: id(),
  universityId: universityId(),
  departmentId: uuid("department_id").notNull().references(() => departments.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdAt: createdAt(),
}, (t) => [index("programs_dept_idx").on(t.departmentId)]);

/* ─────────────────────── Courses and batches ─────────────────────── */

export const batches = pgTable("batches", {
  id: id(),
  universityId: universityId(),
  courseId: uuid("course_id").notNull().references((): AnyPgColumn => courses.id, { onDelete: "cascade" }),
  /** Copied from the course so department-scoped checks need no join. */
  departmentId: uuid("department_id").notNull().references(() => departments.id),
  name: text("name").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  seatLimit: integer("seat_limit").notNull(),
  status: batchStatus("status").notNull().default("open"),
  meetingUrl: text("meeting_url"),
  /** How marketplace buyers hold a seat: no timetable, no real seat limit, never offered for enrolment. */
  recorded: boolean("recorded").notNull().default(false),
  /** Faculty accept or decline each enrolment before the student gets a seat. */
  approvalRequired: boolean("approval_required").notNull().default(false),
  /** The person who looks after this batch as a whole (department teaching staff or an institute admin). */
  inchargeUserId: uuid("incharge_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [
  check("batch_dates", sql`${t.endDate} >= ${t.startDate}`),
  check("batch_seats", sql`${t.seatLimit} > 0`),
  index("batches_course_idx").on(t.courseId),
  index("batches_uni_status_idx").on(t.universityId, t.status),
  index("batches_dept_idx").on(t.departmentId),
]);

/**
 * The single source of truth for "who can do what, where".
 * Exactly one scope column is set, matching scope_type.
 */
export const roleAssignments = pgTable("role_assignments", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: roleName("role").notNull(),
  /** Which custom role, when `role` is one of the custom_* kinds. */
  customRoleId: uuid("custom_role_id").references(() => customRoles.id),
  scopeType: scopeType("scope_type").notNull(),
  universityId: uuid("university_id").references(() => universities.id, { onDelete: "cascade" }),
  departmentId: uuid("department_id").references(() => departments.id, { onDelete: "cascade" }),
  batchId: uuid("batch_id").references(() => batches.id, { onDelete: "cascade" }),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull().defaultNow(),
  /** Visiting faculty lose access at this moment. */
  endsAt: timestamp("ends_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  check(
    "scope_shape",
    sql`(${t.scopeType} = 'platform'   and ${t.universityId} is null     and ${t.departmentId} is null     and ${t.batchId} is null)
     or (${t.scopeType} = 'university' and ${t.universityId} is not null and ${t.departmentId} is null     and ${t.batchId} is null)
     or (${t.scopeType} = 'department' and ${t.universityId} is not null and ${t.departmentId} is not null and ${t.batchId} is null)
     or (${t.scopeType} = 'batch'      and ${t.universityId} is not null and ${t.departmentId} is null     and ${t.batchId} is not null)`,
  ),
  index("role_assignments_user_idx").on(t.userId),
  index("role_assignments_uni_idx").on(t.universityId),
  index("role_assignments_batch_idx").on(t.batchId),
  // Who holds which role in an institute: the people lists and the seat counts read live rows only.
  index("role_assignments_uni_role_idx").on(t.universityId, t.role).where(sql`${t.revokedAt} is null`),
]);

/**
 * Roles an institute made, and built-in roles it changed. With a name, a row is a custom role
 * of the custom_* `kind`. Without one, it is that institute's edit of the built-in role `kind`.
 * university_id is null for the Zinny team's own. `actions` is only a request: what a role
 * really grants always goes through effectiveGrants() (src/server/authz/abilities.ts).
 */
export const customRoles = pgTable("custom_roles", {
  id: id(),
  universityId: uuid("university_id").references(() => universities.id, { onDelete: "cascade" }),
  kind: roleName("kind").notNull(),
  name: text("name"),
  description: text("description").notNull().default(""),
  actions: text("actions").array().notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("custom_roles_uni_idx").on(t.universityId),
  uniqueIndex("custom_roles_name_uq")
    .on(sql`coalesce(${t.universityId}, '00000000-0000-0000-0000-000000000000'::uuid)`, sql`lower(${t.name})`)
    .where(sql`${t.name} is not null and ${t.archivedAt} is null`),
  uniqueIndex("custom_roles_edit_uq")
    .on(sql`coalesce(${t.universityId}, '00000000-0000-0000-0000-000000000000'::uuid)`, t.kind)
    .where(sql`${t.name} is null`),
]);

export const courses = pgTable("courses", {
  id: id(),
  universityId: universityId(),
  departmentId: uuid("department_id").notNull().references(() => departments.id),
  programId: uuid("program_id").references(() => programs.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  pricePaise: integer("price_paise").notNull().default(0),
  /** Basis points: 1800 = 18%. */
  gstRateBp: integer("gst_rate_bp").notNull().default(1800),
  certificateEnabled: boolean("certificate_enabled").notNull().default(true),
  status: courseStatus("status").notNull().default("draft"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [check("course_price", sql`${t.pricePaise} >= 0`), index("courses_dept_idx").on(t.departmentId), index("courses_uni_status_idx").on(t.universityId, t.status)]);

/** Weekly timings. weekday is ISO: 1 = Monday … 7 = Sunday. Times are in the university's time zone. */
export const batchSlots = pgTable("batch_slots", {
  id: id(),
  universityId: universityId(),
  batchId: uuid("batch_id").notNull().references(() => batches.id, { onDelete: "cascade" }),
  weekday: smallint("weekday").notNull(),
  startTime: time("start_time").notNull(),
  endTime: time("end_time").notNull(),
}, (t) => [
  check("slot_weekday", sql`${t.weekday} between 1 and 7`),
  check("slot_times", sql`${t.endTime} > ${t.startTime}`),
  index("batch_slots_batch_idx").on(t.batchId),
]);

/**
 * Weekly timings a batch had before its latest ones (`batch_slots`), kept when a running
 * batch's timings change from a chosen date: they stay in force up to and including `until`,
 * so classes already held keep their times and their attendance. Rows with the same batch and
 * `until` are one set of timings. Read through `scheduledBatches`; written only by `updateBatch`.
 */
export const batchPastSlots = pgTable("batch_past_slots", {
  id: id(),
  universityId: universityId(),
  batchId: uuid("batch_id").notNull().references(() => batches.id, { onDelete: "cascade" }),
  until: date("until").notNull(),
  weekday: smallint("weekday").notNull(),
  startTime: time("start_time").notNull(),
  endTime: time("end_time").notNull(),
}, (t) => [
  check("past_slot_weekday", sql`${t.weekday} between 1 and 7`),
  check("past_slot_times", sql`${t.endTime} > ${t.startTime}`),
  index("batch_past_slots_batch_idx").on(t.batchId, t.until),
]);

/**
 * A day or days off for many batches at once (admin redesign, part 8: Live classes › Changes and
 * holidays). The holiday itself only names the dates and the reason; each class it calls off is
 * a cancel in `session_overrides` carrying its `holiday_id`, so one class can be taken back on
 * its own, or the whole holiday at once.
 */
export const holidays = pgTable("holidays", {
  id: id(),
  universityId: universityId(),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  note: text("note").notNull().default(""),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [check("holiday_dates", sql`${t.endsOn} >= ${t.startsOn}`), index("holidays_uni_starts_idx").on(t.universityId, t.startsOn)]);

/** One-off changes to a batch's calendar: a holiday, a moved class, an extra class. */
export const sessionOverrides = pgTable("session_overrides", {
  id: id(),
  universityId: universityId(),
  batchId: uuid("batch_id").notNull().references(() => batches.id, { onDelete: "cascade" }),
  /** The date that is affected. */
  date: date("date").notNull(),
  kind: overrideKind("kind").notNull(),
  /** For rescheduled and extra classes. */
  newDate: date("new_date"),
  startTime: time("start_time"),
  endTime: time("end_time"),
  note: text("note"),
  /** The holiday that called this class off, when it came from one (a cancel). */
  holidayId: uuid("holiday_id").references(() => holidays.id, { onDelete: "set null" }),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("session_overrides_batch_date_idx").on(t.batchId, t.date), index("session_overrides_holiday_idx").on(t.holidayId)]);

/**
 * A part of a batch's syllabus ("Direct tax", "GST", "Revision") taught by one faculty member.
 * Sections are planned by day number, never by date: see batch_plan_days.
 */
export const batchSections = pgTable("batch_sections", {
  id: id(),
  universityId: universityId(),
  batchId: uuid("batch_id").notNull().references(() => batches.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  /** Must be faculty on this batch; cleared when they leave it. */
  facultyUserId: uuid("faculty_user_id").references(() => users.id, { onDelete: "set null" }),
  position: integer("position").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [index("batch_sections_batch_idx").on(t.batchId)]);

/**
 * The day-number plan: "Day 7 is GST". Day N is the batch's Nth class date, worked out on
 * read from its dates, weekly timings and one-off changes, so nothing here ever holds a date.
 * Several sections may share a day; then each may carry its own times.
 */
export const batchPlanDays = pgTable("batch_plan_days", {
  id: id(),
  universityId: universityId(),
  batchId: uuid("batch_id").notNull().references(() => batches.id, { onDelete: "cascade" }),
  sectionId: uuid("section_id").notNull().references(() => batchSections.id, { onDelete: "cascade" }),
  dayNumber: integer("day_number").notNull(),
  topic: text("topic"),
  startTime: time("start_time"),
  endTime: time("end_time"),
}, (t) => [
  check("plan_day_number", sql`${t.dayNumber} >= 1`),
  check("plan_day_times", sql`(${t.startTime} is null and ${t.endTime} is null) or coalesce(${t.endTime} > ${t.startTime}, false)`),
  uniqueIndex("batch_plan_days_section_day_uq").on(t.sectionId, t.dayNumber),
  index("batch_plan_days_batch_idx").on(t.batchId),
]);

/* ─────────────────────── Students ─────────────────────── */

/**
 * The institute's own record of a student: their student ID, the name and contact details as
 * the institute holds them, and where they came from. One per person per institute. The name
 * and contact here are the institute's copy: nothing written here ever changes `users`.
 */
export const students = pgTable("students", {
  id: id(),
  universityId: universityId(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** The student ID, like "SCC/26/0042": prefix, two-digit year, running number. */
  studentNo: text("student_no").notNull(),
  displayName: text("display_name").notNull(),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  source: studentSource("source").notNull(),
  /** The institute's website's own ID for this student. */
  sourceRef: text("source_ref"),
  status: studentStatus("status").notNull().default("active"),
  guardianName: text("guardian_name"),
  guardianPhone: text("guardian_phone"),
  school: text("school"),
  city: text("city"),
  /** Anything else the website sent, kept as it came. */
  extra: jsonb("extra").$type<Record<string, unknown>>().notNull().default({}),
  /**
   * Whether the institute's website may sign this student in with a one-time link. True when
   * the website's own call made the login, or once the person has opened this institute signed
   * in as themselves. Until then a link only leads to Zinny's sign-in page, so a website can
   * never open an account that somebody already had.
   */
  websiteSignIn: boolean("website_sign_in").notNull().default(false),
  /** When the student finished their first visit (confirmed their mobile, accepted how their details are used). Only students with a website ID have one to do. */
  welcomedAt: timestamp("welcomed_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("students_user_uq").on(t.universityId, t.userId),
  uniqueIndex("students_no_uq").on(t.universityId, t.studentNo),
  uniqueIndex("students_source_ref_uq").on(t.universityId, t.sourceRef).where(sql`${t.sourceRef} is not null`),
  index("students_uni_status_idx").on(t.universityId, t.status),
]);

/** The running number of student IDs, per institute and two-digit year (the pattern of invoice_counters). */
export const studentNoCounters = pgTable("student_no_counters", {
  universityId: universityId(),
  year: text("year").notNull(), // e.g. "26"
  lastSeq: integer("last_seq").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.universityId, t.year] })]);

export const enrolments = pgTable("enrolments", {
  id: id(),
  universityId: universityId(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
  batchId: uuid("batch_id").notNull().references(() => batches.id),
  status: enrolmentStatus("status").notNull(),
  holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
  enrolledAt: timestamp("enrolled_at", { withTimezone: true }),
  /** Set when faculty accept a request; a lapsed payment hold goes back to "approved". */
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decidedBy: uuid("decided_by").references(() => users.id),
  decisionNote: text("decision_note"),
  createdAt: createdAt(),
}, (t) => [
  index("enrolments_batch_idx").on(t.batchId, t.status),
  index("enrolments_user_idx").on(t.userId),
  index("enrolments_course_idx").on(t.courseId),
  index("enrolments_uni_status_idx").on(t.universityId, t.status),
  // A student holds at most one live seat (or request for one) per course: anything not finished.
  // Only long-standing values are named, so the migration that adds new ones can build it.
  uniqueIndex("enrolments_one_live_per_course")
    .on(t.userId, t.courseId)
    .where(sql`${t.status} not in ('completed', 'cancelled', 'expired', 'ended')`),
]);

/**
 * The departments a student belongs to. Inside the institute a student only sees the
 * courses and batches of these departments; none means none (the marketplace stays open).
 */
export const studentDepartments = pgTable("student_departments", {
  universityId: universityId(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  departmentId: uuid("department_id").notNull().references(() => departments.id, { onDelete: "cascade" }),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("student_departments_uq").on(t.userId, t.departmentId),
  index("student_departments_uni_idx").on(t.universityId),
]);

export const batchSwitchRequests = pgTable("batch_switch_requests", {
  id: id(),
  universityId: universityId(),
  enrolmentId: uuid("enrolment_id").notNull().references(() => enrolments.id, { onDelete: "cascade" }),
  fromBatchId: uuid("from_batch_id").notNull().references(() => batches.id),
  toBatchId: uuid("to_batch_id").notNull().references(() => batches.id),
  reason: text("reason"),
  status: switchStatus("status").notNull().default("pending"),
  decidedBy: uuid("decided_by").references(() => users.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decisionNote: text("decision_note"),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("switch_one_pending").on(t.enrolmentId).where(sql`${t.status} = 'pending'`),
]);

export const parentLinks = pgTable("parent_links", {
  universityId: universityId(),
  parentUserId: uuid("parent_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  studentUserId: uuid("student_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.universityId, t.parentUserId, t.studentUserId] }), index("parent_links_student_idx").on(t.studentUserId)]);

/* ─────────────────────── Money ─────────────────────── */

export const orders = pgTable("orders", {
  id: id(),
  universityId: universityId(),
  userId: uuid("user_id").notNull().references(() => users.id),
  courseId: uuid("course_id").notNull().references(() => courses.id),
  /** Empty only for an order paid on the institute's website that has no seat yet (see waitingReason). */
  batchId: uuid("batch_id").references(() => batches.id),
  enrolmentId: uuid("enrolment_id").references(() => enrolments.id),
  basePaise: integer("base_paise").notNull(),
  gstPaise: integer("gst_paise").notNull(),
  totalPaise: integer("total_paise").notNull(),
  status: orderStatus("status").notNull().default("pending"),
  gateway: text("gateway").notNull().default("mock"),
  gatewayOrderId: text("gateway_order_id"),
  gatewayPaymentId: text("gateway_payment_id"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  channel: orderChannel("channel").notNull().default("portal"),
  /** The institute's website's own order ID, for an order paid there. */
  externalRef: text("external_ref"),
  /** Why a paid website order has no seat yet: no_batch, batch_full, clash, already_enrolled or batch_closed. */
  waitingReason: text("waiting_reason"),
  /** The same in a sentence, naming the batch: "Morning clashes with Physics – Evening on Mon, 9 am–11 am." */
  waitingNote: text("waiting_note"),
  createdAt: createdAt(),
}, (t) => [
  check("order_total", sql`${t.totalPaise} = ${t.basePaise} + ${t.gstPaise}`),
  // A seat is always in a batch; only an order still waiting for its seat has none.
  check("order_seat_has_batch", sql`${t.enrolmentId} is null or ${t.batchId} is not null`),
  uniqueIndex("orders_external_ref_uq").on(t.universityId, t.externalRef).where(sql`${t.externalRef} is not null`),
  index("orders_user_idx").on(t.userId),
  index("orders_uni_created_idx").on(t.universityId, t.createdAt),
  index("orders_enrolment_idx").on(t.enrolmentId),
  index("orders_batch_idx").on(t.batchId),
  // Marketplace analytics and Finance's channel filter: one channel's paid orders over a period (admin redesign, part 7).
  index("orders_uni_channel_paid_idx").on(t.universityId, t.channel, t.paidAt),
]);

export const invoiceCounters = pgTable("invoice_counters", {
  universityId: universityId(),
  financialYear: text("financial_year").notNull(), // e.g. "26-27"
  lastSeq: integer("last_seq").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.universityId, t.financialYear] })]);

export const invoices = pgTable("invoices", {
  id: id(),
  universityId: universityId(),
  orderId: uuid("order_id").notNull().unique().references(() => orders.id),
  number: text("number").notNull(),
  financialYear: text("financial_year").notNull(),
  sellerGstin: text("seller_gstin"),
  sellerName: text("seller_name").notNull(),
  buyerName: text("buyer_name").notNull(),
  buyerEmail: text("buyer_email").notNull(),
  placeOfSupply: text("place_of_supply").notNull(),
  description: text("description").notNull(),
  basePaise: integer("base_paise").notNull(),
  cgstPaise: integer("cgst_paise").notNull().default(0),
  sgstPaise: integer("sgst_paise").notNull().default(0),
  igstPaise: integer("igst_paise").notNull().default(0),
  totalPaise: integer("total_paise").notNull(),
  issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("invoices_number_uq").on(t.universityId, t.number),
  check("invoice_number_len", sql`char_length(${t.number}) <= 16`),
]);

/* ─────────────────────── Fee rules (v2 fees, part 1) ─────────────────────── */

/**
 * Zinny's own fee rules: one row, edited by the Super Admin in /platform/fees. Each group
 * (reminders, late fees, limits) is a record checked by src/server/services/fee-rules.ts;
 * `institutes_may` says which groups an institute may set for itself. No table here holds
 * an institute's data, so only the system connection reads it: everyone else asks the core
 * API (`feeRulesFor`). The first values come from src/db/backfill.sql, never from code.
 */
export const feeDefaults = pgTable(
  "fee_defaults",
  {
    id: text("id").primaryKey().default("zinny"),
    reminders: jsonb("reminders").notNull(),
    lateFees: jsonb("late_fees").notNull(),
    limits: jsonb("limits").notNull(),
    institutesMay: jsonb("institutes_may").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [check("fee_defaults_one_row", sql`${t.id} = 'zinny'`)],
);

/**
 * An institute's own fee rules, group by group. An empty group means "Zinny's default".
 * `set_by_zinny` names the groups the Super Admin set for this institute: those always count
 * and the institute can't change them; groups the institute set count while Zinny allows it.
 */
export const feeInstituteRules = pgTable("fee_institute_rules", {
  universityId: uuid("university_id")
    .primaryKey()
    .references(() => universities.id, { onDelete: "cascade" }),
  reminders: jsonb("reminders"),
  lateFees: jsonb("late_fees"),
  limits: jsonb("limits"),
  setByZinny: text("set_by_zinny").array().notNull().default(sql`'{}'::text[]`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
});

/**
 * Ways to split a fee into instalments ("Three parts"): each part a share of the fee in
 * basis points (the shares make 10,000) and the days after the student's seat it falls due.
 * Zinny-wide; the Super Admin adds, changes, orders and archives them.
 */
export const feeTemplates = pgTable(
  "fee_templates",
  {
    id: id(),
    name: text("name").notNull(),
    parts: jsonb("parts").notNull(),
    position: integer("position").notNull().default(0),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [uniqueIndex("fee_templates_live_name_uq").on(sql`lower(${t.name})`).where(sql`${t.archivedAt} is null`)],
);

/** Kinds of concession ("Sibling", "Merit scholarship"): a percent (basis points) or a fixed amount (paise), with a default and a most. Zinny-wide. */
export const feeConcessionTypes = pgTable(
  "fee_concession_types",
  {
    id: id(),
    name: text("name").notNull(),
    kind: text("kind").notNull(),
    defaultValue: integer("default_value").notNull(),
    maxValue: integer("max_value").notNull(),
    position: integer("position").notNull().default(0),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    check("fee_concession_types_kind", sql`${t.kind} in ('percent', 'flat')`),
    check("fee_concession_types_values", sql`${t.defaultValue} >= 0 and ${t.defaultValue} <= ${t.maxValue}`),
    uniqueIndex("fee_concession_types_live_name_uq").on(sql`lower(${t.name})`).where(sql`${t.archivedAt} is null`),
  ],
);

/* ─────────────────────── Selling on the marketplace (admin redesign, part 1) ─────────────────────── */

/**
 * Zinny's decision on whether an institute may sell on the marketplace. No row means "off"
 * (never applied). The app role may only read its own institute's row (policies.sql): applying,
 * withdrawing and Zinny's decisions go through the core API on the owner connection
 * (src/server/services/marketplace-access.ts), and the history is in audit_log
 * ("marketplace.access").
 */
export const sellerAccess = pgTable("seller_access", {
  universityId: uuid("university_id")
    .primaryKey()
    .references(() => universities.id, { onDelete: "cascade" }),
  state: sellerState("state").notNull().default("off"),
  /** Zinny's reason or note, shown to the institute. */
  note: text("note"),
  /** Which new listings Zinny reviews before they go on sale: the first, every one, or none. */
  review: text("review").notNull().default("first"),
  /** May sell seats in live batches (recordings need no extra switch). */
  liveAllowed: boolean("live_allowed").notNull().default(true),
  /** After "Not approved": whether the institute may apply again. */
  mayReapply: boolean("may_reapply").notNull().default(true),
  changedAt: timestamp("changed_at", { withTimezone: true }),
  changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
}, (t) => [
  check("seller_access_review", sql`${t.review} in ('first', 'every', 'none')`),
  index("seller_access_state_idx").on(t.state),
]);

/* ─────────────────────── Logs and notifications ─────────────────────── */

/** Append-only. The app's database role can insert and read, never update or delete. */
export const auditLog = pgTable("audit_log", {
  id: id(),
  universityId: uuid("university_id").references(() => universities.id, { onDelete: "cascade" }),
  actorUserId: uuid("actor_user_id").references(() => users.id),
  supportSessionId: uuid("support_session_id").references(() => supportSessions.id),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id"),
  data: jsonb("data").notNull().default({}),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("audit_uni_at_idx").on(t.universityId, t.at),
  index("audit_actor_at_idx").on(t.actorUserId, t.at),
  // "What has happened" to one record: a student's page reads the entries about them.
  index("audit_entity_idx").on(t.universityId, t.entity, t.entityId),
]);

export const notifications = pgTable("notifications", {
  id: id(),
  universityId: universityId(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  data: jsonb("data").notNull().default({}),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)]);

/**
 * Announcements staff sent to batches (admin redesign 4.3, part 12a): Home › Announcements
 * lists them. Written by `sendAnnouncement` (src/server/services/daily.ts) in the same
 * transaction as the students' notifications. `batch_ids` is who it went to; `students` how
 * many people it reached then.
 */
export const announcements = pgTable("announcements", {
  id: id(),
  universityId: universityId(),
  sentBy: uuid("sent_by").references(() => users.id, { onDelete: "set null" }),
  batchIds: uuid("batch_ids").array().notNull(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  students: integer("students").notNull(),
  createdAt: createdAt(),
}, (t) => [index("announcements_uni_at_idx").on(t.universityId, t.createdAt)]);

/**
 * One-time sign-in links the institute's website asks for, to send a student it already
 * knows straight into Zinny. Single use, about a minute, stored only as a hash. Opening one
 * starts a session limited to this institute (src/server/auth/sign-in-links.ts).
 */
export const signInLinks = pgTable("sign_in_links", {
  id: id(),
  universityId: universityId(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** SHA-256 of the link's token. Never the token. */
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  /** Staff had it emailed to the login's own address: whoever opens it holds that mailbox, so it needs nobody's word that the login is theirs. */
  emailed: boolean("emailed").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index("sign_in_links_student_idx").on(t.studentId), index("sign_in_links_uni_created_idx").on(t.universityId, t.createdAt)]);

/* ─────────────────────── Keyed API (the website connection) ─────────────────────── */

/**
 * Keys an institute's own website calls /api/v1 with. The key is shown once when it is made;
 * only its SHA-256 is kept here. A test key's calls run and are rolled back.
 */
export const apiKeys = pgTable("api_keys", {
  id: id(),
  universityId: universityId(),
  name: text("name").notNull(),
  mode: apiKeyMode("mode").notNull(),
  /** The start of the key ("zk_live_a1B2c3"), so people can tell their keys apart. */
  prefix: text("prefix").notNull(),
  /** SHA-256 of the whole key. Never the key. */
  keyHash: text("key_hash").notNull().unique(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("api_keys_uni_idx").on(t.universityId)]);

/**
 * Answers already given to writes that carried an Idempotency-Key, so a retry gets the
 * first answer instead of doing the work twice. Kept for a day.
 */
export const apiIdempotency = pgTable("api_idempotency", {
  universityId: universityId(),
  apiKeyId: uuid("api_key_id").notNull().references(() => apiKeys.id, { onDelete: "cascade" }),
  key: text("idempotency_key").notNull(),
  /** SHA-256 of method, path and body: the same key with a different request is refused. */
  requestHash: text("request_hash").notNull(),
  /** The mark of the request that holds this claim: only it may store the answer or withdraw the claim. */
  claimId: text("claim_id").notNull(),
  /** Empty while the first request is still running. */
  responseStatus: integer("response_status"),
  responseBody: jsonb("response_body"),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.apiKeyId, t.key] }), index("api_idempotency_uni_created_idx").on(t.universityId, t.createdAt)]);

/* ─────────────────────── Web addresses (white label, stage 1C) ─────────────────────── */

/**
 * The web addresses an institute answers at (src/server/site/). The proxy looks a request's
 * host up here: an active row serves the institute with short paths (/learn, /admin, its
 * website at /), a redirect row sends the visitor to the address it points at, and anything
 * else is not an institute's address. Changed only through the core API
 * (src/server/services/site-addresses.ts).
 */
export const tenantDomains = pgTable("tenant_domains", {
  id: id(),
  universityId: universityId(),
  /** Lowercase, punycode, no port and no trailing dot (normaliseHost). */
  hostname: text("hostname").notNull(),
  purpose: tenantDomainPurpose("purpose").notNull(),
  kind: tenantDomainKind("kind").notNull(),
  status: tenantDomainStatus("status").notNull().default("pending"),
  /** The address links are built on, one per purpose ("both" counts for app and site). Only an active address can be primary. */
  isPrimary: boolean("is_primary").notNull().default(false),
  /** For a redirect row: the address it sends visitors to (www to the bare domain, an old address to the new one). */
  redirectToId: uuid("redirect_to_id").references((): AnyPgColumn => tenantDomains.id),
  /** The value the institute puts in its `_site-verify` TXT record to prove the domain is theirs (custom addresses). */
  verifyToken: text("verify_token"),
  /** Which provider serves the address (custom addresses: the domains module's DomainProvider). */
  provider: text("provider"),
  providerState: jsonb("provider_state").$type<Record<string, unknown>>().notNull().default({}),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  lastError: text("last_error"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  activatedAt: timestamp("activated_at", { withTimezone: true }),
  createdAt: createdAt(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
}, (t) => [
  index("tenant_domains_uni_idx").on(t.universityId),
  // A hostname belongs to one institute once claimed. Unproved claims don't block anyone, so a
  // domain can't be squatted by typing it in first.
  uniqueIndex("tenant_domains_claimed_host_uq").on(t.hostname).where(sql`${t.status} in ('verifying', 'active', 'redirect')`),
  uniqueIndex("tenant_domains_primary_app_uq").on(t.universityId).where(sql`${t.isPrimary} and ${t.purpose} in ('app', 'both')`),
  uniqueIndex("tenant_domains_primary_site_uq").on(t.universityId).where(sql`${t.isPrimary} and ${t.purpose} in ('site', 'both')`),
  // One fallback address per institute, kept for good: a slug rename never moves it.
  uniqueIndex("tenant_domains_fallback_uq").on(t.universityId).where(sql`${t.kind} = 'fallback' and ${t.status} <> 'removed'`),
  check("tenant_domains_hostname_shape", sql`${t.hostname} ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$' and char_length(${t.hostname}) <= 253`),
  check("tenant_domains_redirect_target", sql`(${t.status} = 'redirect') = (${t.redirectToId} is not null)`),
  check("tenant_domains_primary_active", sql`not ${t.isPrimary} or ${t.status} = 'active'`),
]);

/* ─────────────────────── Events (contracts.md section 2) ─────────────────────── */

/**
 * Transactional outbox: written in the same transaction as the change that caused it.
 * Append-only for the app. university_id is null only for Zinny team (platform) events.
 */
export const domainEvents = pgTable("domain_events", {
  id: id(),
  universityId: uuid("university_id").references(() => universities.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  payload: jsonb("payload").notNull().$type<Record<string, unknown>>(),
  actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("domain_events_type_at_idx").on(t.type, t.occurredAt),
  index("domain_events_uni_at_idx").on(t.universityId, t.occurredAt),
]);

/**
 * One row per (event, handler): attempts, the last error and when it was delivered.
 * university_id is copied from the event so the record is written in the same
 * tenant transaction as the handler's own work.
 */
export const domainEventDeliveries = pgTable("domain_event_deliveries", {
  eventId: uuid("event_id").notNull().references(() => domainEvents.id, { onDelete: "cascade" }),
  handlerId: text("handler_id").notNull(),
  universityId: uuid("university_id").references(() => universities.id, { onDelete: "cascade" }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
}, (t) => [uniqueIndex("domain_event_deliveries_uq").on(t.eventId, t.handlerId)]);

export type RoleName = (typeof roleName.enumValues)[number];
export type UniversityMode = (typeof universityMode.enumValues)[number];
export type TenantDomainPurpose = (typeof tenantDomainPurpose.enumValues)[number];
export type StudentSource = (typeof studentSource.enumValues)[number];
export type StudentStatus = (typeof studentStatus.enumValues)[number];
export type ScopeType = (typeof scopeType.enumValues)[number];
export type SellerState = (typeof sellerState.enumValues)[number];
