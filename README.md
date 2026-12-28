# Zinny v2

Education platform sold to institutes and universities. Each one gets its own private space to run courses, batches, tests and students. Built from the *Zinny product requirements* (October 2026).

## What's in this build

Zinny is past its first phases: the core platform, sixteen modules and the first release of v2 (the website connection and student management) are built and tested. Fees are built. White label and the admin redesign are in progress.

| Area | What it covers | Status |
|---|---|---|
| Core | Users, roles and scopes, the page 3 "who sees what" matrix, departments, courses, batches, seats, timetable, batch switching, CSV import, alumni, parents, support mode, audit log | Done |
| Separate spaces | Postgres row-level security on every table with `university_id`, so no query can reach another institute | Done |
| `identity` | Invitations, password set and reset, phone OTP, sign-in protection, sessions, profile | Done |
| `payments` | Checkout, Razorpay webhooks, refunds, GST invoices, sales, fee plans, dues, reminders and late fees | Done (mock gateway in dev) |
| `assessments` | Tests, quizzes, test series, question pool, proctoring, grading | Done |
| `assignments-polls` | Assignments with files and grading, course polls | Done |
| `live-classes` | Join links, attendance register, percentages and alerts, the Live classes area | Done |
| `content-progress` | Curriculum editor, lesson player, progress, course completion | Done |
| `certificates` | Templates, automatic issuing, renewal, PDF, public verification | Done |
| `gamification` | XP rules, badges, challenges, leaderboards | Done |
| `notifications-delivery` | Email, SMS and WhatsApp with templates, preferences and quiet hours | Done |
| `reports-board` | One-page reports, exports, Insights, activity log | Done |
| `website-builder` | Each institute's public website | Done |
| `marketplace` | Recorded courses and live seats sold on Zinny's shop, codes, cart, storefronts | Done |
| `onboarding` | Institute self sign-up with a free trial, document review, the trial freeze, plan checkout, student KYC | Done |
| `privacy` | DPDP Act: privacy notice, consent, download, correction, erasure, parental consent, breach register, retention | Done |
| `connect` | The keyed API (`/api/v1`) an institute's own website uses, arrivals, the sample website | Done (v2 first release) |
| `zinny-team-panel` | The Zinny team's own panel under `/platform` | Done; command centre and monitoring are next (admin redesign parts 10 and 11) |
| White label | An institute's own web address, accounts, brand and gateway | Part 1 of 7 built (`.claude/agents/v2-white-label.md`) |
| Admin redesign | One shell for both panels, new areas | Parts 1 to 9 and 12a to 12c built (`docs/v2/admin-redesign.md`) |

Where everything is written down: [`docs/README.md`](docs/README.md). How to test it and what is already covered: [`docs/report/test-report.md`](docs/report/test-report.md). The latest bug hunt: [`docs/report/bug-hunt-2026-12.md`](docs/report/bug-hunt-2026-12.md).

## Run it locally

Needs Node 20+ and Postgres 14+.

```bash
npm install
npm run agent:setup -- dev 3000   # creates roles, zinny_dev + zinny_dev_test, .env.local; pushes schema; seeds
npm run dev                       # http://localhost:3000/login
```

`agent:setup` connects as a Postgres superuser through `DATABASE_ADMIN_URL` (default `postgres://zinny_owner:zinny@localhost:5432/postgres`) and creates the two roles if missing: `zinny_owner` owns the tables, `zinny_app` is what the app uses, so row-level security always applies to it. Or fill in `.env` by hand from `.env.example` and run `npm run db:push && npm run db:seed`.

| Command | What it does |
|---|---|
| `npm run gen` | Rebuilds `src/generated/registry.ts` from `src/modules/*/index.ts` (runs before dev, build, test, typecheck, db:seed) |
| `npm run db:push` | Applies the schema (core + every module) and row-level security to the dev database |
| `npm run db:reset` | Drops everything in the dev database, then pushes. Use when push needs to ask about a rename |
| `npm run db:seed` | Demo University, then every module's seed |
| `npm run db:migrate` | Production: applies `drizzle/` migrations, then row-level security |
| `npm run check:ownership` | For module agents: fails on changes outside their ownership since `foundation-v1` |

The login page lists one-click demo accounts (password for all: `zinny123`). Demo accounts are shown in development only, or when `ZINNY_DEMO=1`. They sign in without a password, so never set `ZINNY_DEMO` on a deployment with real data.

| Account | What to look at |
|---|---|
| hema@demo.edu (HOD, Computer Science) | Pending batch switch from Kabir, faculty-expiry alert, Data Analytics with the three batches from PRD page 5 |
| riya@demo.edu (student) | Timetable → Next week: exactly the PRD page 6 example week |
| tara@demo.edu (student) | Data Analytics → pick Weekday evening to see the clash warning |
| vikram@demo.edu (visiting faculty) | Only his own batch and students |
| arun@demo.edu (Accounts & Fees) | Sales with GST invoice numbers |
| bharat@demo.edu (Board) | Read-only |
| sid@zinny.demo (Support Agent) | Enter support mode, then see the log |
| pallavi@demo.edu (parent) | Riya's week, read only |

## Tests

```bash
npm test                      # every test, against a separate test database that is reset on every run (about 10 minutes)
npm test -- tests/payments    # one folder
npm run typecheck && npm run lint
node scripts/demo-crawl.cjs   # with the app running: signs in as every demo role and opens every page it can reach
```

309 test files and about 3,700 tests, all against a real Postgres. They cover the page 3 matrix and custom roles, row-level security for every table (cross-institute reads and writes are refused by the database itself), support mode, the seat race, holds and late payments, clashes, the timetable, batch switching, imports, payments and invoices, fees, tests and grading, attendance, lessons and progress, certificates, notifications, the marketplace, the website connection, privacy, and the Zinny team panel. The full list, with how to check each flow by hand, is in [`docs/report/test-report.md`](docs/report/test-report.md).

## Finding code: the graph

The repository has a [graphify](https://pypi.org/project/graphifyy/) code graph (about 13,000 symbols and 62,000 links). It answers "where is X and what touches it" without reading whole files.

```bash
pip install "graphifyy[sql]"            # once per machine; the [sql] extra also reads the .sql files
npm run graph                           # builds or refreshes graphify-out/ (not committed, about a minute)
graphify query "batch timetable"
graphify explain "issueInvoice()"
graphify affected "gstFor()"
```

## Brand

Colours come straight from the logo: Zinny green `#0B5E4C`, gold `#D4A72A` and cream `#FAF6EA` (tokens in `src/app/globals.css`). Type is Lexend, a typeface designed to make reading easier. Logo files live in `public/brand/`: the mark, the wordmark in green and in cream (for dark backgrounds), and the full lockup.

The dashboard opens on the **Today board**: the day's classes laid out like a bell schedule, with a gold line for the current time. Under it: what needs you (switch requests, faculty about to expire, batches filling up, refunds), key numbers, and a seat map for every batch. Accounts staff, who don't see batches, get the month's collections on the board instead.

## How the code is laid out

```
src/db/schema.ts            Data model. Every university table has university_id.
src/db/policies.sql         Row-level security and grants, found by column: every table with university_id is isolated.
src/contracts/*             The module contracts: module, events, storage, mail, sms, payments, core shapes.
src/modules/<module>/       Sixteen modules, each registering into core through its index.ts (plus marketing, the landing page).
src/server/core/index.ts    The core API modules may use (contracts.md section 8).
src/server/registry.ts      What modules registered: slots, reports, jobs, handlers, seeds, transports.
src/server/authz/roles.ts   Roles → actions. Add a role here; nothing else changes.
src/server/authz/engine.ts  can(actor, action, target): role grants it AND scope contains target.
src/server/authz/menu.ts    The admin menu and the page 3 matrix.
src/server/tenant.ts        withTenant(): every request runs in a transaction locked to one university.
src/server/services/*       All business rules. Pages and actions only call these.
src/app/[uni]/admin         Admin panel (desktop and tablet).
src/app/[uni]/learn         Learner app (mobile first).
src/app/platform            Zinny team panel.
tests/                      Vitest, against a real Postgres.
```

### Rules for anyone adding features

1. Business rules go in `src/server/services`, never in pages.
2. Every service function calls `assertCan` (or `reach` for lists) before touching data, and runs inside `withTenant`.
3. Every change calls `audit(...)`.
4. `systemDb()` bypasses row-level security. Only sign-in, the Zinny team panel, webhook lookups and migrations may use it.
5. New table holding university data → add `university_id`; row-level security applies automatically.
6. New rule → new test.

## Payments

Without Razorpay keys the app uses a mock gateway with a "Pay (test mode)" button. To go live, set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`, and point a Razorpay webhook (`payment.captured`, `payment.failed`) at `/api/payments/razorpay`. The checkout widget on the learner checkout page is the next small task.

Invoice numbers look like `DEMO/26-27/00001`: a prefix of up to 4 characters, the Indian financial year, and a running number, which keeps them within GST's 16-character limit.

## Scheduled jobs

Call these with `Authorization: Bearer $CRON_SECRET` (Vercel Cron or any scheduler):

| Route | When | What |
|---|---|---|
| `GET /api/jobs/run?every=minute` | every minute | module jobs that run every minute |
| `GET /api/jobs/run?every=hour` | every hour | module jobs that run hourly |
| `GET /api/jobs/run?every=day` | once a day | releases lapsed seat holds, warns HODs about visiting faculty whose access ends before their batch, plus daily module jobs |
| `GET /api/jobs/events` | every minute | retries event deliveries that failed or were missed |

`vercel.json` schedules only the daily run (18:45 UTC, 00:15 in India), because Vercel's free Hobby plan refuses crons that run more than once a day; Vercel adds the `Authorization` header itself when `CRON_SECRET` is set. Schedule the minute and hour runs and `/api/jobs/events` with the production host's scheduler (or an external one). Events are still delivered right after each request; the minute route is only the safety net, but notification emails and texts go out only from the minute run.

## Recommended hosting

Vercel for the app, Neon or Supabase Postgres in the Mumbai region (ap-south-1). Use two database users exactly as above: the app user must not own the tables, or row-level security won't apply to it.
