# Bug hunt, December 2026

**In one line:** 46 defects were found, 41 by reading the code and 5 by walking the running app as every demo role. 29 are fixed, each with a test that failed before the fix. 17 are open with a recommendation, and none of those is high.

| | Found | Fixed | Open |
|---|---|---|---|
| High | 6 | 6 | 0 |
| Medium | 17 | 14 | 3 |
| Low | 23 | 9 | 14 |
| **All** | **46** | **29** | **17** |

Checks after the fixes: `npm test` 306 files and 3,607 tests, all passed; `npm run typecheck` clean; `npm run lint` 0 errors and 1,107 warnings, the recorded count.

## 1. How the hunt was run

1. **Six readers, six areas.** Each read one area of the code end to end, looking for wrong results rather than style: batches and classes; money; the core server; the API and identity; the learning modules; the platform and outreach. They only read; none changed a file.
2. **One ledger.** Every finding went into one list with its file and line, a severity and a way to show it.
3. **A failing test first.** For each finding, a test was written that shows the wrong behaviour, and it was run to see it fail. Only then was the code changed, and the test run again.
4. **Neighbours re-run.** After each fix the tests of that area were run, then the whole suite at the end.
5. **The running app.** The demo crawler (`scripts/demo-crawl.cjs`) signed in as each of the 12 demo accounts and opened every page it could reach, on a production build. What it found is in section 5.

Severity means: **high**, someone loses money, data or access, or is shown something badly wrong; **medium**, a wrong result that a person will notice and has to work around; **low**, a rough edge or a rare case.

## 2. Fixed (29)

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

### Batches and classes

| # | Severity | What went wrong | What the fix does | Test |
|---|---|---|---|---|
| A1 | High | A student moved into a batch by staff was marked absent for every class held before they arrived. | The move is recorded as the day they joined, so earlier classes don't count against them. | `tests/live-classes/register.test.ts` |
| A3 | Medium | A batch switch could be approved into a batch that had since been closed or had ended. | The approval is refused with a clear reason and the student keeps their place. | `tests/enrolment.test.ts` |
| A6 | Low | The clash warning listed one-off classes from the past, which pushed out the ones still to come. | Past dates are left out. | `tests/schedule.test.ts` |
| A5 | Low | A learner's "Coming up" list showed today's classes after they had ended. | A class leaves the list at its end time, in the institute's time zone. | `tests/schedule.test.ts` |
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

### Learning

| # | Severity | What went wrong | What the fix does | Test |
|---|---|---|---|---|
| E1 | High | Replacing a lesson's file deleted the file a course copy sold on the marketplace was still using. | A file is deleted only when nothing else uses it. | `tests/content-progress/uploads.test.ts` |
| E2 | Medium | Giving more time on a test, or changing when it closes, didn't reach students already taking it. | Attempts in progress follow the new times. Finished ones are untouched. | `tests/assessments/attempts.test.ts` |
| E3 | Medium | Staff saw the wrong progress for people who bought recordings: live classes were counted against them, so a finished course showed as "completed offline". | Live classes are left out for the recorded batch, as they already are in the buyer's own view. | `tests/content-progress/staff.test.ts` |
| E9 | Low | A mistyped or cut-off link (an id that isn't an id) showed a server error. | It is "not found" in every service, through one rule in the core. | `tests/core/malformed-ids.test.ts` |

### Platform

| # | Severity | What went wrong | What the fix does | Test |
|---|---|---|---|---|
| F1 | High | A paying institute was frozen when its licence was renewed before the current term ended. | The term already paid for still counts until it ends. | `tests/onboarding/trial.test.ts` |
| F2 | Medium | An institute frozen at the end of its trial stayed frozen after the Zinny team gave it a licence. | The daily job unfreezes an institute that now has cover. A suspended institute is left alone. | `tests/onboarding/trial.test.ts` |
| F4 | Medium | The activity log skipped entries when paging: rows written in the same millisecond as the last one shown were lost. | Paging uses the exact stored time. | `tests/admin-areas/settings.test.ts` |
| F6 | Low | The public marketplace pages crashed on an address with the search word given twice. | The first value is used. | `tests/marketplace/public-pages.test.ts` |
| G1 | Low | On a phone the learner's home page ran 13 px past the edge of the screen. | The two columns can now shrink to the screen. | `tests/ui/page-checks.test.ts` |
| G3 | Low | Marketplace → Overview showed "Open the batch" to people who may see listings but not batches (Accounts & Fees, Board / Owner). The button led to an error page. | The button shows only to someone who may open that batch. | `tests/marketplace/area.test.ts` |

## 3. Open (17)

None is high. They are listed with the reason they were left and what I recommend.

### Needs a product decision

| # | Severity | What is wrong | Why it was left | Recommendation |
|---|---|---|---|---|
| A2 | Medium | Changing a running batch's weekly timings leaves the attendance already taken attached to class times that no longer exist. | Two valid designs: refuse the change once classes have been held, or apply new timings from a date. | Apply from a date ("effective from"), and keep the old timings for the past. |
| C3 | Medium | A custom role given "import people" or "link parents" can never do it: the last step needs a right that custom roles cannot hold. | Widening it carelessly would let a custom role create staff. | Let these two rights give the student and parent roles only, never a staff role. |
| F5 | Low | A teacher who has left stays on the institute's public Faculty section. | The section may be a deliberate, hand-picked list. | Hide people with no active role, with a switch to keep them. |
| E4 | Low | Challenge finishers who reach the target at the same instant are ranked by alphabet. | Needs a stated tie rule. | Share the rank. |

### Small and clear, not yet done

| # | Severity | What is wrong | Recommendation |
|---|---|---|---|
| D5 | Medium | Codes sent to change a mobile number have no limit per network address, and Cancel resets the 30 second wait. | Add the same per-address limit the sign-in codes have; keep the wait across Cancel. |
| A7 | Low | A visiting teacher's access end date, and an imported "paid on" date, assume Indian time whatever the institute's time zone. | Build the date in the institute's time zone. No effect while every institute is in India. |
| E8 | Low | Two dates (a certificate's issue date on one page, a streak day) are worked out in UTC. | Use the institute's time zone. |
| A4 | Low | A class moved to a date outside the batch's dates is left out of attendance totals. | Count by the class's own date. |
| B6 | Low | A refund made in the gateway's own dashboard for an order paid as part of a cart is not picked up. | Match the refund to the cart payment's orders. Refunds made in Zinny are unaffected. |
| C6 | Low | The search rate limit trusts the first address in a header the caller controls. | Read the address the way the session code already does. |
| D7 | Low | Erasing a person leaves their name and email in old "asked to join" requests. | Clear them in the erasure step. |
| D8 | Low | If an institute's website uses an email or mobile as its student reference, it is stored unmasked in the event log. | Mask references that look like an email or a mobile. |
| E5 | Low | Changing a required lesson to "live" doesn't recount progress for people who bought recordings. | Recount when a lesson's kind changes. |
| E6 | Low | A test inside a series can be started from a batch the series doesn't reach. | Check the series' batches when starting the test. |
| E7 | Low | Two uploads finishing at the same moment for one lesson can delete the file just stored. | Lock the lesson while an upload finishes. |
| G4 | Low | Outside Vercel, a production server started without `APP_URL` runs, but three pages that build links fail (Website → Connection, Settings → Sign-in and joining, and the Share joining code sheet). On Vercel the address is known, so this does not happen there. | Add `APP_URL` to the settings the server refuses to start without, next to `AUTH_SECRET` and `CRON_SECRET`. |
| G5 | Low | A class page logged one mismatch between the server's page and the browser's, once, for the faculty account on the development server. It did not show again on the production build. | Not tracked down. Look at it if it shows again; nothing was wrong on screen. |

One more note, not counted: paying for a Zinny plan is confirmed in two steps that are not tied together. It can only be reached with the test gateway today. Tie them before real plan payments go live.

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
| One database change needs a migration | `pay_bundle_orders` now allows an order in more than one cart checkout. Deploys push the schema, so it ships; the integrator generates the migration file as usual. |

## 5. The running app

The crawler signs in as each demo account, follows every link it can reach from the menu and dashboard, and reports server errors, error pages, console errors and broken images. It only reads: it never submits a form.

It ran on a production build (`next build`, then `npm start` with demo accounts switched on) on 26 Dec 2026.

| Account | View | Pages opened | Result |
|---|---|---|---|
| Institute Admin | Desktop | 143 | Passed |
| Board / Owner | Desktop | 76 | Passed |
| Accounts & Fees | Desktop | 35 | Passed |
| Head of Department | Desktop | 88 | Passed |
| Permanent faculty | Desktop | 41 | Passed |
| Visiting faculty | Desktop | 36 | Passed |
| Student (Riya) | Desktop and phone | 40 and 40 | Passed |
| Student (Kabir) | Desktop | 43 | Passed |
| Marketplace learner | Desktop and phone | 29 and 29 | Passed |
| Parent | Desktop and phone | 1 and 1 | Passed |
| Zinny Super Admin | Desktop | 220 | Passed |
| Zinny Support Agent | Desktop | 15 | Passed |
| **All** | | **837** | **Passed** |

Three things to know about this result:

- **The first pass flagged five pages**, all for the admin and Head of Department accounts, and all for one cause: my local production run had no `APP_URL` set (G4 above). With it set, the two accounts were walked again and all 231 of their pages passed.
- **An earlier walk on the development server** is where G2, G3 and G5 were found. That server ran out of memory part-way, so its counts are not used here.
- **The Super Admin walk stopped at the 220-page limit**, so some Zinny team pages deep in the panel were not opened. The parent account has one page: their child's week of classes, read only.

Three course cover pictures on the public pages come from `i.ytimg.com`, which this machine's network blocks. The crawler reports those as warnings, not failures; they load on an open network.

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
