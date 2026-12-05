/**
 * The module contract (contracts.md sections 1 and 3 to 7). Frozen for the wave.
 *
 * Every module lives in `src/modules/<module>/` and default-exports one `ZinnyModule`
 * from `index.ts`. `npm run gen` collects them into `src/generated/registry.ts`; core
 * reads them through `@/server/registry`. Nobody edits a shared list by hand.
 */
import type { ReactNode } from "react";
import type { Actor, Target } from "@/server/authz/engine";
import type { Action } from "@/server/authz/roles";
import type { BatchLite, CourseLite, StudentEnrolment, UniversityLite } from "./core";
import type { EventHandler } from "./events";
import type { MailTransport } from "./mail";
import type { PaymentGateway } from "./payments";
import type { SmsTransport } from "./sms";

/** The module ids. Each is also the folder name under `src/modules/`. */
export const MODULE_IDS = [
  "assessments",
  "assignments-polls",
  "certificates",
  "connect",
  "content-progress",
  "gamification",
  "identity",
  "live-classes",
  "marketplace",
  "notifications-delivery",
  "onboarding",
  "payments",
  "privacy",
  "reports-board",
  "website-builder",
  "zinny-team-panel",
] as const;

export type ModuleId = (typeof MODULE_IDS)[number];

/* ───────────────────────────── Slots (section 3) ───────────────────────────── */

/** A server component. It may be async and may call the module's own services. */
export type SlotComponent<P> = (props: P) => ReactNode | Promise<ReactNode>;

type SlotBase<P> = {
  /** Reserved per module in contracts.md section 3, e.g. "curriculum". Unique within the slot. */
  key: string;
  /** Lower comes first. Reserved per module in contracts.md section 3. */
  order: number;
  /** Shown only to people who pass this action against the page's target. */
  action: Action;
  component: SlotComponent<P>;
};

/** Every slot component gets these. */
export type SlotContext = {
  /**
   * A link to a page of this institute's app as this address serves it: `href("/learn/tests")`
   * is "/learn/tests" on the institute's own address and "/<slug>/learn/tests" on Zinny's
   * (core `hrefs(uni).app`). Build every in-app link with it, never from `uni`.
   */
  href(path: string): string;
  /** The institute's slug, to name it (in a form field, say). Don't build links from it: use `href`. */
  uni: string;
  actor: Actor;
  university: UniversityLite;
};

export type SearchParams = Record<string, string | string[] | undefined>;

/** Admin course page tab: `/[uni]/admin/products/courses/[id]?tab=<key>`. Target: the course (its department and every batch). */
export type CourseTabProps = SlotContext & { course: CourseLite; target: Target; searchParams: SearchParams };
export type CourseTab = SlotBase<CourseTabProps> & { label: string };

/** Admin batch page, under the timetable. Target: the batch. */
export type BatchSectionProps = SlotContext & { batch: BatchLite; course: CourseLite; target: Target };
export type BatchSection = SlotBase<BatchSectionProps>;

/** Learner course hub tab: `/[uni]/learn/my/[enrolmentId]?tab=<key>`. Target: the batch, owned by the viewer. */
export type LearnerCourseTabProps = SlotContext & {
  enrolment: StudentEnrolment;
  course: CourseLite;
  batch: BatchLite;
  target: Target;
  searchParams: SearchParams;
};
export type LearnerCourseTab = SlotBase<LearnerCourseTabProps> & { label: string };

/** `/[uni]/learn/my`, below the course list. Target: the viewer's own records. */
export type HubSectionProps = SlotContext & { enrolments: StudentEnrolment[] };
export type HubSection = SlotBase<HubSectionProps>;

/** Learner home, below "Today". Target: the viewer's own records. */
export type HomeCardProps = SlotContext & { today: string };
export type HomeCard = SlotBase<HomeCardProps>;

/**
 * Admin dashboard, below "Seats by batch". Target: the university. People with a
 * department or batch scope see the card when they hold the action anywhere in it;
 * the card itself must narrow what it shows with `reach`.
 */
export type DashboardCardProps = SlotContext & { today: string };

/**
 * One row of the dashboard's "Needs you" list: what is waiting, and one link to deal with it.
 * Return one row per kind of thing ("11 assignments to grade"), not one per record.
 */
export type DashboardRow = {
  /** Unique within the module. */
  key: string;
  /** What is waiting, starting with the count: "3 new enquiries". */
  text: string;
  /** Optional second line, muted. */
  detail?: string;
  href: string;
  /** The one action: "Answer enquiries", "Grade". */
  link: string;
  /** A warning (a small gold dot) or money gone wrong (`danger`). Leave out for plain work. */
  tone?: "warn" | "danger";
  /** Notification kinds this row already says, so the dashboard's Updates list leaves them out. */
  covers?: string[];
};

/** One label and figure in the dashboard's "This month" card, with a link to the detail. */
export type DashboardLine = {
  key: string;
  label: string;
  /** Already formatted, e.g. "₹3,798" (whole rupees) or "4". */
  value: string;
  /** Optional muted note under the label: "0 last month". */
  hint?: string;
  href: string;
  link: string;
};

/**
 * A dashboard entry renders its `component` as a small card at the end of the page, unless it
 * offers a compact form: then the dashboard shows its `needsYou` rows in "Needs you" and its
 * `thisMonth` lines in "This month" instead, and `component` is not shown there.
 * Both functions get the same props as the component and must narrow what they return with `reach`.
 */
export type DashboardCard = SlotBase<DashboardCardProps> & {
  needsYou?: (props: DashboardCardProps) => Promise<DashboardRow[]>;
  thisMonth?: (props: DashboardCardProps) => Promise<DashboardLine[]>;
};

export type SlotMap = {
  adminCourseTabs: CourseTab;
  adminBatchSections: BatchSection;
  learnerCourseTabs: LearnerCourseTab;
  learnerHubSections: HubSection;
  learnerHomeCards: HomeCard;
  dashboardCards: DashboardCard;
};
export type SlotName = keyof SlotMap;
export const SLOT_NAMES = [
  "adminCourseTabs",
  "adminBatchSections",
  "learnerCourseTabs",
  "learnerHubSections",
  "learnerHomeCards",
  "dashboardCards",
] as const satisfies readonly SlotName[];

/* ───────────────────────────── Reports (section 4) ───────────────────────────── */

export type ReportFilter = "dateRange" | "department" | "course" | "batch";

/** Only the filters the report declares are passed. Dates are "YYYY-MM-DD", inclusive. */
export type ReportParams = {
  from?: string;
  to?: string;
  departmentId?: string;
  courseId?: string;
  batchId?: string;
};

export type ReportColumn = { key: string; label: string; type: "text" | "number" | "money" | "date" | "percent" };

export type ReportResult = { columns: ReportColumn[]; rows: Record<string, unknown>[] };

export type ReportDefinition = {
  /** "<module>.<name>", e.g. "assessments.test-scores". */
  id: string;
  label: string;
  description: string;
  /** Permission needed, checked with reach() so scoped viewers see their scope only. */
  action: Action;
  filters: ReportFilter[];
  /** Money columns are integer paise; percent columns are 0–100; date columns "YYYY-MM-DD". */
  run(actor: Actor, params: ReportParams): Promise<ReportResult>;
};

/* ───────────────────────────── Jobs (section 5) ───────────────────────────── */

export type Job = {
  /** "<module>.<name>", unique. */
  id: string;
  every: "minute" | "hour" | "day";
  /** Called once per university with that university's system actor. Use withTenant(actor, …). */
  run(actor: Actor): Promise<void>;
};

/* ───────────────────────────── Keyed API routes (section 11) ───────────────────────────── */

export type ApiMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** What a keyed API route's handler gets. There is no signed-in person: the caller is an institute's API key. */
export type ApiContext = {
  /**
   * The institute's system actor, named for the key. Do every read and write through
   * `withTenant(actor, …)` (or a service that does). For a test key the actor is a dry run:
   * whatever it writes is rolled back when that `withTenant` ends. So do a handler's work
   * in ONE `withTenant` (one service call): a second call would not see what the first wrote,
   * and a test key would then answer differently from a live one.
   */
  actor: Actor;
  university: { id: string; slug: string; name: string };
  key: { id: string; name: string; mode: "live" | "test" };
  /** The values of the ":name" parts of the route's path. */
  params: Record<string, string>;
  query: URLSearchParams;
  /** The parsed JSON body of a write; undefined for a GET or an empty body. Validate it with `parse` from `@/server/api`. */
  body: unknown;
};

/**
 * One route under /api/v1, registered through a module's `apiRoutes`. Only a bearer API key
 * reaches it; a cookie sign-in never does. What `handle` returns is sent as `{ data, mode }`;
 * what it throws is sent in the API's one error shape.
 */
export type ApiRoute = {
  method: ApiMethod;
  /** Under /api/v1, without slashes at the ends: "students", "orders/:id". Method and path together must be unique. */
  path: string;
  /** Calls one key may make to this route in the window. Default: 300 a minute. */
  rateLimit?: { limit: number; windowMs: number };
  /**
   * Set when the answer holds a secret (a one-time sign-in link): the answer is then never
   * kept for retries, and an Idempotency-Key on the request is ignored.
   */
  neverStoreAnswer?: boolean;
  handle(ctx: ApiContext): Promise<unknown>;
};

/* ───────────────────────────── Seeds (section 6) ───────────────────────────── */

/** The core seed's records, by name. */
export type SeedIds = {
  /** By department code: "CS", "MKT". */
  departments: Record<string, string>;
  /** By course title: "Data Analytics", "Python Basics", "Machine Learning Foundations", "Digital Marketing". */
  courses: Record<string, string>;
  /** By "Course title / Batch name": "Data Analytics / Weekday morning". */
  batches: Record<string, string>;
  /** By email: "riya@demo.edu". */
  users: Record<string, string>;
  /** Active enrolments by "email / Course title": "riya@demo.edu / Python Basics". */
  enrolments: Record<string, string>;
};

export type SeedContext = {
  /** The Demo University. */
  universityId: string;
  universitySlug: string;
  /** Today in the university's time zone, "YYYY-MM-DD". */
  today: string;
  /** The actor of a seeded person inside the Demo University, e.g. actorFor("hema@demo.edu"). */
  actorFor(email: string): Promise<Actor>;
  /** The Demo University's system actor (for writes no person would make). */
  systemActor: Actor;
  ids: SeedIds;
};

/* ───────────────────────────── The module (section 1) ───────────────────────────── */

export type ZinnyModule = {
  id: ModuleId;
  eventHandlers?: EventHandler[];
  adminCourseTabs?: CourseTab[];
  adminBatchSections?: BatchSection[];
  learnerCourseTabs?: LearnerCourseTab[];
  learnerHubSections?: HubSection[];
  learnerHomeCards?: HomeCard[];
  dashboardCards?: DashboardCard[];
  reports?: ReportDefinition[];
  jobs?: Job[];
  /** Routes under /api/v1 for the institute's own website, called with an API key. */
  apiRoutes?: ApiRoute[];
  seed?: (ctx: SeedContext) => Promise<void>;
  /**
   * Demo data that needs every module's seed done first, such as records at institutes other
   * modules' seeds make (the marketplace's second seller and the application waiting for
   * Zinny). Runs after all of them and the white-label institute (contracts.md section 6).
   */
  lateSeed?: (ctx: SeedContext) => Promise<void>;
  /** notifications-delivery only. */
  mailTransport?: MailTransport;
  /** notifications-delivery only. */
  smsTransport?: SmsTransport;
  /** payments only. */
  paymentGateway?: PaymentGateway;
};
