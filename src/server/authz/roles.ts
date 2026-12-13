/**
 * Who can do what — the PRD's page 2 and page 3, as code.
 *
 * A role grants actions. WHERE the action is allowed comes from the scope of the
 * assignment (university, department or batch), never from the role itself.
 * New roles are added by adding an entry here; existing roles don't change.
 */
import type { RoleName } from "@/db/schema";

export const ACTIONS = [
  // University space
  "university.view",
  "university.update",
  "department.view",
  "department.manage",
  "program.manage",
  // People
  "user.view",
  "user.create",
  "user.import",
  "user.manage_roles",
  "role.manage", // make and edit roles; never given by a role that can be edited
  "user.graduate",
  "user.link_parent",
  "user.admit", // accept join requests and choose which departments a student belongs to
  // Products
  "course.view",
  "course.create",
  "course.update",
  "course.delete",
  "batch.view",
  "batch.create",
  "batch.update",
  "batch.delete",
  "batch.assign_faculty",
  "batch.switch.decide",
  "batch.teach", // content, tests, grades, attendance for a batch
  "enrolment.view",
  "enrolment.approve", // accept or decline a student's request for a seat in a batch
  // Other sections
  "leaderboard.view",
  "leaderboard.manage",
  "finance.view",
  "finance.manage",
  "website.manage",
  "marketing.manage",
  "community.view",
  "community.manage",
  "insights.view",
  "settings.manage",
  "audit.view",
  "privacy.manage", // personal data requests, consents and retention (DPDP Act); the privacy module
  "connection.manage", // the website connection: make, list and revoke API keys (Institute Admin only)
  // Selling on Zinny's marketplace (admin redesign, part 1). Applying and withdrawing need
  // marketplace.manage across the whole institute, which means the Institute Admin.
  "marketplace.view", // listings, numbers, buyers and orders
  "marketplace.manage", // list, price, pause, remove, discount codes, the application
  // Learner app — only ever on yourself
  "catalog.browse",
  "self.enrol",
  "self.switch_batch",
  "self.view_learning",
  "parent.view_child",
  // Zinny team
  "platform.manage_universities",
  "platform.support_mode",

  // ── Module actions (contracts.md section 9), registered up front by foundation-lock.
  // assessments
  "assess.manage",
  "assess.grade",
  "assess.view_results",
  "self.take_test",
  // live-classes
  "live.manage",
  "attendance.mark",
  "attendance.view",
  "self.join_class",
  // assignments-polls
  "assignment.manage",
  "assignment.grade",
  "assignment.view",
  "poll.manage",
  "self.submit_assignment",
  "self.vote",
  // content-progress
  "content.manage",
  "content.view_progress",
  "enrolment.complete",
  "self.learn",
  // certificates
  "cert.manage",
  "cert.issue",
  "cert.view",
  "self.view_certificates",
  // payments
  "finance.refund",
  "self.view_invoices",
  // gamification
  "self.view_xp",
  // identity, notifications-delivery, website-builder (faculty public profile)
  "self.profile",
  // zinny-team-panel
  "platform.licences",
  "platform.content_review",
  "platform.partners",
  "platform.finance",
  "platform.view_analytics",
  // seats: seat pack prices and sizes, and a licence's user caps set by hand
  "platform.seat_pricing",
  // who may sell on the marketplace: approve, decline, pause, resume and end sellers; listing
  // review and the marketplace figures (Super Admin, and any team role given it: the seeded
  // Marketplace Manager)
  "platform.marketplace",
  // Admin redesign, part 2 (docs/v2/admin-redesign.md 7.2)
  "platform.inspect", // read only: the institute control room's module sections, Look inside, Live now
  "platform.activity", // read only: the whole activity log, across institutes
  "platform.monitor", // jobs and events, errors, messages, the payments monitor, with their retries and resends
] as const;

export type Action = (typeof ACTIONS)[number];

/** What the Zinny team does: the platform.* actions. Checked with canPlatform, never against an institute. */
export type ZinnyTeamAction = Extract<Action, `platform.${string}`>;

/**
 * Actions that only ever apply to the actor's own records: the target must carry
 * `ownerUserId: actor.userId`.
 */
export const SELF_ACTIONS: ReadonlySet<Action> = new Set<Action>(ACTIONS.filter((a) => a.startsWith("self.")));

/** Every university role manages its own profile (identity, notification preferences). */
const PROFILE: Action[] = ["self.profile"];

const ADMIN_ALL: Action[] = [
  ...ACTIONS.filter((a) => !a.startsWith("self.") && !a.startsWith("platform.") && a !== "parent.view_child"),
  ...PROFILE,
];

/**
 * What teaching staff do inside their batches (faculty) or department (HOD). Faculty
 * grants only ever apply from batch assignments (GRANTS_ONLY_AT below).
 */
const TEACHING_MODULE_ACTIONS: Action[] = [
  "assess.manage",
  "assess.grade",
  "assess.view_results",
  "live.manage",
  "attendance.mark",
  "attendance.view",
  "assignment.manage",
  "assignment.grade",
  "assignment.view",
  "poll.manage",
  "content.manage",
  "content.view_progress",
];

const FACULTY_CORE: Action[] = ["course.view", "batch.view", "batch.teach", "enrolment.view", "enrolment.approve", "user.view", ...TEACHING_MODULE_ACTIONS, "cert.view"];

/** Learners: students, alumni and individual learners. */
const LEARNER_MODULE_ACTIONS: Action[] = ["self.take_test", "self.learn", "self.view_certificates", "self.view_invoices"];

export const ROLE_GRANTS: Record<RoleName, readonly Action[]> = {
  // ── Zinny team. They never act inside a university directly; support mode does that.
  super_admin: [
    "platform.manage_universities",
    "platform.support_mode",
    "platform.licences",
    "platform.content_review",
    "platform.partners",
    "platform.finance",
    "platform.view_analytics",
    "platform.seat_pricing",
    "platform.marketplace",
    "platform.inspect",
    "platform.activity",
    "platform.monitor",
  ],
  support_agent: ["platform.support_mode", "platform.view_analytics", "platform.inspect", "platform.activity"],
  account_manager: ["platform.manage_universities", "platform.licences", "platform.view_analytics", "platform.inspect"],
  content_qa: ["platform.content_review"],
  finance_admin: ["platform.finance", "platform.licences"],
  partnerships: ["platform.partners"],

  // ── Administration
  institute_admin: ADMIN_ALL,
  board_owner: [
    "university.view",
    "department.view",
    "user.view",
    "course.view",
    "batch.view",
    "enrolment.view",
    "finance.view",
    "insights.view",
    "assess.view_results",
    "attendance.view",
    "assignment.view",
    "content.view_progress",
    "cert.view",
    "marketplace.view",
    ...PROFILE,
  ],
  accounts_fees: ["university.view", "finance.view", "finance.manage", "finance.refund", "marketplace.view", ...PROFILE],

  // ── Teaching
  hod: [
    "university.view",
    "department.view",
    "user.view",
    "user.manage_roles", // teaching roles inside their own department only (enforced in the service)
    "user.admit", // students joining their department
    "course.view",
    "course.create",
    "course.update",
    "course.delete",
    "batch.view",
    "batch.create",
    "batch.update",
    "batch.delete",
    "batch.assign_faculty",
    "batch.switch.decide",
    "batch.teach",
    "enrolment.view",
    "enrolment.approve",
    "leaderboard.view",
    "leaderboard.manage",
    "marketing.manage",
    "community.view",
    "community.manage",
    "insights.view",
    // Their department's courses on the marketplace: listing, prices, codes and the numbers.
    "marketplace.view",
    "marketplace.manage",
    ...TEACHING_MODULE_ACTIONS,
    "enrolment.complete",
    "cert.manage",
    "cert.issue",
    "cert.view",
    ...PROFILE,
  ],
  permanent_faculty: [...FACULTY_CORE, "leaderboard.view", "community.view", "community.manage", ...PROFILE],
  visiting_faculty: [...FACULTY_CORE, ...PROFILE],

  // ── Students
  student: [
    "catalog.browse",
    "self.enrol",
    "self.switch_batch",
    "self.view_learning",
    ...LEARNER_MODULE_ACTIONS,
    "self.join_class",
    "self.submit_assignment",
    "self.vote",
    "self.view_xp",
    ...PROFILE,
  ],
  alumni: ["catalog.browse", "self.enrol", "self.view_learning", ...LEARNER_MODULE_ACTIONS, ...PROFILE],
  parent: ["parent.view_child", ...PROFILE],

  // ── Marketplace (phase 3)
  independent_instructor: [],
  sponsor: [],
  corporate_partner: [],
  // Held at an institute only because of a marketplace purchase, so its live catalogue stays closed.
  // A seat bought in a live batch comes with its classes: joining checks the buyer is in that batch.
  individual_learner: ["self.enrol", "self.view_learning", ...LEARNER_MODULE_ACTIONS, "self.join_class", ...PROFILE],

  // ── Custom roles: only the basics here. What else they grant comes from custom_roles.
  custom_institute: ["university.view", "department.view", ...PROFILE],
  custom_department: ["university.view", "department.view", ...PROFILE],
  custom_platform: [],
};

export const PLATFORM_ROLES: readonly RoleName[] = [
  "super_admin",
  "account_manager",
  "content_qa",
  "finance_admin",
  "partnerships",
  "support_agent",
  "custom_platform",
];

export const ROLE_LABELS: Record<RoleName, string> = {
  super_admin: "Super Admin",
  account_manager: "Account Manager",
  content_qa: "Content QA",
  finance_admin: "Finance Admin",
  partnerships: "Partnerships",
  support_agent: "Support Agent",
  institute_admin: "Institute Admin",
  board_owner: "Board or owner",
  accounts_fees: "Accounts and fees",
  hod: "Head of Department",
  permanent_faculty: "Permanent Faculty",
  visiting_faculty: "Visiting Faculty",
  student: "Current Student",
  alumni: "Alumni",
  parent: "Parent / Guardian",
  independent_instructor: "Independent Instructor",
  sponsor: "Sponsor / Advertiser",
  corporate_partner: "Corporate Partner",
  individual_learner: "Individual Learner",
  custom_institute: "Custom role",
  custom_department: "Custom role",
  custom_platform: "Custom role",
};

/** Groups for the Users section (PRD page 7). */
export const USER_GROUPS = {
  administration: ["institute_admin", "board_owner", "accounts_fees", "custom_institute"],
  teaching: ["hod", "permanent_faculty", "visiting_faculty", "custom_department"],
  students: ["student", "alumni", "parent"],
} as const satisfies Record<string, readonly RoleName[]>;

/** Which scopes each university role may be given. */
export const ALLOWED_SCOPES: Partial<Record<RoleName, readonly ("university" | "department" | "batch")[]>> = {
  institute_admin: ["university"],
  board_owner: ["university"],
  accounts_fees: ["university"],
  hod: ["department"],
  permanent_faculty: ["department", "batch"],
  visiting_faculty: ["department", "batch"],
  student: ["university"],
  alumni: ["university"],
  parent: ["university"],
  custom_institute: ["university"],
  custom_department: ["department"],
};

/**
 * Some roles only grant actions from certain scopes. A faculty member's
 * department-level role is membership (they appear under Teaching and can be put
 * on a batch); what they can actually do comes only from their batch assignments.
 */
export const GRANTS_ONLY_AT: Partial<Record<RoleName, readonly ("university" | "department" | "batch")[]>> = {
  permanent_faculty: ["batch"],
  visiting_faculty: ["batch"],
};

/** Roles that open the admin panel. Students, alumni and parents use the learner app. */
export const ADMIN_PANEL_ROLES: ReadonlySet<RoleName> = new Set([
  "institute_admin",
  "board_owner",
  "accounts_fees",
  "hod",
  "permanent_faculty",
  "visiting_faculty",
  "custom_institute",
  "custom_department",
]);
