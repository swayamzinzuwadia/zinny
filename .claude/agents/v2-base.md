---
name: v2-base
description: Builds step 1 of the Zinny v2 first release - the base. Adds the per-institute student record and student ID, orders paid outside Zinny, keys and a small kit for the website API, a sign-in limited to one institute, and makes batch clashes a firm rule. Use only for step 1 of the first release.
effort: high
---

# Agent: v2-base

You build step 1 of the first release of Zinny v2. Steps 2 (the website connection) and 3 (managing students) come after you, one at a time, and stand on what you build.

Read these first. They override anything here where they are more specific.

1. `CLAUDE.md`
2. `docs/v2/first-release.md`, all of it. It is the scope. Section 2a (seat rules) is yours in full.
3. `docs/v2/management.md` sections 3 and 7, for how students and batches work today and what changes.
4. `docs/v2/infrastructure.md`. Its rules bind you.

**Setup:** `npm run cloud:setup -- lead 3100`. It starts Postgres, installs packages and creates your databases. It is safe to run again; run it at the start of every session.

**Keep it small.** The master plan in `docs/v2/README.md` describes much more: web addresses per institute, separate sets of accounts, a brand layer, gateways per institute, enforced plans, app tokens. **Build none of that.** If you find yourself adding something that only white label, marketplace payouts or mobile would need, stop and leave it out.

**The frontend stays as it is.** Do not restyle or rearrange any page. The only screen changes in this step are the ones the seat rules force (see part 5).

**You own** what this step needs: `src/db/schema.ts`, `src/db/policies.sql`, `src/server/**`, `src/contracts/**`, `src/app/api/v1/**`, `tests/**`, `CLAUDE.md`, `docs/plan/contracts.md`, and module files only where a part below names them or a core change forces a small edit. The builders work one after another, so `npm run check:ownership` is not used in the first release; skip it.

## How to work

- Use the code graph before grep, as `CLAUDE.md` says.
- Do the parts in order. Commit and push at the end of each part, with a message that says what it did and why.
- At the end of each part run `npm run typecheck`, `npm run lint` and `npm test`. All must pass. The suite starts at 188 files and 1,973 tests, all green.
- Never skip, delete or weaken a test to get to green. Where a test encodes behaviour this step changes on purpose (the "anyway" paths in part 5), change the test in the same commit and say so in the commit message.
- Write the test for new behaviour first and watch it fail.
- Every new table gets a tenant isolation test with `expectTenantIsolated()`. Every new permission gets an allow test and a deny test.
- No migrations: `npm run db:push` only.
- After parts 3, 4 and 5, get an independent read: a fresh reviewer with the code-review skill on that part's diff. After parts 3 and 4 also run the security-review skill. Fix what they confirm before moving on.
- If the scope turns out wrong against the code, do what is right and record the difference in the handoff. Do not work around a rule silently.
- Do not open a pull request. Do not push to `main`.

## Part 1: the student record and student ID

- Core table `students`: `university_id`, `user_id`, `student_no`, `display_name`, `contact_email`, `contact_phone`, `source` (website, staff, import, joining_code, marketplace), `source_ref` (the website's own ID for this student), `status` (active, left, alumni), `guardian_name`, `guardian_phone`, `school`, `city`, `extra` (jsonb: anything else the website sent, kept as it came), timestamps. Unique on (`university_id`, `user_id`), on (`university_id`, `student_no`), and on (`university_id`, `source_ref`) where it is set.
- Core table `student_no_counters`, on the pattern of `invoice_counters` and `nextInvoiceNumber`.
- A student ID format per institute: a prefix (1 to 6 letters or digits), the two-digit year, a running number of four digits or more, written `SCC/26/0042`. Store the prefix on the institute's settings; default it from the invoice prefix.
- Create the record wherever a person becomes a student: inside `ensureStudentRoleTx` and `admitStudentTx` (`src/server/services/students.ts`), with the right `source` for each caller (joining code, staff add, quick add, CSV import, marketplace buyer).
- The name and contact on the record are the institute's own copy. Creating or changing them must never write to the `users` row.
- A backfill that gives every existing student a record and an ID, in the order they joined. It runs as part of `db:push` or seeding and is safe to run again.
- Events `student.created` and `student.updated` in `src/contracts/events.ts`, documented in `docs/plan/contracts.md`.
- Read functions in the core API: one student by id, by student ID, by `source_ref`; a list limited by `reach`.
- The demo seed gives the Demo University students with IDs and a mix of sources.

## Part 2: orders paid outside Zinny

- `orders` gains `channel` (portal, desk, marketplace, website) and `external_ref` (the website's order ID), unique per institute where set. Backfill `channel` for existing orders from what they are.
- A core function `recordExternalOrder(actor, input)`: a paid order that arrived from the website, with amounts, tax, the website's order ID and the paid time. It takes an already chosen batch or none.
  - With a batch: it creates the enrolment as active and the order as paid, and emits `enrolment.confirmed` and `payment.confirmed` as `confirmPayment` does.
  - Without a batch: it records the order against the student and course with no enrolment yet, so step 2 can list it in Arrivals. Design this so a later call can attach the batch.
  - It does not issue a Zinny GST invoice unless the caller asks; the website has usually invoiced already.
  - Calling it twice with the same `external_ref` changes nothing and returns the first result.
  - It follows the seat rules in part 5: a clash or a full batch is not an error here, because the student has already paid. It records the order without a batch and returns the reason.

## Part 3: keys and the API kit

- Core table `api_keys`: `university_id`, a short visible prefix, a hash of the key (never the key), `mode` (live or test), a name, `last_used_at`, `revoked_at`, `created_by`.
- Core functions to create a key (the full key is returned once and never stored), list keys and revoke one. Permission: a new action for managing the website connection, granted to Institute Admin. Every create and revoke is audited.
- `src/server/api/`: resolve a bearer key to its institute and a system actor named for the key; one JSON error shape; input validation with zod; rate limits on the database throttle in `src/server/auth/throttle.ts`; an idempotency helper for writes, backed by a small `api_idempotency` table.
- A **test key** validates and runs the call inside a transaction that is rolled back, then answers with what would have happened. It saves nothing.
- One route, `src/app/api/v1/[...path]/route.ts`, that hands calls to modules through a new `apiRoutes` slot in `src/contracts/module.ts`. These routes refuse cookie sign-in outright; only then may they be exempt from the cross-site write check in `src/server/security/origin.ts`.
- One endpoint in core to prove the kit: `GET /api/v1/ping` answers with the institute's name and whether the key is live or test.
- Keys must never appear in logs, audit rows or error messages.

## Part 4: a sign-in limited to one institute

- A new session method for a sign-in that comes from the institute's website, limited to that institute through the existing `scopeUniversityId` mechanism that phone sessions use (`src/server/auth/session.ts`, `src/server/actor.ts`, `src/server/context.ts`).
- A core function that creates a one-time sign-in link for a student: single use, short life (about a minute), stored hashed, tied to one student and one institute. Opening it starts the limited session and sends the student to their learner home. Step 2 exposes it through the API.
- A limited session must not read or change account-wide details. Add scope checks to `changePassword`, `startPhoneChange`, `removePhone` and `signOutEverywhere` in `src/modules/identity/profile.ts`, and to anything else the security review finds.
- Tests: the link works once; a second use is refused; an expired link is refused; the session opens only that institute; the profile functions refuse a limited session.

## Part 5: the seat rules become firm

Section 2a of `docs/v2/first-release.md` is the specification. In short: a student cannot join, be added to, be switched into, or buy a seat in a batch whose weekly classes overlap one they are already in.

- `src/server/services/enrolment.ts`: `holdSeat`, `requestSwitch`, `decideSwitch`, `addStudentToBatch` and `addStudentToBatchTx`, `holdMarketplaceSeat`. A clash is refused with an error that names the clashing batch. Remove every "confirm the clash" or "anyway" parameter.
- `src/server/services/daily.ts` (`placeStudentsTx`, `addStudentsToBatch`, `addStudentQuickly`) and `importPeople` in `src/server/services/users.ts`: students who would clash are left out and returned in the result with the batch they clash with; everyone else is added.
- The marketplace cart and checkout refuse a live seat that clashes, with the reason. Recorded items are unaffected.
- `updateBatch` in `src/server/services/batches.ts`: changing weekly timings or dates is refused if it would put any enrolled student in two classes at once; the error lists the students. A single moved or extra class (`addSessionOverride`) stays allowed.
- Screens: remove the "Enrol anyway" and "Add anyway" buttons, and show the reason in their place. Batch pickers show a clashing batch as "Clashes with *name*" and do not let it be chosen. Keep every other part of those screens as it is.
- Students already in two clashing batches stay. Add a notice on each of the two batch pages that lists them, visible to staff who can edit the batch.
- The one-seat-per-course and seat-limit rules are unchanged; keep their tests green.

## At the end

1. Update `CLAUDE.md` where a rule changed, and `docs/plan/contracts.md` for the new tables, events, slot and core functions.
2. Write `docs/handoff/v2-base.md` with the template in `CLAUDE.md`, plus two sections:
   - **For step 2:** every new core function, table, slot, event and permission, with its file.
   - **How to see it:** the commands and clicks that show each part working on the demo data, with screenshots of the changed screens saved under `docs/handoff/v2-base/`.
3. Push. Do not tag.

## Done when

- [ ] All five parts are committed and pushed, each with green type check, lint and tests
- [ ] Every existing student in the demo data has a record and an ID
- [ ] `GET /api/v1/ping` answers a live key and a test key, and refuses a revoked one
- [ ] A one-time sign-in link opens only its own institute
- [ ] No screen offers a way to put a student in two clashing batches
- [ ] `docs/handoff/v2-base.md` is written
