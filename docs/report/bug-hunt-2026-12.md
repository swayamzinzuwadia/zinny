# Bug hunt, December 2026

**In one line:** 46 defects were found, 41 by reading the code and 5 by walking the running app as every demo role. 45 are fixed, each with a test that failed before the fix. One is open: a one-off page mismatch that could not be made to happen again.

| | Found | Fixed | Open |
|---|---|---|---|
| High | 6 | 6 | 0 |
| Medium | 17 | 17 | 0 |
| Low | 23 | 22 | 1 |
| **All** | **46** | **45** | **1** |

The work came in two passes. The hunt itself fixed 29 (26 Dec 2026). A second pass on 28 Dec 2026 fixed 16 of the 17 left open, after the owner decided the four that needed a product decision (section 3). Rows from the second pass are marked "Second pass" below.

Checks after the second pass: `npm test` 309 files and 3,680 tests, all passed; `npm run typecheck` clean; `npm run lint` 0 errors and 1,107 warnings, the recorded count.

## 1. How the hunt was run

1. **Six readers, six areas.** Each read one area of the code end to end, looking for wrong results rather than style: batches and classes; money; the core server; the API and identity; the learning modules; the platform and outreach. They only read; none changed a file.
2. **One ledger.** Every finding went into one list with its file and line, a severity and a way to show it.
3. **A failing test first.** For each finding, a test was written that shows the wrong behaviour, and it was run to see it fail. Only then was the code changed, and the test run again.
4. **Neighbours re-run.** After each fix the tests of that area were run, then the whole suite at the end.
5. **The running app.** The demo crawler (`scripts/demo-crawl.cjs`) signed in as each of the 12 demo accounts and opened every page it could reach, on a production build. What it found is in section 5.

Severity means: **high**, someone loses money, data or access, or is shown something badly wrong; **medium**, a wrong result that a person will notice and has to work around; **low**, a rough edge or a rare case.

## 2. Fixed (45)

Each row says what a person would have seen, what the fix does, and the test that now guards it.

### Money

| # | Severity | What went wrong | What the fix does | Test |
|---|---|---|---|---|
| B1 | High | A buyer who changed their cart while a checkout was open could still pay the first checkout. The money was taken and nothing was confirmed. | An order may now sit in more than one cart checkout. Starting a new checkout expires the old one but keeps its order links, so a payment on it is still matched. Paying twice tells finance instead of failing silently. | `tests/payments/bundles.test.ts` |
| B3 | Medium | A cart payment whose browser callback and webhook were both lost was never picked up. | The hourly check now also asks the gateway about unpaid cart checkouts and confirms the ones that were paid. | `tests/payments/bundles.test.ts` |
| B4 | Medium | Finance pages and the admin Home crashed once overdue dues or a day's collections passed ₹2.14 crore. | The totals are added as large numbers. | `tests/dailyflows/fees.test.ts`, `tests/dashboard-counts.test.ts` |
| B2 | Medium | A discount code limited to N uses could be used by more than N buyers checking out at the same moment. | The code is locked while each buyer is counted. The buyer who comes after the last use is told, and the seat held at the code's price is released. | `tests/marketplace/marketplace.test.ts` |
| B5 | Low | The buyer holding a code's last use lost it by pressing Buy again. | Their own unpaid checkout no longer counts against them. | `tests/marketplace/marketplace.test.ts` |
| C1 | High | A payment that arrived late crashed if the student had meanwhile asked to join another batch of the same course. The order stayed unpaid, and the hourly check stopped for every institute after it. | The late payment is recorded and marked for a full refund, the student and finance are told, and the request stays as it is. | `tests/core/seat-rules.test.ts` |
| C7 | Low | Buying recordings while a join request was waiting said "You already own this". | It says they have already asked to join. | `tests/core/seat-rules.test.ts` |
| B6 | Low | A refund made in the gateway's own dashboard for an order paid as part of a cart was not picked up. | Second pass. The refund is matched to the cart payment. With one order in the cart it goes to that order. A refund of the whole cart amount refunds every order in it. Any other amount cannot be split safely, so Accounts at each institute is told to record it by hand. | `tests/payments/bundles.test.ts` |

### Batches and classes

| # | Severity | What went wrong | What the fix does | Test |
|---|---|---|---|---|
| A1 | High | A student moved into a batch by staff was marked absent for every class held before they arrived. | The move is recorded as the day they joined, so earlier classes don't count against them. | `tests/live-classes/register.test.ts` |
| A3 | Medium | A batch switch could be approved into a batch that had since been closed or had ended. | The approval is refused with a clear reason and the student keeps their place. | `tests/enrolment.test.ts` |
| A6 | Low | The clash warning listed one-off classes from the past, which pushed out the ones still to come. | Past dates are left out. | `tests/schedule.test.ts` |
| A5 | Low | A learner's "Coming up" list showed today's classes after they had ended. | A class leaves the list at its end time, in the institute's time zone. | `tests/schedule.test.ts` |
| A2 | Medium | Changing a running batch's weekly timings left the attendance already taken attached to class times that no longer existed. | Second pass. Staff choose the day the new timings start. Classes before that day keep their times and their attendance. The day offered is today, or tomorrow if today's class has begun; a day that would leave a held class behind is refused. Students are told the day. | `tests/calendar/timings-from-a-date.test.ts` |
| A4 | Low | A class moved or added on a date outside the batch's dates was left out of attendance totals. | Second pass. Totals count each class by its own date, in the overview, the reports, the daily jobs and joining. | `tests/live-classes/live-fixes.test.ts` |
| A7 | Low | A visiting teacher's access end date, and an imported "paid on" date, assumed Indian time whatever the institute's time zone. | Second pass. Both are days in the institute's time zone. End dates already saved for an institute outside India are corrected by a fill-in in `src/db/backfill.sql`. | `tests/users.test.ts`, `tests/connect/import.test.ts` |
| G2 | Medium | The attendance download under Live classes → Attendance failed with a server error for everyone. | The page that builds the file now loads the app's core before the attendance code. A new test checks every download and upload address for the same mistake. | `tests/core/route-load-order.test.ts` |

### Access, privacy and security

| # | Severity | What went wrong | What the fix does | Test |
|---|---|---|---|---|
| C2 | Medium | In support mode a Zinny team member could make themselves Head of a department, which outlived the support session. | Refused, like every other way of giving yourself a role in support mode. | `tests/security/auth-support-mode.test.ts` |
| D1 | High | A learner warned that their account would be removed for inactivity was still removed after signing in, as the notice told them to. | Signing in is now recorded as activity. | `tests/security/auth-retention-signin.test.ts` |
| D4 | Medium | An admin's "Keep" on a flagged account was undone by the next daily run. | "Keep" counts as activity from that day. | `tests/security/auth-retention-signin.test.ts` |
| D6 | Low | Removing a flagged account by hand left the person signed in. | Their sessions end at once. | `tests/security/auth-retention-signout.test.ts` |
| D3 | Medium | "Download my data" gave a limited session (opened from a mobile code or a website link) the full email and mobile number. | They are masked for a limited session. | `tests/core/release-security.test.ts` |
| D2 | Medium | The sample institute website could be made to send its API key to another address, by a request that named that address as its host. | The key goes only to Zinny's own configured address. With none configured it works only on the developer's own machine. | `tests/connect/sample-website.test.ts` |
| F3 | Medium | A message someone had turned off was still sent if it was already waiting (held overnight, or waiting to retry). | The choice is checked again when the message goes out. Security messages still always go. | `tests/notifications-delivery/delivery.test.ts` |
| C3 | Medium | A custom role given "import people" or "link parents" could never do it: the last step needed a right that custom roles cannot hold. | Second pass. Those two rights now let a custom role create students and parents, and nothing else. Giving a staff role is still refused. | `tests/users.test.ts` |
| D5 | Medium | Codes sent to change a mobile number had no limit per network address, and Cancel reset the 30 second wait. | Second pass. They share the per-address limit the sign-in codes have, and the wait survives Cancel. | `tests/identity/profile.test.ts` |
| C6 | Low | The search rate limit trusted the first address in a header the caller controls. | Second pass. It reads the caller's address the way the session code does. | `tests/security/web-rate-limit.test.ts` |
| D7 | Low | Erasing a person left their name and email in old "asked to join" requests. | Second pass. Erasure clears them, and takes the name out of the notification staff were sent. | `tests/privacy/erasure.test.ts` |
| D8 | Low | If an institute's website used an email or mobile as its student reference, it was stored unmasked in the event log. | Second pass. A reference that looks like an email or a mobile is masked where it is logged. | `tests/connect/api.test.ts` |
| G4 | Low | Outside Vercel, a production server started without `APP_URL` ran, but three pages that build links failed. | Second pass. The server refuses to start without it, as it does without `AUTH_SECRET` and `CRON_SECRET`. Nothing changes on Vercel, where the address is known. | `tests/security/web-env.test.ts` |

### Learning

| # | Severity | What went wrong | What the fix does | Test |
|---|---|---|---|---|
| E1 | High | Replacing a lesson's file deleted the file a course copy sold on the marketplace was still using. | A file is deleted only when nothing else uses it. | `tests/content-progress/uploads.test.ts` |
| E2 | Medium | Giving more time on a test, or changing when it closes, didn't reach students already taking it. | Attempts in progress follow the new times. Finished ones are untouched. | `tests/assessments/attempts.test.ts` |
| E3 | Medium | Staff saw the wrong progress for people who bought recordings: live classes were counted against them, so a finished course showed as "completed offline". | Live classes are left out for the recorded batch, as they already are in the buyer's own view. | `tests/content-progress/staff.test.ts` |
| E9 | Low | A mistyped or cut-off link (an id that isn't an id) showed a server error. | It is "not found" in every service, through one rule in the core. | `tests/core/malformed-ids.test.ts` |
| E4 | Low | Challenge finishers who reached the target at the same instant were ranked by alphabet. | Second pass. They share the place, and the next student skips one: 1, 1, 3. | `tests/gamification/challenges.test.ts` |
| E5 | Low | Changing a required lesson to "live" didn't recount progress for people who bought recordings. | Second pass. Progress is recounted when a lesson becomes a live class or stops being one. | `tests/content-progress/learn.test.ts` |
| E6 | Low | A test inside a series could be started from a batch the series doesn't reach. | Second pass. Starting it is refused with the reason, and the announcement goes only to the series' batches. | `tests/assessments/attempts.test.ts` |
| E7 | Low | Reported as two uploads finishing at once deleting the file just stored. That case was already safe; the fault was the same upload finished twice (a double click or a retry), which deleted the stored file. | Second pass. Each finish stores the file under its own name, and only files nothing uses are deleted. | `tests/content-progress/uploads.test.ts` |
| E8 | Low | Reported as a certificate's issue date and a streak day worked out in UTC. Those two were already right; the faults were a certificate's revoked date and a badge's "New" flag. | Second pass. Both follow the institute's time zone. | `tests/certificates/issue.test.ts`, `tests/gamification/badges.test.ts` |

### Platform

| # | Severity | What went wrong | What the fix does | Test |
|---|---|---|---|---|
| F1 | High | A paying institute was frozen when its licence was renewed before the current term ended. | The term already paid for still counts until it ends. | `tests/onboarding/trial.test.ts` |
| F2 | Medium | An institute frozen at the end of its trial stayed frozen after the Zinny team gave it a licence. | The daily job unfreezes an institute that now has cover. A suspended institute is left alone. | `tests/onboarding/trial.test.ts` |
| F4 | Medium | The activity log skipped entries when paging: rows written in the same millisecond as the last one shown were lost. | Paging uses the exact stored time. | `tests/admin-areas/settings.test.ts` |
| F6 | Low | The public marketplace pages crashed on an address with the search word given twice. | The first value is used. | `tests/marketplace/public-pages.test.ts` |
| G1 | Low | On a phone the learner's home page ran 13 px past the edge of the screen. | The two columns can now shrink to the screen. | `tests/ui/page-checks.test.ts` |
| G3 | Low | Marketplace → Overview showed "Open the batch" to people who may see listings but not batches (Accounts & Fees, Board / Owner). The button led to an error page. | The button shows only to someone who may open that batch. | `tests/marketplace/area.test.ts` |
| F5 | Low | A teacher who had left stayed on the institute's public Faculty section. | Second pass. Someone with no active staff role comes off the public site. Website → Faculty profiles marks them "No longer on staff" and offers "Keep showing on website" for the ones the institute wants to keep. | `tests/website-builder/faculty-left.test.ts` |

Two more fixes, not counted in the 46:

- Paying for a Zinny plan was confirmed in two steps that were not tied together, so a failure between them could leave a licence without its payment. The licence, the payment and the order are now saved together or not at all (`tests/onboarding/plan-payment.test.ts`). It could only be reached with the test gateway.
- A cancelled invoice showed the day it was cancelled in UTC, which is a day early for anything cancelled before 5:30 am in India. It now shows the institute's day (`tests/payments/manual-invoices.test.ts`).

## 3. Open (1), and what was decided

| # | Severity | What is wrong | What was tried |
|---|---|---|---|
| G5 | Low | A class page logged one mismatch between the server's page and the browser's, once, for the faculty account on the development server. Nothing was wrong on screen. | Not reproduced. On 28 Dec 2026 five class pages were opened three times each as faculty on the development server with no console error, and it never showed on the production build. The page's parts that read the clock all get the time from the server. Look again only if it comes back. |

### Decisions the owner took

| # | Question | Decision |
|---|---|---|
| A2 | New batch timings: refuse once classes are held, or apply from a date? | From a chosen date. Classes before it keep their times and attendance. |
| C3 | May a custom role with "import people" or "link parents" create people? | Yes, students and parents only, never staff. |
| F5 | Should a teacher who left stay on the public Faculty section? | No, hidden, with a switch to keep someone showing. |
| E4 | How do challenge finishers who tie rank? | They share the place; the next one skips a place. |

### Found while fixing, not changed

These are smaller than the defects above and were outside what each fix set out to do.

| What | Where | Suggestion |
|---|---|---|
| A note staff typed when declining a join request is kept as written after the person is erased. | Join requests | Clear it in the erasure step if notes may name the person. |
| Imported orders already saved for an institute outside India keep the "paid on" time they were given. | Website import | A fill-in is possible but only matters once an institute outside India has imported orders. |
| Four screens format dates with India's time zone written in. | `src/app/[uni]/admin/settings/privacy/page.tsx`, `src/app/[uni]/profile/page.tsx`, the privacy components, `src/modules/marketplace/components/library.tsx` | Use the institute's time zone. No effect while every institute is in India. |
| A refund of part of a cart payment, made in the gateway's dashboard, is not split between the orders. | Payments | Accounts is told and records it by hand. Refunds made in Zinny are unaffected. |

## 4. Structure work

| Done | |
|---|---|
| `README.md` rewritten | It described the first milestone and twelve modules. It now describes what is built: sixteen modules, the v2 first release, fees, and what is in progress. |
| `docs/README.md` added | One index of every document, by what you want to know. |
| The code graph | Confirmed in use (`npm run graph`, graphify). The numbers in `CLAUDE.md` were out of date (about 6,000 symbols; it is about 13,000), and the `.sql` files were skipped without the `[sql]` extra. Both corrected. |
| One rule for bad ids | Ids that aren't ids are handled once in `withTenant`, instead of in each of several hundred lookups. |

| Noted, not changed | Why |
|---|---|
| `npm run check:ownership` has no entry for the lead | The check is for module agents; the lead and the integrator work across modules by design. `docs/plan/` is read-only. |
| Five starter images in `public/` | Listed in `src/server/site/paths.ts`; removing them needs that list and its test changed together. |
| `docs/handoff/` is about 300 MB of screenshots | Worth moving out of the repository (file storage, or Git LFS) when convenient. |
| Three database changes need a migration | `pay_bundle_orders` allows an order in more than one cart checkout. A new table, `batch_past_slots`, holds a batch's earlier weekly timings (A2). `site_faculty_profiles` has a new column, `keep_after_leaving` (F5). Deploys push the schema, so they ship; the integrator generates the migration files as usual. |
| A fill-in was added | `src/db/backfill.sql` corrects role end dates saved for institutes outside India (A7). It is safe to run any number of times. |
| A new event is not yet in the contracts document | Erasure now emits `user.erased`, which identity handles to clear join requests (D7). It is defined in `src/contracts/events.ts`; `docs/plan/contracts.md` is read-only here and still needs the entry. |

## 5. The running app

The crawler signs in as each demo account, follows every link it can reach from the menu and dashboard, and reports server errors, error pages, console errors and broken images. It only reads: it never submits a form.

It ran on a production build (`next build`, then `npm start` with demo accounts switched on) on 26 Dec 2026, and again on 28 Dec 2026 after the second pass. The table is the second run.

| Account | View | Pages opened | Result |
|---|---|---|---|
| Institute Admin | Desktop | 145 | Passed on the second walk (see below) |
| Board / Owner | Desktop | 76 | Passed |
| Accounts & Fees | Desktop | 35 | Passed |
| Head of Department | Desktop | 90 | Passed |
| Permanent faculty | Desktop | 42 | Passed |
| Visiting faculty | Desktop | 37 | Passed |
| Student (Riya) | Desktop and phone | 40 and 40 | Passed |
| Student (Kabir) | Desktop | 43 | Passed |
| Marketplace learner | Desktop and phone | 29 and 29 | Passed |
| Parent | Desktop and phone | 1 and 1 | Passed |
| Zinny Super Admin | Desktop | 220 | Passed |
| Zinny Support Agent | Desktop | 15 | Passed |
| **All** | | **843** | **Passed** |

Four things to know about this result:

- **The 28 Dec walk flagged two admin pages at first** (Website → Profile, and the institute's marketplace page), for two pictures that answered "not found" once. The cause was on this machine only: the build's saved copy of the institute's website still pointed at the demo institute as it was before the demo database was rebuilt that morning. The pictures loaded on the next request, and the admin account was walked again: all 145 pages passed.
- **The 26 Dec walk opened 837 pages.** Its first pass flagged five pages for one cause, a missing `APP_URL` on the local production run (G4, now fixed: the server refuses to start without it).
- **An earlier walk on the development server** is where G2, G3 and G5 were found. That server ran out of memory part-way, so its counts are not used here.
- **The Super Admin walk stopped at the 220-page limit**, so some Zinny team pages deep in the panel were not opened. The parent account has one page: their child's week of classes, read only.

Three course cover pictures on the public pages come from `i.ytimg.com`, which this machine's network blocks. The crawler reports those as warnings, not failures; they load on an open network.

Two screens changed by the second pass were also opened by hand in the browser: the Change timings sheet with its new "New timings start on" field, and Website → Faculty profiles.

## 6. Where the changes are

On branch `claude/tender-knuth-dpatnn`:

| Commit | What it holds |
|---|---|
| Bug hunt, part 1 | Seats, cart payments, large totals, support mode |
| Bug hunt, part 2 | Shared lesson files, licence cover, retention and privacy |
| Bug hunt, part 3 | Code limits, test deadlines, opt-outs, paging, bad links |
| Bug hunt, part 4 | The attendance download, the batch link, the learner home on a phone |
| Admin redesign, part 12d (five commits, merged) | The Courses work described in the test report |
| Reports and structure | This report, the test report, the test catalogue, the README and docs index |
| Second pass (24 commits, three of them merges) | The sixteen fixes of 28 Dec: batch timings from a chosen day, the Faculty section, cart refunds, `APP_URL`, plan payments, and the learning, identity and time zone fixes, and a cancelled invoice's day |
| Reports, second pass | The new tally in this report, the test report, the catalogue, the PDF and the films |
