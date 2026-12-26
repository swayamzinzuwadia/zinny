/**
 * The module contract (contracts.md sections 1 and 3 to 7). Frozen for the wave.
 *
 * Every module lives in `src/modules/<module>/` and default-exports one `ZinnyModule`
 * from `index.ts`. `npm run gen` collects them into `src/generated/registry.ts`; core
 * reads them through `@/server/registry`. Nobody edits a shared list by hand.
 */
import type { ReactNode } from "react";
import type { Tx } from "@/db/client";
import type { Actor, Target } from "@/server/authz/engine";
import type { Action, ZinnyTeamAction } from "@/server/authz/roles";
import type { BatchLite, CourseLite, StudentEnrolment, StudentRecord, UniversityLite } from "./core";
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

/** What every slot entry has, whether it renders a component or hands core data. */
type SlotEntry = {
  /** Reserved per module in contracts.md section 3, e.g. "curriculum". Unique within the slot. */
  key: string;
  /** Lower comes first. Reserved per module in contracts.md section 3. */
  order: number;
  /** Shown only to people who pass this action against the page's target. */
  action: Action;
};

type SlotBase<P> = SlotEntry & { component: SlotComponent<P> };

/**
 * The areas of the institute admin panel, in rail order (admin redesign 4.1). Part 5 builds the
 * areas themselves (`areasFor`); modules name them to say where a row, card or banner belongs.
 */
export type AdminArea = "home" | "live" | "people" | "courses" | "finance" | "marketplace" | "website" | "insights" | "settings";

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
  /**
   * The area the work belongs to (admin redesign 4.3): Needs you shows the area's icon, and the
   * Needs you page filters by it. Leave out to use the card's own `area`.
   */
  area?: AdminArea;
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
  /** The area its figures and rows belong to (admin redesign 4.3), for their icon and their links. */
  area?: AdminArea;
};

/* ─────────────── Added in the admin redesign, part 2 (contracts.md section 3) ─────────────── */

/**
 * Where an admin banner shows: on every admin page, in the Home area, in the Settings area, or
 * in the areas listed. A banner that needs one page only (Settings › Plan and usage) also
 * checks `path` itself.
 */
export type BannerPlace = "everywhere" | "home" | "settings" | readonly AdminArea[];

/**
 * A bar above an admin page's content (the licence and trial banners). Target: the institute;
 * shown when the viewer holds `action` in any scope, as dashboard cards are. Return null to
 * show nothing.
 */
export type AdminBannerProps = SlotContext & {
  /**
   * The area of the page the panel was first drawn for. The admin layout draws its banners once
   * and keeps them while the person moves between pages, so a banner that differs by page
   * returns `PlacedBanner` (`@/components/app-shell/banners`) with both its forms, and the
   * browser picks one for the page on screen; `where` places it by area the same way.
   */
  area: AdminArea;
  /** That page as a path inside the institute's app, whatever address served it: "/admin/settings/seats". */
  path: string;
  /** Today in the institute's time zone, "YYYY-MM-DD". */
  today: string;
};
export type AdminBanner = SlotBase<AdminBannerProps> & { where: BannerPlace };

/**
 * One queue on People › Admissions (`/admin/users/admissions?queue=<key>`): a way students
 * arrive and wait for staff. Target: the institute; shown when the viewer holds `action` in any
 * scope. The count and the component narrow what they show with `reach`.
 */
export type AdmissionsQueueProps = SlotContext & { searchParams: SearchParams };
export type AdmissionsQueue = SlotBase<AdmissionsQueueProps> & {
  /** The queue's name on its chip: "Paid, no seat yet". */
  label: string;
  /**
   * How many wait now, for the queue's chip and the People rail badge. It gets no search
   * params, because the rail asks on every admin page.
   */
  count: (props: SlotContext) => Promise<number>;
};

/**
 * A tab on the admin student page (`/admin/users/students/[id]?tab=<key>`). Target: the
 * student: the institute, the student's departments and batches.
 */
export type StudentTabProps = SlotContext & { student: StudentRecord; target: Target; searchParams: SearchParams };
export type StudentTab = SlotBase<StudentTabProps> & { label: string };

/** One line on a course's Overview tab: a label and a figure, and optionally where to see more. */
export type CourseSummaryLine = {
  /** Unique within the module. */
  key: string;
  label: string;
  /** Already formatted: "6 classes this week", "₹3,798". */
  value: string;
  /** Optional muted note under the label: "2 in the next 7 days have no link". */
  hint?: string;
  /** Where the detail is, built with the slot's `href`, and the words of the link. */
  href?: string;
  link?: string;
};

/** Admin course page › Overview. Target: the course (its department and every batch). */
export type CourseSummaryProps = SlotContext & { course: CourseLite; target: Target };
/** Lines, not a component: the Overview lays them out itself. */
export type CourseSummary = SlotEntry & { lines: (props: CourseSummaryProps) => Promise<CourseSummaryLine[]> };

/**
 * Where a module's panel shows on the Zinny team panel: a section of one institute's control
 * room (`/platform/institutes/[id]/<key>`), a page under Monitor (`/platform/monitor/<key>`),
 * or a block on Analytics.
 */
export type PlatformPanelPlace = "institute" | "monitor" | "analytics";

export type PlatformPanelProps = {
  /** The Zinny team member looking, as they act on /platform (no institute). */
  staff: Actor;
  /**
   * In an institute's control room: an actor for that institute with read-only grants (core
   * `inspectActorFor`, admin redesign part 9). Call your module's normal services with it,
   * under the institute's row-level security; anything they write is rolled back.
   */
  inspect?: Actor;
  /** In an institute's control room: the institute. */
  university?: UniversityLite;
  searchParams: SearchParams;
};

/**
 * A module's panel on the Zinny team panel. Shown to team members who hold `action`
 * (canPlatform, never against an institute). Reads across institutes go through core
 * `withPlatformRead`, never `systemDb()`.
 */
export type PlatformPanel = Omit<SlotBase<PlatformPanelProps>, "action"> & {
  action: ZinnyTeamAction;
  /** The panel's name, in the control room's section list or as the monitor page's title. */
  label: string;
  place: PlatformPanelPlace;
};

/**
 * How a Needs attention row is marked: waiting for a Zinny decision (`attention`; the Home badge
 * counts only these), a warning (`warn`), or something broken (`danger`). Rows sort danger, then
 * attention, then warn (admin redesign 3.4 a).
 */
export type AttentionTone = "attention" | "warn" | "danger";

/** One row of Needs attention on the Zinny team panel's Home and an institute's control room. One per kind of thing, never one per record. */
export type AttentionRow = {
  /** Unique within the module. */
  key: string;
  /** What waits, starting with the count: "3 seller applications". */
  text: string;
  /** Optional second line, muted. */
  detail?: string;
  /** The number of items; it must equal what the page `href` opens lists. */
  count: number;
  tone: AttentionTone;
  /** The page that deals with it, on the team panel: "/platform/marketplace/sellers?state=applied". */
  href: string;
  /** The one action: "Review sellers". */
  link: string;
};

/**
 * A source of Needs attention rows. `rows` reads across every institute, or only `universityId`
 * (the control room), through core `withPlatformRead` with the entry's own action. Shown to team
 * members who hold `action`.
 */
export type PlatformAttention = Omit<SlotEntry, "action"> & {
  action: ZinnyTeamAction;
  rows: (input: { actor: Actor; universityId?: string }) => Promise<AttentionRow[]>;
};

export type SlotMap = {
  adminCourseTabs: CourseTab;
  adminBatchSections: BatchSection;
  learnerCourseTabs: LearnerCourseTab;
  learnerHubSections: HubSection;
  learnerHomeCards: HomeCard;
  dashboardCards: DashboardCard;
  // Admin redesign, part 2
  adminBanners: AdminBanner;
  admissionsQueues: AdmissionsQueue;
  adminStudentTabs: StudentTab;
  adminCourseSummary: CourseSummary;
  platformPanels: PlatformPanel;
  platformAttention: PlatformAttention;
};
export type SlotName = keyof SlotMap;
export const SLOT_NAMES = [
  "adminCourseTabs",
  "adminBatchSections",
  "learnerCourseTabs",
  "learnerHubSections",
  "learnerHomeCards",
  "dashboardCards",
  "adminBanners",
  "admissionsQueues",
  "adminStudentTabs",
  "adminCourseSummary",
  "platformPanels",
  "platformAttention",
] as const satisfies readonly SlotName[];

/** The slots on the Zinny team panel: their `action` is a platform action, checked with canPlatform. */
export type PlatformSlotName = "platformPanels" | "platformAttention";
/** The slots inside an institute: their `action` is checked against the institute (can or reach). */
export type InstituteSlotName = Exclude<SlotName, PlatformSlotName>;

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

/* ───────────── Search and entitlements (admin redesign, part 2; contracts.md section 1) ───────────── */

/**
 * One result a module adds to the admin panel's search (admin redesign 4.2): listings, tests,
 * enquiries. Return only what the actor may open (narrow with `reach`), at most 5, best first.
 */
export type SearchHit = {
  /** The group it shows under, in plain words: "Listings", "Tests", "Enquiries". */
  group: string;
  /** Unique within the group: usually the record's id. */
  id: string;
  /** What was matched, shown first: the record's name. */
  title: string;
  /** A quieter second line: "Recorded course · Data Analytics". */
  detail?: string;
  /**
   * The page it opens, as a path inside the institute's app: "/admin/marketplace/listings/<id>".
   * Core turns it into a link for the address the request came to.
   */
  path: string;
  /** A short badge: "Paused". */
  tag?: string;
};

/** Whether a module is on for an institute, and what decided it. */
export type ModuleSwitch = {
  on: boolean;
  /** The licence's plan, or a Zinny team member's switch, which wins over the plan. */
  by: "plan" | "zinny";
  /** The reason the Zinny team member gave, for a switch. */
  reason?: string | null;
};

/**
 * What an institute may use (admin redesign, part 15): provided by the zinny-team-panel from the
 * institute's licence and Zinny's switches, read by core. An institute with nothing set follows
 * its licence, and one without a licence has every module on and no cap.
 */
export type Entitlements = {
  /** The licensable modules. A module not listed is on. */
  modules: Partial<Record<ModuleId, ModuleSwitch>>;
  /** At most this many students and staff; null where nothing caps it. Marketplace buyers never count. */
  caps: { students: number | null; staff: number | null };
  /** "warn": a cap only warns (every institute today). "enforce": new students or staff are refused once the grace ends. */
  enforcement: "warn" | "enforce";
  /** The last day of grace after a cap was reached, "YYYY-MM-DD", or null. */
  graceEndsOn: string | null;
};

/* ───────────── Deleting a batch (admin redesign, part 8; contracts.md section 8) ───────────── */

/**
 * A module's records that hang on a batch (a marketplace listing, a fee plan, a test or an
 * assignment set for it). Core's `deleteBatch` asks every module before it deletes: any reason
 * refuses the delete ("Archive it instead"), so nothing a module owns is lost to a cascade.
 * `reason` runs inside deleteBatch's transaction, under the batch's institute's row-level
 * security, after the batch is locked. Read only your own tables; never write.
 */
export type BatchDeleteBlocker = {
  /** Unique within the module. */
  key: string;
  /** Why the batch can't go, as a clause after "This batch can't be deleted: " ("it is listed on the marketplace"); null when nothing of yours points to it. */
  reason: (tx: Tx, batch: { id: string; courseId: string }) => Promise<string | null>;
};

/**
 * A module's records that copy a course's department so department-scoped checks need no join
 * (a test, an assignment, a poll, a challenge of the course). Core's `changeCourseDepartment`
 * asks every module before it moves a course: any reason refuses the move, so no record is left
 * under a department the course has left, where the old Head could still change it and the new
 * one could not see it. `reason` runs inside the move's transaction, under the course's
 * institute's row-level security, after the course is locked. Read only your own tables; never
 * write. (Admin redesign, part 12d.)
 */
export type CourseMoveBlocker = {
  /** Unique within the module. */
  key: string;
  /** Why the course can't move, as a clause after "This course can't change department: " ("2 tests are kept under its department"); null when nothing of yours is on it. */
  reason: (tx: Tx, course: { id: string; departmentId: string }) => Promise<string | null>;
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
  // Admin redesign, part 2: slots in the new shell, the student and course pages, and the Zinny team panel.
  adminBanners?: AdminBanner[];
  admissionsQueues?: AdmissionsQueue[];
  adminStudentTabs?: StudentTab[];
  adminCourseSummary?: CourseSummary[];
  platformPanels?: PlatformPanel[];
  platformAttention?: PlatformAttention[];
  /** Records of this module that keep a batch from being deleted (admin redesign, part 8). */
  batchDeleteBlockers?: BatchDeleteBlocker[];
  /** Records of this module that keep a course from changing department (admin redesign, part 12d). */
  courseMoveBlockers?: CourseMoveBlocker[];
  /** Results for the admin panel's search, from this module's own records. Runs under the actor's row-level security. */
  adminSearch?: (actor: Actor, q: string) => Promise<SearchHit[]>;
  /** zinny-team-panel only: what an institute's licence and Zinny's switches allow it. */
  entitlements?: (universityId: string) => Promise<Entitlements>;
  /**
   * payments only: the money an institute received each month, by the metric dictionary (admin
   * redesign 6.11): Collected (money received, including GST, before refunds) and Revenue
   * (Collected minus GST). Home, Insights and Finance › Overview all read these figures through
   * core's `moneyByMonth`, so the same name always shows the same number. Checks `finance.view`.
   */
  moneyIn?: (actor: Actor, months: { from: string; to: string }) => Promise<MonthMoney[]>;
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

/** One month's money in (admin redesign 6.11), from `ZinnyModule.moneyIn`. Paise. */
export type MonthMoney = {
  /** "YYYY-MM", in the institute's time zone. */
  month: string;
  /** Money received, including GST, before refunds: paid orders on every channel and fees recorded at the desk. */
  collectedPaise: number;
  /** Collected minus GST. */
  revenuePaise: number;
  /** Of which paid orders: how many, and their total including GST. */
  orders: number;
  ordersPaise: number;
};
