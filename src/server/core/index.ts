/**
 * The core API (contracts.md section 8). Stable functions every module may use.
 * Nothing else from `src/server/**` is public to modules.
 */

// Tenancy, permissions, audit, events
export { withTenant, audit } from "../tenant";
export { emit } from "../events";
export { systemActorFor } from "../actor";
export { assertCan, can, reach, hasRole } from "../authz/engine";
export type { Actor, Target } from "../authz/engine";
export type { Action, ZinnyTeamAction } from "../authz/roles";
// Reading across institutes for the Zinny team: the platform action checked, read only (admin redesign, part 2)
export { withPlatformRead } from "../platform-read";

// Context
export { universityLite, todayFor, peopleLite } from "../services/lite";

// Courses and batches
export { getCourseLite, batchLite, listCourseBatches, facultyBatchIds } from "../services/lite";
export { courseTarget } from "../services/courses";

// Students
export { batchStudentIds, studentEnrolments, enrolmentById } from "../services/lite";
export { markEnrolmentCompleted } from "../services/core-api";
// The institute's own record of each student, and the student ID (v2 step 1)
export {
  ensureStudentRecordTx,
  updateStudentTx,
  updateStudent,
  eraseStudentRecordTx,
  getStudent,
  getStudentByNo,
  getStudentBySourceRef,
  getStudentOfUser,
  studentOfUserTx,
  listStudents,
  setStudentNoPrefix,
  getStudentNoPrefix,
  ownerClaimedLogin,
  wasErasedTx,
  studentNoPrefix,
  formatStudentNo,
  allowWebsiteSignInTx,
  firstVisitState,
  completeFirstVisit,
} from "../services/student-records";
export type { EnsureStudentInput, StudentDetails, StudentFilter, StudentPatch } from "../services/student-records";

// Calendar
export { scheduledBatches } from "../services/batches";
export { expandSessions, findClashes, latestOverrides, pastTimings, slotsOn, usualClasses } from "../services/schedule";
export type { Clash, PastTimings, ScheduledBatch, Session, Slot, Override } from "../services/schedule";
export { studentTimetable } from "../services/timetable";
// A batch's classes with their plan: day number, section, its teachers and the topic (admin redesign, part 8: a class's page).
export { annotateWithPlansTx } from "../services/batch-plan";
// The whole institute's batches and timetable, in reach for batch.view (admin redesign, part 6: Live classes)
export { instituteBatches, newBatchOptions } from "../services/batches";
export type { BatchFormTeacher, BatchPhase, BatchTeacher, InstituteBatch, InstituteBatchFilters, NewBatchOptions } from "../services/batches";
export { instituteTimetable } from "../services/timetable";
export type { InstituteTimetable, OffClass, TimetableFilters } from "../services/timetable";
// Holidays for many batches at once, and teachers booked in two classes at once (admin redesign, part 8).
export { addHoliday, previewHoliday, removeHoliday } from "../services/holidays";
export type { HolidayInput, HolidayPreview, HolidayScope } from "../services/holidays";
export { teacherClashes } from "../services/batches";
export type { TeacherClash } from "../services/batches";

// Messages and files
export { notify, hodsOf, retitleNotifications, settleNotifications } from "../services/notifications";
// Students and their departments (join requests admit students through these)
export { admitStudentTx, ensureStudentRoleTx, addStudentDepartmentsTx } from "../services/students";
// The students list (v2 step 3)
export { listStudentRows, STUDENT_VIEWS, getStudentPage, studentJourney, listParents, listParentsWithChildren, type ParentWithChildren } from "../services/students";
export { sendStudentSignInLink, signOutStudent, markStudentLeft, bringStudentBack, hasLeftInstitute } from "../services/students";

// Fee rules (v2 fees, part 1): Zinny-wide rules and lists, an institute's own rules, and the rules in force.
export {
  feeRulesFor,
  listFeeRuleInstitutes,
  readFeeDefaults,
  listFeeTemplates,
  listConcessionTypes,
  canManageFeeRules,
  saveFeeDefaults,
  createFeeTemplate,
  updateFeeTemplate,
  setFeeTemplateArchived,
  createConcessionType,
  updateConcessionType,
  setConcessionTypeArchived,
  moveFeeListItem,
  getInstituteFeeRules,
  saveInstituteFeeRules,
} from "../services/fee-rules";
export type { FeeRules, FeeDefaults, FeeTemplate, TemplatePart, ConcessionType, ConcessionKind, Reminders, LateFees, Limits, InstitutesMay, InstituteFeeRules, FeeRuleInstitute } from "../services/fee-rules";
export type { StudentList, StudentListInput, StudentRow, StudentView, StudentPage, StudentSeat, StudentOrder, StudentHappening, JourneyStep, ParentRow } from "../services/students";
export { storage, sendEmail, sendSms } from "../messaging";
export { gateway } from "../payments/gateway";

// Money (payments uses these; nobody else writes orders)
export { orderForCheckout, markOrderRefunded, orderUniversity } from "../services/core-api";
export { confirmPayment, failPayment } from "../services/enrolment";
// API keys for the website connection (v2 step 1). The kit for routes is `@/server/api`.
export { createApiKey, listApiKeys, revokeApiKey } from "../services/api-keys";
export type { ApiKeyInfo, ApiKeyMode } from "../services/api-keys";
// A one-time sign-in link for a student, opened as a session limited to this institute (v2 step 1)
export { createSignInLink } from "../auth/sign-in-links";
export type { SignInLink } from "../auth/sign-in-links";
// Orders paid outside Zinny, on the institute's own website (v2 step 1)
export { recordExternalOrder, placeExternalOrder } from "../services/external-orders";
// The same inside a transaction the caller holds, for the website connection's one-`withTenant` routes (v2 step 2)
export { recordExternalOrderTx, placeExternalOrderTx } from "../services/external-orders";
export { createSignInLinkTx } from "../auth/sign-in-links";
// Makes a login for an email that has none; an existing login is returned untouched (v2 step 2)
export { upsertPerson } from "../services/users";
// Seats, timings and the firm clash rule, for placing a website order (v2 step 2)
export { seatsTaken, lockStudentSeatsTx } from "../services/batches";
export { firmClashesTx } from "../services/enrolment";
export { describeSlots, weeklyClashes } from "../services/schedule";
export type { ExternalOrderInput, ExternalOrderResult, WaitingReason } from "../services/external-orders";
// Wave 1 integration (payments request): seeds and modules start a checkout the way a student does.
export { holdSeat } from "../services/enrolment";
// Marketplace: a recorded course sold across institutes, and the hidden batch its buyers sit in.
export { cancelHold, holdRecordedSeat } from "../services/enrolment";
export { holdMarketplaceSeat } from "../services/enrolment";
export { todayIn } from "../lib/dates";
export { ensureRecordedBatch } from "../services/batches";
export { createLectureCourse } from "../services/courses";
export { gstFor, splitGst, nextInvoiceNumber, gstEnabledFor, setGstEnabled } from "../services/finance";
export { loadActor } from "../actor";
// Where the admin panel opens for someone: Live classes › Today for "Own batches" people, else Home (admin redesign, part 6).
export { adminLanding, adminLandingFor } from "../authz/landing";

// Zinny team (platform context, no university)
export { listUniversities, createUniversity, enterSupportMode, exitSupportMode, supportTrail } from "../services/support";
// Doors and safety (admin redesign part 9): Add 60 minutes, Look inside, and "sign in as" refused for team members
export { extendSupportMode, supportSessionExtended, SUPPORT_SESSION_MINUTES, SUPPORT_EXTEND_MINUTES } from "../services/support";
export { inspectActorFor, startInspect, stopInspect, INSPECT_GRANTS } from "../services/inspect";
export { readInspect, writeInspect, clearInspect, type InspectTarget } from "../auth/inspect";
export { beginImpersonation, endImpersonation, holdsTeamRole, TEAM_MEMBER_REFUSAL, type Impersonation } from "../auth/impersonation";
export { updateUniversity, grantPlatformRole, revokePlatformRole } from "../services/core-api";
// The institute areas completed (admin redesign part 12): an institute edits its own details; staff roles change in one step.
export { updateOwnInstitute, ownInstitute, type OwnInstitutePatch, type OwnInstitute } from "../services/core-api";
export { changeRole, setRoleEnd, listStaff, staffMember, removeStaff, STAFF_ROLES, type RoleChange, type StaffRow, type StaffMember } from "../services/users";
export { listAnnouncements, type AnnouncementRow } from "../services/daily";
// Collected and Revenue, one definition for Home, Insights and Finance › Overview (admin redesign 6.11).
export { moneyByMonth, moneyThisMonth, type MonthMoney } from "../services/money";
// A module's admin pieces list the institute's departments (People › Admissions' join queue).
export { listDepartments } from "../services/departments";
export { ZINNY_DEFAULTS, customRoleChoices, deleteRole, listRoles, parseRoleChoice, resetRole, roleDraft, saveRole, type RoleDraft, type RoleScope } from "../services/roles";
export { assertPlatform, canPlatform } from "../authz/engine";
// White label, stage 1C: an institute's mode and its own web address (Zinny team only).
export { setUniversityModeTx, ensureFallbackAddressTx } from "../services/site-addresses";
// Which address a request came to, and links that fit it: root-relative for this request
// (hrefs), absolute for anything read elsewhere (links, originFor).
export { siteContext, hrefs, hrefsFor, PLATFORM_SITE, type SiteContext, type Hrefs } from "../site/context";
export { links, originFor, platformOrigin, type Links } from "../site/links";
// Whether Zinny's marketplace shows inside an institute's portal (not a white-label one's).
export { marketplaceVisible } from "../context";
// Who may sell on the marketplace (admin redesign, part 1): the institute applies and withdraws, Zinny decides.
export {
  marketplaceAccessOf,
  marketplaceRequestRefusal,
  requestMarketplaceAccess,
  setMarketplaceAccess,
  zinnyMovesFrom,
  SELLER_STATE_LABEL,
  NEEDS_REASON,
} from "../services/marketplace-access";
export type { MarketplaceAccess, MarketplaceAccessChange, SellerMove, SellerReview, SellerState } from "../services/marketplace-access";
// Web addresses no institute can take (top-level pages, and the short paths on its own address).
export { RESERVED_SLUGS, isInstitutePage } from "../site/paths";
export type { UniversityMode } from "@/db/schema";

// Shapes returned by the functions above
export type { BatchLite, CheckoutOrder, CourseLite, EnrolmentLite, PersonLite, StudentEnrolment, StudentRecord, UniversityLite } from "@/contracts/core";
