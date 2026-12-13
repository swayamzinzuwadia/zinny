# v2-fees handoff

Fees for Zinny v2, the first thing after the first release (brief: `.claude/agents/v2-fees.md`). The owner's rule for this step: **everything is dynamic, and everything is editable from the super admin panel.** No fee number, list or schedule is written in code; each is a row the Super Admin changes in `/platform/fees`, and an institute changes its own where Zinny allows it.

Four parts, committed and pushed in small pieces on branch `v2/step-2-connect`, on top of the merged first release (`main` at `aac0518`). Each part had one fresh reviewer pass over its diff; what each found and what was done is in the "fixes from the review" commits.

| Part | Commits | What it is |
|---|---|---|
| 1 | `0a83f38` (service), `c18948c` (screens), review fixes `03a158e` | The rules as data: Zinny's own, each institute's, templates and concession types |
| 2 | `94b23bc`, review fixes `f9727be` | Fee plans: a course's or a batch's fee and its instalments |
| 3 | `8988372`, review fixes in `206cddf` and `db7041e` | Dues, concessions, the dues list, the student page, the learner's view |
| 4 | `206cddf`, review fixes `db7041e` | The daily reminders and late fees, "Needs you", the report, demo data |

The suite started at 204 files and 2,194 tests (the first release, green). It ends at **208 files and 2,247 tests, all passing**, with type check and lint clean.

## How to see it

`npm run cloud:setup -- lead 3100` (it seeds), then `npm run dev`. Every demo account's password is `zinny123`. Screenshots are in `docs/handoff/v2-fees/`.

| Sign in as | Do this | You see | Screenshot |
|---|---|---|---|
| zara@zinny.demo (Super Admin) | Plans and billing, Fees | Reminders, late fees, limits and what institutes may change, each saved on its own and described in a sentence; instalment templates with a parts editor; concession types; institutes with their own rules | `platform-fees.png`, `platform-fees-add-template.png` |
| | Choose an institute, Open its fee rules (or Fee rules on an institute's page) | For each group: Zinny's default or its own values. What the Super Admin sets there always counts and the institute can't change it | `platform-institute-rules.png` |
| asha@demo.edu (Institute Admin) or arun@demo.edu (Accounts) | Finance, Fees, Rules | What is in force and where it comes from; their own reminders and late fees where Zinny allows; the templates and concession types they can use | `institute-fee-rules.png` |
| | Finance, Fees, Plans, Add fee plan | Course, batch, fee (the course's price to start), GST as the institute charges it; instalments from a template or by hand, by days after the seat or (for one batch) on fixed dates, with the total and the limits as you type | `plan-new.png`, `plan-dates.png`, `plan-edit.png`, `plans.png` |
| | A course's Fees tab | Its plans, for every batch and for single batches | `course-fees-tab.png` |
| | Finance, Fees, Dues | Who owes what, overdue first; totals for overdue, this week and all owed; filters. Manage opens Record payment, Waive, Send reminder, Waive late fee; on a paid one, Open receipt and Undo payment | `dues.png`, `dues-manage.png`, `dues-paid-notice.png` |
| | A student's page (Riya Sharma), Fees | Each seat's instalments with the same actions, concessions, Give a concession, Set up fees for a seat older than its plan; the pill says what is due now, or what is still to come | `student-fees.png` |
| | Dashboard | "N fee instalments overdue" in Needs you | `dashboard-needs-you.png` |
| | Finance, Reports, Fees collected and outstanding | By batch and by month: collected, still owed, overdue, waived, concessions | `report.png` |
| riya@demo.edu (a student), on a phone | Home; My learning | "Fees due" for the next two weeks; "Fees" with every instalment | `learner-home.png`, `learner-fees.png` |

The demo has a three-part plan on Data Analytics and a fixed-date plan on one Python Basics batch, dues for their students, one student with two instalments overdue, one paid at the desk and one sibling concession. Late fees are off in Zinny's defaults; turn them on in `/platform/fees` (or for Demo Institute on its fee rules page) and run the daily job to see one charged: `GET /api/jobs/run?every=day` with `Authorization: Bearer $CRON_SECRET`.

## Built

**Part 1: the rules** (`src/server/services/fee-rules.ts`, exported from `@/server/core`; screens `src/app/platform/fees/**`, `src/app/[uni]/admin/finance/fees/rules/**`, shared parts `src/components/fees/**`)

- `fee_defaults` (one row): reminders (on, days before, on the day, every so many days after, at most how many), late fees (on, grace days, fixed or percent of what is overdue, once or every so many days, the most), limits (most instalments, smallest instalment, most a concession takes off), and which of reminders and late fees institutes may set.
- `fee_institute_rules`: an institute's own groups; empty is "Zinny's default". `set_by_zinny` names the groups the Super Admin set for it: those always count and the institute can't change them. Groups the institute set count while Zinny allows it. Limits only Zinny sets.
- `fee_templates` and `fee_concession_types`: Zinny-wide lists, added, edited, reordered, archived and restored in the panel.
- `feeRulesFor(universityId)` merges them. Every save is audited with before and after; a save that changes nothing logs nothing.
- Panel: "Fees" under Plans and billing, a Fees card and button on an institute's page, panel search words. Institute: Finance, Fees, Rules.
- `ActionForm` (`src/components/forms.tsx`) now keeps what was typed, and dropdowns' and pickers' values, when a save comes back with an error. React 19 emptied the form after every action before.

**Part 2: fee plans** (`src/modules/payments/fee-plans.ts`, table `pay_fee_plans`)

- A plan for a course (every batch) or one batch; the batch's wins. The fee before GST, the GST rate the institute charges (the course's, or none), instalments that add up to the fee.
- From a template (split exactly, rounding on the first instalment) or by hand; by days after the seat, or on fixed dates for one batch. Always within the limits in force. The template's name stays only while the instalments are its split.
- Changing or stopping a plan never changes dues already set. One live plan per course and per batch.

**Part 3: dues** (`src/modules/payments/fee-dues.ts`, tables `pay_fee_dues`, `pay_fee_concessions`)

- A seat in a course with a plan gets one due per instalment (`enrolment.confirmed`), copied from the plan. "Set up fees" on the student page does it for a seat given before the plan, counting from today. A seat an order paid for (checkout, the website) owes nothing: that price was the student's price. A seat removed from its batch has its dues not yet due on the day it ended waived.
- Record payment: a Course fees receipt (a manual invoice, paid) for the amount less any concession plus any late fee, with GST if the institute charges it today. Undo payment cancels the receipt and opens the instalment again; the receipt can't be edited, marked unpaid or cancelled on its own.
- Waive with a reason. Remind now, once a day per instalment, to a student who still belongs here.
- Concessions from Zinny's types, within the type's most, Zinny's limit for the seat and what is still owed; taken off the last instalments first; an instalment covered whole is waived.
- The dues list (Finance, Fees, Dues), the student page's instalments, the students list's "Fees due" filter and pills ("to come" for instalments not yet due), the learner's "Fees due" card and "Fees" section.

**Part 4: every day** (`src/modules/payments/fee-jobs.ts`, `fee-report.ts`)

- Daily job `payments.fee-dues`, per institute, by the rules in force that day: reminders on the schedule; late fees after the grace days, one charge per run at most, again only when the set days have passed since the last, never above the most. Turning late fees on or changing them never charges for days already past, and charges made keep their amount. Each instalment is handled in its own short transaction. Only students who still belong here are reminded or charged. Staff can waive a late fee; no more is charged on that instalment, nor on one a concession covers.
- "Needs you" row for overdue instalments; report "Fees collected and outstanding".
- Demo data in the payments seed.

## Not built (and why)

- **Paying online.** An institute's own payment gateway is part of white label (1C), per the brief. Students pay at the desk.
- **Credit notes and coupons.** Not in this step, per the brief.
- **A template part on "a day of a month".** Templates count days after the seat. A plan can use fixed dates instead, for one batch, which covers "the 10th of each month" for a cohort.
- **Paying part of an instalment.** A payment clears one instalment in full.
- **Taking a concession back.** A concession given stays; staff can waive or undo payments around it. Removing one needs a way to put the amounts back on instalments already settled.
- **Moving a student to another batch with a different plan.** Their dues stay as they were made (the enrolment keeps its id). Staff can waive and set up again if the fee changes.

## Contracts used / provided

- **Core API provided:** the fee rules functions above (`docs/plan/contracts.md`, "Added after the first release: fees").
- **Core tables added:** `fee_defaults`, `fee_institute_rules`, `fee_templates`, `fee_concession_types`; starting values in `src/db/backfill.sql`.
- **Events handled (payments):** `enrolment.confirmed` (make dues), `enrolment.ended` with reason `cancelled` (waive dues not yet due).
- **Slots registered (payments):** `adminCourseTabs` `fees` 600, `learnerHomeCards` `fees-due` 250, `learnerHubSections` `fees` 690, `dashboardCards` `fees-overdue` 705 (a "Needs you" row).
- **Job:** `payments.fee-dues` (daily). **Report:** `payments.fee-collection` (`finance.view`).
- **Admin menu:** Finance, Fees (`src/server/authz/menu.ts`). **Panel:** Plans and billing, Fees (`platform.finance`).
- **Script preload:** `scripts/server-only-stub.cjs` loads a `.css` import as empty, so the seed can load components that import a stylesheet.

## New packages

None.

## New environment variables

None.

## Requests for other owners

- **notifications-delivery:** fee reminders are notifications of kind `payments.fee_due_reminder`. They show in Zinny; whether they also go by email, SMS or WhatsApp follows that module's templates and preferences. A template for this kind would make them reach students outside the app.

## Known issues

- Reminders before and on a due date go on those days only; if the daily job doesn't run that day, that reminder isn't sent late. Reminders after the due date catch up.
- A late fee is charged at most once per run, so a day the job didn't run delays the next charge by a day.
- A lower "most" later doesn't take back late fees already charged above it; it stops further charges.
- Reminders go to the student only, not to a linked parent.
- The dues list shows the first 200 rows of a filter.
- `npx drizzle-kit push` is how the tables reach a database here; the integrator generates the migration for this step when it is merged into `main` (rule 7).

## The merge

`v2/step-2-connect` (fees, on top of the first release) was merged into `main` with a merge commit; `main` had nothing the branch lacked, so there were no conflicts.

**Migration** `drizzle/0013_v2_fees.sql`. It only adds: 7 tables (`fee_defaults`, `fee_institute_rules`, `fee_templates`, `fee_concession_types`, `pay_fee_plans`, `pay_fee_dues`, `pay_fee_concessions`), their keys, checks and indexes. No existing table is changed; nothing is dropped or renamed.

Checked on an empty database: every migration from `0000`, then `policies.sql` and `backfill.sql` (`src/db/migrate.ts`), then `npm run db:seed`. Every fee table has row-level security on; the app's role can't read the three Zinny-wide tables (they are read through the system connection, in core), and reads an institute's own rows under its row-level security. The backfill puts in Zinny's starting values: reminders on (3 days before, on the day, then weekly, at most 3), late fees off, limits (12 instalments, at least ₹1,000, concessions up to 100%), three templates and three concession types. The seed makes its 2 plans and 33 instalments. A second `drizzle-kit generate` finds nothing left to migrate.

**Checks on `main`:** type check and lint clean; **208 test files and 2,247 tests**: all pass, except one calendar test that ran across midnight and passed when run again (`tests/calendar/joining.test.ts`, a clash described by weekday; it depends on the day the run starts, and fails only when a run crosses midnight). `npm run build` compiles, with the static CSP check passing.

**What production needs.** A deploy on Vercel runs `scripts/deploy-db.ts` first: it pushes the schema, applies `policies.sql` and runs `backfill.sql`, which puts in Zinny's starting fee rules, templates and concession types. Nothing to run by hand.

- No new environment variable.
- No new cron entry: the daily job `payments.fee-dues` runs with the other daily jobs (`/api/jobs/run?every=day`).
- Late fees start off. The Super Admin turns them on, Zinny-wide or for one institute, in `/platform/fees`.
