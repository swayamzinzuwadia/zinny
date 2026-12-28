# Test report, December 2026

**In one line:** all 3,680 automated tests pass, the type check is clean, lint has no errors, and all 843 pages reached by the 12 demo accounts open without a fault. 45 of the 46 defects found this month are fixed; the one left is a one-off that could not be made to happen again. Real payments, real message delivery and other browsers still need a person (section 4).

This report has three parts: how to run every check yourself, how to test the product by hand, and what the automated tests already cover.

| Check | Result on 28 Dec 2026 |
|---|---|
| Automated tests (`npm test`) | **Passed.** 309 files, 3,680 tests, 0 failed, in about 7 minutes |
| Type check (`npm run typecheck`) | **Passed.** No errors |
| Lint (`npm run lint`) | **Passed.** 0 errors, 1,107 warnings, the same as the recorded count, which may only go down |
| The running app, opened as each demo role | **Passed.** 12 accounts, 843 pages, on a production build. Two admin pages were flagged on the first pass because of a stale cache on the test machine, and passed when walked again. Details in the bug hunt report, section 5 |

The full list of test titles, file by file, is in [`test-catalogue.md`](./test-catalogue.md). The defects found and fixed this month are in [`bug-hunt-2026-12.md`](./bug-hunt-2026-12.md).

## 1. Run every check yourself

### One-time setup

You need Node 22 and PostgreSQL 16 running on your machine.

```bash
npm install
```

```bash
npm run agent:setup -- lead 3100
```

The second command creates two databases for this folder (one for the app, one for tests) and writes `.env.local`. In a cloud session, `npm run cloud:setup -- lead 3100` also starts Postgres and installs the packages.

### The automated checks

| Command | What it does | How long |
|---|---|---|
| `npm test` | Runs every test against a real Postgres. The test database is wiped and rebuilt at the start of each run. | About 10 minutes |
| `npm test -- tests/payments` | Runs one area. Any folder or file under `tests/` works. | Seconds to a minute |
| `npm run typecheck` | Checks every type. | About a minute |
| `npm run lint` | Checks code rules and the design rules (tokens, button kinds, date formats). Warnings are counted in `tests/ui/lint-baseline.json` and may only go down. | About a minute |

Two things to know:

- **Run one test run at a time per folder.** Every run in a folder shares one test database, so two at once will break each other.
- **A test that fails only sometimes** is almost always two runs sharing the database. Run it again by itself before looking for a bug.

### The running app, as every role

```bash
npm run db:reset && npm run db:seed
```

```bash
npm run dev
```

```bash
node scripts/demo-crawl.cjs
```

The last command signs in as each of the 12 demo accounts (`ROLES` unset) and opens every page that account can reach from its menu and dashboard. It reports server errors, error pages, console errors and broken images. It only reads: it never submits a form. Add `SHOTS=<folder>` to save a screenshot of each page, and `ROLES=admin,student` to run only some roles.

The development server shows its own small indicator on every page, which the crawler reads as an error overlay. For a clean result, walk a production build instead:

```bash
npx next build
```

```bash
APP_URL=http://localhost:3100 AUTH_SECRET=$(openssl rand -hex 32) CRON_SECRET=$(openssl rand -hex 32) ZINNY_DEMO=1 npm start
```

The server answers 503 without `AUTH_SECRET`, `CRON_SECRET` and, outside Vercel, `APP_URL`; that is on purpose. `ZINNY_DEMO=1` switches the demo accounts on. Then run the crawler as above.

## 2. Test it by hand

The admin menu is: Home, Live classes, People, Courses, Finance, Marketplace, Website, Insights and Settings. A learner's tabs are Today, Timetable, Courses and My learning.

Start the app as above and open `http://localhost:3100/login`. The page lists the demo accounts; each signs in with one click. The password for all of them is `zinny123`. The white-label demo institute answers at `http://sunrise.localhost:3100/`.

### The demo accounts

| Sign in as | Role | What to look at first |
|---|---|---|
| asha@demo.edu | Institute Admin | Home: what needs you today. Everything is open to this role. |
| bharat@demo.edu | Board / Owner | Insights and Reports. Nothing can be changed. |
| arun@demo.edu | Accounts & Fees | Finance: orders, GST invoices, dues. |
| hema@demo.edu | Head of Department, Computer Science | A batch switch from Kabir waiting for approval; the Data Analytics course with three batches. |
| farah@demo.edu | Permanent faculty | Her classes, the attendance register, tests to mark. |
| vikram@demo.edu | Visiting faculty | Only his own batch and its students. |
| riya@demo.edu | Student | Timetable, next week: the example week from the product spec. |
| tara@demo.edu | Student | Data Analytics: choose Weekday evening to see the clash refusal. |
| kabir@demo.edu | Student | A batch switch waiting for the Head of Department. |
| neha@zinny.demo | Marketplace learner | Bought recordings; the public marketplace. |
| pallavi@demo.edu | Parent of Riya | Riya's week of classes. Read only, and the only page a parent has. |
| zara@zinny.demo | Zinny Super Admin | The Zinny team panel: institutes, licences, review queues. |
| sid@zinny.demo | Zinny Support Agent | Enter support mode for an institute, then read the log. |

### Click-throughs

Each one is a short path with what you should see at the end. Learner steps are best checked at a phone width (390 px).

**1. Set up a course and sell a seat** (asha, then tara)
1. As asha: press Create (top right) and choose Course. Give it a name, a fee and a first batch with weekly class times.
2. Open the course. The batch shows its seats and timetable.
3. As tara: open Courses, find the course, choose the batch, pay with the test gateway.
4. Expect: tara has a seat, the order is under Finance → Orders, its GST invoice is under Finance → Invoices, and the batch's seat count went up by one.

**2. The clash rule** (tara)
1. Open Data Analytics and choose the Weekday evening batch.
2. Expect: the seat is refused, and the message names the class it overlaps. There is no way to continue anyway, for students or staff.

**3. Switch batch** (kabir, then hema)
1. As kabir: the switch request shows as waiting.
2. As hema: approve it from Home.
3. Expect: kabir's timetable shows the new batch. Classes held before the move are not counted as absences.

**4. Take a class and mark attendance** (farah, then riya)
1. As farah: Live classes → Today. Open today's class and start it. Mark the register.
2. As riya: the class shows on Home and in the timetable; after it ends it leaves "Coming up".
3. Expect: riya's attendance percentage changes; a student below the alert level appears in farah's alerts.

**5. Set and take a test** (farah, then riya)
1. As farah: Courses → Tests. Create a test with a time limit, add questions, publish it.
2. As riya: start it. The timer runs; answers save as you go.
3. As farah: give more time while riya is in the test.
4. Expect: riya's timer moves to the new time. Correct answers are not in the page until the test is over.

**6. Lessons and progress** (asha, then riya)
1. As asha: Courses → All courses. Open a course's curriculum and add a lesson with a PDF or video.
2. As riya: open the lesson and finish it.
3. Expect: the course percentage rises; finishing the last required lesson issues the certificate, which opens at its public verification address.

**7. Fees at the desk** (arun)
1. Finance → Fees, then Dues: pick a student with an instalment due. Record a payment.
2. Expect: the due is cleared, a receipt exists, and Home's "collected today" figure rises by that amount.

**8. Refund** (arun)
1. Finance → Orders: open a paid order and refund it.
2. Expect: the order shows as refunded and is listed under Finance → Refunds, a credit note exists, and the seat is released.

**9. An institute's own website** (asha, then signed out)
1. As asha: Website → Home page. Add a section and publish.
2. Signed out: open the institute's public site.
3. Expect: the published section is there; a draft is never shown. An enquiry sent from the site reaches the institute.

**10. The marketplace** (signed out, then neha)
1. Signed out: open `/marketplace`, search, open a listing.
2. As neha: add two courses to the cart and pay once.
3. Expect: one payment, an order and invoice for each seller, and both courses under My learning.

**11. Website connection** (asha)
1. Website → Connection: create a test key. Open the sample website it links to.
2. Send a test order from the sample site.
3. Expect: with a live key the student appears under People → Admissions with a suggested batch. A test key shows the same answer but changes nothing.

**12. Roles and what each can see** (asha, then any other role)
1. As asha: People → Roles and permissions. Open a role to see its grid.
2. Sign in as that role.
3. Expect: the menu holds only what the grid allows. An address the role may not open says so, and never shows another department's data.

**13. Zinny's team** (zara, sid)
1. As zara: Institutes → open one → licence and usage.
2. As sid: enter support mode for that institute. A gold bar shows the whole time.
3. Expect: sid can see but cannot give himself a role there; leaving support mode ends the access; every step is in the support log.

**14. Privacy** (riya, then asha)
1. As riya: Profile → Privacy → Download my data.
2. As asha: Settings → Privacy: open the retention list.
3. Expect: the download holds riya's own records only. An account flagged for inactivity is kept once its owner signs in.

**15. Manage a course** (asha)
1. Courses → All courses. Open a course: it opens on Overview.
2. Open More and choose Duplicate course. A draft copy opens, named "… (copy)".
3. On the copy, More → Change department, then More → Archive, then the Archived view, Restore and Delete.
4. On a course that has batches, choose Change department.
5. Expect: the copy moves, archives, restores and deletes. The course with batches stays where it is, and the sheet says why and offers Duplicate. A course anyone has enrolled in or ordered has no Delete.
6. Courses → Polls lists every poll across courses; a row opens that course's Polls tab.

**16. White label** (signed out)
1. Open `http://sunrise.localhost:3100/`.
2. Expect: the institute's own name, colours and sign-in page. The word Zinny does not appear.

**17. Change a running batch's timings** (asha)
1. Live classes → Batches. Open a batch that has already held classes and choose Change timings.
2. Change the times. "New timings start on" offers today, or tomorrow if today's class has begun. Pick a later day if you like, and save.
3. Expect: classes before that day keep their old times and their attendance; classes from that day on show the new times; students get a message naming the day. A day that would leave a held class behind is refused.

**18. A teacher who has left** (asha, then signed out)
1. People → Staff: end a teacher's role, for one who has an approved profile on the website.
2. Signed out: open the institute's public site. The teacher is gone from the Faculty section.
3. As asha: Website → Faculty profiles. The profile says "No longer on staff". Press "Keep showing on website".
4. Expect: the teacher is back on the public site, and "Stop showing on website" takes them off again.

**19. A custom role that imports students** (asha, then that role)
1. People → Roles and permissions: make a custom role with "import people" and give it to a staff member.
2. As that person: import a CSV of students, then try a row with a staff role.
3. Expect: the students are created. The staff row is refused.

## 3. What the automated tests already cover

There are 309 test files. A run reports 3,680 tests; the files hold 3,219 written titles, and the difference is titles that run once for each role or each table. The table below counts written titles and is ordered by size. Every title is in [`test-catalogue.md`](./test-catalogue.md).

Every area tests three things as a rule: **the rule itself** (the right answer for the right input), **who may do it** (one allowed role and one refused role for each permission), and **separation** (one institute can never read or change another's rows; every table has this test).

| Area | Files | Tests | Use cases covered |
|---|---|---|---|
| Core (`tests/core`) | 29 | 264 | Row-level security on every table, API keys and the keyed API (one error shape, test keys, safe retries, rate limits), the core API other modules call, seats and their rules, events, jobs, and the load order of every route. |
| Roles, seats and schedule (`tests/*.test.ts`) | 15 | 205 | The permission engine with an allow and a deny for each role, custom roles and what can never be given, the roles grid, enrolment and batch switches, the schedule, the dashboard counts. |
| Zinny team panel (`tests/zinny-team-panel`) | 21 | 199 | Institutes and licences, billing and renewal, reminders, review queues, support mode and its log, team roles, finding any account, platform analytics. |
| Security (`tests/security`) | 23 | 188 | Twenty-three files of attack cases: guessing codes, forged addresses, demo shortcuts on a production build, support mode that can't be made permanent, phone-code sessions, sign-up fields that would give a role, masked KYC, an audit trail that can't be rewritten. |
| Live classes and attendance (`tests/live-classes`) | 10 | 162 | Joining a class and when the window opens, the register, percentages and alerts, the week and month timetables, extra classes, cancelling and its way back, the CSV downloads, what each role sees. |
| Sign-in and accounts (`tests/identity`) | 11 | 160 | Invitations, setting and resetting a password, phone codes, joining codes, sessions, signing in on an institute's own address, "sign in as", where each person lands. |
| Addresses and white label (`tests/site`) | 9 | 156 | An institute's own web addresses, resolving a host, links that stay on the right address, the keyed API on an institute's address, error pages, the cookie notice. |
| Payments (`tests/payments`) | 13 | 141 | Checkout with Razorpay and with the test gateway, real signature checks, webhooks, refunds, GST on and off, invoice amounts and the invoice PDF, one payment for several orders, who may download an invoice. |
| Marketplace (`tests/marketplace`) | 10 | 127 | Listings, combos and discount codes, the cart and one payment for several sellers, refunds, analytics that agree with Finance, the public pages, clashes when buying a live batch. |
| Selling on the marketplace (`tests/marketplace-access`) | 13 | 118 | Applying to sell, Zinny's decision, paused and removed sellers and what buyers then see, who may list, tenant isolation. |
| Shared components (`tests/components`) | 11 | 105 | Calendar and clock fields, charts, the command palette, tables, typed confirmation, filters, menus, sheets, paging. |
| Design rules (`tests/ui`) | 10 | 98 | Money, dates and times in one format, the component kit, the learner tab bar, and lint counts that may only go down. |
| XP and leaderboards (`tests/gamification`) | 10 | 91 | XP from events, applying a rule to past activity, badges, challenges and their winners, leaderboards and who sees which, streaks, name display. |
| Lessons and progress (`tests/content-progress`) | 6 | 85 | Sections and lessons, who edits, who can open a lesson, video and text lessons, sanitised HTML, watched parts of a video, drip, the course percentage, uploads, and what staff see. |
| Tests (`tests/assessments`) | 7 | 83 | Correct answers never reach the page before the test is over. The server's end time, the attempt limit, resuming and shuffling. Students see only their own attempts; faculty see and grade only their batches. Marking, grading, proctoring events, the question pool, CSV import. |
| Assignments and polls (`tests/assignments-polls`) | 8 | 83 | Creating, submitting with files, grading, editing and deleting assignments. Who sees what, upload limits, file access, batch switches, the daily reminder. Creating polls, voting once, results, and the list of polls across courses. |
| Messages (`tests/notifications-delivery`) | 6 | 79 | Channels from admin defaults and personal choices, quiet hours, never sending twice, retries, templates, test sends, unsubscribe links, the email and SMS transports. |
| Website connection (`tests/connect`) | 5 | 77 | The four calls an institute's website makes: send a student, send an order, list courses, get a sign-in link. Courses that match themselves, who is waiting and what is suggested, placing them, the student's first visit, importing students from before. |
| Certificates (`tests/certificates`) | 10 | 71 | Issued automatically when a course is completed, by hand, and revoked. Templates, codes, validity and expiry, the PDF, the public verification page, and refusing to fetch a logo from inside Zinny's network. |
| Reports and Insights (`tests/reports-board`) | 6 | 70 | Who can open them, the enrolments and transactions reports, faculty load, CSV and XLSX downloads guarded against formula injection, activity log labels. |
| Calendar and clashes (`tests/calendar`) | 4 | 68 | Weekly and one-off clashes, no student in two classes at once, changing a batch's timings from a chosen day so past classes keep their attendance, a class moved or cancelled and taking that back, marketplace clashes across institutes. |
| Menus and navigation (`tests/shell`) | 11 | 68 | What each role's menu holds, page guards, area tabs, banners, every Create item, breadcrumbs, search for a student or record. |
| Batch plan (`tests/batch-plan`) | 3 | 67 | Sections, a section's faculty, the incharge, the dated timetable, "Day N is the Nth class date", copying a plan from another batch, and telling students once per save. |
| Institute website (`tests/website-builder`) | 11 | 67 | The home page builder, profile, blog, gallery, testimonials, the enquiry form and inbox, image uploads, drafts that never show in public, a teacher who left coming off the Faculty section, sanitised blog HTML. |
| Sign-up, trial and licence (`tests/onboarding`) | 7 | 56 | The sign-up form, documents and KYC (PAN encrypted, Aadhaar masked), reviewing a sign-up, the trial, the freeze job, renewing, paying for a plan. |
| Fees (`tests/fees`) | 4 | 53 | Dues created when a seat is given, paying, waiving, reminding and undoing, concessions, instalment templates, late fees, the daily run, and rules held as data at two levels. |
| Admin areas (`tests/admin-areas`) | 5 | 50 | Finance overview and refunds, and that Collected and Revenue mean one thing everywhere. Changing a staff role, ending it, removing staff, keeping the last Institute Admin. Announcements, Admissions, Parents, the Activity log, and old addresses that still lead somewhere. |
| Privacy (`tests/privacy`) | 7 | 47 | Age declaration and parental consent, consent records, download my data, erasure, retention, breach and request deadlines. |
| Students (`tests/students`) | 5 | 43 | Editing details, sending a sign-in link, signing out everywhere, moving and removing from a batch, marking as left, the student ID format, the list with fees and attendance, the student page. |
| Quick course setup (`tests/quickstart`) | 3 | 37 | A course, batch and timetable in one go, in an empty institute, with the right permissions, and the setup checklist. |
| Daily tasks (`tests/dailyflows`) | 4 | 32 | Sending an announcement, marking everyone present, recording a fee at the desk, reminding overdue fees, adding students to a batch, importing a CSV into a batch. |
| Courses (`tests/courses`) | 3 | 28 | Duplicate, change department, archive, restore and delete, each with who may and who may not. What keeps a course in its department. The course page's Overview and More menu. |
| Zinny panel screens (`tests/platform-ui`) | 4 | 18 | Date presets, licence reminders, header facts, search ranking. |
| Zinny data console (`tests/data-console`) | 1 | 16 | Who may use it, reading and changing rows, refused deletes, hidden secrets, injection attempts. |
| Public landing (`tests/marketing`) | 1 | 4 | The landing page and its not-found page. |
| Whole flows (`tests/integration`) | 3 | 3 | Paid enrolment, class attendance and course completion, each run across every module it touches. |
| **All** | **309** | **3,219** | |

### Flows tested across modules

Three tests run a whole flow through several modules at once, the way a real day does:

| Flow | What is checked end to end |
|---|---|
| Paid enrolment | Checkout → payment confirmed → seat given → invoice issued → student told → progress and attendance records ready. |
| Class attendance | Class held → register marked → percentages → low-attendance alert → points awarded. |
| Course completion | Last lesson done → course complete → certificate issued → badge and points → student told. |

### Added this month

155 tests were added this month: 38 with the bug hunt and 73 with the second pass on the defects left open (one or more for each defect fixed, each failing before its fix), and the rest with the Courses work in section 5.

| Area | New tests cover |
|---|---|
| Payments | Paying an older cart checkout after changing the cart; paying twice; a cart payment found by the hourly check; totals above ₹2.14 crore. |
| Seats | A late payment after a join request; the wording when recordings are bought while a request waits; a switch into a closed or ended batch. |
| Attendance | A student moved by staff is not absent for classes before the move. |
| Marketplace | A code's last use with three buyers at once; pressing Buy twice; an address with the search word twice. |
| Tests | More time, or a new closing time, reaching a student mid-test. |
| Messages | A message turned off while it waited to be sent; a channel turned off by the admin. |
| Lessons | A shared file kept when one lesson replaces it; staff progress for recordings-only buyers. |
| Privacy and sign-in | Signing in keeps a flagged account; "Keep" survives the next run; removal signs the person out; masked contact details for a limited session. |
| Platform | Renewing a licence early; unfreezing after a licence is given; paging the activity log; the sample website's key. |
| Core | A link with a broken id says "not found" in every service. Every download and upload address loads the app's core first. |
| Marketplace overview | "Open the batch" shows only to someone who may open it. |
| Learner home | The page fits a 390 px phone. |
| Courses | Duplicate, change department, archive, restore and delete, with who may and who may not; what keeps a course in its department; the course page. |
| Polls | The list of polls across courses, and who sees which. |
| Activity log | The new course actions read as sentences. |

The second pass added:

| Area | New tests cover |
|---|---|
| Batch timings | New timings from a chosen day; earlier classes keep their times and attendance; the day offered; days refused; a second change; clashes checked against each stretch of timings; the message to students. |
| Attendance | A class moved or added outside the batch's dates counts in every total. |
| Payments | A dashboard refund on a cart payment: one order, the whole cart, an amount that cannot be split, and a refund for another payment. A cancelled invoice's day in the institute's time zone. |
| Plan payments | A failure part-way leaves nothing half saved, and a second confirmation changes nothing. |
| Roles | A custom role with "import people" or "link parents" creates students and parents and is refused a staff role. A role's last day is a day in the institute's time zone. |
| Sign-in and privacy | Mobile-change codes limited per network address, with a wait that survives Cancel. Erasure clears join requests and the notification's name. A website reference that is an email or mobile is masked in the log. |
| Security | The search rate limit ignores an address the caller made up. A production server outside Vercel refuses to start without `APP_URL`. |
| Learning | Tied challenge finishers share a place. A lesson made live recounts recordings-only learners. A series test is refused from a batch outside the series. Finishing one upload twice keeps the file. A revoked date and a badge's "New" flag in the institute's time zone. |
| Institute website | A teacher with no active role leaves the public Faculty section, and "Keep showing" brings them back. |

## 4. What is not covered by automated tests

Say these out loud before a release; each needs a person or a real account.

| Not covered | Why | How to check |
|---|---|---|
| Real Razorpay payments | Tests use the mock gateway. | One live payment and one refund in Razorpay's test mode, with the webhook pointed at the deployment. |
| Real email, SMS and WhatsApp delivery | Tests use recording transports. | Send one of each from the deployment, with the real providers' keys set. |
| Video playback from file storage | Storage is local in tests. | Upload and play one video on the deployment. |
| Browsers other than Chromium | The crawler uses Chromium. | Open the learner app in Safari on a phone. |
| Load | No load test exists. | Not needed for a pilot; plan one before a large institute goes live. |
| Zinny team pages past the first 220 | The Super Admin walk stops at 220 pages. | Run `ROLES=superadmin MAX_PAGES=600 node scripts/demo-crawl.cjs`. |
| The one open defect (G5) | A one-off page mismatch on the development server, not reproduced. | Nothing to do unless it shows again. |
| Institutes outside India | Every institute is in India today. Four screens still write dates in Indian time whatever the institute's time zone (bug hunt report, section 3). | Fix those before the first institute in another time zone. |

## 5. Built this month: Courses

The admin redesign's Courses part (12d) was built, tested and merged on this branch. Its own notes and 16 screenshots are in [`docs/handoff/admin-redesign-12d.md`](../handoff/admin-redesign-12d.md) and `docs/handoff/admin-redesign/part12d/`.

| Built | What a person sees |
|---|---|
| Course page opens on Overview | Batches, seats and students at a glance, with Facts and About. |
| More menu | Duplicate course, Change department, Archive or Restore, Delete. Each shows only to someone allowed to do it. |
| Duplicate course | A draft copy in the same department, named "… (copy)". |
| Change department | A sheet listing only the departments the person may move the course to. A course with batches, orders or module records stays, and the sheet says why. |
| Archive | Archived courses leave the list and sit under an Archived view, where they can be restored. |
| Delete | Refused for a course anyone has enrolled in or ordered, with "Archive it instead". |
| Courses → Polls | Every poll across courses, with votes and the leading answer. |
| One word per state | Draft, Published, Archived; Opens later, Voting open, Closed. |

| Not built | Why |
|---|---|
| Duplicate does not copy lessons, tests, assignments or fee plans | Those belong to other modules, and there is no agreed way to copy them yet. The copy says so. |
| Moving a course that has batches | Every module's records would have to move with it. It is refused with the reason. |
| Edit course as a sheet, and the redesigned All courses list | In the design, not in this part. |
| Learner screens | Not touched. |

Four things to decide, raised by this work:

- Archiving a course does not pause its marketplace listings.
- Deleting a course also deletes what modules set up for it (lessons, tests, empty batches, listings with no orders). The confirmation names what goes.
- People → Departments no longer counts archived courses.
- "Sell on the marketplace" appears twice on a course page, on Overview and in More.
