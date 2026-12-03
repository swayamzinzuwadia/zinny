# v2 first release: security review and merge

Steps 1 to 3 of the first release (`docs/handoff/v2-base.md`, `v2-connect.md`, `v2-students.md`) were reviewed together for security before the merge into `main`, on the owner's go-ahead. This file says what the review found, what was changed, and how the release was merged.

## The review

One fresh reviewer read the whole release (`origin/main..v2/step-2-connect`) as an attacker would: an institute's website key, a session one institute opened, a member of staff with a narrow role, a student, and another institute. Nothing was run during the review; every finding below was confirmed by a test before it was fixed.

| # | Finding | Severity | What was done |
|---|---|---|---|
| 1 | A mobile number confirmed in a session a website opened became a sign-in at other institutes. An institute's key could plant its own number on a login made for someone else's email, and use it later where that person became staff | High | A number somebody else put on a login is now tied to the institute that did it (`users.phone_bound_university_id`, `phone_bound_by`): staff typing it in, or the first visit in a website's session. It signs in only at that institute, and when a website set it, with learner roles only. The owner confirming a number from a full session makes it theirs everywhere. When the email's owner sets a first password (a reset, an invitation), no website may open the login on its own word any more, and a number a website tied to it is dropped |
| 2 | "Place all where suggested" seated students who paid an amount that isn't the fee | Medium | Place all leaves them in Arrivals with the reason; placing one by hand needs `finance.manage` |
| 3 | A website could tell whether an email already had a Zinny account, from where its sign-in link led | Medium | The API's answer stays the same either way; the guide no longer promises more than that, and says why an existing account is asked to sign in itself (`docs/v2/api.md`). See "Known issues" |
| 4 | A session a website opened could read account-wide details: the login's email and mobile, the person's requests to Zinny itself, their guardian's full name | Low to medium | Such a session sees the email and mobile masked, none of the person's Zinny-wide requests, and the guardian by first name |
| 5 | A website's link could keep opening a login after its owner claimed it | Low | Covered by 1 |
| 6 | A HOD of one of a student's departments could mark them as left for the whole institute | Low | Marking as left and bringing back need a say over every department the student is in. Editing details, a sign-in link and signing out still need one |
| 7 | The website could refill a record erased at the person's request, and an order could make them a student again | Low | Both are refused with `student_erased` (409), documented in the API guide |
| 8 | A website key holder can sign a visitor's browser into one of its students (a sign-in link opens on a visit) | Low | Not changed; see "Known issues" |
| 9 | "Sign out everywhere" told staff whether the student held a role elsewhere on Zinny | Low | One message whatever the answer |

Areas the reviewer found sound: keys (random, hashed, never logged, revoked at once, test keys roll everything back), isolation between institutes (every new table has `university_id` and row-level security), idempotency, sign-in links (hashed, single use, short-lived, emailed ones opened by a press), the step 3 staff actions, and the student's own first-visit actions.

Tests: `tests/core/release-security.test.ts`, one per fix.

## Known issues

- **3, partly.** The sign-in link still behaves differently for a login the website made (it opens) and for one that existed (it asks the person to sign in). A website that follows its own link from its server can tell the two apart. Each probe leaves a student record at its institute with the email it tried, which the institute's staff see. Closing it fully would mean every new student also signs in by hand the first time.
- **8.** A website's link opens on a visit, so whoever holds the key could put a link for one of its students on a page and sign a visitor into that student. Asking for a press on every link would add a step to every "Go to my classes" click. Emailed links already need the press.
- **1, for numbers already there.** A mobile number put on a login before this release isn't tied to anything: nothing records who typed it. Only numbers set from now on are tied.
- **9, partly.** For someone who is only a learner at the institute, "Sign out everywhere" still ends every session they have, marketplace ones included.

## The merge

`v2/step-2-connect` (which holds steps 1, 2 and 3) was merged into `main` with a merge commit; `main` had nothing the branch lacked, so there were no conflicts.

**Migration** `drizzle/0012_v2_first_release.sql`, generated once for the whole release. It only adds: 8 tables (`students`, `student_no_counters`, `api_keys`, `api_idempotency`, `sign_in_links`, `conn_courses`, `conn_orders`, `conn_events`), new columns on `orders`, `universities` and `users`, their indexes, keys and checks, and it lets `orders.batch_id` be empty (rule 12). Nothing is dropped or renamed.

Checked on an empty database: every migration from `0000`, then `policies.sql` and `backfill.sql` (`npm run db:migrate`), then `npm run db:seed`. Drizzle finds no difference for any table of this release. (It still reports its usual noise on older tables: expression indexes it always rebuilds and defaults it re-formats.)

**Checks on `main`:** type check and lint clean; **204 test files and 2,194 tests, all passing**; `npm run build` compiles.

**What production needs.** A deploy on Vercel runs `scripts/deploy-db.ts` first: it pushes the schema, applies `policies.sql` and runs `backfill.sql`, which gives every existing student their record and student ID. Nothing to run by hand.

- No new environment variable is required. Two optional ones, for a hosted database behind a pooler, are described in `.env.example`: `DATABASE_POOL_MAX` (3 on Vercel) and `DATABASE_PREPARE=0` (Supabase's port 6543).
- `vercel.json` now runs the functions in Mumbai (`bom1`, was Singapore), next to the database (`docs/v2/infrastructure.md`).
- No new scheduled job: the existing daily job also clears old sign-in links.
- To connect a website, an Institute Admin makes a key in Settings, Website connection, and follows `docs/v2/api.md`.
