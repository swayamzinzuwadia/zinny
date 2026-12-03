# v2-students handoff

Step 3 of the Zinny v2 first release: managing students. Four parts, committed and pushed in small pieces on branch `v2/step-2-connect`, on top of step 2 (see "Known issues" for why that branch).

| Part | Commits | What it is |
|---|---|---|
| 1 | `edc5f74`, review fixes `3a4f6d5` | The students list: search, filters with counts, CSV |
| 2 | `f2d1f99`, review fixes `29269a4` | The student page: card, journey line, details, classes, fees, what has happened |
| 3 | `25770de` (services), `176e473` (screens), review fixes `766210b` | What staff can do with a student, the notice for a student who has left, the student ID setting |
| 4 | `7d55ce2` | Chapters and Subjects (copy only), the glossary |

The suite started at 199 files and 2,145 tests, green. It ends at **203 files and 2,186 tests, all passing**, with type check and lint clean (the last full run was on `766210b`; only documents changed after it). Each part had one fresh reviewer pass over its diff; what each found and what was done about it is in the three "Close what the review found" commits.

## How to see it

`npm run cloud:setup -- lead 3100`, then `npm run db:reset && npm run db:seed` and `npm run dev`. Sign in at `http://localhost:3100/login` as **asha@demo.edu** (Institute Admin) or **hema@demo.edu** (a HOD); every demo account's password is `zinny123`. Screenshots are in `docs/handoff/v2-students/`.

| Do this | You see | Screenshot |
|---|---|---|
| Users, Students | Everyone in your reach: name and student ID, batch or "Waiting for a seat" in gold, where they came from, fees, the last eight classes as dots | `01-students-list.png`, tablet `08-students-list-tablet.png` |
| Type `98200` in the search box | Students found by mobile, however it is typed. A name or a student ID works the same | `02-search-by-mobile.png` |
| Press a filter | "Waiting for a seat", "Fees due", "From your website": each has its count beside it | `03`, `04`, `05` |
| Sign in as hema@demo.edu | A HOD's list: only their department's students, no fees column, no "Fees due" | `07-students-list-hod.png` |
| Press a row | The row grows into the student's page, and shrinks back into the same row on the way back | `06-row-grows-into-page.png` |
| Open Ananya Iyer, Vikram Nair, Aditi Rao | A student who is placed, one who waits for a seat, one with attendance and a raised invoice | `10`, `11`, `12`, tablet `13` |
| On Sneha Patil: Edit details | The institute's copy changes; the sign-in does not | `20`, `21` |
| Send sign-in link | "Sign-in link sent to sn•••@demo.edu". The email is printed in the dev server's log. Opening its link in a private window shows a page with one button; pressing it signs her in | `22`, `29a-emailed-link-390.png`, `29-signed-in-by-link-390.png` |
| Move batch | Other open batches of the same course with their timings and seats left; a full batch or a clash is refused with the reason | `23`, `24` |
| Remove from a batch | Asks why, frees the seat, and says so on the page | `25`, `25b` |
| More | Sign out everywhere, departments, a parent, alumni | `26-more.png` |
| Mark as left, then sign in as sneha@demo.edu | The page says she has left; she sees a plain notice in place of the portal. "Bring back" reverses it | `27-has-left.png`, `28-left-notice-390.png` |
| Settings | "Student ID format" on the right | `31-settings-student-id.png` |
| A course's Curriculum tab; a batch's "Subjects and plan" and Timetable tabs | Chapters; Subjects | `40`, `41`, `42` |

"Download this list as CSV" is under the list, for an admin or a HOD.

## Built

**Part 1: the students list** (`src/app/[uni]/admin/users/students/`)

- Search by name, mobile or student ID (an email or a website ID works too). A number is matched on its digits, so "98200 41127" finds `+919820041127`.
- Filters with counts: Everyone, From your website, Added by staff, Marketplace, Waiting for a seat, Fees due. The counts follow the search.
- A viewer sees only students in their reach: an admin everyone; a HOD their department's students and students who paid for one of its courses and wait for a seat; a teacher their batches' students. Batches outside the viewer's reach are left out of a row.
- Each row opens the student's page with the card-to-page motion (`student-motion.tsx`, one `ViewTransition` name on the row and on the page's card). Reduced motion is respected.
- "Add a student" opens the same form as before; "Import a list" goes to bulk import; the ticks that put several students in a batch are kept; parents are listed under the list.
- The current list as CSV, built by a tested function (`csv.ts`): every row, formula-safe cells, for people who see students across the institute or a department.

**Part 2: the student page** (`src/app/[uni]/admin/users/students/[id]/`)

- The card: initials, student ID, name, where they came from, batches, departments.
- The journey line: signed up, paid, placed, first class, certificate. Gold is the step they are on; a step that never happened stays open; nothing is gold for someone who has left or is alumni.
- Details: the institute's copy of mobile, email, guardian, school and city, the website ID, and "Your website also sent" for `extra`.
- Attendance as dots with a one-line summary; fees with each order, its invoice and each raised invoice; certificates; earlier batches with why they ended.
- "What has happened": plain sentences made from the audit trail, newest first, 80 at most.

**Part 3: what staff can do.** Each is a service function with a permission check, an audit row, and an allow and a deny test (`tests/students/actions.test.ts`). An admin anywhere; a HOD for their own department.

| Action | Function | What it does |
|---|---|---|
| Edit details | `updateStudent` (step 1) | Changes the institute's copy. Never the login. Emits `student.updated` |
| Send a sign-in link | `sendStudentSignInLink` | Emails the login's own address a link that signs them in to this institute, once, within a day |
| Sign out everywhere | `signOutStudent` | Ends every session of the student (see decision 3 for someone who is more than a student) |
| Move batch | `moveStudentToBatch` | Another batch of the same course in one action. A full batch or a clash is refused with the reason. Emits `enrolment.switched` |
| Remove from a batch | `removeFromBatch` | Frees the seat, ends the enrolment (it becomes cancelled) with the reason. Everything else stays. Emits `enrolment.ended` |
| Mark as left, bring back | `markStudentLeft`, `bringStudentBack` | Closes and reopens the institute's portal for the student. Every record stays |
| Student ID format | `setStudentNoPrefix` (step 1), `getStudentNoPrefix` | The prefix, in Settings. New students only |

A student who has left and opens the portal sees `src/app/[uni]/learn/left-notice.tsx`.

**Part 4: the rename.** Curriculum sections read "Chapters" and a batch plan's sections read "Subjects" on every screen, message, notification and CSV heading. Nothing in the code, the database, the routes or the events was renamed. `docs/report/glossary.md` has Chapter, Subject, Student ID and Has left.

## Decisions made without you

These are the calls the brief did not settle. Each is the simplest reading of `docs/v2/first-release.md`; say if you want any of them the other way.

1. **Where the sign-in link goes.** To the email the student signs in with, never to the institute's copy of the email. Staff can edit the copy, so sending there would let a member of staff sign in as a student. Staff never see the link, and see the address masked. It lasts 24 hours and works once; a new link ends the one before it, and no more than one a minute is sent.
2. **An emailed link signs in a student even if the website was never allowed to**, and only on the press of a button. Opening it proves they hold the mailbox, which is what a password reset relies on. The link lands on a Zinny page with one button, because mail programs fetch the links in a message and would otherwise use it up. The session it opens counts only inside this institute.
3. **"Sign out everywhere" means everywhere only for someone who is just a student here.** For them every session ends. For anyone who is more on Zinny (staff at this institute, a parent, a person at another institute) only the sessions that count inside this institute end, and the message tells staff to ask them to change their password. Otherwise a HOD could add anyone's email as a student and then sign that person out of all of Zinny.
4. **Marking as left takes the student role away.** That is what closes the portal, and it means the old "Remove role" and the new "Mark as left" are the same thing: removing a student's role now marks them as left, and records left that way before are marked by the backfill. Adding them again, by any way in, makes them a student again. Their seats stay until staff remove them from a batch; the confirmation says so. A record erased at the person's own request also reads "left"; it can't be brought back, and the page says why.
5. **Removing from a batch does not refund, and makes the enrolment "cancelled".** Payments and invoices stay; a refund is made from Sales. The enrolment keeps the day they were enrolled and the reason. It is not "ended", because certificates and reports read that as a course a graduate finished with. Recordings someone bought are not a seat and are refused.
6. **Who may do what.** The actions on the student need `user.admit` for one of the student's departments. Moving and removing need it for the batch's department. So a HOD cannot act on a student who is in none of their departments, and a website student with no department yet (waiting, unplaced) is an admin's until placed.
7. **The CSV is for admins and HODs.** A teacher sees their batches' students on screen but is not handed everyone's contacts as a file.
8. **A scoped viewer is not told what happens in other departments.** A HOD or a teacher sees the student's seats, payments and history for their own department or batches only. The student's list of departments is shown in full, as the people page always did.
9. **"Added by staff" includes students loaded from a list.** Students who joined with the joining code appear under Everyone, labelled "Joining code".
10. **The journey follows the student's first live batch.** With several batches, "Placed" and "First class" are that batch's. A raised invoice marked paid, or a website payment that matches no course yet, counts as "Paid".
11. **"What has happened" tells a fixed list of events.** Anything else in the audit trail stays there. Amounts appear only for people who may see money.
12. **The old people page's per-student actions moved to the student page** (departments, link a parent, graduate to alumni), under "More". The Students tab of the old page is no longer reachable; the Administration and Teaching tabs are untouched.
13. **The glossary only.** `docs/report/features-institute.md` still says "Sections and plan" in one place; it describes v1 and was left.

## Not built (and why)

- No custom field builder, ID card printing, documents, lock and unlock, or merge tool: the brief rules them out.
- No photo on the card. The institute's record has no photo of its own, and the login's photo is the person's, not the institute's copy. Initials are shown.
- No bulk actions beyond the existing "add to a batch".
- No undo for "Remove from a batch": add the student to the batch again.

## Contracts used / provided

Written up in `docs/plan/contracts.md`, section 8, "Added in v2 first release, step 3".

- **Core functions added** (all from `@/server/core` unless noted): `listStudentRows`, `getStudentPage`, `studentJourney`, `listParents`, `sendStudentSignInLink`, `signOutStudent`, `markStudentLeft`, `bringStudentBack`, `hasLeftInstitute`, `getStudentNoPrefix`; in `src/server/services/enrolment.ts`: `moveStudentToBatch`, `removeFromBatch`, `batchMoveChoices`; in `src/server/auth/session.ts`: `revokeSessionsLimitedTo`, `revokeSessionsForStudentOf`; in `src/server/auth/sign-in-links.ts`: `emailedSignInLink`; in `src/server/services/student-records.ts`: `wasErasedTx`, `STUDENT_ROLES`.
- **Core changed**: `createSignInLinkTx` takes `{ emailed }`; `redeemSignInLink` honours it; `GET /enter/<token>` sends an emailed link to the new page `/enter/email/<token>`; `pruneSignInLinks` removes a link a day after it stops working; `studentsInReach` also admits students waiting for a seat in a HOD's department's course; `revokeRole` marks a student as left when their last student role goes; `ensureStudentRecordTx` makes a `left` record active when the person holds a student role again.
- **Schema**: `sign_in_links.emailed` (boolean, off by default) and an index on `audit_log (university_id, entity, entity_id)`. No new table. `src/db/backfill.sql` gained two statements, safe to run again.
- **Events emitted**: `student.updated` (edit, left, back), `enrolment.switched` (move), `enrolment.ended` with reason `cancelled` (remove). No event was added or changed.
- **Notifications**: `switch.approved` to a moved student and `enrolment.ended` to a removed one, through core's `notify`.
- **Email**: `sendEmail` with kind `security.sign_in_link`.
- **Module reads added** (a page composes them; core never queries a module's tables): connect `waitingStudentIds`, `studentWaiting`; payments `studentFeeStates`, `studentInvoices`; live-classes `recentClasses`; certificates `searchCertificates({ userId })`.

## New packages

None.

## New environment variables

None.

## Requests for other owners

- **notifications-delivery**: `security.sign_in_link` is a new email kind. It is sent directly, like `security.reset`. If kinds are listed anywhere for templates or settings, add it; it must not be switched off or held for quiet hours.
- **payments, connect, live-classes, certificates**: each gained a small read (listed above) in its own folder, with tests in `tests/students/`. Please keep them, or move them where you prefer and keep the names.
- **privacy**: an erased record reads "left". Step 3 tells the two apart by the `student.erase` audit entry (`wasErasedTx`): an erased record is never brought back and its person is not shown the "you have left" notice. If erasure should ever be marked on the record itself, that function is the one place to change.
- **certificates, reports-board**: a student staff removed from a batch has a `cancelled` enrolment with `enrolled_at` still set. Nothing in your code needed changing; it is the same status a withdrawn seat always had.
- **integrator**: generate the migration for `sign_in_links.emailed` and the `audit_log` index. Run `src/db/backfill.sql` after it.
- **whoever owns `docs/report/features-institute.md`**: one mention of "Sections and plan" is now "Subjects and plan" on screen.

## Known issues

- **Branch.** This session may only push to `v2/step-2-connect`, so step 3 is committed there, on top of step 2. Nothing was pushed to `main` and no pull request was opened. Say the word and the step 3 commits can be moved to a `v2/step-3-students` branch.
- **Restart `npm run dev` once after pulling this.** A dev server that was already running kept an old build of `/enter/[token]` and sent an emailed link to the sign-in page. Tests and a fresh server are right.
- **The "Removed from the batch" and "They are back" notices** come from the address (`?done=`), so they stay if the page is reloaded.
- **A person erased on request who is then added again** gets the student role, but their record stays "left" with its erased details, because nothing may revive an erased record. Staff see the erased note on the page. It needs a decision from whoever owns privacy: a fresh record, or the old one reopened.
- **Demo data is all made today**, so the demo's journey lines read "Signed up 3 Dec, placed 3 Dec" beside attendance from November. Real records have their own dates.
- **The actions row** grows wider under a button while its message shows ("Sign-in link sent to…"), nudging the buttons after it. It settles when the page is opened again.
- `tests/notifications-delivery/delivery.test.ts` ("a text that comes due during quiet hours…") can fail in the last minute of an hour; that is from before this step and was not touched.
