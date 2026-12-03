# v2-connect handoff

Step 2 of the Zinny v2 first release: the website connection. Four parts, on branch `v2/step-2-connect`, committed and pushed in small pieces.

| Part | Commits | What it is |
|---|---|---|
| 1 and 2 | `859f010`, `30a7ecf`, then the review fixes `a17a22a` | The four API calls, courses that match themselves, and the API guide |
| 3 | `74ec444`, `ca794cd` | Arrivals and the Website connection settings page |
| 4 | `ca794cd`, `1f9b307` | The student's first visit, and the CSV import columns |
| Review of 3 and 4 | `88cbafa`, then this handoff | Fixes, screenshots, contracts |

The suite started at 195 files and 2,081 tests, green. It ends at **199 files and 2,145 tests, all passing**, with type check and lint clean.

## Built

**Part 1: the four calls** (`src/modules/connect/api.ts`, registered through the `apiRoutes` slot)

- `PUT /api/v1/students/{ref}`: creates the login if the email is new, the student record and the student ID. Sending again changes the institute's copy only. An existing login is never changed, and the answer is the same whether or not the email already had a Zinny account.
- `PUT /api/v1/orders/{ref}`: finds or records the website's course, then records the order through core and answers `placed` or `waiting` with one reason and a sentence.
- `GET /api/v1/courses`: published courses with open batches, fee, timings and seats left.
- `POST /api/v1/students/{ref}/sign-in-link`: the one-time link from step 1.
- Every write is safe to repeat by its own ID and takes an `Idempotency-Key`. A test key runs the call, answers as a live key would, and saves nothing.
- `docs/v2/api.md`: each call with a request, an answer and its errors, `curl` examples, a PHP example, and how to add the "Go to my classes" button.

**Part 2: courses that match themselves**

- `conn_courses`: a website course appears the first time an order names it. Staff choose "Put in *batch*" or "Ask me each time". A new one is shown in gold until someone chooses.
- `conn_events`: one sentence per thing that arrived, kept 90 days. No personal details are stored: the sentence holds `{student}` where the name goes, filled in from the student record when shown, and the payload is masked.
- `conn_orders`: each order as the website sent it (see "Decisions").
- The rule: a student is placed only when the course is matched to a batch, the amount paid equals the fee, the batch has a free seat and does not clash. Anything else waits with one reason: not matched, amount differs, batch full, or clashes with a named batch (and core's two rarer ones: the batch has closed, or they already study the course).

**Part 3: Arrivals and the settings page**

- `/[uni]/admin/arrivals`: the board with one sentence, a card per student, the suggested batch with its seats as dots and the student's seat in gold, the reason on gold cards, "Place in *batch*", "Choose another batch" and "Place all where suggested". In the list of batches, one that is full or clashes is shown with the reason and can't be chosen.
- A menu entry with a count, and a row in the dashboard's "Needs you".
- `/[uni]/admin/settings/website`: the board with the line and when Zinny last heard from the website, three steps (Key, Courses, Button), the website's courses with their two choices (choosing saves at once), what arrived as sentences, and keys. A key is shown once.
- Demo data: three website courses and six students, so Arrivals shows every reason.

**Part 4: the first visit, and loading earlier students**

- The first visit is shown by the learner layout in place of every learner page until it is done, so it can't be stepped around (`/[uni]/learn/welcome` is its address). The institute's name, the first class, then: confirm the mobile with a code, and read and accept how details are used. A student under 18 names a guardian and goes through privacy's existing flow.
- Afterwards the student can sign in to Zinny directly.
- CSV import: optional `website_id`, and one order per student (`order_course`, `order_amount`, `order_paid_on`, `order_id`). With a batch of that course chosen for the file the student gets their seat with the order; otherwise they wait in Arrivals.

## Not built (and why)

All left out on purpose; the brief and `docs/v2/first-release.md` put them later.

- No messages back to the website, no gateway listener, no reconciliation or merge tools, no field mapping, no sandbox institute, no WordPress plugin.
- **No refund or "refunded on the website" mark** for a website order. A student who paid twice for a course shows in Arrivals with "already studies it; refund this order on your website" and stays there. Step 3 may add a way to close such an order.
- **The website's own address** is not known to Zinny, so the screens say "your website" where the mock-ups show a domain.
- **The code is not sent by itself** when the first visit opens. The student taps "Send me the code" once. Sending an SMS every time a page is drawn would send one on every reload.
- **The website session is not turned into a full one** after the first visit. The student can sign in directly from then on; the session the link opened stays limited to the institute for its 12 hours.

## Contracts used / provided

Documented in `docs/plan/contracts.md`: section 3 (the dashboard key), "Added in v2 first release, step 2" in section 8, sections 9 and 10, and the route table at the end of section 11.

Provided:

- Routes: the four calls above.
- Slot: `dashboardCards` key `arrivals` (order 50), with a `needsYou` row.
- Job: `connect.prune`, daily, clears sentences older than 90 days.
- Core additions (all small, all in `@/server/core`): `recordExternalOrderTx`, `placeExternalOrderTx`, `createSignInLinkTx` (the step 1 functions inside a caller's transaction), `ensureStudentRoleTx` takes `sourceRef` and `details`, `upsertPerson`, `seatsTaken`, `lockStudentSeatsTx`, `firmClashesTx`, `describeSlots`, `weeklyClashes`, `allowWebsiteSignInTx`, `firstVisitState`, `completeFirstVisit`.
- Core columns: `students.website_sign_in` and `students.welcomed_at`.
- `redeemSignInLink` has a new answer, `sign_in_first`.

Used: `withTenant`, `audit`, `assertCan`, `reach`, `can`, the API kit (`parse`, `ApiError`), `createApiKey` / `listApiKeys` / `revokeApiKey`, `updateStudentTx`, `scheduledBatches`, `findClashes`, `studentTimetable`, `universityLite`, `todayFor`, `gstEnabledFor`. No events are emitted by the module itself; core's `student.created`, `student.updated`, `payment.confirmed` and `enrolment.confirmed` go out as before.

## New packages

None.

## New environment variables

None (`src/modules/connect/ENV.md`).

## Requests for other owners

Changes I made outside my own folders. Each is small and named; please keep them when you next touch the file.

- **core, `src/server/auth/sign-in-links.ts` and `src/app/enter/[token]/route.ts`:** a link starts a session only when `students.website_sign_in` is on. Otherwise the browser is sent to `/login`.
- **core, `src/server/authz/menu.ts`, `capabilities.ts`, `src/components/sidebar-nav.tsx`, `admin-nav.tsx`, `src/app/[uni]/admin/layout.tsx`:** the Arrivals section with its count, and "Website connection" under Settings. Arrivals is left out of the roles grid, as Marketplace is, because it has no abilities of its own.
- **core, `src/app/[uni]/learn/layout.tsx`:** shows the first visit while it is due.
- **core, `src/server/services/users.ts`:** the import's new columns. `src/app/[uni]/admin/users/import/page.tsx` and `src/app/[uni]/admin/actions.ts` describe and report them.
- **core, `src/contracts/module.ts` and `docs/plan/ownership.json`:** the module id `connect` and its ownership entry. A test ties the two lists together, so the entry was needed for the suite to pass.
- **identity, `src/modules/identity/profile.ts`:** `assertMaySetPhoneTx`. A session a website's link opened may give a login its first mobile number only when the login has no number and no password and the website made it. Every other limited session is refused as before.
- **privacy, `src/modules/privacy/services/consents.ts`:** `recordFirstVisitConsents`, which writes the institute's own two consent rows. **`children.ts`:** the age question is allowed from a website session only while the first visit is due and the login has no password.
- **data-console:** `conn_courses`, `conn_orders` and `conn_events` should be read-only there. Editing `conn_orders.order_id` by hand would detach an order from its Arrivals card.
- **notifications-delivery:** the flaky test noted in the step 1 handoff is unchanged. It did not fail in this step's runs.
- **integrator:** the schema changed: three tables and one enum in `src/modules/connect/schema.ts`, two columns on `students`. Generate the migration after merging. Existing students get `website_sign_in = false` and `welcomed_at = null`, which is right: see "Known issues" for what that means for an institute that already has website IDs on its students.

## Known issues

- **An order for a course with no Zinny course is not in Sales until it is placed.** It is held in `conn_orders` and shows in Arrivals. See "Decisions" for why.
- **A student whose login already existed must sign in themselves once.** The website's link leads them to Zinny's sign-in page until they have done the first visit from a full session (a password). After a sign-in with a mobile code the visit counts as done, but the link stays closed, because a number on a login may have been typed by staff. This is the safe side; it costs those students one extra sign-in each time until they use a password once.
- **A login made by one institute's website can't be opened by a second institute's link.** If the same email signs up on two institutes' websites, the second institute's button leads to sign-in. A student with no password yet has to finish the first institute's first visit, or use "Forgot password".
- **Signing in directly with a code needs the institute's "sign in with a mobile number" switched on** (Users, Invitations; off by default because SMS costs money). Where it is off, the first visit tells the student to set a password with "Forgot password".
- **A number staff typed counts as confirmed.** A login the CSV import makes with a `phone` already has that number, so the first visit shows step 1 as done. This is how v1 already treats numbers typed by staff.
- **For a HOD, the menu count is worked out the long way** (the same reading as the Arrivals page) on every admin page, because which arrivals are theirs depends on the suggested batch. Fine for tens of arrivals; worth a cheaper count if an institute ever has hundreds waiting.
- **The paid date in the import is taken as noon India time**, as `access_ends` already is in that file, not the institute's own time zone.
- **A key's actor has Institute Admin rights** (step 1's note). The four routes are narrow, and the calls that make logins or record money refuse a person in a limited session.
- **"Place all" asks with the browser's own confirm box**, as v1's other confirmations do.
- **Existing students with a website ID** (if any exist before this ships) will meet the first visit the next time they open the learner app. In the demo, the seed marks those as done.

## Decisions the brief did not cover

- **An order for an unmatched course is held by the connection, not recorded in core.** A Zinny order must name a Zinny course (`orders.course_id` is not null), and an unmatched website course has none. Making that column nullable would have touched every screen and report that joins orders to courses, in other modules. So the order waits in `conn_orders` and becomes a Zinny order in the same transaction that gives it its seat. An order for a matched course is recorded in core at once, seat or no seat.
- **A third table, `conn_orders`,** beyond the two the brief names. It is what ties an Arrivals card to the website's course name, and where an unmatched order waits.
- **"The amount equals the fee"** means the course's fee equals the amount paid, or the amount paid minus the tax sent. Some websites charge the fee with tax inside it. A course with no fee set in Zinny is never a mismatch.
- **Matching a course does not place the students already waiting for it.** The matched batch becomes their suggestion, and "Place all where suggested" places them. Nobody is moved without a person pressing a button.
- **"Ask me each time" remembers the last batch used.** The next student of that website course is suggested the batch staff chose last time, so there is still nothing to type.
- **Reasons in Arrivals are worked out when the page is read**, not stored, so a card never shows a reason that is no longer true.
- **A HOD sees their department's arrivals, without amounts.** Admins see everything. An order with no course and no suggestion yet is the admin's alone.
- **No invitation email for a website student.** They come in through the website's button.
- **A new login gets no mobile number from the API.** The number sits on the institute's record until the student confirms it with a code.
- **Website IDs** (student, order, course) are letters, digits and `. _ : @ -`, up to 100, with no spaces.
- **A test order for a student who was only sent with a test key** answers as it would for a student who has just signed up, and says so in a `note`. A live key answers `student_not_found`.
- **Refused calls are kept as sentences, at most 50 an hour per institute**, without the student's ID (some websites use the email as the ID). An order's number is kept.
- **The first visit applies to any student with a website ID**, whatever way they first came in, and never to someone viewing as the student.

## How the work was checked

- Tests first for new behaviour where the baseline run allowed it; type check, lint and the full suite at the end of the work on each part's services.
- Parts 1 and 2 were read by one fresh reviewer (code and security together), parts 3 and 4 by another. Neither ran tests. The code-review and security-review skills were not used: a reviewer started through them runs the suite against the shared test database, as step 1 found, so each review was a diff read by a fresh agent with a written brief.
- What the first review found and what was done (`a17a22a`):
  - Fixed: a key could send any email, ask for its link, and open a session on an account somebody already had. This is what `website_sign_in` closes.
  - Fixed: a student's name could reach `conn_events` through one of core's notes; two calls at once for one student could make two role rows or fail; odd characters in IDs and text.
- What the second review found and what was done (`88cbafa`):
  - Fixed: the age question was open to a website session for a login whose owner had set a password; a HOD could read both amounts in one reason sentence; an import into a closed batch left its order waiting beside a seat given another way; the first visit could be dropped by a failed timetable read.
  - Not changed, recorded under "Known issues": the HOD's count, the import's time zone, a staff-typed number counting as confirmed.
- Clicked through in a browser at 1440 wide, and the first visit at 390 wide, with no page errors. The transcript is under "How to see it".
- Tests changed on purpose, each named in its commit: `tests/core/core-api.test.ts` (the facade list gained names), `tests/core/sign-in-links.test.ts` (its helper marks its student as one the website made), `tests/authz.test.ts` (ten menu sections; Website connection under Settings).
- This session was cut once by the usage limit, between the first and second review of parts 3 and 4. Nothing was lost; the environment was set up again and the work carried on.

## For step 3

Everything is exported from `@/server/core` unless a path says otherwise.

- **Students list filter "waiting for a seat":** `listArrivals(actor)` in `src/modules/connect/arrivals.ts` gives each waiting student with their record id (`arrival.student.id`). Step 3 is core, so it should not import the module: the same set is `orders` with `channel = 'website'`, `status = 'paid'`, `enrolment_id is null`, plus `conn_orders` with `order_id is null` (step 3 may need a small core read for the second).
- **"Where they came from":** `students.source` and `students.source_ref`. A staff-added student later sent by the website keeps `source = 'staff'` and gains the website ID.
- **Send a sign-in link from the student page:** `createSignInLink` is for the website's key only, by design. A link sent by staff needs its own decision; note that a link opens nothing unless `students.website_sign_in` is on.
- **Editing a student's website ID:** `updateStudent` accepts `sourceRef`. Leave `website_sign_in` alone when you do; never turn it on for a login that already existed.
- **Remove from a batch / mark as left:** a student marked left has no first visit and no sign-in link (`student_left`). An order whose enrolment is later ended still answers "placed" to the website if the same order is sent again.
- **What has happened (the student page's list):** `conn_events` rows carry `student_id`; `listHeard` reads them for the settings page. Sign-in link use is kind `link`, one row per student, the latest.
- **The first visit's state:** `students.welcomed_at`; `firstVisitState(actor)` for the student's own.
- **Student ID format in Settings:** the Website connection page is at `/[uni]/admin/settings/website`; the settings hub lists it.

## How to see it

```bash
npm run cloud:setup -- lead 3100   # or: npm install && npm run agent:setup -- lead 3100
npm run db:reset && npm run db:seed
npm run dev                        # http://localhost:3100
```

Sign in from `/login` as Asha (Institute Admin) with the demo button.

**1. What is already there.** The dashboard's "Needs you" says "6 students are waiting for a seat". Arrivals is in the menu with a gold 6.

| Click | You see | Screenshot |
|---|---|---|
| Dashboard | The row "6 students are waiting for a seat", "Place students" | `v2-connect/1-dashboard-needs-you.png` |
| Arrivals | The board, six cards, gold where a person is needed | `2-arrivals.png` |
| "Choose another batch" on Pooja Desai | The list unfolds under the button | `3-arrivals-choose-another.png` |
| Aditi Rao's card | Her only batch clashes, is named, and can't be chosen | `4-arrivals-clash-cannot-be-chosen.png` |
| Settings, Website connection | The board, three steps, courses, sentences | `5-website-connection.png` |

**2. Make a key.** On Website connection, under Keys, press "Make the key" (once as a live key, once as a test key). Each is shown once; copy it. Screenshot: `6-website-key-shown-once.png` (the key in the picture is masked after its first letters, and was revoked).

**3. A student from a `curl` call to a seat.** With the two keys in `$TEST` and `$LIVE`:

```bash
Z=http://localhost:3100/api/v1

# A test key says what would happen and saves nothing.
curl -X PUT $Z/students/2001 -H "Authorization: Bearer $TEST" -H "Content-Type: application/json" \
  -d '{"name":"Riya Shah","email":"riya.shah@example.com","mobile":"+919820011127"}'
# 200 {"data":{"ref":"2001","student_id":"DEMO/26/0020","created":true,"name":"Riya Shah","status":"active"},"mode":"test"}
curl -X PUT $Z/orders/WC-30001 -H "Authorization: Bearer $TEST" -H "Content-Type: application/json" \
  -d '{"student_ref":"2001","course_id":"501","course_name":"Python Basics (Weekend)","amount_paise":400000,"paid_at":"2026-12-02T10:15:00+05:30"}'
# 200 {"data":{…,"status":"waiting","waiting":{"reason":"not_matched",…},"note":"There is no student 2001 yet, because a test key saves nothing. …"},"mode":"test"}

# The same two calls with the live key.
curl -X PUT $Z/students/2001 -H "Authorization: Bearer $LIVE" -H "Content-Type: application/json" \
  -d '{"name":"Riya Shah","email":"riya.shah@example.com","mobile":"+919820011127","guardian_name":"Meena Shah","city":"Mumbai"}'
# 200 {"data":{"ref":"2001","student_id":"DEMO/26/0020","created":true,"name":"Riya Shah","status":"active"},"mode":"live"}
curl -X PUT $Z/orders/WC-30001 -H "Authorization: Bearer $LIVE" -H "Content-Type: application/json" -H "Idempotency-Key: WC-30001-1" \
  -d '{"student_ref":"2001","course_id":"501","course_name":"Python Basics (Weekend)","amount_paise":400000,"payment_ref":"pay_Nx81kQ2","paid_at":"2026-12-02T10:15:00+05:30"}'
# 200 {"data":{"ref":"WC-30001","created":true,"status":"waiting","message":"Riya Shah is waiting in Arrivals. Python Basics (Weekend) isn't matched to a batch yet.",…},"mode":"live"}
```

| Then | You see | Screenshot |
|---|---|---|
| Reload Website connection | "Python Basics (Weekend)" has appeared by itself, in gold: "New. First order …" | `7-website-new-course-appeared.png` |
| Choose "Put in Python Basics, Weekend" for it | "Saved. Students who buy this course go into that batch." | |
| Send a second student and order (`2002`, `WC-30002`, same course, ₹4,000) | `"status":"placed","message":"Arjun Mehta is placed in Python Basics, Weekend."` | |
| Send `WC-30002` again | The same answer with `"created":false`; nothing changes | |
| Arrivals | Riya waits with the matched batch suggested and her seat in gold | `8-arrivals-riya-waiting.png` |
| "Place in Weekend" on her card | "Riya Shah is placed in Python Basics, Weekend." and the card leaves | `9-arrivals-after-placing-one.png` |
| "Place 3 where suggested" | "Placed 3 students." Three remain, each needing a choice | `10-arrivals-after-place-all.png` |
| Website connection again | The sentences, newest first | `11-website-connection-after.png` |

`GET $Z/courses` with the live key lists the four demo courses with their open batches, fees and seats left.

**4. The first visit, on a phone.** Ask for Riya's link and open it in a private window at 390 px wide:

```bash
curl -X POST $Z/students/2001/sign-in-link -H "Authorization: Bearer $LIVE"
# 200 {"data":{"url":"http://localhost:3100/enter/…","expires_at":"…"},"mode":"live"}
```

| Step | You see | Screenshot |
|---|---|---|
| Open the link | "Welcome, Riya", the institute, "Your first class: Saturday, 10 am · Python basics with Farah Faculty", step 1 in gold | `12-first-visit-390.png` |
| "Send me the code" | Six boxes. In development the SMS is printed in the server's log as `[sms] to … (security.otp): …` | `13-first-visit-code-390.png` |
| Type the code | Step 1 is ticked; step 2 opens with the short read | `14-first-visit-details-390.png` |
| A student who chooses "Under 18" (Arjun, `2002`) | The guardian's name and contact unfold; the button reads "Agree, ask my guardian and continue" | `14b-first-visit-under-18-390.png` |
| "Agree and continue" | The learner home, with the next class | `15-learner-home-after-390.png` |
| Open the same link again | "This sign-in link has already been used." | |
| At desktop width, a student still waiting for a seat | "Demo Institute is choosing your batch." | `16-first-visit-desktop.png` |

Afterwards the student can sign in at `/login` directly: with a code to the confirmed mobile where the institute has that switched on, or by setting a password with "Forgot password".

**5. Two more things worth a look.**

| Click | You see | Screenshot |
|---|---|---|
| Sign in as Hema (HOD), Arrivals | Only her department's arrivals, with no amounts | `17-arrivals-hod.png` |
| Send a student with the email of an existing account (`neil@demo.edu`), ask for the link, open it | Zinny's sign-in page, not the account | `18-existing-account-signs-in-first.png` |

**6. Loading earlier students.** Users, Bulk import. Paste:

```csv
name,email,role,department,website_id,order_course,order_amount,order_paid_on,order_id
Tanvi Joshi,tanvi.joshi@example.com,student,CS,1013,Python Basics,4000,2026-06-18,WC-10013
```

Choose "Python Basics, Weekend" under the file and import: "Imported 1 people. 1 added to Python Basics, Weekend. Recorded 1 website order, 1 with a seat." (`19-import-with-order.png`). Without a batch, the student waits in Arrivals instead.

## For the owner to decide

1. **Orders for an unmatched course are not in Sales until placed.** The alternative is to let a Zinny order have no course, which touches Sales, invoices and reports in other modules. Say if the money should show at once.
2. **Should matching a course place the students already waiting for it?** Today it only suggests; a person presses "Place all".
3. **A mobile-code sign-in does not open an existing account to the website's button.** Only a password sign-in does. Say if a code to the account's own number should count too; it is one line, and slightly less strict.
4. **Turn on "sign in with a mobile number" for an institute when it makes its first live key?** Without it, the first visit's promise is "set a password with Forgot password", which is one more step for the student.
5. **Should the code be sent the moment the first visit opens,** as the mock-up reads, or on a tap as built?
6. **A student who paid twice for the same course** stays in Arrivals with "refund on your website". Step 3 could add "Mark as refunded on the website" to clear it (this was also point 6 of the step 1 handoff).
7. **The website's address:** if the settings page should show the institute's own domain on the board, it needs one field to type, which the five rules argue against. Left as "Your website".
