# Contracts

These are the only ways modules touch each other. `foundation-lock` builds all of them before any module agent starts, and nobody changes them during a wave. If a contract is missing something you need, write it under "Requests for other owners" in your handoff and work around it inside your own module.

## 1. Module layout

Every module lives in `src/modules/<module>/` and exports one object from `index.ts`:

```ts
// src/contracts/module.ts (frozen)
export type ZinnyModule = {
  id: ModuleId;                                   // e.g. "assessments"
  eventHandlers?: EventHandler[];                 // section 2
  adminCourseTabs?: CourseTab[];                  // section 3
  adminBatchSections?: BatchSection[];
  learnerCourseTabs?: LearnerCourseTab[];
  learnerHubSections?: HubSection[];
  learnerHomeCards?: HomeCard[];
  dashboardCards?: DashboardCard[];
  adminBanners?: AdminBanner[];                   // section 3, added in the admin redesign, part 2
  admissionsQueues?: AdmissionsQueue[];
  adminStudentTabs?: StudentTab[];
  adminCourseSummary?: CourseSummary[];
  platformPanels?: PlatformPanel[];               // the Zinny team panel's slots
  platformAttention?: PlatformAttention[];
  batchDeleteBlockers?: BatchDeleteBlocker[];     // section 8, added in the admin redesign, part 8
  moneyIn?: (actor, months: { from, to }) => Promise<MonthMoney[]>;   // payments only; section 8, added in the admin redesign, part 12
  adminSearch?: (actor: Actor, q: string) => Promise<SearchHit[]>;   // section 3, "Module fields"
  entitlements?: (universityId: string) => Promise<Entitlements>;   // zinny-team-panel only
  reports?: ReportDefinition[];                   // section 4
  jobs?: Job[];                                   // section 5
  apiRoutes?: ApiRoute[];                         // section 11
  seed?: (ctx: SeedContext) => Promise<void>;     // section 6
  mailTransport?: MailTransport;                  // section 7 (notifications-delivery only)
  smsTransport?: SmsTransport;                    // section 7 (notifications-delivery only)
  paymentGateway?: PaymentGateway;                // section 7 (payments only)
};
```

`index.ts` **default-exports** the module (`const m: ZinnyModule = { id: "assessments", … }; export default m;`). `npm run gen` scans `src/modules/*/index.ts` and writes `src/generated/registry.ts` (gitignored). It runs automatically before `dev`, `build`, `test`, `typecheck` and `db:seed`. Nobody edits a shared list by hand, so modules never conflict.

Core reads the registry through `@/server/registry`: `slot(name)`, `visibleSlots(name, actor, target)`, `slotsInReach(name, actor, universityId)`, `platformSlots(name, staff)`, the readers of the admin redesign's slots (section 3), `adminSearches()`, `entitlementsProvider()`, `reports()`, `jobs()`, `eventHandlers()`, `seeds()`, `mailTransport()`, `smsTransport()`, `paymentGateway()`. Tests can add a module with `setTestModules([…])`.

The slot, report, job, seed and transport types are in `src/contracts/module.ts`; event types in `src/contracts/events.ts`; the shapes the core API returns in `src/contracts/core.ts`.

Inside your folder, use this layout:

```
src/modules/<module>/
  index.ts        the ZinnyModule export
  schema.ts       your Drizzle tables (prefixed), picked up by drizzle.config.ts automatically
  service.ts      business rules (split into more files as needed)
  actions.ts      "use server" actions that call the service
  events.ts       your event handlers
  reports.ts      your report definitions
  seed.ts         demo data
  components/     UI used only by this module
  ENV.md          environment variables you need
```

## 2. Events

One table, `domain_events`, written in the same transaction as the change that caused it (a transactional outbox). Delivery is at least once per handler, shortly after commit, with a cron job as the safety net. **Handlers must be idempotent**: use `event.id` to avoid doing the work twice.

```ts
import { emit } from "@/server/core";
await emit(tx, actor, "lesson.completed", { userId, courseId, lessonId });   // returns the event id

// src/modules/<module>/events.ts
import { defineHandler, type EventHandler } from "@/contracts/events";
export const handlers: EventHandler[] = [
  defineHandler({ id: "gamification.award-xp", on: ["lesson.completed", "test.submitted"], handle: async ({ tx, actor, event }) => { … } }),
];
```

- `emit` refuses types that aren't in the catalogue. The payload is typed by `EventMap` in `src/contracts/events.ts`; `defineHandler` narrows `event.payload` to the types in `on`.
- Handlers run inside `withTenant` for the event's university, as that university's system actor, inside a savepoint: if `handle` throws, its own writes are rolled back, the failure is recorded, and it is retried later with backoff (30 s doubling, capped at 1 hour), up to 10 attempts. A failing handler never blocks other handlers.
- `event` is `{ id, universityId, type, payload, actorUserId, occurredAt }`. `universityId` is null only for Zinny team events (a team member's `user.invited`); those run with a platform system actor outside any tenant, so handlers that write tenant tables should skip them.
- Handler `id`s must be unique across all modules (`<module>.<name>`); deliveries are recorded per id in `domain_event_deliveries`.
- Delivery happens right after the response that emitted the event, and `GET /api/jobs/events` (cron, every minute) retries anything left. Tests call `drainEvents()` from `tests/helpers/events.ts` to deliver everything synchronously (it ignores the backoff wait); `eventsOfType(type, universityId?)` lists emitted events.

### Event catalogue (frozen)

| Event | Emitted by | Payload |
|---|---|---|
| `user.invited` | core (add person, CSV import, parent link, `createUniversity`, `grantPlatformRole`) — only when the person has no password yet | `{ userId, email, name, role }` |
| `enrolment.confirmed` | core (free enrolment, and paid on `confirmPayment`) | `{ enrolmentId, userId, courseId, batchId }` |
| `enrolment.switched` | core | `{ enrolmentId, userId, courseId, fromBatchId, toBatchId }` |
| `enrolment.ended` | core (graduation; a seat that was only held never emits) | `{ enrolmentId, userId, courseId, reason: "graduated" \| "cancelled" }` |
| `enrolment.completed` | core (`markEnrolmentCompleted`) | `{ enrolmentId, userId, courseId, batchId }` |
| `payment.confirmed` | core (`confirmPayment`, `recordExternalOrder`) | `{ orderId, userId, courseId, batchId, totalPaise, invoiceNumber }` (`batchId` and `invoiceNumber` may be null for an order paid on the institute's website) |
| `payment.refunded` | payments | `{ orderId, userId, amountPaise }` |
| `lesson.completed` | content-progress | `{ userId, courseId, lessonId }` |
| `course.progress` | content-progress | `{ userId, courseId, enrolmentId, percent }` |
| `test.submitted` | assessments | `{ attemptId, testId, userId, courseId, batchId, scorePercent, passed }` (`courseId`, `batchId` may be null) |
| `assignment.submitted` | assignments-polls | `{ submissionId, assignmentId, userId, batchId, late }` |
| `assignment.graded` | assignments-polls | `{ submissionId, assignmentId, userId, batchId, scorePercent }` |
| `attendance.marked` | live-classes | `{ batchId, date, startTime, userId, status: "present" \| "late" \| "absent" }` |
| `certificate.issued` | certificates | `{ certificateId, userId, courseId, code }` |
| `xp.awarded` | gamification | `{ userId, points, reason, sourceEventId }` |
| `enquiry.received` | website-builder | `{ enquiryId, name, email, phone }` (`phone` may be null) |
| `student.created` | core (`ensureStudentRecordTx`: wherever a person becomes a student) | `{ studentId, userId, studentNo, source: "website" \| "staff" \| "import" \| "joining_code" \| "marketplace" }` |
| `student.updated` | core (`updateStudent`, graduation) | `{ studentId, userId, changed }` (`changed` names the fields, never their values) |
| `marketplace.access_changed` | core (`requestMarketplaceAccess`, `setMarketplaceAccess`; admin redesign, part 1), in the transaction that changes the institute's seller state | `{ from, to, note }`: seller states (`off`, `applied`, `approved`, `paused`, `declined`) and Zinny's note, or null. The marketplace tells the Institute Admins of Zinny's decisions (notification kind `marketplace.access_changed`); the institute's own apply and withdraw tell nobody |

`payment.confirmed` and `enrolment.ended` have no consumer in this wave; they exist for later modules.

Course completion: content-progress decides when a course is complete and calls core `markEnrolmentCompleted`, which emits `enrolment.completed`. Certificates listen to `enrolment.completed`.

## 3. Slots (where module UI appears inside core pages)

Core pages render whatever the registry provides, ordered by `order`, and only for people who pass the slot's `action` check against the page's target. Each entry is `{ key, order, action, component }` (tabs also have a `label`), and `component` is a server component (it may be async and call your own services). Every component gets `{ uni, actor, university }` (`university` is `UniversityLite`) plus the slot's own props below. A component may return `null` to show nothing. If it throws, only its own area shows a short error notice.

| Slot | Extra props | Target the `action` is checked against |
|---|---|---|
| `adminCourseTabs` | `course: CourseLite, target, searchParams` | the course: its department and all its batches. Tab URL: `?tab=<key>` |
| `adminBatchSections` | `batch: BatchLite, course: CourseLite, target` | the batch |
| `learnerCourseTabs` | `enrolment: StudentEnrolment, course, batch, target, searchParams` | the batch, with `ownerUserId` = the learner (so `self.*` actions work). Tab URL: `?tab=<key>` |
| `learnerHubSections` | `enrolments: StudentEnrolment[]` (active and completed) | `{ universityId, ownerUserId }` |
| `learnerHomeCards` | `today` | `{ universityId, ownerUserId }` |
| `dashboardCards` | `today` | shown when the viewer holds `action` in any scope (`reach`); narrow what you show with `reach`. Optional compact forms: `needsYou(props) → DashboardRow[]` (rows in "Needs you") and `thisMonth(props) → DashboardLine[]` (lines in "This month"); an entry with either is not shown as its own card |

| Slot | Shows up on | Keys and order reserved per module |
|---|---|---|
| `adminCourseTabs` | Admin course page tabs (core keeps Batches and Settings) | `curriculum` 100 content-progress · `assignments` 300 assignments-polls · `polls` 310 assignments-polls · `tests` 400 assessments · `certificates` 500 certificates · `fees` 600 payments (v2 fees) |
| `adminBatchSections` | Admin batch page, under the timetable | `progress` 100 content-progress (reserved, wave 1 integration) · `attendance` 200 live-classes · `assignments` 300 assignments-polls · `tests` 400 assessments |
| `learnerCourseTabs` | `/[uni]/learn/my/[enrolmentId]` (course hub, built by foundation-lock) | `lessons` 100 · `live` 200 · `assignments` 300 · `tests` 400 · `certificate` 500 · `leaderboard` 600 |
| `learnerHubSections` | `/[uni]/learn/my` below the course list | `assignment-grades` 300 · `test-results` 400 · `certificates` 500 · `xp` 600 · `fees` 690 payments (v2 fees) · `invoices` 700 payments |
| `learnerHomeCards` | Learner home, below "Today" | `continue-learning` 100 · `join-next` 200 · `fees-due` 250 payments (v2 fees) · `due-soon` 300 · `upcoming-tests` 400 · `xp` 600 |
| `dashboardCards` | Admin dashboard, below "Seats by batch" | `arrivals` 50 connect · `marketplace-sales` 150 marketplace · `attendance-today` 200 · `to-grade-assignments` 300 · `to-grade-tests` 400 · `certificates-issued` 500 · `top-learners` 600 · `refunds-due` 700 payments · `fees-overdue` 705 payments (v2 fees) · `website` 700 website-builder · `my-profile-page` 710 website-builder |

### Added in the admin redesign, part 2

The admin redesign (`docs/v2/admin-redesign.md`) froze six more slots, two module fields and the institute's areas before its parallel parts start. The types are in `src/contracts/module.ts`. Each part that renders a slot builds its page; until then nothing reads it.

`AdminArea` names the institute admin panel's areas, in rail order: `home`, `live`, `people`, `courses`, `finance`, `marketplace`, `website`, `insights`, `settings`. `DashboardRow` and `DashboardCard` gain `area?: AdminArea`: the area the row or card belongs to, for its icon in Needs you and the Needs you page's filter. A row without one takes its card's.

| Slot | Entry | Props ("slot context" is `{ uni, href, actor, university }`) | Who sees it, and its reader in `@/server/registry` |
|---|---|---|---|
| `adminBanners` | `{ key, order, action, where, component }`. `where` is `"everywhere"`, `"home"`, `"settings"` or a list of areas | slot context, `area`, `path` (the page the panel was first drawn for, as a path inside the institute's app, e.g. `/admin/settings/seats`), `today`. The layout draws banners once and keeps them across client-side moves: a banner that differs by page returns `PlacedBanner` (`@/components/app-shell/banners`: `full`, `bar`, `fullOn` paths below /admin) and the browser picks the form for the page on screen. A bar that can be hidden for a day is a `DismissibleBar`, left out on the server when `barHidden(key)` says its cookie is set | whoever holds `action` in any scope; the browser shows it on pages of the areas in `where`: `adminBanners(actor, universityId, area?)` |
| `admissionsQueues` | `{ key, label, order, action, count, component }` | slot context and `searchParams`. `count(ctx)` gets the slot context only, because the People rail badge asks on every page | whoever holds `action` in any scope; count and component narrow with `reach`: `admissionsQueues(actor, universityId)` |
| `adminStudentTabs` | `{ key, label, order, action, component }` | slot context, `student: StudentRecord`, `target`, `searchParams`. Tab URL: `?tab=<key>` | `can(actor, action, target)`, the target being the student: the institute and the student's departments and batches: `adminStudentTabs(actor, target)` |
| `adminCourseSummary` | `{ key, order, action, lines }`, no component | `lines(props)` gets the slot context, `course` and `target`, and returns `{ key, label, value, hint?, href?, link? }[]`, already formatted | `can` against the course: its department and every batch: `adminCourseSummary(actor, target)` |
| `platformPanels` | `{ key, label, order, place, action, component }`, `place` being `"institute"`, `"monitor"` or `"analytics"` | `{ staff, inspect?, university?, searchParams }`, no slot context. In a control room, `inspect` is a read-only actor for the institute (core `inspectActorFor`, part 9) and `university` the institute | Zinny team members who hold `action` (`canPlatform`): `platformPanels(staff, place)` |
| `platformAttention` | `{ key, order, action, rows }`, no component | `rows({ actor, universityId? })` returns `{ key, text, detail?, count, tone, href, link }[]`, `tone` being `"attention"`, `"warn"` or `"danger"`. With `universityId`, only that institute's (the control room) | Zinny team members who hold `action`: `platformAttention(staff)` |

Rules for these slots:

- **The Zinny team's slots take a platform action** (`ZinnyTeamAction`, any `platform.*`), checked with `canPlatform`; `visibleSlots` and `slotsInReach` refuse them by type, and `platformSlots(name, staff)` reads them. Whatever a panel or a rows function reads across institutes goes through `withPlatformRead` (section 8) with that action, never `systemDb()`. A panel inside an institute calls the module's normal services with `inspect`.
- **One row per kind of thing.** An attention row says one kind ("3 seller applications"), its `count` equals what its link opens lists, and its `href` is a team panel page. Rows sort danger, then attention, then warn; the Home badge counts attention rows only.
- **`adminCourseTabs` lost `live` and `marketplace`** in the redesign (parts 7 and 8): a course's batches open their Live classes workspaces, and the marketplace has its own area.

| Slot | Shows up on | Keys and order reserved per module |
|---|---|---|
| `adminBanners` | Every admin page, above its content | `licence` 100 zinny-team-panel · `trial` 200 onboarding. Both show on Home and Settings › Plan and usage; the licence's slim bar in its last 7 days shows everywhere, so that entry takes `where: "everywhere"` and returns `PlacedBanner` with both forms |
| `admissionsQueues` | People › Admissions (`/admin/users/admissions?queue=<key>`) | `paid` 100 connect (Paid, no seat yet) · `join` 200 identity (Asked to join) · `enquiries` 500 website-builder. Core keeps `seat` 300 (Asked for a seat) and `switch` 400 (Asked to switch batch) on the page itself |
| `adminStudentTabs` | Admin student page tabs (core keeps Overview first and Activity last) | `attendance` 200 live-classes · `results` 300 assessments · `assignments` 350 assignments-polls · `progress` 400 content-progress · `fees` 500 payments · `certificates` 600 certificates · `xp` 700 gamification (part 12a) |
| `adminCourseSummary` | Admin course page › Overview | `live` 100 live-classes · `marketplace` 200 marketplace · `progress` 300 content-progress · `fees` 400 payments |
| `platformPanels` | `"institute"`: a control room section, `/platform/institutes/[id]/<key>` · `"monitor"`: `/platform/monitor/<key>` · `"analytics"`: Analytics › Usage | institute: `classes` 300 live-classes · `money` 500 payments · `marketplace` 600 marketplace · `website-connection` 700 connect · `website` 710 website-builder. monitor: `live` 100 live-classes · `payments` 300 payments · `messages` 400 notifications-delivery |
| `platformAttention` | Team panel Home › Needs attention, and a control room's Overview | `marketplace` 100 marketplace · `signups` 200 onboarding · `team` 300 zinny-team-panel · `payments` 400 payments · `messages` 500 notifications-delivery · `privacy` 600 privacy. Core's own rows (jobs, deliveries, server errors) are built in |

**Module fields** (not slots: one function per module):

```ts
// The admin panel's search (admin redesign 4.2): listings, tests, enquiries. At most 5 hits, best first,
// only what the actor may open (narrow with reach). Runs under the actor's row-level security.
adminSearch?: (actor: Actor, q: string) => Promise<SearchHit[]>
type SearchHit = { group: string; id: string; title: string; detail?: string; path: string; tag?: string }
// `path` is a page inside the institute's app ("/admin/marketplace/listings/<id>"); core makes it a link
// for the address the request came to. Read with adminSearches().

// zinny-team-panel only (admin redesign, part 15): what an institute's licence and Zinny's switches allow.
entitlements?: (universityId: string) => Promise<Entitlements>
type Entitlements = {
  modules: Partial<Record<ModuleId, { on: boolean; by: "plan" | "zinny"; reason?: string | null }>>;   // a module not listed is on
  caps: { students: number | null; staff: number | null };    // null: nothing caps it. Marketplace buyers never count
  enforcement: "warn" | "enforce";                             // every institute today: "warn"
  graceEndsOn: string | null;                                  // "YYYY-MM-DD"
}
// Read with entitlementsProvider(), which takes it from zinny-team-panel only.
```

## 4. Reports

The Reports page (owned by reports-board) lists every registered report the viewer may run.

```ts
export type ReportDefinition = {
  id: string;                         // "assessments.test-scores"
  label: string;                      // "Test scores"
  description: string;
  action: Action;                     // permission needed, checked with reach() so scoped viewers see their scope only
  filters: ("dateRange" | "department" | "course" | "batch")[];
  run(actor: Actor, params: ReportParams): Promise<{ columns: { key: string; label: string; type: "text" | "number" | "money" | "date" | "percent" }[]; rows: Record<string, unknown>[] }>;
};
```

Required reports (PRD page 8) and their owners: enrolments and transactions (reports-board, from core tables), course and batch progress (content-progress), test scores (assessments), live class attendance (live-classes).

## 5. Jobs

```ts
export type Job = { id: string; every: "minute" | "hour" | "day"; run(actor: Actor): Promise<void> };
```

`GET /api/jobs/run?every=minute|hour|day` (cron, `Authorization: Bearer $CRON_SECRET`) runs each job of that frequency once per university as that university's system actor, under row-level security. A failing job is logged and doesn't stop the others. Core's own daily job is `core.daily-housekeeping` (seat-hold release, visiting-faculty expiry alerts; formerly `/api/jobs/daily`).

## 6. Seeds

`npm run db:seed` runs the core seed (Demo University, people, courses, batches, enrolments), then each module's `seed(ctx)` in alphabetical order of module id, delivering pending events after each one. **Exception (wave 1 integration):** `gamification` seeds last, because its demo only fills in event types that no other module's seed produced. Module seeds may only write their own tables (or go through the core API).

**Added in the admin redesign, part 1:** a module may also register `lateSeed?: (ctx: SeedContext) => Promise<void>` (read by core through `lateSeeds()` in `@/server/registry`). Late seeds run once every module's `seed` and the white-label institute are done, in the same order, with pending events delivered after each one. They are for demo data at institutes other modules' seeds make, so a fresh `db:seed` needs only one run: the marketplace's late seed turns on Riverside College's selling (the Zinny team panel makes it) and sends Sunrise Academy's application (the onboarding seed makes it). The same rules apply as to `seed`.

```ts
type SeedContext = {
  universityId: string; universitySlug: "demo"; today: string;
  actorFor(email: string): Promise<Actor>;     // e.g. actorFor("hema@demo.edu")
  systemActor: Actor;                          // the Demo University's system actor
  ids: {
    departments: Record<string, string>;       // by code: "CS", "MKT"
    courses: Record<string, string>;           // by title: "Python Basics"
    batches: Record<string, string>;           // "Data Analytics / Weekday morning"
    users: Record<string, string>;             // by email, including the Zinny team
    enrolments: Record<string, string>;        // active ones: "riya@demo.edu / Python Basics"
  };
};
```

## 7. Storage, email and SMS

```ts
import { storage, sendEmail, sendSms } from "@/server/core";
await storage().put({ key: `${universityId}/assignments/${id}/${fileName}`, body, contentType });
const url = await storage().signedUrl(key, 600);
await sendEmail({ to, subject, html, text });
await sendSms({ to, text });
```

- `storage()` returns `{ put, get, delete, signedUrl(key, seconds, { downloadName? }) }` (`src/contracts/storage.ts`). Keys must be `<universityId>/<module>/<path>` with plain characters, or `put` throws. Dev writes to `./.storage` and signed URLs are served by `/api/storage/...` with an HMAC signature; production uses any S3-compatible bucket (Cloudflare R2) with `STORAGE_DRIVER=s3`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` and optionally `S3_REGION` (default `auto`). Local signatures use `STORAGE_SIGNING_SECRET`.
- `sendEmail({ to, subject, html, text, kind?, universityId?, replyTo? })` and `sendSms({ to, text, kind?, universityId? })` (`src/contracts/mail.ts`, `sms.ts`) print to the console until notifications-delivery registers real transports. Everyone else just calls them. Pass `kind` (e.g. `"security.otp"`) so delivery can pick templates and quiet-hours rules.
- `gateway()` returns the mock payment gateway until payments registers Razorpay through `paymentGateway`. The `PaymentGateway` interface (`name`, `createOrder`, `verifyPayment`, `verifyWebhook`, plus `refund`) lives in `src/contracts/payments.ts`. Core's seat hold calls `gateway().createOrder`, so it never imports the payments module. The Razorpay draft is `src/modules/payments/razorpay.ts`, not registered yet.

## 8. Core API — `@/server/core`

Stable functions every module may use. Nothing else from `src/server/**` is public, except `@/server/registry` for reading other modules' reports (reports-board), `@/server/errors` (`NotFoundError`, `ValidationError`, `ConflictError`, `ForbiddenError`), `@/server/action` (`attempt`, `str`, `num` for server actions) and `@/server/context` (`spaceContext(uni)`, `platformContext()` for pages). Functions that take `tx` expect a `withTenant` transaction; they don't check permissions, so check first. Lookups of a record outside the tenant throw `NotFoundError`.

```ts
// Tenancy, permissions, audit, events
withTenant, audit, emit, systemActorFor
assertCan, can, reach, hasRole                         // types Actor, Target, Action
// Context
universityLite(tx) → { id, slug, name, timezone, legalName, gstin, branding }   // the tenant's university
todayFor(tx) → "YYYY-MM-DD" in the university's time zone
peopleLite(tx, userIds) → { id, name, email }[]          // in the order asked; people outside the university are left out
// Courses and batches
getCourseLite(tx, courseId) → { id, title, departmentId, programId, status, certificateEnabled, pricePaise }
courseTarget(tx, universityId, courseId) → Target        // the course's department and all its batches
batchLite(tx, batchId) → { id, courseId, departmentId, name, startDate, endDate, seatLimit, status, meetingUrl, target }
listCourseBatches(tx, courseId) → batchLite[]
facultyBatchIds(actor) → string[]                        // batches the actor teaches now (no tx: from the actor's roles)
// Students
batchStudentIds(tx, batchId) → string[]                 // active enrolments
studentEnrolments(tx, userId) → { enrolmentId, courseId, batchId, status }[]   // every status; filter for "active"
enrolmentById(tx, enrolmentId) → { enrolmentId, userId, courseId, batchId, status, enrolledAt }
markEnrolmentCompleted(actor, enrolmentId) → { status: "completed" | "already_completed" }
                                                        // needs enrolment.complete (Admin, HOD, or systemActorFor);
                                                        // emits enrolment.completed once; idempotent, safe under races
// Calendar
scheduledBatches(tx, batchIds), expandSessions(batches, from, to), studentTimetable(actor, range?)
// Messages and files
notify(tx, universityId, userIds, { kind, title, body, data }), hodsOf(tx, departmentId)
storage(), sendEmail(), sendSms(), gateway()
// Money (payments uses these; nobody else writes orders)
orderForCheckout(actor, orderId) → { order, course, batch, enrolment }   // the student's own order only
confirmPayment(universityId, { orderId, gatewayPaymentId }) // enrols, issues the GST invoice, emits payment.confirmed
failPayment(universityId, orderId)
holdSeat(actor, { batchId }) → { status: "held", orderId } | { status: "enrolled" | "requested", … }
                                                        // added in wave 1 integration (payments seed); the student's own seat hold, as on the course page
                                                        // refuses a weekly timetable clash with code "clash" (v2 step 1; see "Seat rules" below)
markOrderRefunded(actor, orderId, gatewayRefundId) → { status: "refunded" | "already_refunded" }
                                                        // needs finance.refund; paid or refund_due orders only
orderUniversity(gatewayOrderId) → universityId | null   // for webhooks, which arrive without a tenant
// Zinny team (platform context, no university)
listUniversities, createUniversity, updateUniversity, enterSupportMode, exitSupportMode, supportTrail,
grantPlatformRole, revokePlatformRole, assertPlatform, canPlatform
// updateUniversity(actor, universityId, { name, slug, timezone, gstin, legalName, address, stateCode, invoicePrefix, branding, status })
//   needs platform.manage_universities; logged in that university's audit log
// grantPlatformRole(actor, { email, name, role }) / revokePlatformRole(actor, assignmentId): Super Admin only
// Added by later integrations (schedule, joining, marketplace, finance, roles)
findClashes, todayIn(timezone), loadActor(userId)
settleNotifications                                     // marks a kind of notification done for its recipients
admitStudentTx, ensureStudentRoleTx, addStudentDepartmentsTx   // join codes and enrolment requests
cancelHold, holdRecordedSeat, holdMarketplaceSeat, ensureRecordedBatch, createLectureCourse
gstFor, splitGst, nextInvoiceNumber, gstEnabledFor, setGstEnabled   // GST follows the institute's own "GST applies" choice
customRoleChoices, listRoles, roleDraft, saveRole, resetRole, deleteRole, parseRoleChoice   // custom roles (Super Admin)
```

### Added in v2 first release, step 1 (the base)

```ts
// The student record: the institute's own record of each student (core tables `students`, `student_no_counters`).
// One per person per institute, made wherever a person becomes a student. The name and contact on it are the
// institute's copy; nothing here ever writes `users`.
ensureStudentRecordTx(tx, actor, userId, { source, sourceRef?, status?, details? }) → { student, created }
                                                        // gives the student ID ("SCC/26/0042"); emits student.created once; no permission check
ensureStudentRoleTx(tx, actor, userId, { source? })     // now also makes the record (source defaults to "staff")
admitStudentTx(tx, actor, userId, departmentIds, { source? })
updateStudent(actor, studentId, patch) → StudentRecord  // needs user.admit for one of the student's departments; emits student.updated
updateStudentTx(tx, actor, studentId, patch)            // the same without the permission check
eraseStudentRecordTx(tx, actor, userId, erasedName)     // privacy erasure: removes the personal fields, keeps the student ID
getStudent(actor, studentId), getStudentByNo(actor, "SCC/26/0042"), getStudentBySourceRef(actor, websiteId) → StudentRecord
getStudentOfUser(actor, userId) → StudentRecord | null  // each follows user.view reach, or it is the viewer's own; otherwise NotFoundError
studentOfUserTx(tx, universityId, userId) → StudentRecord | null   // no permission check
listStudents(actor, { status?, source?, search?, limit?, offset? }) → StudentRecord[]   // limited by reach(actor, "user.view")
setStudentNoPrefix(actor, prefix)                       // needs settings.manage; 1 to 6 letters or digits; only new IDs change
studentNoPrefix(tx, universityId), formatStudentNo(prefix, year, seq)

// Orders paid outside Zinny. `orders` gained `channel` (portal, desk, marketplace, website), `external_ref`
// (the website's own order ID, unique per institute), `waiting_reason` and `waiting_note`; `batch_id` is now
// empty for a paid website order that has no seat yet. Join orders to batches with a left join.
recordExternalOrder(actor, { studentId, courseId, batchId?, basePaise, gstPaise, totalPaise, externalRef, paidAt, paymentRef?, issueInvoice? })
  → { orderId, created, enrolmentId, batchId, waiting: { reason, note } | null, invoiceNumber }
                                                        // needs finance.manage. Records the order as paid. With a batch the student is enrolled
                                                        // (enrolment.confirmed); a full batch, a clash, a closed batch or a seat they already hold is
                                                        // not an error: the order is kept without a batch, with the reason. payment.confirmed always
                                                        // goes out. The same externalRef again changes nothing and returns the first order.
placeExternalOrder(actor, { orderId, batchId }) → the same shape   // needs user.admit on the batch; here a full or clashing batch is refused
```

```ts
// API keys for the website connection (core tables `api_keys`, `api_idempotency`). All need connection.manage.
createApiKey(actor, { name, mode: "live" | "test" }) → { key, info }   // the full key is returned here once and never stored.
                                                        // Making and revoking is refused to an API key's own actor, to support mode and to
                                                        // a Super Admin signed in as the admin: a key must not outlive who made it
listApiKeys(actor) → ApiKeyInfo[]                       // id, name, mode, prefix, lastUsedAt, revokedAt; never the key or its hash
revokeApiKey(actor, keyId) → { revoked }                // for good; every create and revoke is audited
```

```ts
// A sign-in limited to one institute (core table `sign_in_links`; src/server/auth/sign-in-links.ts).
createSignInLink(actor, studentId) → { token, path: "/enter/<token>", url, expiresAt }
                                                        // only the website connection may call it: an API key's actor or the institute's system
                                                        // actor, never a signed-in person. Single use, one minute, stored only as a hash.
                                                        // A route that returns it must set `neverStoreAnswer: true`.
// GET /enter/<token> opens the link: it signs the browser in with a "website" session bound to that institute
// (`scopeUniversityId`, as phone-code sessions are) and redirects to /<slug>/learn.
```

**Limited sessions.** A session opened by a mobile code or by a website link counts only inside its institute: `currentUserId()` is null for it, `spaceContext` refuses any other institute, and `loadActor` gives it that institute's roles only (never a Zinny team role) and sets `actor.limitedSession` to `"phone"` or `"website"`.

- A **website** session is the weaker: the person proved nothing themselves. It carries learner roles only (student, alumni, individual learner), so nobody holding the website's key can walk in as a person who is also staff. It ends 12 hours after it started.
- Neither kind may change how the person signs in or see their other devices: identity's profile refuses the password, the mobile number, signing out other devices and signing out everywhere. A website session can't change the name either. Neither can make or revoke API keys.
- Neither kind reads or changes Zinny's own (institute-less) privacy records. A website session also can't declare the person's age or ask for their account to be erased.
- Opening a link never replaces another person's session: a browser signed in as someone else is told to sign out first.

Any new service that touches account-wide data (`users` columns, `sessions`, rows with no institute, another institute's rows) must check `actor.limitedSession` too. A limited session can still read the person's own name, email and mobile number inside the institute, which the institute's staff can read anyway.

`payment.confirmed` now carries `batchId: string | null` and `invoiceNumber: string | null` (a website order may have neither).

**Seat rules (firm from v2 step 1).** A student can't be in two batches whose weekly classes overlap. Nothing takes an override: `acknowledgeClash` is gone from every function and no result has a `"clash"` status any more.

```ts
// src/server/services/schedule.ts
weeklyClashes(clashes) → Clash[]                        // the clashes that count: weekly timings. A class moved or added on one
                                                        // date (`clash.date` set) is shown as a note and never blocks
findClashes(candidate, existing, { from? })             // pass today as `from` to ignore weekly overlap that lies wholly in the past
latestOverrides(rows) → rows                            // the session_overrides rows that count: per batch and date the latest cancel or
                                                        // move (a later one replaces it; older data may hold several), plus every extra
                                                        // class. Apply it to any direct read of session_overrides; scheduledBatches does
usualClasses(batch, date) → Slot[]                      // the date's weekly classes; a cancel or move takes all of them
// src/server/services/batches.ts (class changes, all need batch.update)
addSessionOverride(actor, batchId, { date, kind, ... }) // a cancel or move replaces the date's earlier one; on a date with no usual class
                                                        // it changes the class moved there (by its original date), or is refused.
                                                        // A class can be cancelled or moved until it has ended (a teacher who doesn't
                                                        // turn up); a moved or extra class must be ahead (classAhead, classNotOver,
                                                        // in the institute's time zone)
listSessionChanges / removeSessionChange / cancelMovedClass
                                                        // the standing changes, each with takeBack and cancelMoved: a change is taken
                                                        // back, or a moved class called off, until the classes it touches have ended
// src/server/services/enrolment.ts
firmClashesTx(tx, userId, batchId, courseId) → Clash[]  // the weekly clashes a seat in this batch would make; use it in any new way in.
                                                        // It locks the student's seats until the transaction ends, so call it in the
                                                        // transaction that then gives the seat. Overlap that is already over doesn't count
lockStudentSeatsTx(tx, userIds)                         // that lock by itself (src/server/services/batches.ts), for several students at once
confirmPayment                                          // a payment that lands after its hold ran out, for a seat that now clashes, becomes
                                                        // refund_due (as for a full batch) instead of a seat
holdSeat, requestSwitch, addStudentToBatch(Tx), holdMarketplaceSeat, decideEnrolment (accept)
                                                        // each throws ConflictError with code "clash" and details.clashes, and saves nothing
decideSwitch(actor, requestId, { approve: true })       // a switch that now clashes is rejected with reason "clash", not approved
// src/server/services/daily.ts
placeStudentsTx / addStudentsToBatch(actor, batchId, userIds) → PlacementResult
                                                        // adds everyone who fits; the rest come back in `clashes: { userId, name, clashesWith, warning }[]`
addStudentQuickly                                       // one student: refused with code "clash"
importPeople(…, { batchId })                            // `placed.leftOut: { name, clashesWith }[]` lists who was imported but not put in the batch
// src/server/services/external-orders.ts
recordExternalOrder                                     // the one soft case: the payment is real, so the order is kept waiting with reason "clash"
// src/server/services/batches.ts
updateBatch                                             // refuses new timings or dates that would put a current student in two classes
                                                        // (code "clash", details.students); clashes that were already there don't block the edit
studentsInTwoClasses(actor, batchId) → DoubleBooked[]   // needs batch.update; who in this batch is also in a clashing batch (data from before the rule)
```

The rule is per institute. Core code runs under row-level security and can't see a student's batches at another institute; only the marketplace compares across institutes, when a seat is bought, and only between institutes in the same time zone.

The other two rules did not change: one seat per student per course (`already_enrolled`), and never over the seat limit (`batch_full`). The marketplace checks the same rule before it creates a buyer or a cart line (`src/modules/marketplace/service.ts` `assertSeatFits`).

Types: `Actor`, `Target`, `Action`, and `StudentRecord`, `UniversityLite`, `PersonLite`, `CourseLite`, `BatchLite`, `StudentEnrolment`, `EnrolmentLite`, `CheckoutOrder` are exported from `@/server/core` too.

### Added in v2 first release, step 2 (the website connection)

The website connection is the module `connect` (`src/modules/connect/`, tables `conn_`). What it needed from core, all exported from `@/server/core`:

```ts
// The step 1 functions inside a transaction the caller already holds, so a keyed API route
// does its whole work in one withTenant. Permission is the caller's job unless noted.
recordExternalOrderTx(tx, actor, input) → ExternalOrderResult   // caller checks finance.manage; on a unique violation run the whole transaction once more
placeExternalOrderTx(tx, actor, { orderId, batchId })           // checks user.admit for the batch itself; firm seat rules
createSignInLinkTx(tx, actor, studentId, { now? })              // same checks as createSignInLink
ensureStudentRoleTx(tx, actor, userId, { source?, sourceRef?, details? })   // the website's ID and details are kept when the record is made now
upsertPerson(tx, email, name, phone?) → userId                  // makes a login only when the email is new; never changes an existing one

// Seats and timings, for showing a suggestion before placing
seatsTaken(tx, batchId), lockStudentSeatsTx(tx, userIds), firmClashesTx(tx, userId, batchId, courseId)
describeSlots(slots), weeklyClashes(clashes)

// Whose login the website may open, and the first visit
allowWebsiteSignInTx(tx, actor, studentId)      // sets students.website_sign_in. Call it only for a login this very transaction made
firstVisitState(actor) → { student, due, hasPassword } | null   // the actor's own record; due = has a website ID, not yet welcomed, not left
completeFirstVisit(actor)                       // the actor's own; needs a mobile number or a password on the login
```

Two columns were added to `students`:

- `website_sign_in` (off by default): whether the institute's website may sign this student in with a one-time link. It is on when the website's own call (or the CSV import) made the login in that same transaction, or once the person has done their first visit from a full session. While it is off, `redeemSignInLink` answers `sign_in_first` and `/enter/<token>` sends the browser to Zinny's sign-in page: a website can never open an account somebody already had, whatever email it sends. Any new code that ties an existing login to a website ID must leave it off.
- `welcomed_at`: when the student finished their first visit. The learner layout shows the first visit (`src/app/[uni]/learn/welcome/screen.tsx`) instead of every learner page while `firstVisitState(actor).due`.

Two narrow exceptions for a session a website's link opened (`actor.limitedSession === "website"`), each in the module that owns the rule:

- identity, `startPhoneChange` / `verifyPhoneChange`: allowed only to give a login its first mobile number, when the login has no number and no password and its record has `website_sign_in`.
- privacy, `startGuardianConsent`: allowed only while the first visit is due and the login has no password. `recordFirstVisitConsents(actor, { ip })` writes the institute's own two consent rows and nothing of Zinny's, so a limited session may call it.

The admin menu gained a section, `arrivals` (shown to whoever reaches `user.admit`; a sidebar section may carry a `count`), and Settings gained "Website connection" (shown with `connection.manage`). The CSV import (`importPeople`) accepts `website_id` and the four order columns `order_course`, `order_amount`, `order_paid_on`, `order_id`; its result has `orders: { recorded, placed, waiting } | null`.

### Added in v2 first release, step 3 (managing students)

Step 3 added no module and no table. It added the students list and the student page (`src/app/[uni]/admin/users/students/`), what staff can do with a student, and reads in the modules that own the data. All of core's part is exported from `@/server/core` unless a path is given.

```ts
// The list and the page. Both follow the viewer's user.view reach (admin: everyone; a HOD:
// their department's students, and students waiting for a seat in one of its courses; a
// teacher: their batches' students). Seats, orders and names outside that reach are left out.
listStudentRows(actor, { view?, search?, waitingStudentIds?, feesDueUserIds?, limit?, offset? }) → { rows, counts, total }
getStudentPage(actor, studentId, { also? }) → StudentPage      // record, departments, seats with their first class, paid orders, the audit trail as sentences
studentJourney(page, { date, time, certificateOn, attendedOn?, alsoPaid? }) → JourneyStep[]   // pure: signed up, paid, placed, first class, certificate
listParents(actor) → ParentRow[]                               // for people who see everyone

// What staff can do. Each needs user.admit for one of the student's departments (an admin
// anywhere, a HOD their own), writes an audit row, and is refused to everyone else.
updateStudent(actor, studentId, patch)                         // step 1; the institute's copy only, emits student.updated
sendStudentSignInLink(actor, studentId) → { sentTo }           // emails the login's own address (sentTo is masked); refused to a limited session, for a student who has left, and within a minute of the last one
signOutStudent(actor, studentId) → { everywhere }              // every session if the person is only a learner here, else only this institute's; refused to a limited session
markStudentLeft(actor, studentId) / bringStudentBack(actor, studentId)   // takes the student role away and gives it back; emits student.updated; an erased record is never brought back
hasLeftInstitute(actor) → boolean                              // the actor's own record: the learner layout shows a notice
getStudentNoPrefix(actor) / setStudentNoPrefix(actor, prefix)  // settings.manage

// src/server/services/enrolment.ts. Each needs user.admit for the batch's department.
moveStudentToBatch(actor, { enrolmentId, toBatchId })          // same course; a full batch (code "batch_full") or a firm clash (code "clash") is refused; emits enrolment.switched
removeFromBatch(actor, { enrolmentId, reason })                // status "cancelled", enrolled_at and the reason kept; emits enrolment.ended with reason "cancelled"; recordings are refused
batchMoveChoices(actor, userId) → MoveChoice[]                 // the seats the viewer may move or end, with the other open batches of each course
```

Rules that bind other modules:

- **A sign-in link reaches a person only by email or through the website.** `createSignInLinkTx(tx, actor, studentId, { emailed: true })` makes a link that lasts a day (`sign_in_links.emailed`) and opens a session limited to the institute even when `students.website_sign_in` is off, because opening it proves the mailbox. Only `sendStudentSignInLink` passes `emailed`, and it sends the link to `users.email`, never to the institute's copy and never back to the caller. An API key's actor passing it is refused. A new emailed link ends the one before it.
- **An emailed link is opened by a press, not a visit.** `GET /enter/<token>` sends an emailed link to the page `/enter/email/<token>`, whose button redeems it (`emailedSignInLink(token)` looks without opening). Mail programs fetch the addresses in a message; a fetch must use nothing up. A website's link still opens on the visit. `pruneSignInLinks` removes a link a day after it stops working.
- **An institute signs people out of itself, not of Zinny.** `revokeSessionsForStudentOf(userId, universityId)` (`src/server/auth/session.ts`) ends every session only when all the person holds on Zinny is a learner role at that institute. Otherwise it ends the sessions limited to the institute and nothing else. Use it, not `revokeAllSessions`, for anything staff do to someone else.
- **A student who has left holds no student role, and the two stay in step.** `markStudentLeft` revokes the person's `student`, `alumni` and `individual_learner` assignments at the institute and sets `students.status` to `left`; `revokeRole` does the same when the last of those roles goes. `bringStudentBack` returns the role that was taken last. `ensureStudentRecordTx` sets a `left` record back to active when the person holds a student role again (added again, accepted again, imported again). Seats, attendance, marks and invoices are not touched.
- **An erased record is `left` for good.** Privacy's `eraseStudentRecordTx` also sets `left`; `wasErasedTx(tx, universityId, studentId)` tells the two apart (a `student.erase` audit entry). An erased record is never brought back or revived, and its person is not shown the "you have left" notice.
- **An enrolment staff ended is `cancelled` with `enrolled_at` still set**, the reason in `decision_note` and in the `enrolment.remove` audit entry, and no `decided_at` (a declined request is `cancelled` with `decided_at` and no `enrolled_at`). It is not `ended`: that is a course a graduate finished with, which certificates and reports still count.
- **"What has happened" is an allow-list.** `getStudentPage` tells only the audit actions named in `TOLD` (`src/server/services/students.ts`), in sentences it writes itself, with amounts only for `finance.view`. A module that wants its entries told passes its record ids in `also`; only `certificate` and `conn_order` are accepted. To add another, add the entity to `ALSO_ENTITIES` and a sentence to `tell`.
- `audit_log` has an index on (`university_id`, `entity`, `entity_id`).

Reads added to modules for these screens (a page composes them; core never queries a module's tables):

| Module | Function | Needs |
|---|---|---|
| connect | `waitingStudentIds(actor)`, `studentWaiting(actor, studentId)` | `user.view` reaching the student; amounts need `finance.view` |
| payments | `studentFeeStates(actor, userIds?)`, `studentInvoices(actor, userId)` | `finance.view`, else empty |
| live-classes | `recentClasses(actor, userIds, n)` | `attendance.view` for the batch, else no dots |
| certificates | `searchCertificates(actor, { userId })` | `cert.view` |

Copy: a curriculum section is a **chapter** and a batch plan's section is a **subject** wherever a person reads it. Code, tables, routes and events keep "section".

### Added after the first release: fees (v2 fees)

Every fee number, list and schedule is a row. Zinny's own rules and lists are core tables with no `university_id` (system connection only: `fee_defaults`, `fee_templates`, `fee_concession_types`), and each institute's own rules are `fee_institute_rules` (row-level security). The fee work itself is the payments module (`pay_fee_plans`, `pay_fee_dues`, `pay_fee_concessions`). Starting values are in `src/db/backfill.sql`.

```ts
// Core, from @/server/core (src/server/services/fee-rules.ts).
feeRulesFor(universityId) → FeeRules                // the rules in force: { reminders, lateFees, limits, source }. No permission check; callers check their own
readFeeDefaults() / listFeeTemplates({ includeArchived? }) / listConcessionTypes({ includeArchived? })
canManageFeeRules(actor)                            // platform.finance: the Super Admin and Zinny's Finance role
saveFeeDefaults(actor, { reminders?, lateFees?, limits?, institutesMay? })
createFeeTemplate / updateFeeTemplate / setFeeTemplateArchived      // parts: shares in basis points adding to 10,000, days after the seat in order
createConcessionType / updateConcessionType / setConcessionTypeArchived   // percent (basis points) or flat (paise), a usual value and a most
moveFeeListItem(actor, "templates" | "concessions", id, "up" | "down")
listFeeRuleInstitutes(actor) → FeeRuleInstitute[]   // platform.finance
getInstituteFeeRules(actor, universityId) → { institute, zinny, own, inForce, mayChange }
saveInstituteFeeRules(actor, universityId, { reminders?, lateFees?, limits? })   // each a value or null for "Zinny's default"

// payments (src/modules/payments/fee-plans.ts, fee-dues.ts, fee-jobs.ts, fee-report.ts)
listFeePlans / getFeePlan / feePlanChoices(actor)   // finance.view
saveFeePlan(actor, input) / stopFeePlan(actor, id)  // finance.manage; within the limits in force
feePlanForSeatTx(tx, courseId, batchId)             // the batch's live plan, else the course's
createDuesForSeatTx(tx, actor, seat)                // from the enrolment.confirmed handler, and setUpFees
listDues(actor, filter) / studentFees(actor, userId) / overdueDues(actor)   // finance.view
myDues(actor)                                       // self.view_invoices: the learner's own
setUpFees / recordDuePayment / waiveDue / remindDue / giveConcession / waiveLateFee / undoDuePayment   // finance.manage, audited
runFeeDuesDaily(actor, now?)                        // the daily job payments.fee-dues
```

Rules that bind everyone:

- **No fee number in code.** Code holds only bounds that keep data sane (a fee up to ₹1 crore, 730 days, real dates this century). Read rules through `feeRulesFor`; never copy them.
- **Who changes what.** Zinny's rules and lists: `platform.finance`, on the panel's own screens. An institute's own reminders and late fees: its `finance.manage`, only while `institutes_may` allows, never a group the Super Admin set for it (`fee_institute_rules.set_by_zinny`), never in a limited session. Limits: only Zinny. A Zinny person working inside an institute (support mode) acts with the institute's rights there.
- **Which values count.** A group the Super Admin set for an institute always counts. A group the institute set counts while `institutes_may` allows it. Otherwise Zinny's default.
- **Dues are copied, not linked.** A due keeps its amount, GST rate and date from the plan in force when the seat was given. Changing or stopping a plan never changes dues. A seat an order paid for (`orders.enrolment_id`, status `paid`) owes nothing: that was the student's price. A self-paced (recorded) seat owes nothing.
- **Late fees never reach back.** One charge per daily run at most, at the rate in force that day, again only when the set days have passed since the last charge, never above the most. Turning late fees on or changing them doesn't charge for days already past.
- **A receipt that clears a due changes only with the due.** `recordDuePayment` issues a Course fees receipt (a manual invoice, paid). Editing it, marking it unpaid or cancelling it on its own is refused; `undoDuePayment` cancels it and opens the due again.
- **A seat that ends owes nothing more.** On `enrolment.ended` with reason `cancelled`, open dues not yet due on the day it ended (the event's time) are waived. What fell due while the seat was held stays owed.
- **Amounts shown are what the receipt will charge:** amount less concession plus late fee, with GST only if the institute charges GST today (`duePayable(d, gstOn)`).

Slots, jobs, events and reports added (payments): `adminCourseTabs` `fees` 600; `learnerHomeCards` `fees-due` 250; `learnerHubSections` `fees` 690; `dashboardCards` `fees-overdue` 705 (a "Needs you" row only); daily job `payments.fee-dues`; handlers `payments.fee-dues` (`enrolment.confirmed`) and `payments.fee-dues-end` (`enrolment.ended`); report `payments.fee-collection`. `studentFeeStates` now also counts instalments that have fallen due, and returns `upcomingPaise` and `nextDueDate`.

### Added in the admin redesign, part 1 (Zinny decides who sells on the marketplace)

Every institute has a seller state, in the core table `seller_access` (one row per institute; enum `seller_state`: `off` Not selling, `applied` Applied, `approved` Selling, `paused` Paused by Zinny, `declined` Not approved; no row means `off`). The app role may only read it (`policies.sql`), so an institute can never change its own row: every change goes through these functions, on the owner connection, after their own permission check. Exported from `@/server/core` (`src/server/services/marketplace-access.ts`):

```ts
marketplaceAccessOf(universityId) → MarketplaceAccess   // { state, note, review, liveAllowed, mayReapply, changedAt, changedBy }; read once per
                                                        // request, no permission check (the buyer gates, the setup checklist, the New
                                                        // course form and the marketplace area read it)
requestMarketplaceAccess(actor, { to: "applied" | "off" }) → MarketplaceAccessChange   // the institute applies or withdraws: needs
                                                        // marketplace.manage across the whole institute (the Institute Admin); refused to API
                                                        // keys and their dry runs, and while viewing as someone
setMarketplaceAccess(actor, universityId, { to, from?, note?, review?, liveAllowed?, mayReapply? }) → MarketplaceAccessChange
                                                        // Zinny's decision: needs platform.marketplace. approve and decline (from applied), pause
                                                        // (from approved), resume (from paused), end (from approved or paused), turn_on (from off or
                                                        // declined). decline, pause and end need a reason of 10 to 500 characters, which the
                                                        // institute reads. `from`, when given, is the state the decision was made on: if the
                                                        // institute has moved since, it is refused (ConflictError "seller_state_changed")
zinnyMovesFrom(state) → SellerMove[]                    // Zinny's possible moves from a state, in button order
SELLER_STATE_LABEL, NEEDS_REASON                        // the status words; the moves that need a reason
// types: MarketplaceAccess, MarketplaceAccessChange, SellerMove, SellerReview ("first" | "every" | "none"), SellerState
```

- Each change locks the institute's row, checks the move from where it stands now (an impossible one is ConflictError `"seller_state"`), writes it, logs `marketplace.access` in the institute's own audit log (Zinny's decisions as the Zinny team member pointed at that institute) and emits `marketplace.access_changed` (section 2), all in one transaction.
- Only an institute in `approved` appears anywhere on the marketplace or can put something new on sale. Buyers keep what they bought, and checkouts already started complete while it is paused.
- `src/db/backfill.sql` keeps today's sellers selling (every institute with a listing that isn't removed becomes `approved`, review none, logged) and gives every saved role that grants `course.update` the two new marketplace actions, once.
- The marketplace module owns the application (`mkt_seller_applications`), the buyer gates and Zinny's Sellers pages; its Zinny pages read across institutes as rule 3 of `CLAUDE.md` says, until part 7 moves those reads into `withPlatformRead`.

### Added in the admin redesign, part 2 (the platform reader)

```ts
// src/server/platform-read.ts, exported from @/server/core
withPlatformRead(actor, action: ZinnyTeamAction, { universityId? }, (tx) => …) → the result of fn
```

The one way module code reads across institutes for the Zinny team (`CLAUDE.md` rule 3): every `platformAttention` and `platformPanels` reader, and every Zinny page that reads more than one institute.

- **Checks first.** It throws `ForbiddenError` unless `canPlatform(actor, action)`, and refuses an actor that is signed in as someone (`impersonatedBy`), in a limited session (`limitedSession`), viewing as someone (`viewedBy`) or using an API key (`apiKey`, `dryRun`), whatever it holds.
- **Read only, enforced by Postgres.** `fn` runs in a `READ ONLY` transaction: an insert, update or delete inside it fails, whatever the code asks for. So it writes nothing, not even an audit entry; a page that shows people across institutes logs its view itself (`plat.<page>.view`), outside it.
- **Where it reads.** With `universityId`, on the app connection under that institute's row-level security, as the institute's own pages read (anything else is invisible); without one, on the system connection, which sees every institute. An id that isn't a uuid is `NotFoundError`.
- `ZinnyTeamAction` (type, from `@/server/core`) is any `platform.*` action.

### Added in the admin redesign, part 8 (Live classes)

```ts
// @/server/core
previewHoliday(actor, HolidayInput) → HolidayPreview      // what a holiday would call off, and what it leaves (one-off classes keep running)
addHoliday(actor, HolidayInput) → { holidayId, classes, batches }
removeHoliday(actor, holidayId) → { restored, kept, batches }
teacherClashes(actor, { batchId? }) → TeacherClash[]       // narrowed to a batch: the times are the other batch's
annotateWithPlansTx(tx, universityId, ScheduledBatch[], Session[], viewerUserId?) → Session[]  // day number, section, its teachers, topic

// src/contracts/module.ts: a module's records that keep a batch from being deleted
ZinnyModule.batchDeleteBlockers?: BatchDeleteBlocker[]
type BatchDeleteBlocker = { key: string; reason: (tx: Tx, batch: { id: string; courseId: string }) => Promise<string | null> }
```

**Deleting a batch asks every module first.** Core's `deleteBatch` (for a batch no student, order or switch request ever pointed at) calls each module's `batchDeleteBlockers` inside its own transaction, after locking the batch, under the batch's institute's row-level security. A blocker reads only its own module's tables and returns a clause that follows "This batch can't be deleted: " ("it is listed on the marketplace"), or null. Any reason refuses the delete with `ConflictError` code `"in_use"` and "Archive it instead", so nothing a module owns is lost to a cascade; core never reads module tables. Registered today: marketplace (a listing of the batch), payments (a fee plan of the batch), assessments (a test set for it, or attempts in it), assignments-polls (an assignment or poll set for it, or students' work in it) and gamification (a challenge for it). A module that adds a table referencing `batches` with `on delete cascade` adds a blocker for it.

### Added in the admin redesign, part 12 a-c (the institute areas completed)

```ts
// src/server/services/core-api.ts
updateOwnInstitute(actor, { name?, legalName?, address?, gstin?, stateCode?, primaryColor?, logoUrl? }) → the universities row
ownInstitute(actor) → { name, legalName, address, gstin, stateCode, primaryColor, logoUrl, slug, timezone, invoicePrefix, gstEnabled, studentNoPrefix }
// src/server/services/users.ts
changeRole(actor, assignmentId, { role, customRoleId?, departmentId?, batchId?, endsAt?, widenScope? }) → the new role_assignments row
setRoleEnd(actor, assignmentId, endsAt: Date | null) → the role_assignments row
removeStaff(actor, userId) → { removed, kept }   // kept: labels of the roles this actor may not take back
listStaff(actor) → StaffRow[];  staffMember(actor, userId) → { person, batches, activity | null }
// src/server/services/daily.ts and students.ts
listAnnouncements(actor, { limit? }) → AnnouncementRow[];  listParentsWithChildren(actor) → ParentWithChildren[]
// src/server/services/departments.ts (exported for modules' admin pieces)
listDepartments(actor) → the departments the actor's department.view reaches
// @/server/core: money in by month, from payments' ZinnyModule.moneyIn (admin redesign 6.11)
moneyByMonth(actor, { from, to }) → MonthMoney[];  moneyThisMonth(actor) → MonthMoney
```

- **One Collected and one Revenue.** `ZinnyModule.moneyIn` (payments only) gives each month's Collected (money received, including GST, before refunds) and Revenue (the same before GST); Home, Insights and Finance › Overview all read it through core's `moneyByMonth` / `moneyThisMonth`, so the same name always shows the same number.

- **`updateOwnInstitute`** checks `university.update` across the institute first, refuses a limited session, and writes on the owner connection (the app role may update only two `universities` columns), in one transaction with its `university.update` entry (fields, before, after) in the institute's own log. The web address, time zone and invoice prefix stay with Zinny (`updateUniversity`).
- **`changeRole`** gives the new role and takes the old one back in one transaction, with the same rules as giving and taking a role (an admin any staff role; a HOD faculty roles in their department); a refusal of either half leaves both as they were, so nobody is left with no role. Your own Institute Admin role can't be changed. A scope wider than the old one (a batch to a department, a department to the whole institute) needs `widenScope`, which the form sends only when the person picked the scope themselves. Logged as `role.change`, with the usual `role.assign` and `role.revoke`.
- **`setRoleEnd`** changes when a staff role ends (`role.set_end`), staff roles only; a visiting teacher always keeps one.
- **`removeStaff`** takes back every staff role the actor may (a HOD only faculty roles in their department) and returns what stayed.
- **The last Institute Admin:** `changeRole`, `setRoleEnd`, `removeStaff` and `revokeRole` lock the institute's live `institute_admin` rows `for update` and refuse (`ConflictError`, code `"last_admin"`) a change that leaves no open-ended Institute Admin, for everyone, Zinny in support mode included.
- **`announcements`** (core table): `sendAnnouncement` writes one row per send in the same transaction as the notifications; `listAnnouncements` shows those whose batches the viewer's `batch.teach` reaches, and those they sent, filtered in SQL.

### Added in the admin redesign, part 12d (Courses)

```ts
// src/server/services/courses.ts
listCourses(actor, { status?: "current" | "archived" | "all" })   // "current" (the default) leaves archived courses out
courseFacts(actor, courseId) → { batches, openBatches, allBatches, students, enrolments, orders }
duplicateCourse(actor, courseId) → the new courses row (a draft)
changeCourseDepartment(actor, courseId, departmentId) → the courses row
deleteCourse(actor, courseId) → { title }

// src/contracts/module.ts: a module's records that keep a course in its department
ZinnyModule.courseMoveBlockers?: CourseMoveBlocker[]
type CourseMoveBlocker = { key: string; reason: (tx: Tx, course: { id: string; departmentId: string }) => Promise<string | null> }
```

- **Archive is a status, not a new service.** `updateCourse(actor, id, { status: "archived" })` (`course.update`) archives and `{ status: "draft" }` restores. An archived course leaves `listCourses` (so the Courses list, the departments' counts and every picker that reads it) and the catalogue; `listCourses(actor, { status: "archived" })` is the Archived view, and `{ status: "all" }` is for readers that must still see its running batches (Home). `getCourse`, `courseFacts`, search and reports still read it, and its students keep their seats.
- **`deleteCourse`** checks `course.delete`, locks the course, and refuses (`ConflictError`) a course anyone ever had a seat in (code `"has_students"`: any enrolment row, whatever its status) or that was ever ordered (code `"has_orders"`), with "Archive it instead". Logged as `course.delete`.
- **`duplicateCourse`** needs `course.view` on the course and `course.create` in its department. The copy is a draft in the same department with the description, price, GST rate, certificate setting and programme; the title gets " (copy)", then " (copy 2)". Batches, students, orders and every module's records (lessons, tests, assignments, polls, fee plans, listings) are not copied. Logged as `course.duplicate`.
- **`changeCourseDepartment`** needs `course.update` in the course's department and `course.create` in the new one, so a Head of Department moves a course only between departments they head. It refuses (`ConflictError`) a course with a batch (`"has_batches"`: batches copy the department, and their teachers must teach in it), with an order (`"has_orders"`: invoices and reports name the department), or with a module's record that copied the department (`"in_use"`, below). The way round is always to duplicate the course and move the copy. A moved course leaves its programme, which belongs to the old department. Logged as `course.move` (`from`, `to`).
- **Moving a course asks every module first.** Core calls each module's `courseMoveBlockers` in the same transaction, after locking the course. A blocker reads only its own module's tables and returns a clause that follows "This course can't change department: " ("2 tests are kept under its department"), or null. Registered today: assessments (`tests`), assignments-polls (`assignments`, `polls`) and gamification (`challenges`), whose tables copy the course's `department_id` for their permission checks. A module that adds a table with a copy of a course's department adds a blocker for it.
- **`adminCourseSummary` is drawn** on the course page's Overview ("Across this course"), one row per line, in slot order. A line whose `link` is "Sell on the marketplace" also joins the header's More menu. A module whose `lines` throws is left out and logged; the page still opens.
- **Courses › Polls** (`/admin/products/polls`, assignments-polls): `listStaffPolls(actor)` lists the polls `poll.manage` reaches (the institute, a department, or the batches someone teaches), totals only. `statusTone` gained the kinds `course` and `poll`.

## 9. Permissions

All actions for every module are registered up front in `src/server/authz/roles.ts` by foundation-lock. Use exactly these names. Faculty powers always come from batch assignments (scope = batch). Every `self.*` action needs `ownerUserId: actor.userId` in the target, and passes for any active role in the university that grants it, whatever that role's scope.

| Module | Actions | Granted to |
|---|---|---|
| assessments | `assess.manage`, `assess.grade`, `assess.view_results` | Institute Admin (all), HOD (own dept), faculty (own batches); Board gets `assess.view_results` |
| | `self.take_test` | student, alumni, individual learner |
| live-classes | `live.manage`, `attendance.mark`, `attendance.view` | Admin, HOD, faculty (own batches); Board gets `attendance.view` |
| | `self.join_class` | student |
| assignments-polls | `assignment.manage`, `assignment.grade`, `assignment.view`, `poll.manage` | Admin, HOD, faculty (own batches); Board gets `assignment.view` |
| | `self.submit_assignment`, `self.vote` | student |
| content-progress | `content.manage` | Admin, HOD, faculty (courses of their batches) |
| | `content.view_progress` | Admin, Board, HOD, faculty |
| | `enrolment.complete` | Admin, HOD |
| | `self.learn` | student, alumni, individual learner |
| certificates | `cert.manage`, `cert.issue` | Admin, HOD |
| | `cert.view` | Admin, Board, HOD, faculty |
| | `self.view_certificates` | student, alumni, individual learner |
| payments | `finance.refund` (plus existing `finance.view`, `finance.manage`) | Admin, Accounts & Fees |
| | `self.view_invoices` | student, alumni, individual learner |
| reports-board | uses `finance.view`, `insights.view` and each report's own action | |
| gamification | uses existing `leaderboard.manage`, `leaderboard.view` | as in PRD page 3: Admin; HOD (own dept); permanent faculty view |
| | `self.view_xp` | student |
| website-builder | uses existing `website.manage`; faculty profiles use `self.profile` | Admin |
| notifications-delivery | uses existing `settings.manage`; `self.profile` for preferences | every university role |
| identity | `self.profile`, uses `user.manage_roles` for resending invites | every university role |
| core (website connection, v2 step 1) | `connection.manage`: make, list and revoke API keys | Institute Admin only. It is in no ability, so a custom role can't be given it |
| connect (v2 step 2) | uses `connection.manage` (the four API calls, the settings page, matching website courses), `finance.manage` (recording an order), `user.admit` (Arrivals: admins see all, a HOD their department's) and `finance.view` (amounts in Arrivals) | as above |
| marketplace (admin redesign, part 1) | `marketplace.view`: listings, figures, buyers and orders. `marketplace.manage`: list, price, pause, remove, codes, the storefront and the application to sell; applying and withdrawing need it across the whole institute | Institute Admin (both); HOD (both, their department's courses; can't apply); Board / Owner and Accounts & Fees (`marketplace.view`). Abilities "See marketplace sales" and "Sell on the marketplace", section `marketplace`, department reach. The Marketplace menu follows these two actions, not course editing |
| zinny-team-panel | `platform.manage_universities`, `platform.support_mode`, `platform.licences`, `platform.content_review`, `platform.partners`, `platform.finance`, `platform.view_analytics`, `platform.seat_pricing` | Super Admin (all); Account Manager (universities, licences, analytics); Support Agent (support mode, analytics); Content QA (content review); Finance Admin (finance, licences); Partnerships (partners) |
| Zinny: who sells (admin redesign, part 1; a team role can hold it from part 2) | `platform.marketplace`: seller decisions, listing review and take-down, the marketplace figures | Super Admin; any team role it is given ("Decide who sells on the marketplace"), such as the seeded Marketplace Manager |
| Zinny: seeing across institutes (admin redesign, part 2) | `platform.inspect`: the control room's module sections, Look inside and Live now, read only. `platform.activity`: the whole activity log across institutes, read only. `platform.monitor`: jobs and events, errors, messages and the payments monitor, with their retries and resends | `platform.inspect`: Super Admin, Account Manager, Support Agent, Marketplace Manager. `platform.activity`: Super Admin, Support Agent. `platform.monitor`: Super Admin. Any team role can be given each: abilities "Look inside institutes" (section `institutes`), "See all activity" and "Watch jobs, errors and messages" (section `monitor`) |

**The Zinny team (admin redesign, part 2).** Every `platform.*` action that opens part of the panel is in `PLATFORM_ACTIONS` (`src/modules/zinny-team-panel/lib/access.ts`), so whoever holds one opens `/platform`. Read across institutes for any of them with `withPlatformRead` (section 8).

- **Marketplace Manager** is a custom team role (`custom_platform`), not a new `role_name`: the zinny-team-panel seed makes it through `saveRole` with "Decide who sells on the marketplace", "View analytics" and "Look inside institutes", and gives it to Manav (`manav@zinny.demo`). A Super Admin can make the same role on Roles and permissions.
- **Check the action, never the role.** The seller pages and services check `platform.marketplace` (`assertPlatform`, `canPlatform`), so whoever holds it decides on sellers. Only these are Super Admin only, by code (`isSuperAdmin`), whatever actions a role holds: Accounts, Sign in as, View as, Set password, the Data console, Team, Roles and permissions, editing plans and Run billing now; and, as the redesign adds them, Sessions, Lock account, Zinny's details and deleting an institute.
- A team role edited and saved before part 2 keeps exactly what was saved: it gains a new action only when a Super Admin ticks it.

## 10. Table prefixes

| Module | Prefix | Module | Prefix |
|---|---|---|---|
| assessments | `assess_` | reports-board | `rpt_` |
| live-classes | `live_` | gamification | `gam_` |
| assignments-polls | `asgn_`, `poll_` | website-builder | `site_` |
| content-progress | `content_` | notifications-delivery | `notif_` |
| certificates | `cert_` | identity | `idn_` |
| payments | `pay_` | zinny-team-panel | `plat_` |

`connect` (v2 step 2) uses `conn_`: `conn_courses`, `conn_orders`, `conn_events`, and the enum `conn_event_kind`.

Core tables carry no prefix. Added in v2 step 1: `students`, `student_no_counters`, `api_keys`, `api_idempotency`, `sign_in_links`, and the enums `student_source`, `student_status`, `order_channel`, `api_key_mode`. Added for fees: `fee_defaults`, `fee_institute_rules`, `fee_templates`, `fee_concession_types` (core), and `pay_fee_plans`, `pay_fee_dues`, `pay_fee_concessions` (payments).

## 11. The keyed API — `/api/v1` (v2 first release, step 1)

An institute's own website talks to Zinny over `/api/v1/*` with an API key. One route file (`src/app/api/v1/[...path]/route.ts`) hands every call to `handleApi` (`src/server/api/handler.ts`), which finds the route among core's (`src/server/api/routes.ts`) and each module's `apiRoutes`.

```ts
// src/modules/<module>/api.ts, exported from the module's index.ts as `apiRoutes`
import { z } from "zod";
import { ApiError, parse } from "@/server/api";
import type { ApiRoute } from "@/contracts/module";

export const apiRoutes: ApiRoute[] = [{
  method: "POST",
  path: "students",                       // under /api/v1; ":name" parts arrive in ctx.params
  rateLimit: { limit: 60, windowMs: 60_000 },   // optional; default 300 a minute per key and route
  async handle(ctx) {                     // ctx: { actor, university, key, params, query, body }
    const input = parse(z.object({ name: z.string().min(2), email: z.email() }), ctx.body);
    return myService(ctx.actor, input);   // sent as { data, mode }
  },
}];
```

Rules the kit enforces, so a route doesn't have to:

- **A bearer key and nothing else.** `Authorization: Bearer zk_live_…` or `zk_test_…`. The handler never reads a session, a signed-in browser without a key gets 401, and a request that carries Zinny's session cookie is refused (400 `cookie_not_allowed`) even with a good key. So no route can ever find a session to act on. That is the only reason `/api/v1` is exempt from the cross-site write check in `src/server/security/origin.ts`. Never read cookies, `spaceContext` or `currentSession` in a route.
- **The actor.** `ctx.actor` is the institute's system actor (so row-level security applies), named for the key; audit entries made with it carry `apiKey: { id, name }`. It passes every Institute Admin permission check inside its institute, so a route is the gate: expose only what the website needs. Code that trusts "the system actor" (a job, a webhook) must also check `!actor.apiKey`, as `setTrialState` does. The key itself is never logged, stored or put in an error.
- **A test key saves nothing.** Its actor is a dry run: every `withTenant(ctx.actor, …)` runs and is then rolled back, and the answer says what would have happened (`"mode": "test"`). So do every write through `withTenant` or a service that does, and do a handler's work in **one** `withTenant` (one service call): each call is rolled back by itself, so a second call would not see what the first wrote and the test key would answer differently from a live one. A service that swaps to `systemActorFor(...)` inside drops the dry run and saves for real; don't call one from a route. Don't send email or SMS, call a gateway or write a file straight from a handler; emit an event and do it in the event's handler.
- **One error shape.** `{ "error": { "code", "message", "details"? } }`. Errors from `@/server/errors` pass through with their code and status; `parse` answers 422 `invalid` with one `{ field, message }` per wrong field; `new ApiError(status, code, message, details?)` for anything else. An unexpected error is a plain 500.
- **Rate limits** per key and route, in Postgres (`src/server/auth/throttle.ts`): 429 `rate_limited` with `Retry-After`. A network that keeps sending keys that don't exist gets 429 `too_many_attempts`.
- **Safe retries.** A live write sent with an `Idempotency-Key` header runs once; a repeat gets the first answer back with `Idempotent-Replayed: true`. Only successful answers are kept, for a day, as they were sent: set `neverStoreAnswer: true` on a route whose answer holds a secret (a one-time sign-in link), and nothing is kept for it. A handler that takes money must also be safe to repeat by its own key (as `recordExternalOrder` is by the website's order ID).
- **Bodies** are JSON, at most 256 KB.

Core's one route proves a key works: `GET /api/v1/ping` → `{ "data": { "institute": "Demo Institute", "mode": "live" }, "mode": "live" }`.

### Routes registered in step 2 (module `connect`)

| Call | Does | Service |
|---|---|---|
| `PUT /api/v1/students/:ref` | Send a student | `sendStudent` (`src/modules/connect/students.ts`) |
| `PUT /api/v1/orders/:ref` | Send a paid order | `sendOrder` (`orders.ts`) |
| `GET /api/v1/courses` | List published courses with open batches | `listWebsiteCourses` (`catalogue.ts`) |
| `POST /api/v1/students/:ref/sign-in-link` | Get a one-time sign-in link (`neverStoreAnswer`, 120 a minute) | `signInLinkForRef` (`students.ts`) |

Each route validates with a strict schema (an unknown field is refused), calls one service, and that service does its work in one `withTenant`. A refused write is kept as a sentence in `conn_events` by a short transaction of its own, which a test key also rolls back. The guide for whoever builds the website's side is `docs/v2/api.md`.

