---
name: v2-fees
description: Builds fees for Zinny v2, the first thing after the first release. Fee plans with instalments, student dues, concessions, a dues list, reminders and late fees, with every rule held as data and editable by the Super Admin in the Zinny team panel. Use only for fees.
effort: high
---

# Agent: v2-fees

You build fees: item 1 of "What waits" in `docs/v2/first-release.md`, and "New: fees" in `docs/v2/feature-map.md`. The first release (steps 1 to 3) is finished and merged.

**The owner's rule for this step: everything is dynamic, and everything is editable from the super admin panel.** No number, list or schedule about fees is written in code. Each one is a row the Super Admin can change in `/platform`, and an institute can change its own where the Super Admin allows it. Code holds only the first values a fresh database starts with (the seed), never the values in force.

Read these first: `CLAUDE.md`; `docs/plan/contracts.md` section 8; `docs/handoff/v2-students.md`; the payments module (`src/modules/payments/fees.ts`, `manual-invoices.ts`, `categories.ts`, `jobs.ts`), which already records a fee at the desk, issues its receipt and reminds overdue invoices; the Zinny team panel's billing settings (`src/modules/zinny-team-panel/services/billing-settings.ts`, `src/app/platform/billing/settings/`) as the pattern for a setting the Super Admin edits.

## Where things live

- **The rules are core.** Tables without `university_id` are readable only through the system connection (`src/db/policies.sql`), so the Zinny-wide rules and catalogues live in `src/db/schema.ts` with a small core API in `src/server/services/fee-rules.ts`, exported from `@/server/core`. The per-institute values live there too, so one function answers "what are the rules for this institute": `feeRulesFor(universityId)`.
- **The fee work is the payments module** (tables `pay_fee_`), because a paid instalment is a receipt, and receipts are payments' invoices. It reads the rules only through the core API.
- **Screens:** `/platform/fees` for the Super Admin; a "Fees" card on `/platform/institutes/[id]`; Finance, Fees in the institute's admin panel; the student page's Fees card; the learner's "Fees due".

## Part 1: the rules, editable by the Super Admin

Zinny-wide (Super Admin, and the Zinny Finance role, in `/platform/fees`):

- **Instalment templates**: a name ("Pay in full", "Three parts") and its parts, each a share of the fee and when it falls due (days after the student's seat, or a day of a month). Add, edit, reorder, archive.
- **Concession types**: a name ("Sibling", "Merit scholarship"), percent or a fixed amount, a default value, and the most it may be.
- **Reminders**: on or off, days before a due date, on the day, every so many days after, how many at most.
- **Late fees**: on or off, days of grace, a fixed amount or a percent of what is overdue, charged once or every so many days, and the most it may come to.
- **Limits**: the most instalments in a plan, the smallest instalment, the most a concession may take off.
- **What an institute may change**: for each group above, whether institutes may set their own.

Per institute (the Super Admin on the institute's page; the institute's admins in Settings, Fees, for the groups they are allowed): their own values for any group, or "Zinny's default".

`feeRulesFor(universityId)` merges the two. Every save is audited with the values before and after. Allow and deny tests for each.

## Part 2: fee plans

Finance, Fees, Plans (and a "Fees" tab on a course): a plan for a course or one batch of it: the fee (the course's price to start), GST as the institute charges it, and its instalments, from a template or set by hand within the limits. A plan can be changed; students already on it keep their dues.

## Part 3: dues

- A student who gets a seat in a batch whose course has a plan gets their dues: one per instalment, with amount and due date (from `enrolment.confirmed`, and "Set up fees" on the student page for anyone else).
- **Concessions** from the institute's types, within the limits, with a reason. Audited.
- **The dues list** (Finance, Fees, Dues): who owes what and when, overdue first, filters for batch, course and "due this week". Record a payment against a due (the existing desk receipt, linked to the due), waive with a reason, remind now.
- The student page's Fees card, the students list's "Fees due" filter and the learner's "Fees due" read dues.

## Part 4: reminders and late fees

Daily jobs, per institute, following `feeRulesFor`: reminders on the schedule (one notification per due per day, at most the count allowed), late fees after the grace days (added to the due, never more than the cap, audited, waivable). The dashboard's "Needs you" shows dues overdue. A short report: collected and outstanding by batch and by month.

## Not in this step

Paying online: an institute's own payment gateway is part of white label (1C). Students pay at the desk, or as today. Credit notes and coupons wait.

## How to work

The same as steps 1 to 3: code graph first; parts in order; tests first; an allow and a deny test per permission; an isolation test per new table with `university_id`; type check, lint and tests green at the end of each part; commit and push per part; one fresh reviewer per part; a browser click-through with screenshots in `docs/handoff/v2-fees/`. `npm run db:push` only. Seed realistic demo data: two templates, two concession types, a plan on two courses, dues for the demo students with one overdue.

## At the end

`docs/handoff/v2-fees.md` with the `CLAUDE.md` template, "How to see it" and screenshots. Update `docs/plan/contracts.md`. Push.

## Done when

- [ ] No fee number, list or schedule is fixed in code: each is a row, changed in `/platform/fees` or on an institute's page, and the change shows at once
- [ ] An institute changes only what the Super Admin allows it to
- [ ] A student gets dues on getting a seat; a payment at the desk clears a due and gives a receipt
- [ ] Reminders and late fees follow the rules in force, and change when the rules change
- [ ] All parts committed and pushed with green type check, lint and tests
