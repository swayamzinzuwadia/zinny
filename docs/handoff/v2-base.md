# v2-base handoff

Step 1 of the Zinny v2 first release: the base. Five parts, one commit each, on branch `v2/step-1-base`. Nothing here adds a screen; it changes only the screens that offered an "anyway" for a timetable clash.

| Part | Commit | What it is |
|---|---|---|
| 1 | `8c8c459` | The student record and student ID |
| 2 | `15a97a3` | Orders paid outside Zinny |
| 3 | `14152bb` | API keys and the kit for `/api/v1` |
| 4 | `ab51470` | A sign-in link limited to one institute |
| 5 | `f240b7e`, then the review fixes and this handoff | The seat rules become firm |

The suite started at 189 files and 1,973 tests. It ends at 195 files and 2,081 tests, all passing, with type check and lint clean.

## Built

**Part 1: the student record and student ID**

- Core tables `students` and `student_no_counters`. One record per person per institute, with the institute's own copy of the name and contact, where the student came from, guardian, school, city and anything else the website sent.
- Student IDs like `SCC/26/0042`: prefix, two-digit year, a running number with no gaps. The prefix is the institute's own (`universities.student_no_prefix`) or, until one is set, its invoice prefix.
- A record is made wherever a person becomes a student: staff add, quick add, CSV import, joining code, enrolment request, marketplace purchase. Each sets its own source.
- `src/db/backfill.sql` gives every existing learner a record and an ID in the order they joined. It runs on `db:push`, `db:migrate` and test setup, and is safe to run again.
- Events `student.created` and `student.updated`. Read functions by id, by student ID, by the website's ID, and a list limited by reach.
- Graduating sets the record to alumni. Privacy erasure blanks the personal fields and keeps the ID.

**Part 2: orders paid outside Zinny**

- `orders` gained `channel` (portal, desk, marketplace, website), `external_ref`, `waiting_reason` and `waiting_note`. `batch_id` may now be empty.
- `recordExternalOrder` records a paid website order. With a batch that fits, the student is enrolled. With no batch, a full batch, a clash, a closed batch, or a seat the student already holds in the course, the order is kept as paid with no seat and the reason. The same website order ID twice changes nothing.
- `placeExternalOrder` gives a waiting order its batch later. Here the seat rules are firm.
- Every screen and report that joined orders to batches now copes with an order that has none ("No batch yet").

**Part 3: keys and the API kit**

- Core tables `api_keys` and `api_idempotency`. Permission `connection.manage`, held by Institute Admin only.
- `createApiKey`, `listApiKeys`, `revokeApiKey`. The full key is shown once; only its SHA-256 hash is stored.
- `src/server/api/`: key resolution, one JSON error shape, zod validation, rate limits, an idempotency helper, and the handler behind `src/app/api/v1/[...path]/route.ts`.
- A new `apiRoutes` slot on `ZinnyModule`. A test key runs the call and rolls it back.
- `GET /api/v1/ping` answers with the institute's name and the key's mode.

**Part 4: a sign-in limited to one institute**

- Core table `sign_in_links`. `createSignInLink` makes a single-use link that lasts one minute and is stored hashed. `GET /enter/<token>` opens it and lands the student on their learner home.
- A new session method, `website`, bound to the institute like phone-code sessions. It carries learner roles only and ends after 12 hours.
- Limited sessions (website and phone code) are refused the account-wide actions: password, mobile number, other devices, sign out everywhere, and Zinny-wide privacy records.

**Part 5: the seat rules become firm**

- A student can't join, be added to, be switched into, or buy a seat in a batch whose weekly classes overlap one they already have. Every "anyway" parameter, button and result status is gone.
- Bulk add and CSV import add everyone who fits and list who was left out, with the batch each clashes with.
- The marketplace listing, cart and checkout refuse a clashing live seat, with the reason.
- `updateBatch` refuses new timings or dates that would put a current student in two classes, and lists the students.
- Batch pages show staff a notice listing students who are already in two clashing batches.

## Not built (and why)

All of these are left out on purpose; the brief puts them in later steps.

- **No screens** for student records, website orders waiting for a seat (Arrivals), or keys. Step 2 and 3 build them. `listStudents`, `listApiKeys` and the waiting fields on `orders` are ready for them.
- **No API endpoints** beyond `ping`. Step 2 adds students, orders and sign-in links on top of the kit.
- **"Mark as left"** for a student. The status exists; only graduation and erasure change it in step 1.
- **Refunds of website orders** through Zinny. The money never passed through Zinny's gateway, so the refund is refused; the institute refunds on its own website.
- **A quick limiter in front of the database** for `/api/v1`. Bad keys are throttled in the database (20 misses in 10 minutes per address), which costs one query per bad call.

## Contracts used / provided

Provided, all documented in `docs/plan/contracts.md` (section 8 "Added in v2 first release", section 9, section 10, section 11):

- Events: `student.created`, `student.updated`; `payment.confirmed` now carries `batchId: string | null` and `invoiceNumber: string | null`.
- Slot: `apiRoutes` on `ZinnyModule`.
- Permission: `connection.manage`.
- Core functions: see "For step 2".

Used: `emit`, `audit`, `withTenant`, `assertCan` and `reach`, `nextInvoiceNumber` and `issueInvoice`, the database throttle, the session and device code, `findClashes`.

## New packages

None.

## New environment variables

None.

## Requests for other owners

- **payments:** `tests/payments/e2e/mock_flow.py` and `rzp_flow.py` clicked "Enrol anyway". I changed them to buy as Neil, who has no clashing batch, and removed the click. They are manual Python scripts and I could not run them here (no Python Playwright). Please run them once.
- **identity:** people who sign in with a mobile code can no longer change their password, change or remove their mobile number, see other devices or sign out everywhere from that session. The brief asked for this. Step 2's "first visit: confirm your mobile number" needs its own narrow path, because `startPhoneChange` now refuses limited sessions.
- **data-console:** `api_keys`, `api_idempotency` and `sign_in_links` should be hidden or read-only there. A console edit can't reveal a key (only hashes are stored), but it could un-revoke one.
- **notifications-delivery:** `tests/notifications-delivery/delivery.test.ts`, "a text that comes due during quiet hours (a retry) waits for the morning too", fails when it happens to run in the last minute of an hour: the one-minute retry then lands inside quiet hours and is already moved to the morning, so the later run defers nothing. It failed once here at 22:59 UTC and passes at any other minute. I did not change it. Fixing the test's `now` to a set minute would make it steady.
- **integrator:** the schema changed (five tables, four enums, new columns on `orders` and `universities`, `orders.batch_id` nullable). Generate the migration after merging, and keep `src/db/backfill.sql` running after it.

## Known issues

- **A key's actor has Institute Admin rights.** The routes are the gate: a key can do only what a registered route does. Services that must never be reachable by a key check `actor.apiKey` (making keys, trial state). Step 2 should keep each route narrow.
- **A test key rolls back one `withTenant` at a time.** A handler that used two would save neither, but the second would not see the first. The rule "one `withTenant` per handler" is in `CLAUDE.md` and section 11.
- **Revoking a key does not end website sessions it already opened.** They end by themselves within 12 hours. `sign_in_links` does not record which key asked for the link.
- **The sign-in token is in the URL path.** It works once and for one minute, and the page it lands on redirects straight away, but it can appear in the website's or a proxy's access log during that minute.
- **A limited session can still read the person's own email and mobile number** (profile, data export) and whether they are a minor. Staff at the institute can read the same.
- **Bare `/api/v1`** (no path) gets Next's own 404 page instead of the JSON error, because the route folder is `[...path]` as the brief names it.
- **Insights revenue counts Zinny invoices only**, so a website order with no Zinny invoice shows in Sales but not in invoiced revenue.
- **The clash rule is per institute.** A student of institute A who buys a live seat at institute B on the marketplace is checked against both, at purchase. After that, A can still add them to a batch at the same time as their seat at B: A's staff can't see B's timetable, by design. The marketplace check also skips pairs of institutes in different time zones. Section 2a is silent on this.
- **A clash refusal can only be fixed by the student asking to switch** (or by picking another batch). Staff can't take a student out of a batch until step 3.
- **Students already in two clashing batches stay there.** The notice on both batch pages lists them. In the demo data that is Meera Nair (Digital Marketing Evening and Data Analytics Weekday evening).

## Decisions the brief did not cover

- **Student ID year** is the calendar year, in the institute's time zone, when the record is made. The counter is per institute and year. The backfill uses the year the person joined.
- **Backfill source** is worked out from what exists: marketplace buyers, people who came by joining code (from the audit trail), and staff for the rest.
- **Marketplace buyers get a student record** at the seller, with source `marketplace`, for recorded and live purchases alike.
- **`updateStudent` needs `user.admit`** for one of the student's departments. No new permission.
- **`orders.batch_id` became nullable** instead of pointing waiting orders at a placeholder batch.
- **`placeExternalOrder` was built now**, to prove that a waiting order can be given its batch later, as the brief asks the design to allow.
- **The firm clash is weekly overlaps only.** A class moved or added on one date may overlap; the picker says "One class overlaps". This follows section 2a and the brief's note on `addSessionOverride`.
- **`updateBatch` refuses only clashes the change creates.** A batch whose students already clash can still be edited.
- **Bulk add** with nobody addable shows its summary as an error. **Quick add** of one student who clashes is refused whole: the person is not created.
- **Limited sessions:** name change stays allowed for phone-code sessions and is refused for website sessions. Age declaration and erasure requests are refused for website sessions only. A website session carries learner roles only, so a leaked key can't be used to walk in as someone who is also staff.
- **Opening a link in a browser signed in as someone else** is refused with "sign out first". It never replaces a session.
- **Limits:** 20 active keys per mode per institute; 300 calls a minute per key and route; request bodies up to 256 KB; idempotency answers kept 24 hours.

## How the work was checked

- Type check, lint and the full suite at the end of every part.
- Parts 3, 4 and 5 were each read by a fresh reviewer; parts 3 and 4 also had a security read. What they confirmed was fixed, with tests, before the part was pushed (part 5's fixes are in the commit after `f240b7e`; see below).
- What the part 5 review found and what was done:
  - Fixed, each with a test in `tests/core/seat-rules.test.ts`: two requests at the same moment could each get a clashing seat (now one lock per student); a payment landing after its hold ran out could become a seat that clashes (now refunded, with the reason); an overlap that lay wholly in the past blocked a new seat for good (now only overlap from today counts); a batch edit could add a day of overlap for a student who was already double-booked.
  - Fixed, wording: the request list said "You can still accept" for a request that can no longer be accepted; a switch rejected for a clash told the HOD only "Declined"; refusals suggested taking a student out of a batch, which staff can't do until step 3.
  - Not changed, recorded under Known issues: the rule across institutes.
- Two differences from the brief's working rules:
  - The code-review skill was used for part 3 only. Its reviewer ran the test suite against the shared test database in the middle of my own run and wiped it, so parts 4 and 5 were reviewed by hand by a fresh agent with the same brief. The security-review skill could not load in this checkout (no `origin/HEAD`), so both security reads were by hand.
  - Tests for parts 1 to 3 were written before they were first run, but partly after the code, because the baseline run held the test database at the start. Parts 4 and 5 were test first.
- Tests changed on purpose (each named in its commit message): the "anyway" tests in `tests/enrolment.test.ts`, `tests/calendar/joining.test.ts`, `tests/dailyflows/placement.test.ts` and `quick-student.test.ts` now expect a refusal; the facade export list and the grant list gained the new names; `tests/security/auth-reserved-slugs.test.ts` gained `enter`; the payments seed refunds the first marketplace order instead of the first order.

## For step 2

Everything below is exported from `@/server/core` unless a path says otherwise.

**Tables** (all in `src/db/schema.ts`)

| Table | For |
|---|---|
| `students` | The institute's record of a student |
| `student_no_counters` | The running number per institute and year |
| `api_keys` | Keys for the website connection (hash only) |
| `api_idempotency` | Stored answers for repeated writes |
| `sign_in_links` | One-time sign-in links (hash only) |
| `orders` (changed) | `channel`, `external_ref`, `waiting_reason`, `waiting_note`; `batch_id` nullable |
| `universities` (changed) | `student_no_prefix` |

**Student records** — `src/server/services/student-records.ts`

- `ensureStudentRecordTx(tx, actor, userId, { source, sourceRef?, status?, details? }) → { student, created }`
- `updateStudent(actor, studentId, patch)`, `updateStudentTx(tx, actor, studentId, patch)`
- `getStudent(actor, studentId)`, `getStudentByNo(actor, studentNo)`, `getStudentBySourceRef(actor, sourceRef)`, `getStudentOfUser(actor, userId)`, `studentOfUserTx(tx, universityId, userId)`
- `listStudents(actor, { status?, source?, search?, limit?, offset? })`
- `setStudentNoPrefix(actor, prefix)`, `studentNoPrefix(tx, universityId)`, `formatStudentNo(prefix, year, seq)`
- `setStudentStatusTx`, `eraseStudentRecordTx`
- In `src/server/services/students.ts`: `ensureStudentRoleTx(tx, actor, userId, { source? })` and `admitStudentTx(…, { source? })`. For a student arriving from the website, pass `source: "website"` and the website's ID as `sourceRef` through `ensureStudentRecordTx`.

**Website orders** — `src/server/services/external-orders.ts`

- `recordExternalOrder(actor, { studentId, courseId, batchId?, basePaise, gstPaise, totalPaise, externalRef, paidAt, paymentRef?, issueInvoice? }) → { orderId, created, enrolmentId, batchId, waiting, invoiceNumber }` (needs `finance.manage`)
- `placeExternalOrder(actor, { orderId, batchId })` (needs `user.admit` on the batch)
- Arrivals can list waiting orders with: `channel = 'website'`, `status = 'paid'`, `enrolment_id is null`.

**Keys and the API kit**

- `src/server/services/api-keys.ts`: `createApiKey(actor, { name, mode })`, `listApiKeys(actor)`, `revokeApiKey(actor, keyId)` (all need `connection.manage`)
- `src/contracts/module.ts`: `ApiRoute`, `ApiContext`, `ApiMethod`, and `apiRoutes?` on `ZinnyModule`
- `@/server/api` (`src/server/api/index.ts`): `ApiError`, `parse`, and the route types
- `src/server/api/routes.ts`: core's own routes; add step 2's core endpoints here
- A route that returns a secret (a sign-in link) sets `neverStoreAnswer: true`. A route that needs its own limit sets `rateLimit`.

**Sign-in link** — `src/server/auth/sign-in-links.ts`

- `createSignInLink(actor, studentId) → { token, path, url, expiresAt }` (only an API key's actor or the institute's system actor)
- `redeemSignInLink(token)` is called by `src/app/enter/[token]/route.ts`
- `actor.limitedSession` is `"phone"`, `"website"` or unset (`src/server/actor.ts`)

**Seat rules**

- `firmClashesTx(tx, userId, batchId, courseId)` in `src/server/services/enrolment.ts` (call it in the transaction that gives the seat; it locks the student's seats); `lockStudentSeatsTx(tx, userIds)` in `src/server/services/batches.ts`; `weeklyClashes(clashes)` in `src/server/services/schedule.ts`
- `studentsInTwoClasses(actor, batchId)` in `src/server/services/batches.ts`
- `BatchOption.blockedBy` tells a picker which batch a choice clashes with

**Events** (`src/contracts/events.ts`): `student.created { studentId, userId, studentNo, source }`, `student.updated { studentId, userId, changed }`, `payment.confirmed` (widened).

**Permission** (`src/server/authz/roles.ts`): `connection.manage`. It is in no ability, so a custom role can't be given it.

## How to see it

```bash
npm run cloud:setup -- lead 3100   # or: npm install && npm run agent:setup -- lead 3100
npm run db:reset && npm run db:seed
npm run dev                        # http://localhost:3100
```

Sign in from `/login` with the demo buttons (password `zinny123`).

**Part 1.** Every demo student has a record and an ID:

```bash
set -a; . ./.env.local; set +a
psql "$DATABASE_URL_OWNER" -c "select student_no, display_name, source, source_ref, status from students s join universities u on u.id = s.university_id where u.slug = 'demo' order by student_no"
```

The check that nobody was missed is `tests/core/student-records.test.ts` ("the backfill").

**Part 2.** Sign in as Asha (Institute Admin), open Finance, Sales. Two website orders show "No batch yet": Kabir Mehta (no batch chosen) and Aditi Rao (her chosen batch clashed). Screenshot: `v2-base/5-sales-website-orders.png`.

**Parts 3 and 4.** With the dev server running:

```bash
npx tsx --tsconfig tsconfig.scripts.json --require ./scripts/server-only-stub.cjs docs/handoff/v2-base/show.ts
```

It makes a live and a test key as Asha, calls `GET /api/v1/ping` with each, revokes the live key and calls again, then makes a one-time sign-in link for Riya. Output from this run:

```
Live key: 200 {"data":{"institute":"Demo Institute","mode":"live"},"mode":"live"}
Test key: 200 {"data":{"institute":"Demo Institute","mode":"test"},"mode":"test"}
Live key after revoking it: 401 {"error":{"code":"invalid_key","message":"This API key isn't valid, or it has been revoked. Make a new key under Settings, Website connection."}}

Riya is DEMO/26/0001. Her one-time sign-in link (works once, for a minute):
http://localhost:3100/enter/<token>
```

Open the link in a private window: it lands on Riya's learner home at `/demo/learn`. Open it again: "This sign-in link has already been used." In that window, `/platform` and any other institute's address are refused, and Profile offers no password, mobile number or "Sign out everywhere".

**Part 5.**

| Click | You see | Screenshot |
|---|---|---|
| As Riya: Courses, Machine Learning Foundations | "Morning" can't be chosen: "Clashes with Data Analytics, Weekday morning. You can't be in two classes at once." | `1-learner-picker-clash.png`, `1-learner-picker-clash-390.png` |
| As Asha: Products, Digital Marketing, batch Evening | A gold notice listing Meera Nair, who is also in Data Analytics, Weekday evening | `2-batch-notice-two-classes.png` |
| As Asha: batch Morning of Machine Learning Foundations, add `riya@demo.edu` | Refused, with the clashing batch named; no "Add anyway" | `3-staff-add-refused.png` |
| As Asha: Users, Students, tick Riya, Kabir and Neil, add to Machine Learning Foundations, Morning | Neil is added; Riya and Kabir are listed as not added, each with the batch they clash with | `4-bulk-add-left-out.png` |

## For the owner to decide

1. **Phone-code sessions lost account settings.** Someone who signs in with a mobile code can no longer change their password or mobile number from that session. This is what the brief asked for; say if phone-code sign-in should keep them.
2. **Website session length:** 12 hours. Shorter is safer; longer means fewer trips back through the website.
3. **Student ID year:** calendar year. Say if it should follow the academic or financial year (as invoices do) instead.
4. **Clashes across institutes:** not checked by an institute's own staff screens (see Known issues). Say if a student's seats at other institutes should block too; it means letting one institute's actions depend on another's timetable.
5. **Existing double bookings:** the notice lists them and nothing forces a fix. Say if staff should be made to resolve them.
6. **Refunds for website orders** are refused in Zinny. Step 3 could add "mark as refunded on the website" if the institute wants Sales to show it.
