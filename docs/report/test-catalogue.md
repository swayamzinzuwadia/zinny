# Test catalogue

Every automated test in the repository on 28 Dec 2026, by area and file: 309 files and 3,219 test titles. A title written once can run many times with different inputs (`it.each`), which is why `npm test` reports more tests than there are titles here.

This file is generated from the test files. To find a test, search this page for a word, then open the file named above it.

## Areas

| Area | Files | Test titles |
|---|---|---|
| [admin-areas](#admin-areas) | 5 | 50 |
| [assessments](#assessments) | 7 | 83 |
| [assignments-polls](#assignments-polls) | 8 | 83 |
| [batch-plan](#batch-plan) | 3 | 67 |
| [calendar](#calendar) | 4 | 68 |
| [certificates](#certificates) | 10 | 71 |
| [components](#components) | 11 | 105 |
| [connect](#connect) | 5 | 77 |
| [content-progress](#content-progress) | 6 | 85 |
| [core](#core) | 29 | 264 |
| [core (top level)](#core-top-level) | 15 | 205 |
| [courses](#courses) | 3 | 28 |
| [dailyflows](#dailyflows) | 4 | 32 |
| [data-console](#data-console) | 1 | 16 |
| [fees](#fees) | 4 | 53 |
| [gamification](#gamification) | 10 | 91 |
| [identity](#identity) | 11 | 160 |
| [integration](#integration) | 3 | 3 |
| [live-classes](#live-classes) | 10 | 162 |
| [marketing](#marketing) | 1 | 4 |
| [marketplace](#marketplace) | 10 | 127 |
| [marketplace-access](#marketplace-access) | 13 | 118 |
| [notifications-delivery](#notifications-delivery) | 6 | 79 |
| [onboarding](#onboarding) | 7 | 56 |
| [payments](#payments) | 13 | 141 |
| [platform-ui](#platform-ui) | 4 | 18 |
| [privacy](#privacy) | 7 | 47 |
| [quickstart](#quickstart) | 3 | 37 |
| [reports-board](#reports-board) | 6 | 70 |
| [security](#security) | 23 | 188 |
| [shell](#shell) | 11 | 68 |
| [site](#site) | 9 | 156 |
| [students](#students) | 5 | 43 |
| [ui](#ui) | 10 | 98 |
| [website-builder](#website-builder) | 11 | 67 |
| [zinny-team-panel](#zinny-team-panel) | 21 | 199 |

## admin-areas

### `tests/admin-areas/finance.test.ts` (6)

Finance completed (admin redesign part 12b): the Overview's money by channel adds up to the overall Collected, the Refunds queue lists what is due, failed and recent, and refunds behave exactly as before (the same refundOrder and finance.refund check).


**Finance › Overview**

- splits this month's Collected by channel, and the channels add up to it
- is for finance.view across the institute: the Board reads it, a HOD and faculty can't

**Collected and Revenue (6.11, the metric dictionary)**

- show the same number on Home, Insights and Finance › Overview

**Finance › Refunds**

- lists the order owed a refund, and the Board may read but not send
- sends refunds as before: finance.refund only, and the queue moves it to Recent
- shows a failed refund with what went wrong, and offers to send it again while something is left

### `tests/admin-areas/people.test.ts` (27)

People completed (admin redesign part 12a): a staff role changes in one step and never leaves anyone with no role, a role's end date changes, staff are one list, announcements are kept in the new core table `announcements`, Admissions' queues add up to the People badge, and the student page's tabs come from the modules through adminStudentTabs.


**changeRole**

- gives the new role and takes the old one back together, so they keep exactly one
- changes nothing when the new role is refused, so nobody is ever left with no role
- lets a HOD change faculty in their own department only, and only into faculty roles
- never changes your own Institute Admin role

**setRoleEnd**

- sets a visiting teacher's last day; a HOD of another department, and a missing date, are refused

**a role's last day is a day in the institute's own time zone**

- works out the end of a day where the institute is, whatever the season
- ends access at the end of the chosen day where the institute is, and reads back as that day
- has no end without a day, and refuses something that isn't a day
- shows the chosen day wherever a visiting teacher's last day is read

**the fill-in for last days kept as the end of the day in India**

- moves them to the end of the same day where the institute is, once, and leaves India and other times alone

**Staff**

- lists each person once with every staff role; a HOD sees their department's teaching staff only
- lists each person's roles by rank, so a HOD's role comes before their faculty role
- removes someone from the institute in one step, but never yourself

**removeStaff by a HOD**

- takes back only the faculty roles in their department and says what stays

**changeRole keeps the scope unless someone picks a wider one**

- keeps a batch-scoped role on its batch, and widens it only when asked
- refuses a department role turned into an institute-wide one unless the scope was picked

**the last Institute Admin**

- is never taken back, changed or given an end, by another admin or Zinny in support mode
- refuses a learner's role in setRoleEnd
- two admins removing each other at once: one goes, the other is refused

**Announcements**

- are kept when sent, with who sent them and how many they reached, for the people who teach those batches
- never misses a teacher's own older announcement behind newer ones they can't see
- isolate each institute's announcements

**Admissions**

- shows the five queues in their order, and the People badge is the sum of their counts
- opens for anyone working in a queue: a website-only role sees Enquiries in the menu, and its badge is that queue

**the student page's tabs**

- come from the modules, each shown to whoever may see it for this student
- leave out what the viewer can't see: no fees for a HOD, nothing of another department's student

**Parents**

- lists parents with the students they follow, for people who see every student; a HOD gets none

### `tests/admin-areas/redirects.test.ts` (3)

Old addresses (admin redesign 4.15, part 12 a-c): every page that moved lands on its new home, for good (308), on Zinny's address and on an institute's own address with its short paths.


**old People, Finance and Settings addresses**

- redirect for good to their new homes on Zinny's address
- and on the institute's own address, to its short paths
- send an unknown people list to not found, not to Staff

### `tests/admin-areas/settings.test.ts` (10)

Settings and Insights completed (admin redesign part 12c): an Institute Admin edits the institute's own details (university.update, checked first) and the change is logged; the Activity log is for audit.view and shows Zinny's visits with a badge, the reason and how long they lasted.


**updateOwnInstitute**

- lets an Institute Admin change the name, legal name, address, GSTIN, state, colour and logo, logged with before and after
- refuses everyone without university.update, before changing anything
- follows the action, not the role name: a custom role with only university.update may
- keeps the web address, time zone and invoice prefix with Zinny, and checks what it is given

**the Activity log**

- opens for audit.view across the institute only
- lists the institute's own changes, newest first, filtered by person and kind
- shows Zinny's visits with a badge, the reason and how long they lasted
- pages through every entry once, even when several share a millisecond
- calls an entry Zinny's by who made it, never by its action's name
- says whose role changed, from what to what, in plain words

### `tests/admin-areas/student-tabs.test.ts` (4)

The student page's Results and XP tabs read through their modules' services (rules 1 and 2): permission first, filtered and added up in SQL.


**studentXp**

- adds up every entry in SQL, and lists the latest 12
- gives a HOD only their department's XP
- is refused to someone who doesn't see the leaderboard

**studentResults**

- reads for people who see results, and is refused to others

## assessments

### `tests/assessments/attempts.test.ts` (29)


**assessments integrity: correct answers never reach the browser early**

- the paper has no answers or explanations, and the result follows 'when answers are shown'
- 'never' keeps answers hidden after submitting; the score is still shown
- 'after the window closes' hides answers until the close time, then shows them

**assessments integrity: the server's end time**

- answers sent after the end time are refused and the attempt is submitted
- the attempt never runs past the test's close time
- the job submits attempts whose time ran out, even if the student closed the tab
- a test that hasn't opened or has closed can't be started

**assessments integrity: the attempt limit**

- can't be exceeded, even with two tabs starting at the same moment
- allows retakes up to the limit, one at a time

**assessments integrity: students only see their own batches' tests**

- a student never sees or starts a test for a batch they aren't in
- a test in a series is only for the batches the series reaches
- a test published inside a series is announced only to the batches the series reaches
- drafts are invisible to students
- a student can't read, answer or submit someone else's attempt
- only learners take tests (self.take_test allow and deny)

**assessments integrity: faculty only see and grade their own batches**

- results and grading are limited to the faculty member's batches

**assessments: grading and test.submitted**

- objective tests are graded at once and emit test.submitted with the final score
- negative marks count, and the percent never goes below zero
- short answers wait for a grader; test.submitted goes out once nothing is left to grade
- a blank short answer needs no grading

**assessments: proctoring events are recorded on the server**

- counts tab switches and full-screen exits, and auto-submits past the tab-switch limit

**assessments: resuming and shuffling**

- answers autosave and the test resumes after a reload with the same paper
- a changed time limit or close time reaches students already taking the test
- draw rules give each attempt its own random questions

**assessments: the learner's list**

- splits tests into available, upcoming and completed, with results
- shows a published test series as one item with its tests in order

**assessments: tenant isolation of attempt tables**

- assess_attempts is isolated
- assess_attempt_items is isolated
- assess_proctor_events is isolated

### `tests/assessments/marking.test.ts` (14)


**assessments: building questions**

- single choice keeps one correct option and gives options random ids
- refuses broken questions with a message that says what to fix
- keeps option ids when an edit leaves the option text unchanged
- normalises tags: trimmed, split on commas or semicolons, deduplicated ignoring case

**assessments: marking**

- single choice: full marks when right, negative marks when wrong, zero when blank
- multiple choice is all or nothing
- numeric answers count within the tolerance
- a written short answer waits for a grader; a blank one scores zero
- checks the shape of what the student sends
- percent never goes below 0 or above 100

**assessments: CSV rows**

- reads every question type
- explains what's wrong with a row

**assessments: time zones**

- turns local India time into the right instant and back
- handles a zone with daylight saving

### `tests/assessments/permissions.test.ts` (4)

One allow and one deny per permission rule in the brief and contracts.md section 9: assess.manage, assess.grade, assess.view_results (staff) and self.take_test (learners).


**assessments permissions**

- assess.manage: the HOD changes a course-wide test; the board can't
- assess.view_results: the board sees results across the university; accounts staff don't
- assess.grade: the batch's faculty grade; the board (view only) can't
- self.take_test: an enrolled student takes a test; a parent can't

### `tests/assessments/pool.test.ts` (12)


**assessments: who can write in the question pool**

- admins write anywhere, including the university-wide pool
- a HOD writes in their own department's pool, not another department's or the university pool
- faculty add to and use the pool of a department where they teach a batch, and nowhere else
- faculty edit and remove only their own questions; the HOD edits anyone's in the department
- students can't touch the pool
- a Board / Owner has no pool: listPools is empty (the Tests page hides the button) and searching is refused

**assessments: searching the pool**

- filters by text, tag, type and difficulty, only in pools the actor can use

**assessments: CSV import**

- checks every row first and saves nothing when any row is wrong
- imports the sample file, and importing it again adds nothing
- flags the same question twice in one file, and refuses pools you can't write to

**assessments: tenant isolation**

- assess_questions is isolated per university
- the university-wide pool row is isolated too

### `tests/assessments/seed.test.ts` (1)


**assessments: demo seed**

- adds a 40-question Data Analytics pool, a quiz, a mock test and graded attempts

### `tests/assessments/slots.test.tsx` (7)


**assessments: slots**

- registers every reserved slot key and order
- the course Tests tab lists the course's tests for staff, and not for students
- the batch section shows tests for that batch
- learner slots: course tab, home card and hub results for the student's own batch
- the dashboard card shows short answers waiting, only to people who can grade them

**assessments: the test-scores report**

- is registered with date, course and batch filters, and scoped by reach

**assessments: the expiry job**

- is registered every minute and closes timed-out attempts through the job runner

### `tests/assessments/tests.test.ts` (16)


**assessments: who can create tests**

- faculty create tests only for their own batches, never for the whole course
- the HOD and admins create course-wide tests; another department's HOD can't
- a batch from another course can't be targeted

**assessments: one tests list with a type filter**

- filters by type and shows each person only what they may see
- faculty can't open another batch's test, even by id
- faculty can view a course-wide test but not change it

**assessments: questions, draw rules and publishing**

- picks questions from the pool and adds draw rules, then publishes
- faculty can't add another department's questions to their test
- checks proctoring values and the test window
- settings: answers after close need a close time; targets follow the same rules as creating
- a test students have taken can't be unpublished or deleted

**assessments: test series**

- an ordered set of tests of the same course

**assessments: tenant isolation of test tables**

- assess_tests is isolated
- assess_test_batches is isolated
- assess_test_questions is isolated
- assess_draw_rules is isolated

## assignments-polls

### `tests/assignments-polls/assignments.test.ts` (24)


**creating assignments**

- HOD sets one for every batch; students of both batches are told
- instructions are sanitised: scripts, handlers and javascript: links are removed
- faculty set work for their own batch, but not for another batch or the whole course
- a HOD of another department and the board can't create assignments
- refuses a due date in the past, bad points and an empty title

**who sees what**

- a student never sees or submits to another batch's assignment
- a student from another course or university sees nothing
- staff lists are scoped: faculty see their batches, HOD the department, board read only

**submitting**

- students hand in text and files, resubmit before the due date, and every version is kept
- submitting after the due date is refused when late work isn't allowed
- late work is accepted when allowed, marked late, and loses the penalty when graded
- checks the submission type and file count
- only students may submit (a faculty member is refused)
- moving the due date re-marks ungraded work as late or on time

**grading**

- the queue lists every student of the batch, unsubmitted ones too
- faculty of another batch can't grade, and the HOD and admin can
- refuses marks above the points or malformed, and grades missing work as a zero
- grading emits assignment.graded with the score, tells the student, and audits
- returned files reach the student; points can't change after grading
- the to-grade summary counts waiting work per batch for the people who grade it

**editing and deleting**

- only staff who manage every covered batch edit or delete; dropping a batch with work is refused
- faculty edit and delete assignments for their own batch

**batch switches**

- ungraded work follows the student to the new batch, so its faculty grade it
- work for an assignment the new batch doesn't have stays with the old batch, and the student still sees it read only

### `tests/assignments-polls/files.test.ts` (13)


**file access**

- storage keys always start with the university id and the module
- the submitting student opens their own file through a short-lived signed link
- another student can't open it
- that batch's faculty, the HOD and admins can open it
- faculty of another batch can't open it, nor can the board or another university
- attachments open for students the assignment is for and staff who can see it
- a returned file opens for the student and their grader only
- a staged upload opens only for its uploader
- only students in the assignment upload work; only staff who manage the course upload attachments
- large files arrive in parts and are joined; a short part is refused
- the last part joins the file in its own request, so the finish call needs no parts on its disk
- the daily job removes uploads nobody saved, and keeps saved files

**upload limits**

- one person can't pile up unsaved uploads

### `tests/assignments-polls/isolation-and-jobs.test.ts` (13)


**tenant isolation of every assignments-polls table**

- asgn_assignments
- asgn_assignment_batches
- asgn_submissions
- asgn_submission_versions
- asgn_files
- poll_polls
- poll_options
- poll_votes
- poll_voters

**the daily reminder**

- reminds students who haven't handed in, the day before the due date, once
- the job is registered daily, with the poll announcer hourly

**helpers**

- converts deadlines between the university's wall clock and instants
- applies late penalties and parses marks

### `tests/assignments-polls/polls-list.test.ts` (5)

Courses › Polls (admin redesign 4.6, part 12d): polls across courses, for the people who run them. An admin sees every poll, a Head of Department their department's, a teacher the polls that reach a batch they teach; Board or owner and students hold no poll.manage and see none.


**listStaffPolls**

- gives an Institute Admin every poll across courses, open ones first, with its course, reach and votes
- gives a Head of Department their own department's polls only
- gives a teacher the polls that reach a batch they teach, and says which they may change
- puts closed polls last, the newest first
- gives nothing to people who don't run polls, or to another institute

### `tests/assignments-polls/polls-page.test.tsx` (4)

Courses › Polls as rendered (admin redesign 4.6, part 12d): polls across courses with their course, who they reach, votes and state; pills filter by state; each row opens the course's Polls tab; and someone who runs no polls is told where polls are added.


**Courses › Polls**

- lists polls across courses: open first, with the course, who it reaches, votes and the leading answer
- filters by state from the address, and ignores a state it doesn't know
- shows a teacher only the polls that reach their batches
- tells someone with no polls where polls are added, and shows them no table

### `tests/assignments-polls/polls.test.ts` (11)


**creating polls**

- HOD adds a course-wide poll; faculty add one for their own batch only
- validates the question, options and window
- students are told when a poll opens: at once, or by the hourly job

**voting**

- students vote once while the poll is open; voting twice is refused
- two votes racing at once still count once
- a student never sees or votes in another batch's poll, or with an option from another poll
- anonymous polls store ballots without the voter; staff see totals but no names

**results**

- staff always see results; named votes show names for the batches they manage only
- counts completed students and past voters as eligible, so votes never pass it
- students see results only after the poll closes, and only when allowed
- managers close a poll early and delete it; others can't

### `tests/assignments-polls/seed.test.ts` (2)


**assignments-polls seed**

- adds two assignments per running batch, a mix of work, files and a closed poll with results
- generates valid one-page PDFs locally

### `tests/assignments-polls/slots.test.tsx` (11)


**slots registered by assignments-polls**

- uses the reserved keys and orders from contracts section 3
- course tabs: staff see Assignments, only managers see Polls; students and accounts see neither
- the batch section shows for that batch's faculty but not another batch's
- learner slots show for students on their own records only
- the to-grade card shows for graders, not for students

**slot rendering**

- the Assignments tab lists the course's work with counts and a New assignment button
- the Polls tab shows results and the add form to managers
- the to-grade card lists waiting work for its grader only
- the learner tab, home card and grades section show the student's own work

**grading view**

- opens waiting work, then says all handed-in work is graded instead of opening someone who handed nothing in
- says nothing is handed in yet when no one has

## batch-plan

### `tests/batch-plan/calendar-chips.test.tsx` (2)

The batch calendar's class chips stay readable (section 6.13: AA contrast). Part 3b moved the sections' colours to the series tokens (cat-1 to cat-5) while the chips still faded their lines to 75–85%, which took 12 px text on the soft colours below 4.5:1.


**the batch calendar's class chips**

- write each section in its own colour at full strength, at least 4.5:1 on its soft colour
- never fade a line: the section's name stands out by weight instead

### `tests/batch-plan/service.test.ts` (34)


**tenant isolation**

- batch_sections is isolated
- batch_plan_days is isolated

**incharge**

- a HOD sets it (allow); faculty and students cannot (deny)
- must be on the department's teaching staff or an institute admin
- someone whose teaching role has ended can't be picked
- can be cleared
- gets enrolment requests like the batch's faculty do

**sections**

- create: allowed with batch.update, denied without
- validates the name
- edit: allowed with batch.update, denied without; only the fields given change
- days: allowed with batch.update, denied without; replaced as a whole, with topics and times
- validates days
- the same day twice for one section is refused by the database too
- reorder: allowed with batch.update, denied without
- delete: allowed with batch.update, denied without; its days go with it
- a recorded batch has nothing to plan

**a section's faculty**

- assign: allowed with batch.update, denied without
- someone outside the department's teaching staff is refused
- a department teacher who isn't on the batch is added to it: needs batch.assign_faculty (deny, then allow)
- visiting faculty join with their access end date, and days after it are flagged
- removing someone from the batch clears them from its sections, and says which

**the dated timetable**

- read: allowed with batch.view (HOD, the batch's faculty), denied without
- a student reads their own batch's full timetable (allow), nobody else's (deny)
- the weekly timetables carry section, section faculty, topic and day number
- a batch without a plan keeps its sessions exactly as before
- cancelling a class shifts every later day; an extra class brings the last day back
- changing the batch's dates moves the whole plan

**students hear about plan changes once per save**

- one notification for a save that touches many days
- nothing when the upcoming days look the same
- a new topic, a new faculty member, a rename and a removed section each tell students once
- nothing for a batch whose classes are all in the past

**copy the plan from another batch of this course**

- allowed with batch.update, denied without
- faculty the copier may not add are left out, and named
- refuses a batch of another course, the same batch, and a batch with no plan

### `tests/batch-plan/timetable.test.ts` (31)


**day ranges**

- reads ranges and single days, sorted and without repeats
- says exactly what is wrong
- writes them back the same way

**Day N is the Nth class date**

- numbers the distinct class dates in order
- maps the plan onto dates
- a cancelled class (a holiday) shifts every later day
- a rescheduled class keeps its place in the count but takes its new date and time
- an extra class adds a day and pushes later days back
- an extra class on a day that already has one does not add a day
- a class moved or added outside the batch's dates still counts
- changed dates and weekly timings move the whole plan
- stores nothing dated: the same plan gives the same days whatever the order of its rows

**shared days**

- one session, two sections: they share it
- two sessions, two sections: paired in order of the sections
- two sessions, three sections: the last session is shared
- two sessions, one section: it teaches both
- sections with their own times split one session
- a section with its own time takes its session; the others get the sessions left
- a session nobody is planned for stays on the timetable, empty
- a time outside the class is reported, and still shown

**problems are reported, never thrown**

- class days with nothing planned
- planned days beyond the class days the dates allow
- sections with no faculty, and sections with no days
- a visiting faculty member whose access ends before one of their days
- a plan written before there are any class days
- a batch with no plan at all
- ignores plan rows of a section that isn't there

**the weekly timetable carries the plan**

- adds day number, section, its faculty and the topic
- leaves a day with no plan to the batch's faculty
- marks the classes a faculty member teaches
- leaves other batches' sessions alone

## calendar

### `tests/calendar/changes.test.ts` (21)

Changes to a batch's classes (session overrides): the latest cancel or move of a class is the one that stands, extra classes stand side by side, a change can be taken back, and nothing depends on the order the database returns rows in.


**the latest change to a class**

- moved twice, shows only where it was moved last
- cancelled then moved is moved; moved then cancelled is cancelled
- leaves extra classes alone, on the same date too
- is the one that counts for changes stored before this rule, whatever order they come back in
- two saves at once leave one change standing

**taking a change back**

- puts the class back as usual, or takes the extra class off, and tells students
- is for people who may change the batch, at its institute

**a class moved to a day with no usual class**

- is cancelled or moved again by the date it was moved to
- is refused when it can't tell which class is meant, or there is no class to change
- when cancelled, tells students what still runs on the day it was moved to
- stays when the usual class of that day is cancelled, and students are told it does

**a day with two usual classes**

- is cancelled or moved as a whole, and students are told it's both

**what can still be taken back**

- is a change whose classes haven't ended
- refuses classes that have gone by; a moved class still to end can be cancelled
- lets a class under way be cancelled, brought back or moved, but not one added in the past
- calls off exactly the moved class asked for, even once its original day has no usual class
- through the form, changes the class of the date asked for, or says which to use when two could be meant

**changes stored before the latest-wins rule**

- read as the latest change only, in the timetable and in the marketplace's clash check

**times and days that changed**

- refuses a moved or extra class that ends before it starts, and reads old ones as running past midnight
- treats a class moved within its own day as that day's change once the batch stops meeting then
- on a day the batch no longer meets, an old cancel doesn't hide that day's extra classes

### `tests/calendar/clashes.test.ts` (11)

Clash rules without a database: weekly clashes, one-off clashes from moved and extra classes, the cap on one-off clashes, marking clashing classes on a timetable, and the wording.


**weekly clashes**

- still names the weekday and time, once per weekday
- weekly batches that never meet together don't clash

**one-off clashes**

- an extra class of the new batch on a weekday morning clashes on that date
- a class the existing batch moved onto the new batch's time clashes on that date
- a moved or extra class at a free time, or outside the other batch's dates, doesn't clash
- an extra class can clash even when the batches' dates never overlap
- reports at most a handful of one-off clashes per batch

**marking clashes on a timetable**

- marks both classes that meet at the same time, and nothing else

**wording**

- one sentence naming the other batch and when
- names several batches and keeps one-off dates
- says nothing when nothing clashes

### `tests/calendar/joining.test.ts` (21)

Joining a batch, by every path, puts it on both calendars at once: the student's timetable (studentTimetable, which the learner home and timetable pages read) and the batch's roster and seat count. Also the firm seat rule, by every path: no two batches at the same time (catalogue, approval, staff adding a student, switching, changing a batch's timings, the marketplace across institutes), and single overlapping classes marked on the timetable.


**every way of joining shows on both calendars at once**

- self-enrolling from the catalogue
- asking to join, then being accepted
- staff adding a student
- buying a seat in a live batch on the marketplace
- switching batch: the new batch appears and the old one disappears

**no two batches at the same time**

- the catalogue picker marks a clashing batch as not choosable, and joining it is refused with the batch named
- a single extra class that overlaps is not a reason to refuse: the student joins, and the timetable marks that one class
- staff adding a student who clashes are refused, with the other batch named; there is no way to add them anyway
- asking to join a clashing batch is refused; a request that came to clash later can't be accepted
- a switch to a clashing batch is refused when asked, and when it came to clash before the HOD decided

**changing a batch's timings**

- is refused when it would put a student in two classes at once, naming them; a single moved class is still allowed
- changing the dates is refused the same way, and only for clashes the change would create

**who may add students**

- staff who edit the batch may; faculty, students and another institute's admin may not
- only the institute's students can be added, and a full batch says how to make room
- a student who asked for a seat gets the place staff give them instead

**marketplace clashes across institutes**

- names the batch the buyer already has at another institute, and skips other time zones
- a live seat that clashes can't go in the cart or be bought, wherever the buyer's other batch is
- two live seats that meet together can't share a cart, and a cart that came to clash can't be checked out
- in a cart, two seats that meet together warn about each other

**the faculty timetable**

- shows the batches a faculty member teaches, and nothing to someone who teaches none
- is in the menu only for people who teach batches

### `tests/calendar/timings-from-a-date.test.ts` (15)

A running batch's weekly timings change from a chosen day. Classes before that day keep the times they had, so the attendance taken in them stays attached to them. Before this, saving new timings rewrote every past class, and their attendance was left pointing at class times that no longer existed.


**new weekly timings start on a chosen day**

- classes before that day keep their times, and classes from it have the new ones
- attendance taken before the change still counts after it
- with no day chosen they start today, or tomorrow once today's class has started
- a day in the past is refused, and so is today once today's class has started
- a batch that hasn't begun has its timings replaced outright
- a second change before the first has started replaces it
- saving the same timings again changes nothing
- students are told the day the new timings start

**a running batch's dates can't leave a held class outside them**

- the start can't move past classes already held, and the end can't move before them
- a batch that hasn't begun can move its dates freely

**clashes follow the timings in force on each date**

- slotsOn and timingSpans read the stretches in order
- a batch that met at the old time, and ended before the change, is no clash with the new time; one that runs on is
- a change that would put a student in two classes at once is still refused

**who may change timings from a day**

- the HOD may, and faculty and students may not

**tenant isolation**

- batch_past_slots is isolated per university

## certificates

### `tests/certificates/expiry.test.ts` (5)


**daily expiry job**

- sends one renewal reminder N days before expiry
- marks certificates past their last valid day as expired, once, and tells the student
- an expired certificate shows as expired on the verify page
- skips certificates that have been renewed, and courses without a reminder
- runs through the core job runner as certificates.expiry, once per university

### `tests/certificates/isolation.test.ts` (3)


**certificates tables are isolated per university**

- cert_templates
- cert_rules
- cert_certificates

### `tests/certificates/issue.test.ts` (14)


**automatic issue on enrolment.completed**

- issues one certificate with a stored PDF, emits certificate.issued and tells the student
- the same enrolment.completed delivered twice yields one certificate
- two first deliveries racing still yield one certificate
- a course with certificates turned off issues none
- a rule with automatic issue off issues none on completion, but staff can issue by hand
- uses the rule's template and validity, frozen at issue

**manual issue and revoke need cert.issue**

- Admin and the course's HOD may issue; other HODs, faculty, board and students may not
- Admin and the course's HOD may revoke; other HODs, faculty, board and the student may not
- dates a certificate by the day it was issued where the institute is, not the UTC day
- gives the day a certificate was revoked as the day it was where the institute is
- a reason is required for both
- refuses a second certificate while one is valid; after revoking, a new one follows the old
- renews only when the certificate has expired or is close to expiry
- refuses enrolments that are not confirmed, and future completion dates

### `tests/certificates/learner.test.ts` (6)


**learners see and download their own certificates**

- lists only the learner's own, downloads them, and hides other people's
- a revoked certificate can't be downloaded by its holder, even from a saved link; staff still can
- a certificate whose stored PDF went missing (another serverless instance) is drawn again and downloads
- alumni keep full access after graduating, even when the course's enrolment ended

**staff see certificates within their reach**

- faculty see their own batches only; HOD and board see the course
- issue candidates say what issuing would do

### `tests/certificates/lib.test.ts` (14)


**certificate codes**

- are 12 characters of Crockford base32 and practically unique
- normalise what people type, and reject anything that can't be a code

**validity and status**

- adds calendar months and ends the day before
- revoked wins, then expired after the last valid day

**links and names**

- uses CERTIFICATE_VERIFY_BASE_URL, and refuses to guess in production
- a demo deployment on Vercel links to its own address, never localhost
- download names are plain ASCII

**rate limiter**

- allows the limit per window and per key
- keeps a bounded number of keys
- reads the visitor from forwarding headers

**rendering**

- reads PNG sizes and refuses other files
- brand colours fall back to Zinny green
- wraps long text instead of overflowing
- draws every design as a PDF with the text in it and as matching SVG

### `tests/certificates/remote-image.test.ts` (8)


**logo fetch refuses Zinny's own network (SSRF)**

- a redirect to http://127.0.0.1 returns null and is never fetched
- a redirect to an https private IP literal or the metadata address returns null
- a private IP literal is refused before any request
- a name that resolves to a private address is refused by the connection's own lookup
- follows at most 3 redirects, each checked
- refuses an answer that is too large, and returns a good image's bytes
- loadLogo returns null for http and private addresses
- knows public from private addresses, IPv4 and IPv6

### `tests/certificates/rules.test.ts` (4)


**certificate rules per course**

- without a rule a course uses the default template, issues automatically and never expires
- Admin and the course's HOD may save rules; another HOD, faculty and board may not
- checks the numbers
- refuses archived templates, and falls back to the default if a rule's template is archived later

### `tests/certificates/slots.test.tsx` (4)


**certificates slots**

- registers the reserved keys and orders
- course tab: rules and issuing for Admin and HOD, a read-only view for faculty and board, nothing for students
- learner tab and hub section show the learner's own certificate
- dashboard card: this month's count within the viewer's reach

### `tests/certificates/templates.test.ts` (8)


**templates**

- a university starts with three designs, Classic as the default, created once even when requests race
- only university-wide cert.manage (Institute Admin) may change templates; staff with cert.view may look
- validates wording and signatories
- stores PNG or JPEG signature images and refuses anything else
- one default at a time; the default and templates in use can't be archived
- counts the courses using each template and the certificates issued with it
- new templates use one of the three designs
- previews draw the draft with sample data, escaping what was typed

### `tests/certificates/verify.test.ts` (5)


**public verify page**

- shows only student name, course, institute, issue date and status
- works across universities by exact code only
- shows a revoked certificate as revoked
- shows an expired certificate as expired, even before the daily job marks it
- is rate-limited per visitor, with a tighter limit on codes that don't exist

## components

### `tests/components/calendar.test.ts` (8)


**calendar**

- lays a month out from Monday, with blanks before the 1st
- knows leap years
- moves across month and year ends
- stops at a shorter month's last day
- starts weeks on Monday
- writes dates for people

**clock**

- is empty without a time
- keeps a saved minute that falls between the steps

### `tests/components/charts.test.tsx` (8)


**scales and labels**

- rounds the axis up to an easy number
- writes axis figures short, Indian style, and full figures in the tooltip and table
- labels every nth period counting back from now, so now always has its label
- draws a bar with a 4 px round top and a flat foot

**BarChart**

- draws brand bars at 85%, the current one in gold, and the previous period dashed
- shows the same numbers as a table, from its header
- says so when there is nothing to draw

**LineChart**

- draws a brand line with the current point in gold and the previous period dashed

### `tests/components/command-palette.test.tsx` (9)


**matching**

- finds a command by its label, its old names and its detail; every word must match
- keeps the groups in order, best first within each, and drops empty groups

**CommandPalette**

- opens with Ctrl K or Cmd K, focused on its box, and closes with Escape
- opens from a button through openCommandPalette()
- filters as you type; an old name finds its page
- moves with the arrow keys and opens with Enter, through the router
- runs a command that acts in the browser
- brings what was opened back first, under Recent
- adds records found as you type, after a short pause

### `tests/components/data-table.test.tsx` (13)


**DataTable**

- lays columns on one grid: priorities collapse to nothing, numbers sit on the right
- hides priority 3 below 840 px of table and priority 2 below 640, and stacks rows on phones
- has a 40 px head of meta 500 on the sunken band that stays under the top bar
- stretches the record's link over its row, with a chevron at the end
- shows one quiet action, then More, on every row
- sorts through the address: again on the same head flips it, the default leaves the address bare
- keeps other filters and starts at the first page when the sort changes
- ticks rows and shows the bulk bar: n selected, its actions, Clear
- ticks a range with Shift, and Clear unticks everything
- shows 8 placeholder rows while loading, after 160 ms
- puts its empty state inside the card
- dims its rows while new ones load, after 160 ms
- uses compact 40 px rows with meta text for monitors

### `tests/components/dialog.test.tsx` (8)


**typed confirmation**

- matches the same words, whatever the case or spacing, and never an empty answer
- gives the server the same check, on what the form posted

**ConfirmButton**

- names the thing and its effect, and confirms in solid red
- wakes the button only when the web address is typed, and sends what was typed
- can't be sent with Enter before the text matches
- keeps an error in the dialog
- closes on Escape and gives focus back to its button
- runs onConfirm when there is no server action

### `tests/components/filter-bar.test.tsx` (13)


**FilterBar**

- reads the address: the search, each pill's value, the sort and the count
- shows no Clear when nothing is set
- applies the search 250 ms after typing stops, in place and from the first page
- applies a pill's choice at once, and its first option takes the filter off
- keeps the rarer filters under More filters; a pick in its dropdown with a mouse or a finger applies at once
- takes a day picked with a mouse or a finger in More filters' calendar
- takes a day picked with a pointer in a dates pill's calendar
- sorts from its menu, leaving the default sort out of the address
- clears its own filters and keeps the rest of the address
- keeps what was typed after a search it sent, when that search lands late
- keeps a trailing space while the search lands, so the next word doesn't run into the last
- drops typing still waiting when the address changes from outside
- follows the address when it changes from outside (Back, a link)

### `tests/components/menu.test.tsx` (9)


**Menu**

- puts destructive items last, after a divider
- opens from the keyboard on its first item and moves with the arrows, skipping what's off
- jumps to an item by its first letters; the same letter again moves on
- closes on Escape and gives focus back to its button
- gives focus back to its button after an item's question closes, though the item has gone
- closes on Tab, back on its button so Tab carries on from there
- runs an item with Enter and closes
- opens on a click without choosing an item, and a click runs one
- filters a long picker as you type, and marks the chosen option

### `tests/components/motion.test.tsx` (5)


**SheetMorph**

- gives every button that opens one sheet a name of its own
- shares the name with the sheet only for the button that opened it
- names a menu after one of its items opened the sheet, without repeating a button's name
- names nothing with reduced motion: the sheet fades in on its own
- names a row and its page alike, with motion

### `tests/components/pagination.test.tsx` (8)


**the page maths**

- reads only the sizes it offers
- works out the rows of a page, and nothing past the end

**Pagination**

- reads 1–25 of 312, with Previous off on the first page
- turns Next off on the last page, and Previous goes back, dropping page=1
- says so past the last page, and Previous goes to the last one
- changes the page size in the address and starts again from the first page
- shows nothing for an empty list
- pages a log by cursor, labelled Newer and Older

### `tests/components/sheet.test.tsx` (17)


**the address**

- builds a sheet's address from the page's, and takes it off again with its parameters

**Sheet**

- opens from ?sheet= in the address, with focus in its first field
- stays open after a refresh
- is closed without ?sheet=, and its link opens it by pushing its address
- closes on Back
- steps back through history when its own button opened it
- opened straight from an address, closes by taking itself off the address (no history step)
- keeps Tab inside
- asks before Escape throws away a change
- gives focus back to the button that opened it
- closes on a click on the scrim, which the open sheet keeps live
- asks first when a click on the scrim would throw away a change
- keeps the toasts live while it is open, so a toast raised then is read out and can be pressed
- opens a dropdown in the sheet above the sheet, and Escape there closes only the dropdown
- leaves keys alone that a popup opened from it, or something inside it, has handled
- closes after its form succeeds, and shows the message as a toast
- keeps an error at the top, and what was typed

### `tests/components/toast.test.tsx` (7)


**Toast**

- shows a success in a polite status region, and leaves after 5 seconds
- waits while the pointer is on it, and counts on from where it stopped
- waits while focus is inside it
- offers Undo when given one
- shows three at most, the oldest leaving first, and can be closed early
- sits on the page body, so a sheet or dialog that makes the page inert leaves it live
- works from anywhere through toast(), with one region however many providers

## connect

### `tests/connect/api.test.ts` (39)

The website connection (v2 first release, step 2, parts 1 and 2): the four calls an institute's website makes, the courses that match themselves, and the rule that places a student or leaves them waiting with one reason.


**tenant isolation**

- conn_courses is isolated
- conn_events is isolated
- conn_orders is isolated

**send a student**

- makes the login, the student record and the student ID, from what the website sent
- sending again changes the institute's copy only, never the login
- never changes a login that already exists, and answers the same as for a new email
- ties a student the institute already had to the website's ID
- refuses a second student with an email one of their students already uses
- says which fields are wrong, and keeps a sentence with nothing personal in it
- two calls at once for the same student make one student
- with a test key says what would happen and saves nothing
- needs a key, and a key reaches only its own institute
- is for the website connection: an admin may call the service, a HOD or a student may not

**send an order**

- records a new website course by itself and leaves the student waiting: not matched
- places the student when the course is matched, the amount is the fee, and the batch has a seat and no clash
- counts the fee as met by the price before tax too
- leaves the student waiting when the amount differs from the fee
- leaves the student waiting when the batch is full
- leaves the student waiting when the batch clashes with one they are in, and names it
- keeps no name in the sentence when the student already studies the course
- the same order ID again changes nothing; with other details it is refused
- a retry with the same Idempotency-Key gets the first answer back
- asks for the student first, and checks the amounts and the time
- with a test key says what would happen and saves nothing
- with a test key answers for a student who was only sent with a test key
- is for the website connection: an admin may call the service, a HOD may not

**courses that match themselves**

- offers running batches, and only an admin chooses

**list courses**

- lists published courses with open batches, the fee, timings and seats left

**get a sign-in link**

- returns a one-time link that signs the student in, and is never kept for retries
- never opens a login somebody already had: the link leads to their own sign-in
- refuses an unknown student, a student who has left, and a body
- with a test key returns a link that opens nothing

**what arrived, as sentences**

- masks personal details in the payload it keeps
- keeps no name or contact in the row, and follows the student record's name
- D8: a website ID is masked only when it looks like an email or a mobile
- D8: a student ID that is an email or a mobile is never kept in the log or the audit trail, and still finds the student
- stops keeping refusals from a website stuck in a loop
- is for whoever manages the connection, and old sentences are cleared

**the people it never becomes**

- a website student who is also staff elsewhere gets only the student role here

### `tests/connect/arrivals.test.ts` (12)

Arrivals (v2 first release, step 2, part 3): everyone who paid on the website and has no seat, the batch suggested for each, the one reason a person is needed, and placing one student or all of them without ever breaking a seat rule.


**who is waiting, and what is suggested**

- shows a student whose course isn't matched, with the reason and nothing to place in yet
- suggests the matched batch once the course is matched, with the seat map's numbers
- says when the amount differs from the fee, and still suggests the batch
- suggests another batch of the course when the matched one is full, and says so
- names the batch a student would clash with, and suggests one that doesn't
- shows a website order recorded without the connection (loaded by CSV), in its own course

**placing**

- places a held order: it becomes a Zinny order with its seat, and the batch is remembered
- never places into a full batch: the order stays as it was
- never places into a batch that clashes with one the student is in
- keeps a recorded order in its own course
- places all where suggested, and leaves out whoever no longer fits

**who may see and place**

- a HOD sees and places their own department's arrivals, without the money; others are refused

### `tests/connect/first-visit.test.ts` (8)

The student's first visit (v2 first release, step 2, part 4): a student who arrives through the institute's website confirms their mobile with a code and accepts how their details are used, and can then sign in directly. And the lines it must not cross: a session the website opened never touches a login somebody already holds.


**the first visit**

- is due for a student who came from the website, and shows their first class
- confirms the mobile with a code, records the consent, and then they can sign in directly
- lets a student type another number, and one who was sent with no number at all
- asks a student under 18 for their guardian, through privacy's own flow, only while the visit is due

**a login somebody already had**

- is never opened or changed by the website's link; its owner signs in and does the visit themselves
- can't be given a mobile number from a website session, whatever the record says

**a login whose owner has set a password before the first visit**

- can't have its age stated from a website session, and a limited session never opens it to the website

**who has a first visit**

- only a student with a website ID, and never someone looking as them

### `tests/connect/import.test.ts` (7)

Loading earlier students (v2 first release, step 2, part 4): the CSV import's optional columns for the website's student ID and for one order paid on the website.


**CSV import: students from before the website was connected**

- keeps the website's ID, records the order, and gives the seat when the batch is of that course
- keeps order_paid_on as that day in the institute's own time zone
- without a batch, or with a batch of another course, the order waits in Arrivals
- gives the seat in a batch that is closed to new sign-ups, as staff placing a student may
- checks every row first: nothing is saved unless all are right
- never lets the website's link open a login that existed before the import
- orders need someone who manages fees; people without the order columns import as before

### `tests/connect/sample-website.test.ts` (11)

The sample institute website (/sample-website): it calls the real keyed API exactly as an outside website would, keeps the key on the server, and only lets a visitor ask for their own sign-in link.


**sample website: configuration**

- is not connected without a key, or with something that isn't a website key
- calls the API on APP_URL when set, else on the request's own origin, and knows a test key
- charges the fee plus its tax, so the fee always matches

**sample website: through the real API**

- lists the institute's courses from GET /api/v1/courses
- with a test key answers as the API would and saves nothing
- with a live key sends the student and the paid order: waiting first, placed by rule once matched
- refuses a batch that isn't on sale instead of sending anything
- says plainly when Zinny refuses the key, and never repeats the key

**sample website: the visitor's own sign-in**

- accepts only a cookie signed with the key

**sample website: pages**

- shows the courses and never puts the key in the HTML
- says the site isn't connected when there is no key

## content-progress

### `tests/content-progress/curriculum.test.ts` (16)


**curriculum: sections and lessons**

- HOD adds sections and lessons; anyone who can see the course reads them in order
- renames, reorders and deletes sections
- reorders, moves between sections, edits and deletes lessons
- refuses bad input with a message that says how to fix it
- a lesson can't be added to another course's section
- every change is in the audit log

**curriculum: lesson content**

- text is sanitised before it is stored, and a lesson is ready only with content
- video lessons take a YouTube or Vimeo link; link lessons take http(s) only; live lessons are ready at once
- changing a lesson's type removes its content

**curriculum: who edits (content.manage)**

- admins, the course's HOD and faculty who teach one of its batches can edit
- faculty can't edit a course they don't teach
- a HOD of another department, the Board and students can't edit
- another university's staff can't see or touch the curriculum
- the Curriculum tab shows edit controls only to content.manage holders

**curriculum tables are isolated per university**

- content_sections
- content_lessons

### `tests/content-progress/learn.test.ts` (21)


**who can open lessons**

- an actively enrolled student opens lessons and their files
- a student who isn't enrolled in the course can't open its lessons, mark them or get their files
- a held (unpaid), cancelled or ended enrolment doesn't open lessons; a completed one may review them
- a locked drip lesson shows when it opens, but not its content, and can't be completed or downloaded
- lessons without content are hidden from students
- staff without a learner role, and other universities, can't use the learner routes
- text is sanitised again when shown, whatever was stored

**progress**

- course % counts required lessons only; optional lessons don't count
- emits lesson.completed once per lesson and course.progress when the percentage changes
- at 100% the enrolment completes through core, and enrolment.completed is emitted once
- completion fires exactly once even when the last two lessons complete at the same moment
- curriculum changes recount progress: removing the last required lesson completes students who did the rest
- adding a required lesson lowers active students' percentage
- making a required lesson a live class recounts learners who bought recordings only
- progress belongs to the learner: re-enrolling later counts lessons already done

**video progress**

- adds up the parts watched and completes the lesson at 90%
- a forged report of the whole video in one go doesn't complete it
- the progress route takes JSON from the same site only and checks enrolment

**continue learning**

- shows each active course's next unfinished lesson, most recently studied first
- next is the first unfinished required lesson; optional lessons come after the required ones
- a locked lesson opened by URL isn't recorded as the current lesson

### `tests/content-progress/lib.test.ts` (21)


**course percentage**

- is completed required lessons ÷ required lessons, rounded down
- is 0 when a course has no required lessons, and never above 100

**drip**

- opens N days after the student's batch starts
- opens on a fixed date whatever the batch
- lessons without drip are open from enrolment

**video links**

- keeps the hash of unlisted Vimeo videos
- embeds YouTube without cookies

**link lessons**

- only take http(s) addresses

**lesson content**

- knows when a lesson has what it needs
- reads malformed content as empty

**text lessons are sanitised**

- removes scripts, event handlers, styles and dangerous links
- keeps the formatting the editor makes
- measures the visible text

**watched parts of a video**

- merges overlapping and touching ranges
- counts rewatching once
- never adds more new time than really passed
- completes at 90%

**uploads**

- splits files into parts of at most 4 MB
- reads the real type from the first bytes
- makes file names safe for storage keys

**seed PDFs**

- are valid PDF files with a cross-reference table

### `tests/content-progress/slots.test.tsx` (5)


**learner slots**

- learnerCourseTabs.lessons shows the outline, progress and what's next
- adminCourseTabs.curriculum shows the recorded batch as Recorded lessons in Progress by batch
- learnerHomeCards.continue-learning shows the next unfinished lesson, and nothing without courses

**handlers and jobs**

- are registered under content-progress ids
- the safety nets complete an enrolment left at 100% when completing was interrupted, exactly once

### `tests/content-progress/staff.test.ts` (12)


**batch progress view (content.view_progress)**

- shows every student with %, last activity and status to staff of the batch
- is refused to faculty of other batches, students and other departments' HODs

**mark complete for courses finished offline (enrolment.complete)**

- HODs and admins mark a student complete; core emits enrolment.completed once
- faculty, the Board and students can't mark complete
- refuses an enrolment that isn't in the batch named

**report: course and batch progress**

- is registered with its filters and permission
- gives progress and completion counts by course and batch, scoped to the viewer
- filters by batch, department and date range, and refuses bad filters

**report dates and the recorded batch**

- keeps every batch that runs during the range, and shows the recorded batch as Recorded lessons

**progress of the recorded batch**

- leaves live classes out, as the buyer's own progress does

**progress tables are isolated per university**

- content_lesson_progress
- content_course_progress

### `tests/content-progress/uploads.test.ts` (10)


**lesson file uploads**

- uploads a video in parts, joins them and points the lesson at the file
- replacing a file deletes the old one; changing the lesson type deletes it too
- replacing a file keeps the old one while another lesson still plays it (a lecture sold on the marketplace)
- two uploads finishing at the same moment for one lesson leave the lesson's file in place and remove only the other
- finishing the same upload twice at the same moment stores the file once and keeps it
- checks the real file type, the size and each part's length
- only people who edit the course upload, and only to their own upload
- works through the route handlers, which refuse other sites
- abandoned uploads are cleaned up after a day
- content_uploads is isolated per university

## core

### `tests/core/admin-layout.test.ts` (3)

Both panels render in the one shell (admin redesign, part 5): the rail is the full-height brand-deep column with only its contents sticky, the page column sits beside it, and the top bar sticks. A real layout check (no sideways scroll, nothing folding) is in the browser click-through recorded in docs/handoff/admin-redesign/part5.md.


**the panels' shell**

- both layouts render the app shell
- the rail is the full-height column, without sticky; an inner wrapper holds the sticky, one-screen part
- the page column is 248 px and the top bar 56 px and sticky

### `tests/core/api-keys.test.ts` (10)

API keys for the website connection (v2 first release, step 1, part 3): made once, stored only as a hash, listed without the secret, revoked for good.


**tenant isolation**

- api_keys is isolated
- api_idempotency is isolated

**making, listing and revoking keys**

- returns the full key once, stores only its hash, and lists it by a short prefix
- logs every create and revoke, and the log never holds the key or its hash
- only someone who manages the website connection may: an Institute Admin, not a HOD, accounts, faculty or a student
- a key can't make or revoke keys, and neither can the Zinny team in support mode or signed in as the admin
- a key's actor is not taken for the institute's own system jobs
- refuses a missing name, an unknown mode and a twenty-first live key

**resolving a key**

- finds the institute and mode of a live key, and notes when it was last used
- refuses a revoked key, a key with one character changed, and anything that isn't a key

### `tests/core/api-kit.test.ts` (26)

The keyed API kit (v2 first release, step 1, part 3): /api/v1/* answers a bearer key and nothing else, with one error shape, validation, rate limits, safe retries, and a test mode that saves nothing.


**GET /api/v1/ping**

- answers a live key and a test key with the institute's name and the key's mode
- refuses a revoked key
- refuses a request with no key, a wrong scheme or a made-up key, and never repeats the key back
- refuses cookie sign-in outright: a signed-in browser without a key gets nothing
- refuses the key of an institute that is suspended

**one error shape**

- unknown paths, wrong methods and bad bodies all answer { error: { code, message } }
- validation says which fields are wrong
- a service's own refusal keeps its code and message; an unexpected failure says nothing about why
- path parameters and the query reach the handler

**a test key**

- checks the call and answers with what would have happened, and saves nothing
- ignores Idempotency-Key, because nothing is kept

**safe retries with Idempotency-Key**

- runs a write once and gives the same answer again
- refuses the same key for a different request, and a key that is too long
- never keeps the answer of a route that says its answer holds a secret
- does not keep a refusal: fixing the problem and retrying with the same key works
- another key of the same institute may use the same Idempotency-Key
- a repeat that arrives while the first is still running is told to wait, and runs nothing
- a request that died is taken over after five minutes, and can't then wipe or overwrite the answer of the one that took over
- an answer is given again for a day, not longer, even before the daily clear-out
- a test key refuses a badly shaped Idempotency-Key just as a live key does
- the daily job clears replies older than a day

**rate limits**

- answers 429 with Retry-After once a key has used up a route's limit
- stops a network that keeps sending wrong keys, without locking out a right one

**the route slot and the cross-site check**

- core registers ping, modules add theirs, and two routes can't share a method and path
- a fixed path beats one with a parameter whichever was registered first, and a HEAD is answered as a GET
- only /api/v1 is let past the cross-site write check, because it never reads a cookie

### `tests/core/core-api.test.ts` (14)


**contracts section 8: the core API facade**

- exports exactly the listed functions

**context and lookups**

- universityLite and todayFor describe the tenant's university
- peopleLite returns people in the order asked and skips other universities' people
- getCourseLite, batchLite and listCourseBatches
- lookups across universities find nothing
- facultyBatchIds, batchStudentIds, studentEnrolments and enrolmentById

**markEnrolmentCompleted**

- only Admin, HOD or the system may complete an enrolment
- completes once and emits enrolment.completed once, even when called twice at the same time
- refuses enrolments that aren't active

**money hooks for payments**

- orderForCheckout shows the student their own order only
- markOrderRefunded needs finance.refund, only refunds paid orders, and is idempotent
- the mock gateway refunds

**Zinny team: universities and platform roles**

- updateUniversity needs platform.manage_universities, validates, and logs
- grantPlatformRole and revokePlatformRole are Super Admin only and invite new people

### `tests/core/core-events.test.ts` (9)


**core emits the catalogue events**

- enrolment.confirmed for a free enrolment
- payment.confirmed and enrolment.confirmed when a paid order is confirmed, once
- no enrolment.confirmed when a late payment has to be refunded
- enrolment.switched when the HOD approves a switch, not when they decline
- enrolment.ended for program courses at graduation, but not for a seat that was only held
- user.invited when a person without a password is added or imported, once per new role
- user.invited for a linked parent
- no user.invited for someone who already has a password
- user.invited for a new university's admin

### `tests/core/cron-schedule.test.ts` (3)

Production cron schedule. vercel.json (the free Vercel preview) holds only the daily run, because Vercel's Hobby plan refuses crons more frequent than once a day. The minute and hour runs and the event safety net are scheduled outside Vercel (README, "Scheduled jobs"). Vercel sends `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is set.


**Vercel cron schedule**

- runs the daily jobs just after midnight in India (18:45 UTC = 00:15 IST)
- stays within Hobby's once-a-day limit
- points at routes that exist, including the ones scheduled elsewhere

### `tests/core/custom-roles.test.ts` (25)


**making roles**

- gives holders exactly what was ticked, and shows the role's name
- logs every change
- refuses a name another role uses, however it is typed
- refuses a role that can do nothing
- won't let a form pick a real role's kind

**who can change roles**

- is only the Institute Admin
- isn't an admin of another institute
- isn't reachable by a custom role, even one with everything ticked
- isn't a Head of Department giving a custom role, even inside their department

**editing built-in roles**

- takes effect on the holder's next load, and can be reset
- only changes this institute's copy of the role
- refuses to let an Institute Admin change Institute Admin, learners or the Zinny team's roles

**giving custom roles**

- adds a person with one, in the department it is given for
- requires a department for a department role
- won't give a custom kind with no role named
- can't give another institute's role
- never lets a row pick up another institute's role

**deleting custom roles**

- refuses while someone holds the role, then works once they don't
- frees the name, and a gone role can't be given
- leaves anyone still pointing at a gone role with only the basics

**the Zinny team**

- lets only a Super Admin manage team roles
- gives a custom team role what was ticked
- keeps team roles out of institutes' lists
- can't touch Super Admin

**tenant isolation**

- keeps one institute's roles from another

### `tests/core/dashboard-compact.test.ts` (2)


**dashboard: compact slot forms**

- modules that used to fill a whole card now offer a compact form
- website rows: shown to people who manage the site, empty for faculty; nothing waiting means no rows

### `tests/core/db-pool-options.test.ts` (3)


**database pool settings**

- defaults to 10 connections with prepared statements on
- turns prepared statements off only for DATABASE_PREPARE=0, for a transaction-mode pooler
- takes the pool size from DATABASE_POOL_MAX and ignores values that make no sense

### `tests/core/events.test.ts` (10)


**contracts section 2: event delivery**

- an event is written in the caller's transaction and disappears if it rolls back
- delivers once per handler even when drainEvents runs twice
- two drains running at the same time still deliver each pair once
- a failing handler doesn't block other handlers, and its work is rolled back
- waits for the backoff before retrying, and gives up after 10 attempts
- events from university A are delivered under A's tenant only
- drainEvents can be limited to one university
- events emitted by a handler are delivered in the same drain
- refuses event types that aren't in the catalogue
- the app role can't change or delete events

### `tests/core/external-orders.test.ts` (13)

Orders paid outside Zinny (v2 first release, step 1, part 2): where an order came from, the website's own order ID, and `recordExternalOrder` for a paid order from the website.


**a paid order from the website, with the batch already chosen**

- enrols the student at once, records the order as paid from the website, and emits both events
- issues a Zinny GST invoice only when asked
- calling it twice with the same website order ID changes nothing and returns the first result

**a paid order from the website that can't be given the seat**

- without a batch: records the order against the student and course, with no enrolment yet
- a full batch is not an error: the order is recorded without a batch and says why
- a clash is not an error: the order is recorded without a batch and names the clashing batch
- a student who already studies the course, and a batch that has closed, wait too

**attaching the batch later**

- staff place a waiting order: the same order gets its seat, and the student is told
- here a full batch or a clash is refused, so staff pick another batch

**who may record and place**

- recording needs finance.manage: admin and accounts may, a HOD and a student may not
- placing needs user.admit for the batch: its HOD may, another department's HOD and faculty may not
- refuses amounts that don't add up, a missing order ID, and a student or course of another institute

**where existing orders came from**

- a marketplace purchase is recorded as marketplace, and the backfill marks older ones

### `tests/core/focus-mode.test.ts` (3)

Wave 1 integration (assessments request): learner focus mode hides the learner chrome.


**learner focus mode**

- globals.css hides anything marked data-learn-chrome while a data-learner-focus element is on the page
- the learner header and tab bar are marked as chrome
- the test player turns focus mode on

### `tests/core/links.test.ts` (5)

Wave 1 integration: Join links carry the class's start time, and the hero's Join follows the 15-minute window.


**joinPath**

- adds ?start=HH:MM so a batch with two classes in a day joins the right one
- leaves the start out when there isn't a valid one

**joinWindowOpen**

- matches live-classes' window rule
- opens 15 minutes before the start and closes at the end
- is closed on any other day

### `tests/core/malformed-ids.test.ts` (2)

An id that isn't an id (a mistyped or cut-off link) is a record that doesn't exist: the person gets "not found", never a server error. One rule in `withTenant` covers every service, whichever module it is in.


**an id that isn't an id**

- is not found, in any service
- leaves every other database error as it is

### `tests/core/ownership.test.ts` (3)

docs/plan/ownership.json after the admin redesign, part 2: the authz and contract files are core again, the redesign's new route folders have their owners, and check:ownership reads it.


**ownership after the admin redesign, part 2**

- gives the authz and contract files back to core
- gives the new route folders their owners
- keeps every other new admin route with core, and Insights with reports-board

### `tests/core/pay-test-action.test.ts` (6)

Core's test-mode payment (`payTestAction`) confirms an order without money moving. Wave 1 integration: it is allowed only with the mock gateway, and only in development or with ZINNY_DEMO=1. Before, any space without Razorpay keys took free enrolments.


**testPaymentsAllowed**

- is on with the mock gateway in development and tests, and for demo deployments
- is off in production without ZINNY_DEMO=1
- is off whenever a real gateway is registered, even in development

**payTestAction**

- refuses in production without ZINNY_DEMO=1 and leaves the order unpaid
- refuses when a real gateway is registered, and leaves the order unpaid
- pays with the mock gateway on a demo deployment (redirects to the timetable)

### `tests/core/release-security.test.ts` (9)

Fixes from the security review of the v2 first release: a mobile number somebody else put on a login, a payment that isn't the fee, what a session one institute opened may read, who may mark a student as left, and records erased at the person's request.


**a mobile number somebody else put on a login**

- confirmed in a website's session, it signs in only at that institute, and only as a learner
- typed in by staff, it signs in only at their institute
- confirmed by its owner from a full session, it is theirs everywhere
- is dropped, and the website's link closed, once the email's owner sets a password

**a payment that isn't the fee**

- is left out of Place all, and placed one at a time only by someone who looks after fees

**a session one institute opened**

- sees the login's email and mobile masked, none of the person's requests to Zinny, and the guardian by first name

**a session one institute opened, downloading the person's data**

- gets the login's email and mobile masked there too

**marking as left**

- needs a say over every department the student is in; editing their details needs one

**a record erased at the person's request**

- is never filled in again by the website, and an order doesn't bring them back

### `tests/core/rls-coverage.test.ts` (8)


**row-level security covers every table**

- finds the core tables (sanity check)
- every table with university_id has RLS enabled and the tenant_isolation policy
- the app role can use every university table, append-only for the audit log and events, read-only for seller access
- the app role can't touch any table without university_id except users and universities
- users and universities keep their own policies
- a brand-new table is protected as soon as policies.sql runs, and nothing is granted by default

**expectTenantIsolated**

- passes for core tables, including the event outbox
- fails for a table without row-level security

### `tests/core/role-scopes.test.ts` (7)

Super Admin control over roles: any institute's roles from the Zinny panel, Zinny-wide defaults for the built-in institute roles, and the Institute Admin role itself.


**a Super Admin changing an institute's roles from the panel**

- lists and changes them without being part of the institute, and logs it in that institute
- makes and deletes a custom role for an institute
- is refused to the rest of the Zinny team and to another institute's admin

**Zinny-wide defaults**

- are for Super Admins only, and cover only built-in institute roles
- apply at every institute that hasn't changed the role, and an institute's own change wins

**the Institute Admin role**

- can be changed by a Super Admin but not by an Institute Admin
- always keeps changing roles and people, so an institute can't lock itself out

### `tests/core/route-load-order.test.ts` (3)

A route handler is its own way into the code: nothing has loaded before it. The attendance CSV under Live classes answered 500 to everyone (found on 26 Dec 2026) because of the order things loaded in:  the handler imports live-classes/reports.ts, which starts loading and imports the core; the core loads the registry, and the registry loads live-classes/index.ts; index.ts puts `reports` in its module object, but reports.ts has not finished loading: "Cannot access 'reports' before initialization".  A function declaration is ready before its file runs, so only a `const`, `let` or `class` read this way fails. The fix is to import "@/server/core" first, so the registry and every module are whole before the handler reaches into one.


**a route handler that uses module code**

- is found by this test
- never reaches into a module through a file whose values the module's index reads while loading
- would be caught: the attendance CSV without its first import

### `tests/core/scripts.test.ts` (8)


**check:ownership**

- knows every module agent, and ModuleId matches ownership.json
- allows the agent's own prefixes, shared files, its tests and its handoff, matching brackets literally
- refuses everything else, including look-alike paths
- a glob-like prefix is never treated as a pattern
- rejects unknown agents

**agent:setup**

- names databases after the agent
- writes AGENT, PORT and the four database URLs

**npm run gen**

- writes one default import per module

### `tests/core/seat-rules.test.ts` (14)

The seat rules are firm (v2 first release, step 1, part 5; docs/v2/first-release.md, 2a): no student in two batches whose weekly classes overlap. The other ways in are covered next to their own tests (tests/enrolment.test.ts, tests/calendar/joining.test.ts, tests/dailyflows, tests/core/external-orders.test.ts); this file has the rest, and the two rules that did not change.


**a CSV import into a batch**

- imports everyone as people, leaves the students who would clash out of the batch, and lists them with the batch they clash with

**a marketplace seat in a live batch**

- is refused when it clashes with a batch the buyer is already in at that institute, and holds nothing
- a seat being paid for counts: a second seat at the same time is refused while the first is held

**two requests at the same moment**

- a student joining two clashing batches in two tabs gets one seat, and the other is refused as a clash
- staff adding a student to one batch while the student joins a clashing one: only one of the two goes through

**a payment that lands after its seat hold ran out**

- is refunded, not turned into a seat, when the student has since joined a batch at the same time
- is refunded, not left unsettled, when the student has since asked to join another batch of the same course
- buying the recordings while a request to join is waiting says so, not that they own it

**an overlap that is already over**

- doesn't block: a student still marked active in a batch whose classes with the new one overlapped only in the past can join
- still blocks while any of the overlap is to come

**changing a batch that already has a double-booked student**

- refuses new timings that add another day of overlap with the same batch, and allows ones that don't

**the two rules that did not change**

- one seat per course: a student in one batch of a course is refused another, by themselves or by staff
- never over the seat limit: a full batch takes nobody else, and says full rather than clash

**which overlaps count**

- weekly timings do; a class moved or added on one date does not

### `tests/core/seed.test.ts` (1)


**contracts section 6: seeds**

- runs the core seed, then each module's seed in alphabetical order (gamification last) with the core seed's ids, then the late seeds

### `tests/core/sign-in-links.test.ts` (20)

A sign-in limited to one institute (v2 first release, step 1, part 4): a one-time link made for a student by the institute's website, and the limited session it opens.


**tenant isolation**

- sign_in_links is isolated

**making a one-time sign-in link**

- is short-lived, tied to one student of one institute, and stored only as a hash
- only the website connection makes one: a key or the system may, an admin, a HOD and the student may not
- refuses a student who has left, and a test key's link never works because nothing was saved

**opening the link**

- works once: it starts a session limited to that institute and says where the student's home is
- a second use is refused, and starts no session
- an expired link is refused, and so is one that was never made
- is refused once the student has left the institute or lost their role there
- never signs another person out: a browser signed in as someone else is left alone, and the link isn't used up
- never downgrades the same person's full sign-in, and coming back to a used link just goes home
- the route that opens links is a handler, so it sets its own headers

**the limited session**

- opens only that institute: no roles anywhere else, and no Zinny team role
- can't change how the person signs in, their name, or their other devices
- carries the student's learning only: none of the staff roles the same person holds there
- ends twelve hours after it started, however much it is used
- can't touch Zinny's own records of the person, state their age, or ask for the account to be erased
- old links are cleared by the daily job
- the same person signed in with their password can do all of it
- a session made by a mobile code is limited in the same way
- a website session that somehow lost its institute opens nothing

### `tests/core/slots.test.tsx` (17)


**contracts section 3: slots**

- the generated registry holds the twelve modules, each under its own id
- with no modules registered, every list is empty and core falls back to its own transports
- every slot area renders nothing when nothing is registered
- a test-only module's entries are merged, sorted by order and filtered by permission
- renders admin course tabs, batch sections, learner tabs, hub sections, home cards and dashboard cards
- a failing module shows a short notice instead of breaking the page

**contracts section 5: jobs**

- runs each job once per university as its system actor
- one failing job doesn't stop the others

**contracts section 3: the slots added in the admin redesign, part 2**

- are listed with the other slots, and empty with no modules
- place banners by area: everywhere, Home, Settings, or the areas listed
- read the banners for a page in order, only those placed in its area and only for whoever holds their action anywhere
- read the admissions queues in order, at whatever reach the viewer admits students, and count them
- read the student page's tabs and the course Overview's lines against the record's own target
- read the Zinny team's panels by place and their attention sources, by platform action, in order
- render banners, queues, a student tab and the team's panels, leaving nothing for an entry that shows nothing
- carry the area on dashboard cards and their Needs you rows
- read each module's admin search, and take entitlements from the zinny-team-panel only

### `tests/core/storage.test.ts` (10)


**contracts section 7: storage**

- keys must start with the university id and a module id
- local disk: put, get, signed URL and delete
- chooses the driver from env
- S3 presigned URLs match the AWS Signature V4 reference example
- S3 signed URLs point at the object in the bucket
- S3 with a session token (Supabase Storage with project keys): every request carries it, signed
- a demo deployment reads seeded files from its read-only demo-files folder; uploads still go to disk
- the demo-files folder is used only when ZINNY_DEMO=1 and it exists
- S3_SIGNED_URLS=app: links go to the app's own /api/storage route, signed like local links

**contracts section 7: email and SMS**

- sendEmail and sendSms use the console transports until a module registers real ones

### `tests/core/student-records.test.ts` (22)

The student record and the student ID (v2 first release, step 1, part 1).


**tenant isolation**

- students is isolated
- student_no_counters is isolated

**the student ID**

- is prefix, two-digit year and a running number of four digits or more
- starts from the invoice prefix, runs without gaps, and is given once per person
- two requests for the same new student give one record and waste no number
- an admin sets the prefix for IDs given from now on; a HOD can't, and a bad prefix is refused

**a record is made wherever a person becomes a student**

- staff adding a student under Users: source staff, with a student.created event and an audit entry
- a teacher added under Users gets no student record
- a CSV import: source import, in file order
- the dashboard's quick add: source staff, and adding the same person again makes no second record
- joining with the institute's code: source joining_code, at once or when the request is accepted
- a person who is already a student keeps their record and source when added again another way
- graduation marks the record as alumni

**the institute's own copy of the details**

- changing the record never writes the person's login, and says what changed
- a record made from the website keeps the details sent, and still leaves the login alone
- refuses a bad name or email, and a website ID another student already has
- an admin changes any student; a HOD only their own department's; faculty and students nobody's
- erasure removes everything personal and keeps the student ID

**reading student records**

- finds one student by id, by student ID and by the website's ID
- the list and single reads follow reach: admin all, HOD their department, faculty their batch, a student only themself
- filters by status and source, and searches name, mobile, student ID and website ID

**the backfill for students from before records existed**

- gives every existing student a record and an ID in the order they joined, and running it again changes nothing

### `tests/core/suspended.test.ts` (4)

Wave 1 integration (zinny-team-panel request): a suspended university is closed to its own people.


**suspended universities**

- lets members in while active
- sends members to the paused page while suspended
- still lets the Zinny team in through support mode
- doesn't block a Super Admin signed in as one of its people

### `tests/core/wave1-requests.test.ts` (4)

Wave 1 integration: small core requests from the module handoffs.


**payment.refund_due says why**

- a second paid checkout for the same course says the student already has a place

**sessions(user_id) index**

- exists, for identity's sessions list

**/[uni]**

- sends staff to the admin panel and learners to the learner app
- leaves signed-out people to spaceContext's sign-in redirect

## core (top level)

### `tests/authz-capabilities.test.ts` (9)


**roles and permissions page data**

- lists the six admin panel roles
- shows an Institute Admin everything in every section
- marks Board / Owner as read only, because no grant changes anything
- keeps Accounts & Fees to money
- lets a Head of Department run their department's courses but not touch finance
- gives faculty teaching work but not course editing
- leaves parts of the panel that aren't built yet out of the grid
- says where each ability sits in the permission grid
- never lists an open section with nothing the role can do in it

### `tests/authz-custom-roles.test.ts` (29)


**what can never be given**

- offers nothing locked to any role
- gives a Head of Department their locked right to add teachers, whatever was saved
- gives institute roles nothing from the Zinny team, and the reverse
- leaves Super Admin, students and parents untouched, whatever a row says
- lets Institute Admin be changed, but never takes away running roles and people
- drops actions that don't exist

**reach**

- doesn't offer a department role what only works across the whole institute
- doesn't offer a batch role what needs a department

**a role with nothing saved**

- gives a custom role only its basics, so a missing row can never mean more access
- leaves a built-in role on Zinny's default

**the editor**

- saving %s without changing anything keeps it exactly as it was
- adds what an ability depends on
- places every option in the permission grid, and offers nothing locked
- posts the same actions whether a joined tick is sent once or twice
- ignores abilities it doesn't know or can't offer

**the engine**

- grants what the role grants, and nothing else
- stays inside the institute
- keeps a department role inside its department
- applies an edit to a built-in role, taking away as well as adding
- keeps a built-in role's default for parts of the panel that aren't built yet
- still gives everyone their own profile
- applies a Zinny team role's grants

**the menu**

- opens only what a custom role grants
- closes a section when an edit takes it away
- marks access from what a role can do
- shows Roles & permissions only to those who can change roles

**the roles page**

- shows an institute's edit
- lists custom roles after the built-in ones, with who holds them
- can't offer to edit Institute Admin

### `tests/authz-permission-grid.test.tsx` (17)


**where each ability sits in the grid**

- puts courses, batches and their deleting where people look for them
- puts read-only abilities in View and nowhere else
- joins every ability that adds, edits and deletes in one switch
- still shows an ability that says nothing about the grid, in a row of its own

**laying out the grid**

- orders rows as they first appear and joins one ability's neighbouring columns
- moves an ability that would land on another's tick to a row of its own, instead of hiding it
- says when ticks go together
- notes a locked ability on its row

**the grid's markup**

- posts each ticked box as an ability, with joined ticks as one box
- shows a dash where there is nothing to set
- has no boxes to tick when read only
- explains its marks

**the role switches**

- offers a department role only what works in a department
- shows a Head of Department's locked right as always on, never as a switch to flip
- switches on, and posts, exactly what the role already has
- lays out the Zinny team's abilities too, without the ones that aren't offered
- lists every role and opens the first, with a save button only where it can change

### `tests/authz-platform-actions.test.ts` (8)

The Zinny team's actions added in the admin redesign, part 2 (7.2): platform.inspect ("Look inside institutes"), platform.activity ("See all activity") and platform.monitor ("Watch jobs, errors and messages"). Who holds each by default, an allow and a deny per team role where the reads happen (withPlatformRead), that any team role can be given each, and that holding one opens the panel and nothing more.


**who holds the new actions by default**

- %s
- is written into the built-in roles, and no institute role holds any of them, whatever a saved row says

**an allow and a deny per team role, where the reads happen**

- %s reads across institutes with exactly the actions it holds

**any team role can be given each of them**

- %s is offered all three, and a saved edit gives or takes each away
- an Account Manager whose edit leaves out Look inside can't look inside

**the abilities and the panel**

- are switches in the team's roles: Look inside under Institutes, the other two under a Monitor section
- holding only %s opens the panel on Home, and nothing else yet
- leaves the built-in roles' menus as they were, plus the Marketplace's Overview for those who read analytics (part 7)

### `tests/authz.test.ts` (38)


**PRD page 3: who sees what in the admin menu**

- Institute Admin sees everything, in full
- Marketplace goes to whoever sees its sales or sells: admin and HOD to sell, the board to look, not faculty
- Board / Owner: view only on live classes, products, marketplace, users, finance, insights
- Accounts & Fees: finance only
- HOD: own department, no finance, website or settings
- Permanent faculty: own batches and leaderboard view; their students are on their batch pages
- Visiting faculty: only live classes and products
- Students don't get the admin panel at all
- HOD doesn't see bulk import or role settings
- Products lists assignments, learning progress and certificates
- Faculty don't get the Certificates page: they can't issue certificates or change templates
- No menu item leads to a page that isn't built
- Invitations: Institute Admin and HOD, not Board or faculty
- HODs reach Reports from Insights; roles with Finance keep it there only
- Settings lists the settings hub, Notifications, Website connection, Seats, Privacy and Documents for the Institute Admin
- Arrivals goes to whoever places students: admin in full, a HOD for their department, nobody else

**admin shell: one active item**

- marks the closest item only (Badges, not Leaderboard too)

**scope checks on the server**

- HOD creates courses only in their own department
- one person can head one department and teach in another
- faculty teach only their batches and never create courses
- a faculty member's department role is membership only — powers come from batches
- Board is read-only
- visiting faculty lose access at the end date
- nobody reaches another university
- Zinny team roles can't act inside a university without support mode
- self actions only apply to yourself

**contracts section 9: module permissions**

- assessments: staff manage and grade in scope; Board only views results; learners take tests
- live-classes: staff mark attendance in scope; Board views it; students join
- assignments-polls: staff manage, grade and run polls in scope; Board views; students submit and vote
- content-progress: staff manage content; Board views progress; only Admin and HOD complete enrolments
- certificates: Admin and HOD issue; Board and faculty view; learners see their own
- payments: Admin and Accounts refund; HOD and faculty can't; learners see their invoices
- reports-board: finance.view and insights.view as before
- gamification: HOD manages own department, faculty view, students see their XP
- website-builder: only Admin manages the website
- identity and notifications-delivery: every university role has self.profile, only for themselves
- faculty grants apply only from batch assignments, never from department membership
- zinny-team-panel: each platform role gets exactly its sections

### `tests/dashboard-counts.test.ts` (2)

The dashboard's numbers use the same definitions as the pages they point to.


**dashboard counts**

- counts people, not enrolments, as joining this week, and courses that have an open batch
- opens when a day's paid orders pass ₹2.14 crore, where a 32-bit total stops

### `tests/enrolment.test.ts` (21)


**PRD page 5: HOD sets up the course and its batches**

- HOD creates a course in their own department only
- each batch needs timings and at least one faculty member
- creates the three batches from the PRD example
- a batch never drops to zero faculty

**PRD page 5: the student picks a batch**

- only one student gets the last seat, even when five click at once
- a full batch is shown but marked full
- the institute's own students join for free, even when the course has a price
- a second seat in the same course is refused

**PRD page 6: clash check and timetable**

- refuses a batch that clashes with one the student is in, naming it; there is no way to join anyway
- builds the timetable from every batch the student is in
- updates instantly and notifies when the HOD changes timings or cancels a class

**PRD page 5: switching batch**

- student asks, HOD approves, timetable follows
- approval fails if the new batch filled up in the meantime
- approval fails if the new batch was archived in the meantime

**faculty see only their own batches and students**

- visiting faculty on Weekend can't see the morning roster
- HOD gets warned when visiting faculty access ends before the batch does
- an expired visiting faculty member loses access

**guard rails**

- a HOD can't give someone admin rights
- a student can't enrol someone else or see admin data
- seat limit can't go below seats already taken

**clash warnings count only the student's timetable**

- a batch they were accepted into but haven't joined doesn't clash; once on the timetable it does

### `tests/isolation.test.ts` (8)


**PRD page 9: each university's data is fully separate**

- a query with no filter at all still only sees its own university
- people from another university are invisible
- writing a row into another university is rejected by the database
- without a university set, the app sees nothing
- the audit log is append-only for the app
- services check scope before touching data

**PRD page 9: Zinny team access only through support mode**

- logs who, what and when
- people without a Zinny team role can't enter support mode

### `tests/joining.test.ts` (14)


**joining an institute with its code**

- makes a code once, finds the institute by it, and a new code retires the old one
- with approval on (the default), sends a request that a HOD accepts into their own department only
- a declined request gives no role; asking again while one waits reuses it
- with instant joining, the code makes a student straight away, in the department they picked
- an unknown code is refused

**students only see their departments' courses**

- a student in no department sees nothing; in one, only its courses; and can't enrol elsewhere

**faculty accept each student**

- a request holds no seat until faculty accept it; a free course then enrols the student
- accepting enrols the student even when the course has a price: no checkout
- faculty of another batch can't answer; a declined student is told why and holds nothing

**seat limits change any time**

- go up or down, even after the batch ended, but never below the seats taken
- faculty can't change seats

**new tables are isolated per university**

- idn_join_requests
- student_departments
- idn_settings keeps the joining code per institute

### `tests/learner-app.test.tsx` (10)

Learner app polish before delivery: navigation, copy and what a learner is shown.


**learner navigation**

- students reach Tests and Polls from the tabs and the phone menu, after Assignments
- a parent has a single home page, so no tab bar
- Polls, Assignments and Certificates are top level: no back pill on their own pages

**clash warning**

- says each clashing batch once, with its days together

**learner copy**

- test rules speak to the student, not about them
- every learner notification kind has a description in the learner's own words
- learner settings never list staff kinds, and list payment kinds only for someone who has paid

**challenge leaders**

- an ended challenge names its winners, a running one who finished first or who leads

**learner home and certificates**

- the marketplace card comes after the student's own learning
- a revoked certificate can't be downloaded or shared from the learner app

### `tests/names.test.ts` (2)


**firstName**

- greets people by their name, not their title
- keeps a lone title rather than greeting nobody

### `tests/platform-read.test.ts` (13)

withPlatformRead (admin redesign 3.4 c): the one way module code reads across institutes for the Zinny team. It checks the platform action, refuses anyone who isn't really the Zinny person, runs read only (Postgres refuses every write), and inside one institute it reads under that institute's row-level security.


**reads, and only reads**

- returns what the function returns, in a transaction Postgres keeps read only
- throws on an insert inside it, across institutes and inside one, and keeps nothing
- throws on an update or a delete too, even through the system connection that sees everything

**with an institute, row-level security applies**

- sees that institute's rows and none of another's, even when asked for them by id
- without one, reads across every institute
- refuses an institute id that isn't one, before reading

**who may read**

- needs the platform action it names
- refuses someone with no Zinny team role, even the institute's own admin inside it
- refuses a Super Admin signed in as someone, whatever that person holds
- refuses a session limited to one institute, by a mobile code or a website's link
- refuses someone viewing as a learner
- refuses an API key, live or test
- refuses a team role that has ended

### `tests/recorded-batch.test.ts` (2)


**recorded batch display**

- spots the recorded batch by its flag or its placeholder dates
- names it Recorded lessons, whatever it was called

### `tests/schedule.test.ts` (17)


**calendar helpers**

- knows weekdays and weeks
- formats times like the PRD
- uses the Indian financial year
- calculates and splits GST

**timetable expansion**

- builds the week from batch timings
- respects batch start and end dates
- applies cancelled, moved and extra classes
- merges several courses in time order — the PRD page 6 example week

**clash check**

- flags overlapping timings on shared days
- ignores back-to-back classes
- ignores batches whose dates don't overlap
- ignores a weekday that never happens inside the overlap
- with a start day, leaves out one-off classes that are already over
- past one-off classes don't use up the places kept for upcoming ones

**slot validation and wording**

- rejects bad slots
- describes timings the way the batch cards do

**the learner's Coming up list**

- drops today's classes once they have ended, and keeps the one in progress

### `tests/users.test.ts` (15)


**PRD page 7: bulk import by CSV**

- checks every row first and saves nothing if one is wrong
- imports a clean file into the right groups
- re-importing the same file doesn't duplicate anyone
- departments show their HOD
- ends access at the end of access_ends in the institute's own time zone
- refuses an access_ends that isn't a day
- only admins can bulk import

**PRD page 7: alumni and parents**

- graduation keeps standalone courses but removes program courses
- a linked parent sees their child's timetable and nobody else's

**C3: custom roles with the import or the parent-link right**

- a custom role with the import right imports students and parents
- the same role is refused every staff role in a file, by row, and then nothing is saved
- a custom role with the parent-link right links a parent
- each right opens its own job only, and neither gives roles any other way
- a custom role with neither right is refused both jobs
- an Institute Admin still imports every role and links parents, as before

## courses

### `tests/courses/course-actions.test.ts` (18)

The course page's More actions (admin redesign 4.6, part 12d): Duplicate, Change department, Archive and Delete. Each rule with someone it lets through and everyone it refuses: the Head of the course's own department may, the Head of another department, Board or owner (read only), a teacher and another institute's admin may not.  Done when: Delete is refused while the course has enrolments or orders. Archive hides the course from lists but keeps it in reports.


**duplicateCourse**

- lets the Head of the course's department make a draft copy in the same department, named with (copy)
- numbers a second copy, so two copies never share a name
- refuses everyone who can't create a course in that department, and makes nothing

**changeCourseDepartment**

- lets someone with the right in both departments move a course that has no batches, and logs from and to
- needs the right in the old department and in the new one
- says so when the course is already in that department
- refuses a course with batches: their teachers and students belong to the old department
- refuses a course whose recordings marketplace buyers hold, without calling that a batch
- refuses a course with orders, whose invoices and reports name the old department
- asks every module first: a module's record kept under the old department refuses the move

**deleteCourse**

- is refused while the course has an enrolment
- is refused while the course has an order, even with no enrolment
- deletes a course nobody enrolled in or ordered, with its empty batches, and logs it
- refuses everyone without course.delete on the course

**archiving a course**

- is for people who can change the course
- hides the course from the Courses list and the catalogue
- keeps it in reports, on its own page and in search
- restores as a draft, back in the list

### `tests/courses/course-page.test.tsx` (6)

The course page as rendered (admin redesign 4.6, part 12d): Overview is the default tab and carries the modules' `adminCourseSummary` lines; the header's More menu offers each person only what they may do (Duplicate, Change department, Sell on the marketplace, Archive or Restore, Delete); the Change department sheet says why a course stays; and the Courses list keeps archived courses under Archived.


**the course page**

- opens on Overview, with the course's facts in the header and its row's morph name
- shows each module's summary line the viewer may see, and survives a module that fails
- offers each person only the More actions they may take
- says in the Change department sheet why a course with batches stays, and offers a copy
- says a course is archived, offers Restore, and keeps it out of the Courses list
- is a 404 for an address that isn't a course

### `tests/courses/move-blockers.test.ts` (4)

What keeps a course from changing department (admin redesign, part 12d): the modules that copy a course's department onto their own records say so through `courseMoveBlockers`, and core's `changeCourseDepartment` refuses with their reasons. A test, an assignment, a poll or a challenge left under the old department could still be changed by its Head, and the new department's Head could not see it.


**courseMoveBlockers**

- is registered by every module that copies a course's department
- a poll of the course keeps it in its department
- an assignment, a test and a challenge each keep it, and the refusal names them all
- another course's records don't hold this one back

## dailyflows

### `tests/dailyflows/announce-attendance.test.ts` (6)

Announcements to a batch, and "Mark everyone present" from the dashboard.


**sending an announcement**

- reaches every student of the batch once, even one in two of the batches, and is audited
- allows the batch's faculty and HOD, refuses students and faculty of other batches
- checks the headline and refuses a batch with nobody to tell

**mark everyone present**

- marks every student without a status present, and keeps the ones who joined
- leaves a student marked absent as absent
- refuses before the register opens, and refuses students and other faculty

### `tests/dailyflows/fees.test.ts` (7)

"Record a fee payment" and "Send reminders" for overdue invoices.


**recording a fee paid at the desk**

- issues an invoice for the course, marked paid today, found by the student's email
- takes an amount and a description for something other than a course
- refuses someone who isn't part of the institute, and an unknown payment mode
- allows Accounts and admins, refuses HODs and faculty

**reminding overdue fees**

- reminds each student with an overdue invoice once a day, and counts what's overdue
- adds up overdue fees past ₹2.14 crore without failing
- lets Board members see the count but only finance staff send reminders

### `tests/dailyflows/placement.test.ts` (11)

Putting students straight into a batch: one, many, or from a CSV.


**adding existing students to a batch**

- lets an admin put several students in at once: active seats, told, audited, enrolment.confirmed emitted
- allows the batch's HOD and refuses faculty and a HOD of another department
- refuses more students than seats left, and saves none of them
- leaves students already in the batch or the course as they are, and accepts a waiting request
- a student's waiting request, in this batch or another of the course, gives way to the place
- leaves out students whose other batch clashes, names the batch for each, and adds everyone else
- refuses people who aren't part of the institute, ended batches and an empty pick

**importing a CSV into a batch**

- imports the people and puts every student in the batch, in one step
- saves nothing when the batch hasn't the seats
- needs student rows when a batch is picked

**what the quick forms offer**

- narrows each list to what the person may do

### `tests/dailyflows/quick-student.test.ts` (8)

"Add a student" on the dashboard: account, batch and fee receipt in one transaction.


**adding a student from the dashboard**

- creates the student, gives them a seat and records the fee at the course price
- without a batch, the student joins the department picked
- allows a HOD in their department, and refuses faculty
- only finance staff record a fee; a HOD who ticks it is told, and nothing is saved
- rolls everything back when the fee can't be recorded
- checks the name, email and where they go
- a HOD of another department can't add students to this batch
- an existing student whose other batch clashes is refused, with that batch named, and nothing is saved

## data-console

### `tests/data-console/data-console.test.ts` (16)

The data console (/platform/data): a Super Admin's create, read, update and delete on every table. Only Super Admins get in; names are checked against the catalogue; secrets stay hidden; every change is in the platform activity log.


**who can use the data console**

- lets a Super Admin in, and shows Data in their sidebar
- refuses every other platform role and institute admins, for every action

**tables index**

- lists every table from the catalogue, grouped core first, with exact row counts
- searches by name

**rows: read, add, change, delete**

- adds, reads, changes and deletes a department, with an audit entry for each
- handles enums, defaults, nulls, jsonb and check rules (plat_partners, plat_plans)
- edits text arrays as lines or JSON (custom_roles.actions)
- changes an institute's name, logged against that institute
- pages, sorts and filters by a column
- bulk deletes the selected rows, after the word delete is typed

**delete refused when other rows point at a row**

- says how many rows in which table, in plain words, and deletes nothing
- says when a link points at a row that doesn't exist

**secrets**

- masks password hashes and tokens, refuses to change them, and keeps them out of the log

**injection attempts**

- refuses table names that aren't in the catalogue
- refuses column and sort names that aren't the table's
- treats values, searches and keys as data only

## fees

### `tests/fees/dues.test.ts` (16)

Dues (v2 fees, part 3): a seat in a course with a fee plan owes its instalments; a payment at the desk clears one with a receipt; staff waive, remind, and give concessions within the limits; the students list and the learner read them.


**dues on getting a seat**

- are one per instalment, falling due after the seat, and made once
- aren't made without a plan, and "Set up fees" makes them once a plan exists
- aren't made for a seat an order paid for; an order on another seat counts for nothing
- set up late count from today, and a self-paced seat has none
- not yet due are let go when the student is removed from the batch

**paying, waiving and reminding**

- a payment at the desk gives a receipt for the instalment with GST and clears it, once
- a waiver needs a reason and settles the instalment
- a reminder reaches the student in Zinny, at most once a day

**undoing and the rest**

- undoing a payment cancels the receipt and opens the instalment again; the receipt can't be changed on its own
- only Finance in full reminds, and nobody who left
- show what a receipt will charge when the institute stops charging GST

**concessions**

- come off the last instalments first, within the type's most and Zinny's limit, with a reason
- can't take off more than is still owed

**reading dues**

- the dues list puts the overdue first and filters them, for people who see Finance
- a learner sees their own dues, and nobody else's
- are kept apart between institutes

### `tests/fees/jobs.test.ts` (9)

The daily fee job (v2 fees, part 4): reminders and late fees follow the rules in force at the institute, and change when the rules change. Also the overdue row in "Needs you" and the fees report.


**the schedule**

- reminds on the days before, on the day, then every so many days, at most so many times
- charges a late fee after the grace days, again only when the days have passed since the last, never above the most

**the daily run**

- charges the late fee and reminds, once a day, and follows the rules when they change
- stops charging once staff waive the late fee, and a payment then bills what is left
- settles an instalment a concession covers whole once its late fee is waived
- puts a late fee on the receipt as its own line
- does nothing when the rules are off, and doesn't remind a student who left

**what staff see**

- "Needs you" counts the overdue, for people who see Finance
- the report shows collected and outstanding by batch and month

### `tests/fees/plans.test.ts` (12)

Fee plans (v2 fees, part 2): a course's or a batch's fee and its instalments, from a template or by hand, always within the limits in force at the institute.


**splitting a fee by a template**

- adds up to the fee exactly, with the rounding on the first instalment

**checking instalments**

- accepts instalments that add up, in order, within the limits
- refuses what doesn't add up, is out of order, too many or too small

**fee plans**

- are added from a template by accounts staff, with the course's GST, and audited
- for a batch win over the course's for a seat in that batch
- change in place, keeping their course and batch, and the change is audited
- keep to the limits Zinny set for the institute
- are read with Finance and changed only with Finance in full, at the institute only
- say they came from a template only while their instalments are its split of the fee
- turn two adds at once into one plan and a sentence for the other
- keep fixed dates to one batch and to real dates, and refuse archived courses and self-paced batches
- are kept apart between institutes

### `tests/fees/rules.test.ts` (16)

Fee rules (v2 fees, part 1): every number, list and schedule fees follow is data. The Super Admin and Zinny's Finance role change Zinny's own; an institute changes its own only where Zinny allows; `feeRulesFor` says what is in force.  Zinny's rules are one row every test file shares, so the one test here that changes them puts them back before it ends. Lists are changed only through items this file names itself.


**Zinny's own rules**

- start from the backfill, not from code
- are changed by the Super Admin and Zinny's Finance role, checked, audited, and in force at once

**instalment templates**

- are added, changed, ordered and archived by Zinny, with parts that make the whole fee
- are refused to anyone but Zinny's Super Admin and Finance

**concession types**

- are a percent or a fixed amount, with a usual value no more than the most

**saving what is already there**

- changes and logs nothing

**an institute's own rules**

- are set by its own accounts staff where Zinny allows, and win over Zinny's
- never include the limits, which only Zinny sets for an institute
- stop counting, and can't be set, once Zinny stops letting institutes set them
- set by Zinny for one institute count even where institutes may not set them, and the institute can't change them
- are read by Zinny and by the institute's people who see Finance, and nobody else
- are listed, institute by institute, for Zinny's fee team only
- are read, not changed, by people who only see Finance, and not changed by Zinny roles without Finance
- set by a Super Admin working inside the institute are the institute's own, with the institute's rights
- keep their values when a group is turned off with values that don't make sense
- are kept apart between institutes

## gamification

### `tests/gamification/awarding.test.ts` (14)


**awarding XP from events**

- awards a matching rule, records it in the ledger and emits xp.awarded
- awards once when the same event is delivered twice
- awards a lesson, test or class once per rule, even from separate events
- a resubmission before the due date, or a regrade, never earns XP twice
- holds the daily cap per rule, per student, per day
- holds the daily cap when several deliveries run at the same time
- never lets a department rule award students for another department's courses
- checks each rule's condition
- awards nothing from a rule that is turned off
- ignores people outside the university and malformed payloads
- never applies another university's rules
- moves a student's XP to their new batch when they switch

**applying a rule to past activity**

- replays past events through the same path: awards once, within caps, and runs again safely
- refuses a rule that is off, and a HOD can't apply a university-wide rule

### `tests/gamification/badges.test.ts` (11)


**badges**

- are awarded once, with a notification
- go straight away to students who already qualify when created
- can count XP
- count a four-week attendance streak, and an absence breaks it
- for a department count only that department's activity
- lowering a target or turning a badge back on awards newly qualifying students; nothing is taken back

**a badge reads New for seven days, counted in the institute's own days**

- goes by the day it was earned where the institute is, not the UTC day

**badges: permissions**

- a HOD can't create a university-wide badge but can for their department
- faculty and students can't create or change badges
- faculty can view badges, read only
- explains what is wrong with a badge

### `tests/gamification/challenges.test.ts` (12)


**challenges: who may set them**

- an admin can set one for any batch or course
- a HOD can set one for their department's batches and courses only
- faculty and students can't set challenges
- explains what is wrong with a challenge

**challenges: progress and winners**

- show live progress for every student, finishers first in the order they finished
- freeze winners when they end, tell them once, and ignore later activity
- finishers who reach the target at the same instant share the place, and the next one skips it
- can be cancelled before they end, by the people who manage them
- are visible to staff only within their reach
- are closed by the hourly job

**challenges: shared places in words and in the short list**

- says joint for a shared place only
- keeps everyone who shares the last place shown

### `tests/gamification/isolation.test.ts` (8)


**gamification tables are isolated per university**

- gam_settings
- gam_xp_rules
- gam_xp_ledger
- gam_activity
- gam_badges
- gam_badge_awards
- gam_challenges
- gam_challenge_winners

### `tests/gamification/leaderboards.test.ts` (12)


**leaderboards**

- rank by XP, highest first; ties share a rank and the next rank skips
- count only the chosen period
- by course add up every batch of the course, and nothing from other courses
- show students' names the way the university chose; staff always see full names
- only an institute admin chooses how names show

**leaderboards: who sees which**

- a learner sees the boards of their own batches and courses only
- faculty see their batches' boards only; asking for another department's falls back
- a HOD sees their own department's boards only
- students can't open the staff leaderboard
- top learners on the dashboard are narrowed to what the viewer reaches

**the learner's own XP**

- adds up total, this week and this month, and ranks every batch
- is only for students

### `tests/gamification/pure.test.ts` (13)


**name display**

- shows first name and initial, or the full name

**a badge reads New for seven days**

- counts the days where the institute is, not in UTC

**ranking**

- gives ties the same rank and skips the next
- everyone tied at zero shares first place

**dates and periods**

- starts weeks on Monday and months on the 1st
- uses the university's time zone for the day
- rejects impossible dates

**attendance streaks**

- counts weeks in a row with every marked class attended
- an absence or a week with no class breaks the run

**an attended class counts on the class's own day**

- keeps the class's date where the institute is, whatever the UTC day it was marked on

**reading events**

- normalises each source event and drops malformed ones
- checks conditions, and never pays for an absence
- describes every trigger in plain words

### `tests/gamification/recorded-batch-pickers.test.ts` (1)

The recorded batch marketplace buyers sit in isn't a class: no leaderboard or challenge is set for it.


**batch pickers on Leaderboard and Challenges**

- leave the recorded batch out, and keep the course's real batches

### `tests/gamification/rules.test.ts` (10)


**XP rules: who may create and change them**

- an institute admin can create a university-wide rule
- a HOD can't create a university-wide rule
- a HOD can create a rule for their own department, but not another one
- faculty and students can't create rules
- only the right people can edit or turn off a rule
- explains what is wrong with a rule

**XP rules: who sees them**

- a HOD sees university-wide rules and their own department's, and can manage only their own
- an admin sees and manages every rule
- faculty see the rules that apply to their batches, read only
- students can't open the staff rules list

### `tests/gamification/seed.test.ts` (4)


**gamification demo seed**

- sets up default rules, including a department rule for each HOD and one turned off
- gives seeded students XP and badges, so leaderboards aren't empty
- delivers the seed's events without failures, and the drain after it awards nothing twice
- has running, upcoming and ended challenges, the ended one with frozen winners

### `tests/gamification/slots.test.tsx` (6)


**gamification slots**

- registers the reserved keys, orders and actions
- shows learner slots to students and staff slots to staff only
- learner home card: XP, rank and the running challenge
- My learning section: XP, ranks and badges
- course hub tab: the batch leaderboard with the viewer marked, names as the university chose
- dashboard card: top learners in the viewer's reach, full names

## identity

### `tests/identity/address.test.tsx` (28)

White label, part 1, push 2: signing in, signing up and joining on an institute's own web address. There, the address is the institute: ?uni= and the remembered institute (zinny_uni) don't count, landings are short paths, and an invitation, joining code, phone sign-in or website sign-in link of any other institute is "not found", never followed, never named. On Zinny's address nothing changes (the rest of tests/identity).


**safeNext on an institute's own address**

- keeps the short paths, which are real pages there
- still refuses other sites and the sign-in pages
- is unchanged on Zinny's address, where a single segment is a slug

**where signing in lands on an institute's own address**

- goes to next, else that institute's app by role, as short paths
- never lands in another institute's app
- sends someone with no role here who signs in from a deep link to the no-access page, not on to the website
- a password sign-in with next=/learn lands on /learn
- a phone sign-in lands in that institute, and only there
- continues a phone sign-in only if it was started at this institute

**the sign-in page on an institute's own address**

- is for that institute, whatever ?uni= and the remembered institute say
- ignores the remembered institute there, even with no ?uni= and no next
- doesn't continue a phone sign-in started at another institute
- sends someone signed in with a role here into the app
- tells someone signed in with no role here that the account has no access, without a loop or another institute's name

**invitations on an institute's own address**

- only that institute's invitation works there; another's is not valid, and says nothing of whose it is
- the invitation page and its form, at the address, take the institute from the address

**joining codes on an institute's own address**

- works with that institute's code and refuses any other like a wrong code
- the join page and form, at the address, refuse another institute's code without naming it
- the sign-up page and form, at the address, refuse another institute's code without naming it
- the sign-up page at an address whose institute isn't there is not found, never another institute's
- the sign-up page at the address is that institute's, whatever ?uni= says
- a sign-up there joins that institute, whatever ?uni= the form carries

**website sign-in links on an institute's own address**

- refuses another institute's link as not valid, and leaves it unused
- GET /enter/&lt;token> at the address refuses another institute's link and leaves it unused
- an emailed link of another institute can't be opened at the address
- doesn't show another institute's emailed link there

**the paused pages on an institute's own address**

- /frozen names the address's institute, whatever ?uni= says, and offers nothing of Zinny's
- /suspended there is the institute's own page; Zinny's stays one that reads nothing of the request

### `tests/identity/demo-codes.test.ts` (7)

Demo mode (ZINNY_DEMO=1): a demo site has no email or SMS provider, so the reset link and texted codes come back to the screen. Never otherwise, not even in development.


**demo codes on screen**

- are on only with ZINNY_DEMO=1
- never return a reset link without ZINNY_DEMO=1
- return a working reset link with ZINNY_DEMO=1, and none for an unknown email
- never put a Zinny team account's reset link on screen, even in demo mode
- never return a texted code without ZINNY_DEMO=1
- return the texted code with ZINNY_DEMO=1, and it signs in
- give no code for a number with no account, even in demo mode

### `tests/identity/impersonation.test.ts` (21)

"Sign in as" at the session layer: the two-hour limit, the return cookie, signing out, and what happens when a session ends in any way other than "Return to the Zinny panel". The rule under all of it: the browser ends up signed out or as the Super Admin, never as the person they were signed in as.


**who counts as a Super Admin**

- an active platform super_admin role only

**a "sign in as" session**

- lasts two hours from the start and is never extended by use
- once expired, the browser is the Super Admin again, never the person
- stops working the moment the Super Admin behind it stops being one
- never turns into an ordinary session of the person if the Super Admin's account is deleted
- is not listed among the person's own sessions
- ends when the person signs out everywhere, and the Super Admin falls back to themselves
- is cleaned up with other expired sessions

**starting**

- is refused without a session, for someone who isn't a Super Admin, and from inside one
- after an earlier one ran out, starts again from the Super Admin's own session

**the return cookie**

- restores the Super Admin's own session, and only theirs
- can't be used to become anyone else: a made-up value signs the browser out
- can't be used to become anyone else: another person's session token isn't accepted
- can't be used to become anyone else: a "sign in as" session's token is never a way back
- on its own it is only what it is: the holder's own ordinary session
- returning after the two hours still lands on the Super Admin's own session
- if the Super Admin's own session has ended meanwhile, returning signs them out

**signing out and signing in**

- signing out while signed in as someone returns to the Super Admin's own session
- signing out after it expired signs out completely, their own session included
- a fresh sign-in replaces everything the browser held, the way back included
- an ordinary session is untouched by all of this

### `tests/identity/invites.test.ts` (21)


**user.invited sends a single-use invitation**

- emails a link that shows the institute name, and stores only the token's hash
- is idempotent: delivering the same event twice sends one email
- invites people from CSV import and parent links too
- accepting sets the password, signs the person in, and the link can't be used again
- students land in the learner app
- checks the new password before using up the link
- expires after 7 days
- rejects made-up and tampered tokens
- an invitation for university A can't be used to reach university B
- can't be used once the person's role is removed
- isn't sent to someone who already has a password
- Zinny team members get a team invitation that leads to the team panel

**invitations page: resend and revoke**

- resending sends a new link and the old one stops working
- puts the new link in the answer only on a demo site (ZINNY_DEMO=1)
- won't resend twice within a minute (a double click sends one email)
- resending revives an expired invitation
- revoking stops the link at once and keeps the role; the person can be invited again
- lists who joined, and people without a password who were never invited

**invitations page: permissions (user.manage_roles)**

- Institute Admin is allowed; Board, Accounts, faculty and students are denied
- a HOD manages faculty invitations in their own department only
- an admin of university B can't see or touch university A's invitations

### `tests/identity/isolation.test.ts` (5)


**identity tables are isolated per university**

- idn_invites
- idn_otp_challenges
- idn_photos
- idn_settings
- the global tables (reset tokens, session details, rate limits) are closed to the app role

### `tests/identity/join-share.test.tsx` (5)


**sharing the joining code**

- builds the sign-up link, the message and a WhatsApp link that carries it
- draws the link as an SVG QR code
- the dashboard strip shows the code, the ways to share it, and what happens next

**the joining poster**

- is for the people who accept new students, with the institute's QR code, link and code
- isn't for teachers

### `tests/identity/phone.test.ts` (14)


**phone numbers**

- normalizes the ways people type Indian mobile numbers

**phone sign-in**

- is off until the university turns it on (settings.manage only)
- sends a 6-digit code by SMS that signs the person in, valid once
- matches numbers stored in other formats (e.g. from CSV import)
- expires after 5 minutes
- caps attempts at 5 per code; then even the right code is refused until a new one is sent
- locks the number after 10 wrong codes in an hour, across codes
- resend waits 30 seconds and is capped per sign-in
- caps codes sent to one number per hour
- an unknown number looks the same on screen, but no SMS is sent and no code works
- a number from university A can't sign in to university B
- people who left (revoked role) can't sign in with their number
- a shared family phone asks which account is signing in
- rejects malformed references and codes

### `tests/identity/profile.test.ts` (17)


**profile (self.profile): allowed for every university role, on your own profile**

- students, admins, HODs and parents can read and change their own name
- validates names

**nobody can change another person's profile**

- another student, an Institute Admin and a HOD are all denied, for every change
- someone from another university can't reach this one's profiles, even their own id there
- someone whose role here has ended has no profile here

**mobile number**

- is saved only after the code sent to the new number is entered
- caps attempts at 5 per code, and can be cancelled
- D5: Cancel doesn't end the 30 second wait before another code
- D5: a number confirmed with its code doesn't hold up the next change
- D5: codes to confirm a mobile number count against the network, on the same count as sign-in codes
- refuses bad numbers and the number you already have; can be removed

**photo**

- is stored through storage() as a 512 px square WebP without metadata, and replaced cleanly
- refuses files that aren't photos, and photos over 5 MB

**change password**

- needs the current password, then signs out every other session but keeps this one
- refuses the same password again and weak ones, and pauses after 5 wrong current passwords

**sessions on the profile page**

- signing out one session signs that device out; you can't sign out someone else's
- sign out everywhere ends every session

### `tests/identity/signin.test.ts` (31)


**password sign-in**

- accepts the right password, case-insensitive email
- gives the same answer for a wrong password and an unknown email
- refuses accounts without a password (invited, not joined yet)

**lockout after repeated failures**

- locks after 5 wrong passwords, refuses even the right one, then clears when the time is up
- a second lock within a day lasts twice as long
- failures spread over more than the window don't add up
- limits one network, across many emails
- writes the lock to the audit log of each university the person belongs to

**password reset**

- answers the same for known and unknown emails, and only emails the real account
- takes about as long for known and unknown emails (all lookups happen after the response)
- the link is single-use, stored hashed, and setting a password signs out every session
- expires after 30 minutes
- using one link cancels the person's other reset links
- caps reset emails per address without telling the screen
- a reset lifts a lock from wrong passwords
- rejects malformed and unknown tokens
- checks the email looks like one

**sessions**

- every sign-in gets a new session id, and the browser's previous session ends
- a double click on sign-in keeps the session the first click made
- a later sign-in, or a different person, still gets a new session
- sets httpOnly, SameSite=Lax cookies; Secure and __Host- in production
- sliding expiry: use extends the session; 14 idle days end it; 30 days end it regardless
- doesn't write on every request (extends at most every 10 minutes)
- revoking a session signs that device out, and nobody else's
- lists live sessions with how they signed in, newest use first
- signing out ends the session and clears the cookie

**demo accounts and redirects**

- demo sign-in only for the listed demo accounts, and only when demo mode is on
- after signing in, goes straight to the person's app, or to the picker when there's a choice
- only follows `next` to paths on this site
- never reads one of Zinny's own top-level pages as an institute, but still finds an institute whose name was reserved later

**password rules**

- needs 8+ characters, not common, not the email or name, at most 72 bytes

### `tests/identity/signup-phone.test.ts` (5)


**country codes**

- joins the picked code to the number, keeping every Indian shape and a typed +

**confirming a mobile number at sign-up**

- lets a student whose join request is waiting confirm their own number by code
- refuses someone with no role and no join request at that institute
- works only for that person's own number, and for nothing else on the profile

**departments on the profile**

- shows a student the departments they study in, and a HOD their own

### `tests/identity/signup.test.ts` (6)


**student sign-up**

- creates a student at that institute who can sign in, and logs it
- never touches an existing person, even one with a pending invitation and no password
- refuses when the institute turns sign-up off, and opens again when it turns it on
- refuses at a suspended institute and an unknown one
- checks the name, email and password before creating anything
- caps new accounts from one network

## integration

### `tests/integration/class-attendance.test.ts` (1)

Cross-module flow (wave 1 integration): class attendance. A student joins a live class inside its window (live-classes) → marked present → `attendance.marked` → XP for attendance (gamification) → the attendance report and the faculty's "attendance today" dashboard data show it.


**class attendance across modules**

- join in the window → present → XP → attendance report and dashboard

### `tests/integration/course-completion.test.ts` (1)

Cross-module flow (wave 1 integration): course completion. A student finishes every required lesson (content-progress) → core marks the enrolment completed (`enrolment.completed`) → certificates issues a stored PDF that /verify finds → gamification awards XP → notifications-delivery sends the certificate email through the console transport → the course and batch progress report shows the completion. Real events, delivered with drainEvents().


**course completion across modules**

- lessons → completed enrolment → certificate → XP → email → progress report

### `tests/integration/paid-enrolment.test.ts` (1)

Cross-module flow (wave 1 integration): paid enrolment. The student pays through the Razorpay flow with test signatures (payments, against the fake Razorpay API) → core enrols them and issues the GST invoice → payments renders the invoice PDF → the transactions report shows it (reports-board) → Accounts refunds it → `payment.refunded` → the student is notified, and the report shows the refund.


**paid enrolment across modules**

- Razorpay payment → enrolled → invoice PDF → transactions report → refund → student notified

## live-classes

### `tests/live-classes/join.test.ts` (21)


**live-classes: joining a class**

- inside the window records the join, marks present and sends the student to the batch link
- more than 10 minutes after the start marks late
- before the window opens or after the class ends, nothing is recorded and the page says when the class is
- with no link anywhere, says so and records nothing
- a class's own link wins over the batch's
- joining twice keeps one record and the first status, and counts the joins
- a student marked absent before joining becomes present or late when they do join; a decision made after joining stays
- two joins at the same moment still make one record
- a student can't join a batch they aren't in, nor one in another university
- only students may use the join link (allow and deny)
- a cancelled class can't be joined, and says it was cancelled
- a moved class is joined on its new date, and the old date points there
- an extra class can be joined
- a locked register still lets the student into the class but doesn't change it
- after a batch switch, the old batch's link refuses and the new one works
- refuses links that aren't web addresses, even if stored on the batch
- rejects malformed dates and ids as not found

**live-classes: learner course tab and home card**

- the tab lists upcoming classes with Join inside the window, and past classes with my status and recording
- the tab is the student's own: another student's enrolment is not found
- the home card shows a class starting within two hours, with Join only inside the window
- the home card is for students only

### `tests/live-classes/live-fixes.test.ts` (26)

Live classes, part 6's fixes from the build check: classes moved or added after a batch's last day, where faculty land, the week grid's lanes and chips, a batch's days and times, Needs attention's actions, one primary button on Today, Add an extra class staying in Live classes, the old timetable address, a cancel's way back, and the timetable's CSV download.


**classes moved or added after a batch's last day**

- still show in the week they fall in, for the admin and for faculty's Only my classes
- carry their facts into the List and the CSV, and show on Today on their day
- count in every attendance total: the student's own, the batch's, the course tab's and the batches list's
- show ahead on the batch's attendance and the course tab until they are held
- count for Live classes › Attendance, Needs attention and the weekly alert, the week they are held and the week after
- are in the attendance report, for the batch's whole run and for the week they fall in
- an extra class before a batch's first day counts too, everywhere
- are in the CSV download itself

**the timetable's CSV download**

- gives the admin the classes as CSV, and refuses a student and accounts staff

**where faculty land**

- adminLanding: Today for people whose Home is their own batches, Home for everyone else
- signing in, the institute's address and the Zinny team's Sign in as all land faculty on Today, and an admin on Home
- /admin always shows Home, faculty's too, wherever they came from

**the week grid**

- gives a class that overlaps nothing the whole column, and lays a later class over an earlier one at full width
- puts classes starting together side by side, at most two, and gathers the rest in one +N
- fits whole lines to a chip's height, never half a line
- shows only the lines that fit, says Extra on its own line, and keeps the now line behind the chips

**the timetable's rows**

- keep their own keys when one batch has two extra classes at the same time

**a batch's days and times**

- reads as days and a time range

**Needs attention offers only what the person can do**

- Set a link: the batch's for people who change it, the class's own on its register for faculty, else Open the batch
- flags a running or upcoming batch with no teacher, with Assign faculty only for people who change it

**Today's classes**

- has at most one primary button, times written one way, and no empty action bar

**Add an extra class stays in Live classes**

- is in Create as Live classes' own sheet
- Today and the Timetable open it on their own page

**the timetable's Month and Week**

- Month goes back to the week it was opened from

**the old timetable address**

- turns Only my classes on for someone who teaches, and not for an admin who doesn't

**a cancel's way back**

- returns to Live classes › Today for from=live, and to Home for anything else

### `tests/live-classes/live-space.test.ts` (22)

Live classes, step 1 (admin redesign, part 6): the whole institute's timetable and batches (core `instituteTimetable` and `instituteBatches`), Today's reads, the New batch sheet's service, the area in the menus, and the old timetable address. Each read is checked for who may and may not see it; nothing here adds a table.


**instituteTimetable: every class in reach this week**

- the admin and the Board see every class; a HOD only their department's; faculty only their own batches
- shows nothing to people who see no batch: a student, accounts staff
- the Board only looks: it can't change a class, add a batch or start one
- filters by department, course, batch and teacher, and Only my classes
- lists a cancelled or moved class apart (struck through), and the moved class on its new day

**recorded batches (marketplace buyers) are left out**

- of the timetable, the batches list and the attendance reads

**instituteBatches: every batch in reach, with timings, seats and teachers**

- reaches like the timetable, and says how full each batch is
- filters by search, status, department, course and teacher
- finds batches about to lose their last teacher, for Today's Needs attention
- names the last day of a visiting teacher's access as a day where the institute is

**Today**

- offers each class exactly the actions today's dashboard offered
- sends a cancel or move from Today back to Today
- Needs attention: registers not locked, classes with no link, recordings missing, students below the threshold

**New batch (the sheet's service)**

- offers a HOD their department's courses and teachers, and the admin every course
- creates a batch with its own times on each day, and refuses anyone outside the course's department
- is in the Create menu for whoever may add a batch

**the Live classes area**

- lands faculty on Today, and nobody else
- opens Today, the Timetable and Batches, with Batches owning the batch pages

**the timetable's address**

- reads the view, the week or month, the filters, and Only my classes (on by default for faculty)
- downloads the classes shown as a CSV that a spreadsheet can't run

**the old timetable address**

- redirects for good to Live classes › Timetable with Only my classes, keeping the week or month
- redirects to the short path on an institute's own address

### `tests/live-classes/overview.test.ts` (18)


**live-classes: batch attendance**

- every class with % present, each student's %, and students below the threshold
- uses the university's own threshold
- a class cancelled after it was recorded drops out of every percentage
- only staff of the batch see it (allow and deny)

**live-classes: course tab and today's classes**

- lists every batch of the course in reach, with upcoming classes, links and attendance %
- today's classes are narrowed by scope and show present / total

**live-classes: jobs**

- the hourly job marks no-shows absent once a recorded class ends, and emits attendance.marked
- a session row with only a recording link isn't treated as a class run through Zinny
- weekly alerts notify students below the threshold and send each HOD one summary, once a week
- five runs at once (the job and Send alerts now) still alert each person once
- no alerts for students with too few classes, or for batches nobody runs through Zinny
- is registered as module jobs

**live-classes: report**

- by batch and student over a date range, scoped to the viewer
- is registered as live-classes.attendance with the attendance.view action

**live-classes: tenant isolation**

- live_sessions
- live_attendance
- live_settings
- live_alerts

### `tests/live-classes/register.test.ts` (22)


**live-classes: the attendance register**

- shows the roster with automatic statuses: joined, late, and no status yet while the class is on
- after a recorded class ends, students who never joined count as absent
- a class nobody ran through Zinny doesn't count, so the batch doesn't show 0%
- faculty change statuses with a note; each change emits attendance.marked once
- a student who isn't in the batch can't be marked in its register
- a cancelled class can't be marked; a moved class is marked on its new date
- a class that hasn't opened yet can't be marked
- locking marks the rest absent; a locked register can't be changed by faculty
- HOD and admin can unlock, and then corrections go through
- a HOD of another department can't see, mark or unlock the register
- the Board can view the register but not mark it
- faculty can't mark another batch's register
- visiting faculty can mark while their access lasts, and not after it ends
- a student who joined the batch after a class isn't marked absent for it
- a student staff moved into the batch isn't marked absent for the classes it held before the move
- a student who switched out keeps their past rows, shown as no longer in the batch
- validates statuses and notes

**live-classes: starting a class and its links**

- records the first start and returns the link to open
- refuses to start without a link, and for students
- per-class links must be web addresses; the recording goes up after the class starts

**live-classes: attendance threshold**

- defaults to 75% and only an Institute Admin can change it
- is per university

### `tests/live-classes/slots.test.tsx` (6)


**live-classes: slots**

- registers the reserved keys and orders
- staff of the batch see the batch section; another department's HOD and students don't; nobody gets a course tab
- students see the learner tab and home card; parents don't
- the components render real data
- a register that filled itself (students joined through Zinny, no marks) offers Edit attendance
- join and start leave the expected trail for the dashboard card

### `tests/live-classes/state-words.test.tsx` (4)

A class's state reads the same in its badge and in every sentence about it (section 6.3 of the admin redesign: one word per state). In part 3b the badge said "Opens soon" for a class students could already join while the banner beside it said "Opening now", and "On now" sat next to "Live now" on the same screens.


**a class's state words**

- are statusTone()'s for a class on now: Live now, gold, with a pulsing dot
- never say Opens soon for a class students can already join
- are statusTone()'s for a class still to come and one that has ended
- are the only ones the class screens write: no On now beside a Live now badge

### `tests/live-classes/time.test.ts` (9)


**live-classes time rules**

- turns a wall-clock time in the university's zone into the right instant
- the join window opens 15 minutes before the start and closes at the end
- faculty can start a class from an hour before it begins until it ends
- joining up to 10 minutes after the start is present; later is late
- a class that runs past midnight ends the next day
- picks the right class when a batch has two on one day
- follows only web links
- validates dates and times strictly
- percentages, weeks and labels

### `tests/live-classes/workspace-sheets.test.tsx` (4)


**sheets with nothing to submit**

- Move to another batch with no open batch: the reason and only Close
- Add a teacher with nobody left, and Add students to a full batch: only Close
- Set a link for one class: with no batch, only Close; with batches, the batch, the day (DateField) and the link

**header buttons open their sheets from the button (6.12)**

- SheetButton is a sheet link that keeps the address and says it opens a dialog

### `tests/live-classes/workspace.test.ts` (30)

Live classes, step 2 (admin redesign, part 8): holidays across batches, the clash rule for per-day timings and one-off classes, the teacher fixes (a visiting teacher keeps their end date; a batch keeps at least one teacher, whichever page takes one off), the roster's Move and Remove, teachers booked in two classes at once, the new pages' reads and permissions, and the old addresses (with the old POST Start class). The `holidays` table gets its isolation test.


**holidays**

- previews exactly the cancels it makes, one per class day, and tells each batch's students once
- takes back one change of a holiday, then the whole holiday, telling each batch once
- checks batch.update on every batch: a HOD covers their own department, never another's
- leaves days already changed as they were, and refuses days gone by and bad input
- checks what was typed before it reaches the database: a bad date or a batch id that isn't one is a ValidationError
- a holiday covers up to 31 days: 31 is allowed, 32 refused
- an extra class or a class moved onto a holiday day keeps running, and the preview says so
- taking a holiday back keeps a class moved by hand on one of its days
- lists every standing change across batches, upcoming first, for people who change batches only
- holidays is isolated
- the holiday actions add and take back from the sheet's fields

**clashes**

- a one-off class may overlap another class of a student: saved, and noted with who
- a per-day timing change that puts a student in two classes at once is refused with code clash
- the roster's Move to another batch runs the clash check in its own transaction; Remove frees the seat

**teachers on a batch**

- a visiting teacher added from the workspace keeps their end date, even if the form said permanent
- removing a teacher keeps at least one, from the batch's Settings and from People's Remove role
- two teachers taken off at once (the batch's Settings and People's Remove role): exactly one is refused as the last
- finds a teacher booked in two classes at once, as a warning, in reach

**attendance, recordings, settings and deleting a batch**

- Send alerts now is the Institute Admin's; the Board and a HOD are refused
- a class's page reads its day of the plan: Day N and the topic, and the section's teacher
- Create's Set a link for one class saves that class's own link (live.manage first), and says why a day can't take one
- Attendance and Class recordings read in each person's reach; only people who run a class edit its recording
- a batch with no students can be deleted; one that had a student can't
- a batch a student asked to switch into can't be deleted (no raw key error): archive it instead
- a batch with a marketplace listing or a fee plan can't be deleted, and nothing of it goes; a truly empty one still does

**Live classes in the shell**

- has its seven pages in order, by action: no Changes and holidays or Settings for faculty, no Settings for a HOD
- the course page has no Live classes tab any more

**old addresses**

- redirect for good to Live classes, keeping the tab, the week and ?start=
- redirect to the short paths on an institute's own address
- Start class works from the old form (a 308 that keeps the POST) and the new one

## marketing

### `tests/marketing/landing.test.ts` (4)


**landing page**

- links only to pages that exist
- points in-page anchors at ids that are on the page
- lays the film out in the flow when motion is reduced

**not found page**

- has a tab title that says what happened

## marketplace

### `tests/marketplace/analytics.test.ts` (15)

Marketplace analytics (admin redesign, part 7; spec 5.8). For any period the totals agree with Finance › Orders filtered to the Marketplace channel over the same dates, including a partial and a full refund, with net before GST exact to the paisa. Days are the institute's own (an institute outside India's time zone). "Abandoned" is pending after an hour, expired or failed. A HOD sees their own department; Board and Accounts and fees read only.


**periods**

- are the institute's own days, each compared with the period before it
- chart by day up to 31 days, by week (from Monday) up to 26 weeks, otherwise by month
- say a change in a few words, and know when lower is better

**the totals agree with Finance › Orders, filtered to the Marketplace channel**

- for any period: sales, GST, refunds, orders, and net before GST to the paisa
- a mistyped day such as 30 February reads as the default period, not an error
- downloads as CSV with the kinds in words, numbers as numbers and formulas made harmless
- the partial refund's part before GST is rounded down, and a full refund takes back the whole base
- each listing's figures add up to the totals
- Orders lists the same orders, with the part refund and the refund in their words

**refunds count in the period their order was paid, as Finance › Orders counts them**

- an order paid 15 Nov and part refunded on 3 Dec: November and December each equal Finance

**days are the institute's own**

- an order paid at 10:30 pm on 30 November in New York is November's, though it is already 1 December in India

**Abandoned**

- counts checkouts still waiting after an hour, expired or failed, never one in its first hour

**who sees what**

- a HOD sees only their own department's listings, orders, buyers and figures
- Board and Accounts and fees read every figure, and can't list anything
- students and faculty see nothing

### `tests/marketplace/area-pages.test.tsx` (7)

The Marketplace area's pages as rendered (admin redesign, part 7, fixes from the build check): links to the public marketplace lead to Zinny's address when the page is on an institute's own address (which doesn't serve /marketplace), and stay short paths on Zinny's; the Top listings rows on the Overview and Analytics grow into the listing's page with the same morph name as Listings; Listings names each kind as the filter does and says its prices are before GST; New listing says when every course is already listed, and opens a batch on this address.


**links to the public marketplace**

- lead to Zinny's address from an institute's own address
- stay short paths on Zinny's own address

**Top listings**

- grow into the listing's page on the Overview and in Analytics, by the name Listings uses, once per page

**Listings' words**

- names each kind as the Kind filter does, and says prices are before GST

**New listing, step 1**

- says every course is already listed rather than asking for a video
- counts lessons ready to sell on their own, or on its own for one
- opens a batch that can't be listed at its address on this site

### `tests/marketplace/area.test.ts` (10)

The Marketplace area (admin redesign, part 7): New listing puts every kind on sale from one action, a listing's status says why it is off sale, Needs you finds what wants the institute, codes say what they gave away, the course's Marketplace line offers "Sell on the marketplace", and the old addresses redirect to the area, on Zinny's address or the institute's own.


**New listing**

- puts each of the four kinds on sale from the one action
- says what went wrong, and lists nothing, for a missing choice or a bad price

**where a listing stands**

- in one word, with the reason when it is off sale
- pausing and putting back on sale go through the row's action

**Needs you, and codes**

- finds a code ending within a week, and what each code gave away
- says who may open a batch that left the marketplace: Accounts & Fees see it but can't open batches
- counts marketplace orders waiting for a refund

**the course's Marketplace line**

- offers Sell on the marketplace with the course filled in, to people who sell it

**old addresses**

- redirect for good to the Marketplace area
- and on the institute's own address, to its short paths

### `tests/marketplace/cart.test.ts` (4)


**the cart**

- adds once, counts, shows GST per course, and removes
- keeps out staff, and drops listings that go off sale
- checks out every course as its own order, with the code only where it fits, then empties itself once paid
- refuses a code that fits nothing in the cart

### `tests/marketplace/live-batches.test.ts` (20)

Live batches on the marketplace: the recorded/live split of the catalogue, which batches can be listed and by whom, the seat limit and hold while buying, listings that stop being offered on their own, the institutes directory and each institute's tabs.


**the catalogue's two halves**

- keeps recordings and live batches apart, and searches across both
- gives a live listing its dates, timings, classes, faculty and seats
- says seats are few only when they are, and that a batch starts soon only within a week

**listing a live batch**

- lists an open batch with timings, at its own price, next to the course's recordings and other batches
- refuses a batch listed already, and takes it again once that listing is removed
- refuses a recorded batch, a closed one, an ended one, one without timings and one that needs approval
- needs course.update on the batch's course: its HOD and the admin may, another HOD, faculty and students may not
- checks the price like every listing, and audits listing, pausing and removing
- only removes live batches: a recorded listing is paused instead

**buying a seat in a live batch**

- enrols the buyer in that real batch as an individual learner, with an invoice, a library entry and a timetable
- holds the seat while the buyer pays, shows a full batch as full, and frees the seat when the payment fails or the hold runs out
- goes through the cart with recordings, each as its own order
- counts only seats sold through the marketplace, in the listing and in the sales summary
- keeps a bought seat in the library when the listing is removed, and ends it on a full refund

**listings that stop being offered on their own**

- drops a batch past its end date, a closed or archived one, and one that now needs approval
- drops a batch on its first day unless late joining is on
- leaves a cart when it stops being offered

**the institutes directory**

- lists every active institute, sellers first with their counts, and never a suspended one

**an institute's page**

- puts recordings, live batches and upcoming batches under the right tabs

**tenant isolation**

- mkt_seat_sales is isolated

### `tests/marketplace/marketplace.test.ts` (46)


**signing up on your own**

- creates a marketplace learner who belongs to no institute
- never takes over an email that already has an account

**demo accounts on the sign-in page**

- offers only the accounts this database has

**who may shop**

- lets every learner in, current students included, and keeps staff out
- lets a student buy from another institute without becoming its student
- lets a student buy recordings from their own institute
- keeps shopping open after a student graduates, and keeps what they bought
- keeps what you bought if you later join an institute

**institutes listing what they sell**

- lets a HOD list their own department's course, and nobody else's
- only sells courses that have a ready video, at a real price
- won't list the same course or lecture twice
- keeps the recorded batch out of everything the institute's students see
- counts buyers, and lets the price change for new buyers only
- sums sales for the dashboard, only across listings the viewer manages

**the catalogue**

- shows live listings of active institutes, with GST in the price
- hides paused listings and suspended institutes
- narrows to one institute by its slug, and shows a listing to someone signed out
- sorts by price or discount, and lists the institutes with something on sale
- searches titles and institutes, treating % and _ as plain text
- lists lessons by title and never lists a live class

**buying**

- shows nothing in My library until the payment is confirmed
- never mistakes a seat in a live batch of the same course for a purchase
- shows nothing after a failed payment, and lets the person try again
- resumes the same checkout, and refuses to sell the same thing twice
- lets alumni buy from another institute
- gives a buyer the course and nothing else of the institute
- counts only what a buyer can watch toward their progress

**selling a single lecture**

- opens that lecture and nothing else of the course
- only sells ready video lessons
- keeps the shared video when the original lesson is deleted

**refunds**

- ends access on a full refund, and not on a partial one

**deals: compare-at prices**

- shows the usual price struck through and the share saved, and only accepts a higher usual price

**combos**

- sells several courses as one course, a section for each, without their live classes
- needs two courses with recordings, all within the person's own departments

**discount codes**

- takes a percentage or an amount off the price before GST, never below ₹1
- refuses codes for another listing, outside their dates, used up or paused
- a code's use limit holds when buyers check out at the same moment
- the buyer holding a code's last use keeps it when they press Buy again
- swaps a checkout started at the full price for one at the code's price
- lets a HOD make codes for their own listings only, and an admin for everything

**the course editor's Marketplace tab**

- shows how a course is sold, to people who can edit it

**tenant isolation**

- mkt_codes is isolated
- mkt_combo_courses is isolated
- mkt_redemptions is isolated
- mkt_listings is isolated
- keeps mkt_learners away from the app's database role

### `tests/marketplace/public-pages.test.ts` (4)

What the public marketplace pages rely on: the "On offer" filter keeps only listings with a deal, and checkout names each line by its marketplace listing, not by the course behind it.


**a search box's value from the address**

- takes the first value when the parameter is given twice, and never breaks

**the On offer filter**

- keeps only listings with a deal running, and works with the other filters

**checkout titles**

- finds each order's listing title by its batch, where the order itself only knows the course
- ignores ids that aren't listings, and asks for nothing when given none

### `tests/marketplace/seed.test.ts` (2)


**marketplace seed**

- stocks the recorded shelf with every course that has recordings, from both department heads
- on a fresh demo, one run gives Zinny a second seller and an application to review

### `tests/marketplace/storefront.test.ts` (10)

The storefront and the refund record (admin redesign, part 7): "Show my recordings on my website" really takes the recordings off the institute's own website, the storefront is made from the application when Zinny first approves, changing it needs marketplace.manage across the institute, and mkt_refunds holds each marketplace order's refund before GST, written by the payment.refunded handler and filled in once by src/db/backfill.sql.


**Show my recordings on my website**

- is on by default: the institute's website shows its recordings
- switched off, takes them off the website only: they stay on the marketplace and its storefront
- buyers see the storefront's name before the institute's own

**changing the storefront**

- is for marketplace.manage across the institute: the Institute Admin, not a HOD, Board or a student
- checks the name and about as the application does, and takes only PNG or JPEG logos
- starts from the application's name and about the first time Zinny approves

**mkt_refunds**

- holds each order's refunds so far and their part before GST, once however often the event comes
- leaves other channels' orders alone

**tenant isolation**

- mkt_storefronts is isolated
- mkt_refunds is isolated

### `tests/marketplace/zinny.test.ts` (9)

Zinny's Marketplace pages (admin redesign, part 7): Overview, Orders and Buyers, read across institutes through withPlatformRead and opened by action: the Super Admin and the Marketplace Manager (platform.marketplace), Analytics readers for the Overview (platform.view_analytics), and Finance for Orders (platform.finance). Nobody signed in as someone else reads across institutes, and the seller pages no longer use the system connection.


**who opens which page**

- Overview: platform.marketplace, or platform.view_analytics to read the figures
- Orders: platform.marketplace or platform.finance; Buyers: platform.marketplace only
- Analytics readers (an Account Manager, a Support Agent) read the Overview's figures through platform.view_analytics
- never for someone signed in as another person, nor viewing as one

**the Overview's figures**

- are the institutes' own, summed: the marketplace sales of every institute over the same India days
- measure the time from applying to Zinny's decision

**sums of money past ₹2.15 crore**

- add up in bigint, so a big seller's figures don't overflow

**the seller pages**

- read across institutes only through withPlatformRead, never the system connection
- talk to other modules only through core: the marketplace's Zinny pages import no other module

## marketplace-access

### `tests/marketplace-access/application-decisions.test.ts` (10)

Zinny decides on the answers it read, and applying is one step (admin redesign, part 1, from the review). Approving or declining is refused when the institute changed its answers, withdrew them or sent new ones after Zinny opened the page, and only the application Zinny read takes the decision's word. Applying saves the answers and moves the institute to Applied together: a refused application leaves nothing behind, and answers the table can't hold never move the state, so an institute applying again after Not approved keeps Zinny's reason. That holds even when the database refuses answers every check here passed.


**a decision is made on the answers Zinny read**

- is refused once the institute changed its answers, and goes through on a fresh read
- is refused once the institute withdrew and sent new answers, or sent some after Zinny saw none
- says the state moved on when the institute withdrew, rather than that the answers changed
- closes only the application it was made on, and logs it in the institute's own log
- refused for its reason, leaves the application waiting and logs nothing
- and an edit at the same moment: one of them wins, and the other is refused

**applying is one step**

- a refused application leaves nothing behind: no answers, no log entry, no event
- answers the table can't hold never move the state: applying again after Not approved keeps Zinny's reason
- an answer with a character the table can't store says which answer to fix, and moves nothing
- answers the database refuses after every check passed never move the state: Not approved keeps Zinny's reason

### `tests/marketplace-access/backfill.test.ts` (8)

The backfill that starts seller approvals (admin redesign, part 1, spec 3.2): every institute already selling keeps selling, and saved roles that edit courses keep the marketplace. Safe to run any number of times, and it never undoes a later decision or a later change to a role.


**institutes already selling**

- become Selling, with no review of new listings, and their log says so
- leave out an institute whose listings were all removed, or that never listed
- sell since their first listing, not since the day the backfill ran
- move a row an earlier run dated with the day it ran back to the first listing, and leave rows Zinny changed alone
- never undo a later decision, and add nothing when run again

**saved roles that edit courses**

- get the marketplace actions once, and keep everything else
- are left alone after the repair: a role saved later without the marketplace keeps it off

**the seeded selling institutes**

- are still Selling after the backfill: the Demo Institute and Riverside

### `tests/marketplace-access/gate.test.tsx` (4)

Zinny's reasons are for the institute's own marketplace people (admin redesign, part 1, from the review). The paused banner and the gate every marketplace page opens with check that the person may see the institute's marketplace area (marketplace.view or marketplace.manage there) before they say anything about its seller state. Another institute's admin, a marketplace learner, a student and staff without marketplace access get no state and no reason, from the services or from the pages, even when the admin layout is skipped.


**the services**

- tell the institute's marketplace people about a pause, with Zinny's reason
- say nothing to anyone else: no banner, and the gate is refused

**the pages**

- show the paused banner, with the reason, to the institute's own marketplace people
- show no banner, state or reason to anyone else, layout or not

### `tests/marketplace-access/isolation.test.ts` (3)

The two new tables of the seller approval (admin redesign, part 1) keep institutes apart, and an institute can only read its own seller state, never change it.


**tenant isolation**

- seller_access is isolated
- mkt_seller_applications is isolated

**an institute can't change its own seller state**

- reads its own row, and is refused writing it in every way

### `tests/marketplace-access/menu-and-setup.test.ts` (15)

The marketplace as each role sees it, and the core steps that follow the seller state (admin redesign, part 1, spec 3.3 and 3.4): the Marketplace section opens for whoever may see its sales or sell, not for whoever edits courses; "Sell on the marketplace" is an ability of its own; the setup checklist and the New course form follow whether the institute is Selling.


**the Marketplace section**

- opens with Seller status, in full for the Institute Admin and for a HOD's department
- opens read only for Board / Owner and Accounts & Fees, who see the sales
- stays closed for faculty and students
- follows the marketplace actions, not course editing, for a custom role

**abilities**

- offer 'See marketplace sales' and 'Sell on the marketplace' to the roles that work at department reach or wider
- give the built-in roles what the spec says
- keep an edited HOD role's selling only when it was saved with it
- show the Marketplace section on the Roles and permissions page
- keep deciding on sellers with the Super Admin by default, and let a team role be given it

**the setup checklist and the New course form**

- ask to apply until the institute is Selling, then to list
- offers selling a seat on the New course form only while Selling with live seats, and otherwise says why
- refuses a seat on the marketplace from the New course form when not Selling, naming the part to fix
- suggests applying after a new course only to someone who may apply
- suggests selling a new course's recordings only to someone who may sell it
- doesn't suggest applying to the Zinny team in support mode, who can't apply for the institute

### `tests/marketplace-access/notification.test.ts` (6)

When Zinny decides on a seller, the institute's admins are told (admin redesign, part 1, spec 3.3): the marketplace module handles "marketplace.access_changed" and sends the notifications-delivery kind "marketplace.access_changed" to every Institute Admin, in plain words.


**the institute's admins are told what Zinny decided**

- is a staff notification kind that leads to Seller status
- nobody is told about the institute's own application
- every Institute Admin hears when Zinny approves, and nobody else
- a pause carries Zinny's reason and what it means for buyers
- says resume, end and turn on in their own words
- is told once, even if the event is delivered again

### `tests/marketplace-access/paused.test.ts` (8)

While Zinny has paused a seller (admin redesign, part 1, spec 3.4): buyers keep what they bought and checkouts already started complete; the seller can't put anything new on sale, but may still edit listings and codes, pause and remove. A seller that isn't approved can't list at all, and a live batch also needs Zinny to allow live seats.


**buyers while the seller is paused**

- keep their library, and a checkout started before the pause completes

**the seller while paused**

- can't put anything new on sale: a listing, a live batch, a combo, or one put back on sale
- can't put a whole course's recordings on sale either (the course's Publish on the marketplace)
- can still edit listings and codes, pause, and remove a live batch

**the seller in other states**

- can't list at all unless approved, whatever its role allows
- can't put a live batch back on sale while live seats aren't allowed, and can once they are
- needs live seats allowed for a live batch, but not for recordings
- checks the permission before the seller state: a faculty member is refused either way

### `tests/marketplace-access/refresh.test.ts` (2)

Zinny's decision on a seller refreshes every page that shows the institute's marketplace (admin redesign, part 1, from the review): the marketplace, the Zinny panel, and the institute's own website, whose home is cached for minutes and shows its marketplace shelf. Without it, a paused seller's courses stay on its website, linking to pages that are gone.


**a decision on a seller**

- refreshes the institute's website along with the marketplace and the Zinny panel: Pause selling
- and when it approves an application, sending back the answers Zinny read

### `tests/marketplace-access/screens.test.tsx` (17)

What the marketplace pages say in each seller state (admin redesign, part 1, the review's screen and copy findings). Nothing reads as on sale that buyers can't see: not while Zinny has paused the institute, not a seat in a live batch Zinny hasn't allowed, and not a listing the institute paused itself, which says when it can go back on sale. A locked page gives Zinny's whole reason and says whether Zinny declined the application or ended selling. Seller status keeps the application, the terms agreed to and the live seats once Zinny has decided, in the institute's own words, and the paused screen says it once; Zinny's page says "they" and "To review". Locked buttons keep their icons, choices inside a card are plain rows, and the dashboard offers people only what they can do.


**while Zinny has paused the institute's selling**

- Listings shows every listing Off sale, with no note that says otherwise, and its locked buttons keep their icons
- a listing's page says it is off the marketplace until selling resumes
- the course's Marketplace line says so, and points to the listings rather than selling
- says it once: the banner explains the pause with Zinny's reason, and Seller status only says since when
- nothing can go back on sale, and a listing the institute paused itself still says Paused

**while Zinny doesn't allow seats in live batches**

- a seat in a live batch reads Off sale, with the reason, and leaves the On sale figure
- refuses putting a seat in a live batch back on sale, but not a recording

**a listing the institute paused itself**

- says when it can go back on sale while Zinny's decision keeps it off, never that changes show straight away
- says changes show straight away only once it is back on sale
- in words, for each seller state

**a page locked because Zinny said no**

- gives Zinny's whole reason, however long, and says Zinny didn't approve
- says Zinny ended the selling, once it did, on every locked page

**Seller status once Zinny has decided, and Zinny's own page**

- keep the application and the seller terms agreed to, in the institute's own words, with whether live seats are allowed
- Zinny's page reads the answers as Zinny's, and says To review for an application waiting

**the dashboard's This month line**

- offers to manage listings only to people who sell, and to see them to people who see sales
- offers to list something only while the institute may, and says why nothing is on sale while paused

**a form inside a card**

- offers its choices as plain rows, never as boxes of their own

### `tests/marketplace-access/seller.test.ts` (20)

The application to sell and the pages that read it (admin redesign, part 1, spec 3.5 and 3.6): applying saves the answers and moves the institute to Applied; they can be changed until Zinny decides, or withdrawn; Zinny's decision closes the application. The institute's Seller status is for anyone who sees the marketplace there; Zinny's queue and seller page are the Super Admin's.


**the answers**

- are tidied: names trimmed, subjects split and deduplicated, the email in lower case
- say what to fix when one isn't right
- count characters as the table does, so an emoji is one
- refuse a hidden character, saying which answer has it, and keep the line breaks and tabs people type
- that fit the form always fit the table: the longest and shortest in emoji are saved

**applying, changing and withdrawing**

- only an Institute Admin may apply; the answers are saved and the institute is Applied
- can be changed while Zinny reviews it, by the Institute Admin only
- is withdrawn by the Institute Admin: Not selling again, and the answers kept
- closes with Zinny's decision, and a second application starts fresh after Not approved
- is refused while the institute already sells, and leaves nothing behind

**the institute's Seller status**

- is for anyone who sees the marketplace there; Zinny's team shows as Zinny
- says when Zinny ended selling rather than declined an application

**Zinny's decisions that stop an institute selling**

- need its web address typed: Pause selling and End selling
- ask nothing extra to decline, approve, resume or turn on
- check who decides before the web address, and refuse a decision on a state the institute has left

**the Zinny team inside the institute**

- can read Seller status in support mode, but not apply, change the answers or withdraw
- can't apply as the admin while signed in as them, and a Super Admin can't apply and approve alone

**Zinny's queue and seller page**

- are the Super Admin's alone
- put applications to review first, the oldest first, with counts per state
- show one institute with its application, readiness, numbers and history, naming the Zinny team member

### `tests/marketplace-access/surface.test.ts` (5)

Only institutes Zinny lets sell are on the marketplace (admin redesign, part 1, spec 3.4): a seller that isn't approved is missing from every buyer surface, checked on the server. Home, recorded, live, the directory, the storefront, the listing page, buy now, the cart's add and view, checkout, code quotes, the landing page shelf and the institute website shelf.


**a seller Zinny approved**

- is on every buyer surface

**a seller that isn't approved is missing from every buyer surface**

- when ${state}
- when it has no seller row at all (it never applied)
- including a cart filled while it was selling: the items drop out, and checkout can't start

**seats in live batches need Zinny's live seats too**

- hides the live batch but keeps the recordings when live seats aren't allowed

### `tests/marketplace-access/transitions.test.ts` (17)

Who moves an institute between seller states (admin redesign, part 1, spec 3.1 and 3.3): the institute applies and withdraws (its Institute Admin only, as themselves: never the Zinny team in support mode or signed in as the admin); Zinny approves, declines, pauses, resumes, ends and turns on (Super Admin only, for now). Every move is checked against where the institute stands, locked, logged in its own audit log and announced.


**the institute applies**

- is allowed for the Institute Admin only, from Not selling
- works with no row at all: no row is Not selling
- is refused for the website connection's keys, their dry runs, and while viewing as someone
- is refused to the Zinny team inside the institute: in support mode, or signed in as its admin
- again after Not approved only when Zinny allowed it
- is refused while applied, selling or paused

**the institute withdraws**

- is allowed for the Institute Admin only, while applied
- is refused when there's no application

**Zinny decides**

- ${d.move} (${d.from} to ${d.to}) is the Super Admin's alone
- keeps what Zinny chose: review, live seats, the note, and whether they may apply again
- refuses moves that don't fit where the institute stands
- needs a reason of 10 to 500 characters to decline, pause or end, and no more than 500 for a note
- refuses an institute that doesn't exist
- lets only one of two decisions made at once on the same application through
- refuses a decision made on a state the institute has left

**every move is logged in the institute's own log and announced**

- as the person who made it, with where it came from and where it went
- nothing is logged or announced when a move is refused

### `tests/marketplace-access/view-only.test.ts` (3)

Seeing the marketplace is not selling on it (admin redesign, part 1, spec 3.3, from the review). Board / Owner and Accounts & Fees hold marketplace.view: they read the listings, the sales figures, the codes and a listing's page, and every change is refused them (prices, pausing and relisting, removing a live batch, codes, a new listing). A student reads none of it.


**Board / Owner and Accounts & Fees**

- see every listing, the sales figures, the codes and a listing's page
- can't change anything: prices, pausing or relisting, removing, codes, or a new listing

**a student**

- reads none of it

## notifications-delivery

### `tests/notifications-delivery/delivery.test.ts` (21)

The delivery job: channels from admin defaults and preferences, quiet hours, never twice, retries, and interrupted sends.


**notifications-delivery: channels from admin defaults and preferences**

- uses the catalogue defaults: enrolment emails go out, optional SMS doesn't
- respects the admin's channels and each person's choices within them
- an admin turning a channel off overrides anyone's earlier choice
- other modules' kinds get the generic email; a person without a number is recorded as skipped
- notifications from before delivery started, or older than a day, are never sent

**notifications-delivery: quiet hours**

- holds SMS and WhatsApp between 9 pm and 8 am, sends email now, then sends texts at 8 am
- a message someone turned off while it waited isn't sent in the morning
- a channel the admin turned off while a message waited isn't sent either
- lets security messages through at night
- a text that comes due during quiet hours (a retry) waits for the morning too

**notifications-delivery: never twice**

- two job runs that overlap send every notification on every channel exactly once
- planning the same notifications twice adds nothing
- the database refuses a second delivery of a notification on the same channel
- an interrupted send is never repeated unless the provider drops repeats itself
- a claim still within its time is left alone by other runs

**notifications-delivery: retries**

- retries with growing waits, then marks the delivery failed after the last attempt
- a refusal that can't succeed later (a bad address) fails at once
- a retry after a known failure gets a fresh idempotency key; the first try's key is never reused
- one person's failure doesn't hold up anyone else

**notifications-delivery: housekeeping and pacing**

- the daily cleanup drops old records and keeps recent and pending ones
- paces real providers to their rate and leaves console and test providers alone

### `tests/notifications-delivery/module-kinds.test.ts` (4)

Wave 1 integration: named kinds for what the other modules send, with working buttons.


**module notification kinds**

- names every kind the merged modules send
- the button uses the notification's own link, else the kind's page
- keeps the generic channel defaults and text, and none of them is a security kind
- identity's password-changed email is a named security kind

### `tests/notifications-delivery/settings.test.ts` (23)

Permissions (allow and deny), personal preferences, test sends, retries from the log, unsubscribe, and isolation.


**notifications-delivery: institute settings need settings.manage**

- allows an Institute Admin to read and change settings
- denies HODs, faculty, students and other universities' admins
- validates the reply-to address and resets a kind to its defaults

**notifications-delivery: personal preferences (self.profile)**

- a learner sees the kinds they receive and changes their own settings
- staff see their own kinds in My notifications
- can't read or change another person's preferences, even an admin's
- stays within what the admin allows, and security messages can't be turned off
- a choice equal to the default follows later changes by the admin

**notifications-delivery: test sends and the delivery log**

- sends the saved template to the admin, marked as a test, ignoring quiet hours
- explains a test that can't be sent
- an admin can send a failed delivery again; it isn't offered for security messages

**notifications-delivery: unsubscribe links work without signing in, for one kind only**

- unsubscribes from one kind, shows the state, and can be undone
- refuses a link for another university's address, a wrong slug, or a security kind
- the unsubscribe route shows a page on GET (changing nothing) and applies on POST, including one-click

**notifications-delivery: every table is isolated per university**

- notif_university_settings
- notif_kind_settings
- notif_preferences
- notif_suppressions
- notif_dispatches
- notif_deliveries
- notif_university_settings rows are invisible to other universities
- the delivery job of one university never touches another's notifications
- a person who belongs to two universities gets each university's messages with its own settings

### `tests/notifications-delivery/templates.test.ts` (12)

Templates, branding, unsubscribe links and the helpers behind them.


**notifications-delivery: templates use the right university's branding**

- each university's emails carry its own name, logo and colour, never the other's
- a university's own template text is used, with variables filled in; the other university keeps the default
- every core kind has defaults, a subject, a plain-text body and a link
- an unknown kind falls back to a generic template with the notification's title and body
- template text is escaped, so it can't inject markup
- refuses templates with unknown variables, and limits length

**notifications-delivery: unsubscribe links**

- every email has an unsubscribe link and one-click headers, except security messages
- tokens can't be forged or altered

**notifications-delivery: helpers**

- normalises Indian mobile numbers to E.164 and refuses junk
- knows quiet hours and when they end, across midnight and time zones
- treats sign-in codes, resets and invites as security messages
- wraps another module's HTML fragment in the branded layout and keeps a full document's own design

### `tests/notifications-delivery/transports.test.ts` (16)

The transports every module's sendEmail()/sendSms() go through, and the Resend and MSG91 clients (against a fake fetch: no network).


**notifications-delivery: registered transports**

- registers the mail and SMS transports that core's sendEmail and sendSms use
- without keys, core's sendEmail and sendSms still print to the console

**notifications-delivery: direct sends from other modules**

- brands and logs an email about a university, with an unsubscribe link for its kind
- sends security emails with no unsubscribe link and never stores their content
- a failed security message throws so the sender can tell the person; it is never retried
- an ordinary direct message that fails doesn't throw: the job retries it
- respects a person's unsubscribe and the admin's settings for direct messages of a configured kind
- holds a non-security SMS for the morning and sends security codes at night
- refuses bad addresses clearly and sends Zinny team messages (no university) without branding
- matches a text to its person by mobile number, in any format

**notifications-delivery: provider clients**

- Resend: posts the email with the idempotency key, sender name, reply-to and unsubscribe headers
- Resend: rate limits and server errors can be retried; validation errors can't
- MSG91 SMS: uses the kind's DLT template through the Flow API, with the variables
- MSG91 SMS: refuses to send without a DLT template, and reads errors in a 200 answer
- MSG91 WhatsApp: sends the approved template with the four values, through the same interface
- shows which providers are live without revealing keys

### `tests/notifications-delivery/variable-names.test.ts` (3)


**template variable names**

- fills {{institute}}
- still fills {{university}} in templates saved before the rename
- accepts both names and still catches typos

## onboarding

### `tests/onboarding/isolation.test.ts` (4)

Tenant isolation for every onb_ table.


**onb_ tables are isolated per university**

- onb_signups
- onb_documents
- onb_plan_orders
- onb_student_kyc

### `tests/onboarding/kyc.test.ts` (9)

Student KYC: the PAN encrypted and masked, only the last 4 Aadhaar digits, consent.


**PAN encryption**

- round-trips, with a fresh IV each time
- can't be read with another key, or after tampering
- reads KYC_ENCRYPTION_KEY as hex or base64, and needs one in production
- masks the PAN to its last 5 characters

**Aadhaar**

- takes only the last 4 digits
- refuses a full Aadhaar number

**saving KYC**

- stores the PAN encrypted, shows it masked, and records consent
- refuses a bad PAN, a full Aadhaar or no consent, and stores nothing
- updates in place

### `tests/onboarding/plan-payment.test.ts` (3)

Paying for a Zinny plan is one step: the licence, its invoice, the invoice marked paid and the order marked paid are saved together or not at all, and the same payment confirmed twice makes one licence and one invoice.


**paying for a plan**

- the same payment confirmed twice at once makes one licence and one invoice
- a failure part-way saves nothing, and trying again finishes the job once
- a frozen institute that paid is active again, even when the first confirmation stopped before unfreezing

### `tests/onboarding/review.test.ts` (6)

/platform/signups: the Zinny team reviews documents and extends trials.


**who can review sign-ups**

- allows a Zinny team member with platform.manage_universities
- denies people without it

**reviewing documents**

- approves, and rejects with a note the institute sees; both are logged
- refuses a document the institute has since replaced

**extending a trial**

- moves the end date, logs it, and reopens a frozen institute
- refuses 0 days or more than 60

### `tests/onboarding/signup.test.ts` (13)

Institute self sign-up: the checks, GST, the trial dates, documents.


**the sign-up form**

- passes a complete form
- requires the PAN card
- takes the other documents as optional
- refuses files that aren't PDF, JPG or PNG, or are over 10 MB
- asks for a GSTIN when GST applies, and checks it matches the state
- sends each problem back to the step that has the field

**starting a trial**

- makes the institute, its admin and a 3-day trial from today in the institute's time zone
- saves the GST answer and GSTIN on the university
- refuses a web address or an email that is taken, on the right step

**documents**

- are stored pending review; a new upload replaces the old one, which is kept
- can remove an optional document but not the PAN card
- refuses a file whose bytes aren't really a PDF, JPG or PNG
- refuses a wrong type or an oversize file before anything is sent

### `tests/onboarding/trial.test.ts` (18)

The free trial: the freeze job, the frozen redirects, and paying for a plan.


**the trial**

- counts the days left for the admin
- is only shown to people who run the institute

**the freeze job**

- leaves the institute open until the trial ends
- freezes it when the trial ends with no paid plan, logs it, and deletes nothing
- is registered as an hourly job
- leaves institutes the Zinny team set up alone
- doesn't freeze an institute that has paid
- doesn't freeze a paying institute when its licence is renewed before the term ends
- unfreezes an institute once the Zinny team has set up its licence
- leaves an institute the Zinny team suspended alone, licence or not

**where a frozen institute sends people**

- sends admins to choose a plan
- lets admins open choose-plan and its documents
- sends everyone else to the frozen page
- lets the Zinny team in, as with a suspended institute

**paying for a plan**

- needs the PAN card first
- makes the licence and Zinny's invoice, and reactivates a frozen institute
- refuses a second plan while one covers today
- is only for people who run the institute

### `tests/onboarding/upload-parts.test.ts` (3)

Institute documents: the last part joins the file in its own request (serverless hosts keep no shared disk).


**uploading a document in parts**

- a one-part file is finished by its part alone; the finish call that follows confirms it
- a file in several parts is joined when its last part arrives
- someone else can't finish another person's upload

## payments

### `tests/payments/bundles.test.ts` (15)


**one payment for several orders**

- pays orders at different institutes with one Razorpay payment, each with its own invoice
- refuses a bad signature, and someone else's bundle
- settles a bundle from the webhook when the browser never comes back, once
- releases every seat when the payment fails or the learner gives up
- keeps the one checkout when the learner checks out the same orders again
- a payment on a checkout that a newer one replaced still confirms its orders
- settles a replaced checkout from the webhook too, instead of ignoring the payment
- closing a replaced checkout doesn't release the orders the newer one is paying for
- the hourly safety net confirms a cart payment that the browser and the webhook both missed

**refunds of a cart payment**

- a refund Zinny started for one order of a cart is completed by its webhook, at either institute
- the whole cart refunded from the Razorpay dashboard refunds every order in it
- part of a cart refunded from the dashboard can't be matched to an order, so Accounts at each institute are told
- a refund on some other payment is ignored

**test mode**

- pays a bundle with the mock gateway
- keeps bundles away from the app's database role

### `tests/payments/categories.test.ts` (5)

Invoice categories: made by the institute, unique by name, archived instead of deleted. "Course fees" is built in.


**invoice categories**

- always has the built-in Course fees, then the institute's own by name
- refuses a name already in use (whatever the capitals), the built-in name, and bad values, saying how to fix them
- renames and changes defaults, with before and after in the audit log
- archives and restores: archived categories stay on old invoices but can't be picked for new ones
- permissions: finance.view reads, only finance.manage changes

### `tests/payments/checkout.test.ts` (14)


**checkout with Razorpay**

- creates the Razorpay order for the GST-inclusive total and shows the GST split and seat hold
- a verified payment enrols the student and issues the GST invoice
- captures a payment that Razorpay only authorised
- rejects a bad signature, and changes nothing
- rejects a genuine payment for a different order (signature valid for that other order)
- refuses a payment for an order from another university
- refuses a payment whose amount doesn't match the order
- still confirms on a valid signature when Razorpay can't be reached for the double-check
- dismissing or failing the checkout releases the hold through core failPayment
- a payment that succeeds after a failed attempt still enrols when the seat is free
- the test-mode button is off while Razorpay is active

**checkout with the mock gateway (test mode)**

- keeps the test-mode button: paying enrols and issues the invoice
- can simulate a failed payment
- is off on a production site that isn't a demo

### `tests/payments/gateway.test.ts` (18)


**Razorpay gateway registration**

- without keys the core mock gateway stays in place
- with RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET set, core uses Razorpay
- needs both keys
- test mode is on in development and demo sites only
- builds email links from APP_URL, then Vercel, then localhost

**Razorpay signatures (real HMAC-SHA256)**

- accepts the checkout signature Razorpay computes and rejects anything else
- matches Razorpay's documented formula: HMAC(order_id\|payment_id, key_secret)
- accepts a webhook signed with the webhook secret and rejects a changed body or another secret
- rejects every webhook when no webhook secret is set

**Razorpay API calls (against a fake Razorpay)**

- creates an INR order for the exact amount, with Basic auth, a 40-character receipt and notes
- refuses amounts under ₹1 without calling Razorpay
- retries an order once after a 5xx, then reports a clear error
- reports wrong keys plainly
- refunds a payment in part, never retries a refund, and passes Razorpay's reason through
- fetches and captures payments, and lists an order's payments and a payment's refunds

**money**

- formats rupees the Indian way
- reads typed amounts
- writes totals in words with lakh and crore

### `tests/payments/gst-optional.test.ts` (11)

GST is optional per institute ("Charge GST on fees", Finance → Sales → Settings). Off: new orders carry no GST and their invoices are plain invoices. Anything already issued never changes, and turning GST back on only affects new orders.


**the GST setting**

- is on by default, and Accounts or an Institute Admin can turn it off and on (audited)
- can't be changed without finance.manage
- only warns about missing GST details while GST is on
- another institute's setting is untouched

**orders while GST is off**

- a new order has no GST: the total is the price
- the invoice is a plain invoice: no GSTIN, SAC code or tax rows, on the record and in the PDF
- turning GST back on affects new orders only; the earlier invoice never changes
- an order placed while GST was on keeps its GST and gets a tax invoice, even if GST is off when it's paid

**the marketplace while the seller has GST off**

- shows and charges the listing price with no GST

**invoiceAmounts**

- follows core's GST rules: rounding, the CGST and SGST halves, and IGST across states
- takes the discount off before GST

### `tests/payments/invoices.test.ts` (9)


**GST invoice PDF**

- is an A4 page whose totals equal the order, with every required detail
- totals stay exact for odd amounts (paise) and the words include paise
- shows IGST for an inter-state invoice
- works out the GST rate from the amounts
- uses the university's SAC code and footer, and an issued invoice never changes afterwards
- is rendered and emailed once when the payment is confirmed

**who can download an invoice**

- the student who paid and finance staff can; other students, HOD, faculty and other universities can't
- students list only their own invoices, with refunds shown
- the learner app shows Invoices only to learners who have one

### `tests/payments/isolation.test.ts` (7)


**payments tables are isolated per university**

- pay_settings
- pay_refunds
- pay_webhook_events
- pay_invoice_documents
- pay_invoice_categories
- pay_manual_invoices
- pay_manual_invoice_lines

### `tests/payments/manual-invoices.test.ts` (17)

Invoices the institute raises itself (Finance → Invoices): numbering shared with order invoices, GST and place of supply, statuses, editing, permissions, the PDF, the learner's view and the list with its totals.


**creating an invoice**

- bills a student of the institute, copies the seller and GST details, and notifies them
- takes the GST rate and SAC code from the category, and charges IGST to a buyer in another state
- carries no tax at all while GST is off, and stays that way after GST is turned back on
- says what's wrong and how to fix it
- finds people of this institute only, students first

**invoice numbers**

- come from the same series as order invoices, never collide, and are never reused
- follow the financial year of the invoice date

**status**

- unpaid → paid → unpaid → cancelled, each step audited
- gives the day it was cancelled in the institute's time zone, not in UTC
- an unpaid invoice can be edited: lines, discount, dates and notes, with before and after in the audit log
- is overdue once unpaid past its due date

**permissions**

- finance.view sees invoices; only finance.manage creates and changes them

**the PDF**

- looks like an order invoice and shows the category, lines, discount, due date and payment status
- runs a full invoice of 12 long lines onto a second page without losing anything
- keeps a typical invoice of a few lines on one page

**the learner's invoices**

- shows invoices billed to them with status and due date, and lets them download the PDF

**the invoice list**

- puts order invoices under Course fees next to raised ones, with totals, a per-category summary, filters and CSV

### `tests/payments/module.test.tsx` (6)


**what payments registers**

- an invoices hub section for learners, a refunds card for Accounts, its handler and its job
- the hub section lists the learner's invoices and is empty without any
- the dashboard card shows only refunds that failed; refunds still to send are in Needs you

**hourly reconcile: payments**

- confirms a payment Razorpay captured when the browser and the webhook both missed it
- captures an authorised payment on a failed order, and leaves unpaid orders alone
- does nothing with the mock gateway

### `tests/payments/refunds.test.ts` (12)


**refunds (mock gateway)**

- refunds in part, then the rest; the order is refunded only when the whole total is back
- a refund can't exceed the amount paid
- two refunds at the same time can't add up to more than was paid
- only finance.refund holders can refund: Admin and Accounts yes; Board, HOD, faculty and the student no
- another university's staff can't refund the order
- needs a reason and a valid amount, and only paid orders can be refunded
- a refund_due order (paid after the batch filled) is refunded in full and marked refunded
- refuses to refund a test-mode order through Razorpay

**refunds through Razorpay**

- calls the Razorpay refund API with the payment, amount and our refund id, then marks the order refunded
- a refund Razorpay refuses is recorded as failed and frees the amount
- when Razorpay doesn't answer, the amount stays reserved and the hourly reconcile finishes it
- an unconfirmed refund Razorpay never made is failed after a day

### `tests/payments/sales.test.tsx` (12)


**Orders page access (Finance › Orders, was Sales)**

- HOD and faculty can't open the Orders page (page and service)
- Accounts sees the orders, totals and, in the order sheet, the refund form
- an old link with only ?order= opens the order sheet
- the Board views Orders without the refund form

**Sales data**

- totals: gross, GST, refunds and net over what the filters match
- filters by status, course, batch, date and student
- reads filters from the URL safely
- the order detail has payment ids, invoice and refund history
- exports the filtered orders as CSV (logged), safe to open in a spreadsheet
- the dashboard card lists refund_due orders for Accounts

**invoice settings**

- defaults to SAC 999293 with no footer, and shows the seller details core keeps
- finance.manage edits them (Accounts, Admin); Board, HOD and faculty can't

### `tests/payments/seed.test.ts` (1)


**payments seed**

- adds invoice settings and a partly refunded marketplace order to the Demo University

### `tests/payments/webhook.test.ts` (14)


**Razorpay webhook**

- payment.captured enrols the student, finding the university from the order
- rejects a bad signature with 400 and stores nothing
- the same webhook twice changes nothing (same event id, or the same body with a new event id)
- order.paid and payment.captured for one payment enrol once
- refuses a payment whose amount or currency doesn't match, and tells Accounts
- refuses a payment that names another university than its order's
- ignores orders that aren't Zinny's (another app on the same Razorpay account)
- payment.failed releases the seat; a late failure never undoes a payment
- a second captured payment for a paid order is flagged for Accounts, not applied
- refund.processed completes a pending refund, and records refunds made in the Razorpay dashboard
- refund.failed frees the amount again and tells Accounts
- answers 500 when handling fails, and handles Razorpay's retry of the same event
- refuses oversized bodies, and takes over a claim left by a crashed request
- is refused while the mock gateway is active

## platform-ui

### `tests/platform-ui/date-range.test.ts` (4)


**date range presets**

- maps each preset to from and to
- compares with the period before
- reads custom ranges and falls back on bad input

**licence reminder levels**

- steps at 30, 14, 7 and 1 days

### `tests/platform-ui/header-facts.test.ts` (3)

A page header's facts line is one line that truncates, with no tooltip (section 6.7), so the team home passes it at most three facts. In part 3b it got all seven "needs attention" counts, and on a busy day the overdue invoices were cut off with no way to read them.


**header facts**

- keeps up to three facts as they are
- past three, keeps the first two and counts the rest, which the page lists below
- is what the team home's header shows

### `tests/platform-ui/reads.test.ts` (7)


**search**

- finds an institute by name for permitted roles
- refuses roles without manage_universities

**licences ending soon**

- lists the institute with days left for finance/super admin
- is refused to support and students

**own licence reminder**

- shows to the owner
- is refused to a student

**overview**

- allows analytics viewers and refuses others

### `tests/platform-ui/search-rank.test.ts` (4)


**institute search ranking**

- puts prefix matches first, then word starts, then contains
- ignores case and returns nothing for an empty query
- respects the limit
- highlights the matched part

## privacy

### `tests/privacy/children.test.ts` (7)

Learners under 18: blocked from optional purposes and tracking until a parent or guardian confirms (Act s.9, Rule 10).


**age declaration**

- an adult needs no guardian
- must be answered
- a date of birth under 18 wins over a ticked adult box
- needs a real way to reach the guardian

**verifiable parental consent**

- blocks a minor until the guardian confirms through the link
- an expired or unknown link does nothing
- an adult is never blocked

### `tests/privacy/consents.test.ts` (6)

Consent: each purpose on its own, recorded with the notice version and a hashed IP; withdrawn as easily as given.


**consent records**

- grants news for the institute, then withdraws it with one call
- records sign-up consents per purpose, news only when ticked, for Zinny and the institute joined
- records the KYC consent on the institute's record
- won't withdraw account or service: that takes an erasure request
- won't let someone withdraw another person's consent
- refuses sign-up consents for an account that isn't brand new

### `tests/privacy/erasure.test.ts` (10)

Download my data (PAN masked), and erasure: personal fields anonymised, KYC deleted, invoices kept.


**download my data**

- contains the profile, enrolments, orders and KYC with the PAN masked, never the PAN

**erasure**

- anonymises personal fields and deletes KYC, but keeps invoices and the consent log
- clears the institute's own copy of their details too, and keeps the student ID
- keeps the shared sign-in when the person still studies at another institute
- D7: clears the name, email and message kept in the person's join requests
- D7: a login that stays (another institute) keeps its requests elsewhere; only this institute's are cleared
- D7: when the login itself is erased, requests at every institute are cleared and a waiting one is withdrawn
- D7: Zinny erasing a learner it holds clears the requests they sent to institutes
- a refusal needs a reason, and closed requests stay closed
- one open request of a kind at a time

### `tests/privacy/isolation.test.ts` (5)

Every privacy table with a university is isolated between institutes (CLAUDE.md rule 10).


**privacy tables are isolated per institute**

- dpdp_consents
- dpdp_requests
- dpdp_guardian_consents
- dpdp_settings
- dpdp_retention_flags

### `tests/privacy/permissions.test.ts` (8)

Who may handle requests: privacy.manage in the institute, platform.manage_universities on Zinny. Allow and deny for each.


**institute: privacy.manage**

- the Institute Admin holds it; HOD, faculty, board and students don't
- allows the admin to list and answer requests, and denies a student
- one institute's admin can't see or answer another's requests
- retention settings: admin allowed, student denied; the period is bounded
- the retention job flags learners inactive past the period, and leaves active ones

**Zinny team: platform.manage_universities**

- Super Admin and Account Manager see every request and answer Zinny's own; Support and Content QA are denied
- the team can't close an institute's request from the panel: the institute answers it
- logs a breach and walks it to closed; closing needs the Board report and the notices

### `tests/privacy/rules.test.ts` (10)

The DPDP numbers: breach clocks, request due dates, age, retention. Pure maths.


**breach deadlines (Rule 7: 72 hours from becoming aware)**

- both clocks are due exactly 72 hours after detection
- is overdue one millisecond after 72 hours, until done
- a report filed after 72 hours counts as done, but late
- reads the countdown in days, hours and minutes
- takes the time Zinny became aware in India time

**request due dates (Rule 14)**

- adds each kind's days, across months and years
- every promise is inside the 90-day ceiling

**age**

- turns 18 on the birthday, not the day before

**retention**

- is inactive only past the period
- waits 48 hours after telling the person (Rule 8(2))

### `tests/privacy/seed.test.ts` (1)


**privacy demo seed**

- can run twice: requests that are already open are left alone, not filed again

## quickstart

### `tests/quickstart/quick-course-marketplace.test.ts` (10)

The New course page's last steps: the batch incharge and a live batch listing on the marketplace, in the same transaction.


**selling a seat in the first batch**

- lists the batch on the marketplace in the same step, and the checklist counts it
- doesn't list anything when the option is off
- needs a batch and a price of at least ₹1, named in the last section
- rolls the whole course back when the marketplace refuses the listing

**marketplace listing permissions**

- a HOD lists a batch of their own department (allow)
- someone who can create courses but not sell on the marketplace can't list (deny), and nothing is saved

**batch incharge**

- defaults to the person themselves when they teach it
- defaults to the teacher otherwise
- can be a teacher added on the same page
- must be someone who may run the batch

### `tests/quickstart/quick-course.test.ts` (20)

The New course page's service: course, department, first batch, teachers and publishing in one transaction, with each part's own permission and rules.


**createCourseQuickly: everything in one go**

- creates the course, its first batch with timings and faculty, and publishes it
- creates only the course when there is no batch, and leaves it as a draft
- keeps the course a draft when publish is off, even with a batch
- refuses to publish without a batch, naming the part to fix
- puts each validation error in its section

**createCourseQuickly: an empty institute**

- makes the department inline when the institute has none
- "I'll teach it myself" makes the admin teaching staff of the department and of the batch
- adds a new teacher inline: department staff, on the batch, and invited
- rolls everything back when a later part fails

**createCourseQuickly: permissions**

- a HOD creates a course with a batch they teach, in their own department (allow)
- a HOD adds a new teacher to their own department (allow)
- a HOD can't create a course in another department (deny)
- a HOD can't make a new department (deny), and is told in the department section
- faculty and students can't create courses (deny)
- the form's options follow the same permissions

**createBatchWithTeachers: the course page's batch form**

- adds the admin as teaching staff instead of failing ("I'll teach it myself")
- adds a new teacher in the same step
- still needs at least one teacher
- faculty can't add batches or teachers (deny)

**batch date defaults**

- start on the next Monday and run 12 weeks

### `tests/quickstart/setup-checklist.test.ts` (7)

The admin dashboard's "Get set up" checklist and the course page's "What's next".


**setup checklist**

- starts at nothing done for a new institute, with the first course as the next step
- ticks off course, batch, teacher and publish from real data, then students
- an archived course doesn't count as a first course
- is only for people who run the institute (deny HOD, faculty, student)
- only sees its own institute's data

**what's next after creating a course**

- lists the steps not done yet, and hides the ones already done
- needs permission to change the course (deny faculty)

## reports-board

### `tests/reports-board/activity-labels.test.ts` (1)

The activity log says what happened in words. An action with no label falls back to its code turned into words ("Course move"), which reads like a fault. The course actions added with the Courses page (duplicate, change department, delete) each get a sentence.


**activity log labels for course actions**

- still turns an unknown action into words

### `tests/reports-board/export.test.ts` (15)


**CSV formula injection guard**

- leaves ordinary text alone
- keeps negative numbers in numeric columns as numbers (negative marking)
- escapes a formula smuggled into a numeric or date column
- escapes header labels too
- writes RFC 4180 rows with a BOM, CRLF and quoting, after escaping

**cell formatting**

- formats money in rupees with Indian grouping, including negatives
- formats each column type and keeps negatives
- totals a column, skipping blanks, with negatives
- picks round chart ticks that include zero, negatives too
- shortens chart labels, keeping the batch name
- says hours in plain words

**XLSX writer**

- names columns and sheets the way Excel wants
- escapes XML and drops characters XML forbids, keeping emoji
- writes a valid package with typed cells
- handles a report with no rows

### `tests/reports-board/insights.test.ts` (11)


**who can open Insights**

- lets in admins, Board / Owner and Heads of Department
- keeps out faculty, Accounts & Fees and students

**enrolments, completion and revenue**

- counts enrolments per week for the last 12 weeks, marking this week
- works out completion per course from enrolment status
- shows revenue (6.11: Collected minus GST, before refunds), per month and per course
- hides revenue from a Head of Department and keeps them to their department
- shows seats taken against the limit for running and upcoming batches

**faculty load**

- adds up scheduled hours per faculty member for last, this and next week

**who teaches a session**

- credits whoever was assigned when the class starts, across a handover
- stops at a visiting faculty member's end date
- credits the first people assigned when a running batch was set up late

### `tests/reports-board/query.test.ts` (11)


**dates**

- checks real calendar dates
- knows weeks, months and the Indian financial year
- finds the instant a local time happens, across time zones
- writes ranges for people

**the URL choice**

- defaults to the last 30 days and page 1
- reads filters and custom dates, and writes them back
- ignores junk pages and presets
- resolves every preset relative to the university's today
- explains a bad custom range
- passes only the filters a report declares
- names downloads after the report and range

### `tests/reports-board/reports.test.ts` (24)


**who can open the Reports page**

- lets in admins, Board / Owner, Accounts & Fees and Heads of Department
- keeps faculty and students out, even though faculty hold some report actions
- lists only the reports each person may run

**enrolments report**

- shows the whole university to an admin and to Board / Owner, newest first
- leaves out seat holds that were never paid
- uses the university's time zone for the date range
- filters by department, course and batch
- shows a HOD only their own department
- shows a HOD only their own department even when they pass another department's ids
- is refused to Accounts & Fees
- limits faculty to their own batches when the report is called directly

**transactions report**

- runs for Accounts & Fees, Board / Owner and admins
- is refused to a Head of Department
- shows invoice, GST split, status and refunds
- has totals equal to the sum of invoices issued in the range
- filters by department

**the runner**

- explains bad input
- defaults to the last 30 days of the university's calendar
- runs another module's report with only the filters it declares
- turns a failing or malformed module report into a plain message
- offers only in-scope departments, courses and batches as filters

**downloads**

- escapes formula-looking names in CSV and records the export in the audit log
- builds an XLSX file

**tenant isolation**

- never shows another university's enrolments or orders, whatever ids are passed

### `tests/reports-board/takeaways.test.ts` (8)


**enrolment takeaways**

- covers an empty chart, a record week, and ups and downs

**completion takeaways**

- says when nothing is enrolled or completed yet
- names the leading course and the overall rate

**revenue takeaways**

- compares this month with last month
- names the course that earns the most

**faculty load takeaways**

- names the busiest faculty member
- looks ahead when this week is empty

**batch fill takeaways**

- calls out full and nearly full batches

## security

### `tests/security/auth-client-ip.test.ts` (3)

AUTH-03: the address per-network limits count against. It used to be the first entry of X-Forwarded-For, which the caller writes themselves behind a load balancer that appends (AWS). A caller could then dodge the per-network limits on sign-in, sign-up, codes and resets, or lock a school's shared address out by sending its address with wrong passwords.


**AUTH-03: the caller's address**

- ignores what the caller put in X-Forwarded-For in front of the proxy's entry
- reads TRUSTED_PROXY_HOPS, falling back to one hop for anything that isn't a small whole number
- a caller can't spread wrong passwords over made-up networks: they all count against the real one

### `tests/security/auth-demo.test.ts` (4)

AUTH-02: one-click demo accounts sign in without a password. With ZINNY_DEMO=1 on a production build that used to include the Zinny Super Admin demo account, which can sign in as anyone at every institute. A production build now never opens a Zinny team account in one click, whatever ZINNY_DEMO says.


**AUTH-02: demo shortcuts on a production build**

- never sign in to the Zinny team demo accounts, even with ZINNY_DEMO=1
- never sign in to any demo account that has been given a Zinny team role
- still open institute demo accounts on a demo deployment, and every account in development
- are off on a production build without ZINNY_DEMO=1

### `tests/security/auth-impersonation.test.ts` (4)

"Sign in as" (a Super Admin inside someone's account for two hours).  AUTH-04: while signed in as someone, the Super Admin could change that person's mobile number to their own and keep signing in as them with a phone code after the two hours, or sign the person out of every device. How someone signs in now stays theirs.  AUTH-07: Zinny team actions taken while signed in as another team member were logged as that member alone. The real Super Admin is now in every such entry.


**AUTH-04: a Super Admin signed in as someone can't change how that person signs in**

- refuses a new mobile number, removing it, a new password and signing devices out
- the person themselves still can

**AUTH-07: signed in as a team member, a Super Admin holds no Zinny team powers**

- role grants and removals, support mode, institute edits and trial changes are refused, and nothing is logged
- and stay as they were for a Super Admin acting as themselves

### `tests/security/auth-join-codes.test.ts` (2)

AUTH-08: joining codes are 6 characters. /join and sign-up with a code looked codes up with no limit, so a script could guess its way into an institute that admits students straight away ("instant" mode). Codes that match nothing are now counted per person and per network.


**AUTH-08: guessing joining codes**

- pauses /join for a person after too many codes that match nothing, the right code included
- pauses sign-up with a code for a network after too many codes that match nothing

### `tests/security/auth-phone-context.test.ts` (2)

AUTH-01, at the request layer: a phone-code session opens its own institute and nothing else. Elsewhere (another institute, the Zinny panel, the marketplace, /join, /privacy) the browser counts as signed out, so the person signs in again with their password.


**AUTH-01: where a phone-code session counts**

- opens the institute the code was entered at, and no other
- a password session of the same person opens everything they hold

### `tests/security/auth-phone-session.test.ts` (4)

AUTH-01: a mobile number can be typed in by an institute's admin, so a phone code proves the person only to that institute. Before the fix, an admin of a self-signed-up institute could create an account for someone who wasn't on Zinny yet (a future Zinny team member, or a teacher another institute was about to add) with the admin's own phone number, sign in to it with a code, and keep that session when the account later gained a Zinny team role or a role at another institute.  Now a phone-code session is bound to the institute the code was entered at: elsewhere it holds no roles and counts as signed out.


**AUTH-01: phone-code sessions are bound to their institute**

- an account pre-made by another institute's admin never reaches the Zinny panel or another institute
- stores the institute with the session, and lands inside it
- a phone session that doesn't know its institute (made before the fix) opens nothing
- signing in with a password right after a phone code makes a new, unbound session

### `tests/security/auth-reserved-slugs.test.ts` (3)

AUTH-14: no institute can take a web address that is one of Zinny's own top-level pages (for example /privacy or /frozen), so an institute can never shadow or impersonate them.


**reserved institute web addresses**

- cover every top-level page
- cover every short path on an institute's own address (white label)
- are refused when an institute picks one

### `tests/security/auth-retention-signin.test.ts` (3)

The retention notice tells a flagged learner "Sign in to keep it". Signing in must then count as activity, or the daily job anonymises the account anyway, 48 hours later. The sign-in action is driven the way the login page does it, so the test covers the wiring too.


**the retention notice says: sign in to keep your account**

- a flagged learner who signs in is kept, not anonymised
- one who doesn't sign in is still anonymised once the notice has passed
- an account the admin chose to keep isn't flagged again the next day

### `tests/security/auth-retention-signout.test.ts` (2)

AUTH-10: when the retention job anonymises an inactive learner, every session they still have ends too, the same as when an admin approves an erasure request.


**retention anonymising**

- reports who it erased, and the daily job signs them out everywhere
- an admin anonymising a flagged account by hand signs the person out as well

### `tests/security/auth-secrets.test.ts` (2)

AUTH-06: the key for the HMAC over 6-digit phone codes fell back to a constant written in the source code when AUTH_SECRET and CRON_SECRET were missing, on production builds too. With a copy of the database, every stored code could then be worked out offline in moments.


**AUTH-06: the phone-code key**

- is never the public development constant on a production build
- uses AUTH_SECRET, then CRON_SECRET, and the constant only outside production

### `tests/security/auth-signup.test.ts` (4)

Sign-up can't create admins (controls verified, no change needed). The server actions are driven the way a forged request would: extra form fields and object keys naming a role, a university, a scope or a longer trial. What the account gets comes from the server alone.


**student sign-up ignores every field that would choose a role, institute or scope**

- a forged form still makes a plain student of the institute in the address, in one of its own departments at most
- an email that already has an account is refused, so nobody signs up on top of an admin

**institute self sign-up makes its creator the admin of the new institute only**

- extra keys asking for a Zinny role, another institute, a status or a longer trial are ignored
- can't take an existing web address or attach to an existing account (a Super Admin's included)

### `tests/security/auth-support-mode.test.ts` (4)

AUTH-05: support mode makes a Zinny team member Institute Admin of one institute for two hours. From inside it they could give themselves a lasting role there (Institute Admin included), so the access outlived the session and its time limit. They no longer can.


**AUTH-05: support mode can't be made permanent**

- refuses giving yourself a role, by id, by email, by CSV or as a teacher
- refuses making yourself Head of Department, and still lets support set someone else
- still lets support add and fix other people's roles
- an Institute Admin outside support mode can still put themselves on the teaching staff

### `tests/security/data-console.test.ts` (11)

The data console (/platform/data) as a high-risk area (security review DATA-05, DATA-06): - KYC data (the encrypted PAN, Aadhaar digits) is masked like password and token hashes: never shown, searched, filtered, sorted, written or logged; - the audit trail and the event log can be read but not changed, so a Super Admin can't erase the record of what they did; - only a Super Admin with a current assignment gets in; names in the request are never SQL.


**KYC data is masked like credentials**

- treats the encrypted PAN and Aadhaar digits as secret columns
- never shows them in a list or on the row page
- can't be used to search, filter or sort, so the values can't be guessed one query at a time
- can't be written, and the activity log never holds them

**the audit trail can't be rewritten from the console**

- marks audit_log and domain_events read only
- refuses to add, change or delete audit entries, including the console's own
- refuses to change the event log
- still lets the Super Admin read them

**only a current Super Admin gets in, and request names are never SQL**

- refuses a Super Admin whose assignment has ended
- refuses the Super Admin's institute roles: an institute admin at many institutes is still not a Super Admin
- treats table and column names as catalogue lookups, so SQL in them goes nowhere

### `tests/security/data-endpoints.test.ts` (10)

Endpoints and files (security review DATA-07, DATA-09, DATA-10): - /api/storage serves only signed, unexpired links; a stored HTML or SVG file is always a download, never a page on Zinny's origin; in production it refuses to serve when no signing secret is set, because the development secret would make links forgeable; - the cron endpoints need the exact CRON_SECRET; - the payment webhook refuses unsigned calls; - the demo seed (a Super Admin and accounts with a known password) refuses production.


**/api/storage**

- serves a signed link, and refuses a forged, altered or expired one
- never serves an HTML or SVG file as a page: it is a download, sandboxed and not sniffed
- opens PDFs, images and video inline, as their own type
- refuses keys that leave the institute's folder
- in production, serves nothing until a real signing secret is set
- answers byte ranges (Safari video), at most MAX_RANGE_BYTES per response (Vercel's body limit)

**cron endpoints**

- need the exact CRON_SECRET
- are closed when CRON_SECRET isn't set, even to an empty bearer token

**payment webhook**

- refuses calls while Razorpay isn't configured, whatever they claim

**demo data never reaches production**

- the seed refuses production unless it is a demo deployment

### `tests/security/data-idor.test.ts` (10)

IDOR sweep (security review DATA-08): a person from institute B, even its Institute Admin, can't read or change institute A's records by id — neither from B's own pages (row-level security hides A's rows) nor by opening A's address with B's sign-in (they hold no role in A, so every permission check fails). Within A, one student can't reach another's records.  "Through A's address" is the actor the app builds for /&lt;A's slug>/… : the signed-in person, loaded for university A (spaceContext → loadActor(userId, A)).


**invoices and orders**

- the owner and A's finance staff can open A's invoice (control)
- B's admin can't open it from B, nor through A's address; another student of A can't either
- nobody but the buyer can open the order's checkout

**people, reports and exports**

- B's admin sees nobody of A's, through A's address
- B's admin can't run A's reports through A's address
- B's student can't export a copy of their data from A, where they hold nothing
- the Zinny team searches stay closed to institute users

**KYC and institute documents (PAN)**

- a student's KYC is theirs alone: not B's student through A's address, not another student
- an institute's PAN card opens only for its own people who run it, and for the Zinny reviewers

**privacy requests**

- B's admin can't see or answer a request filed at A

### `tests/security/data-rls.test.ts` (16)

Row-level security coverage, read from the live catalogue (security review DATA-01, DATA-02, DATA-03, DATA-04). These fail the moment a table, a grant or a role drifts: - every table holding university data has row-level security enabled AND forced, with the one tenant policy and nothing that widens it; - every other table is forced too (deny-all for anyone but the owner); - the app role is bound by row-level security and holds only the grants it uses; - no other role (PUBLIC, a hosting provider's API roles) keeps any privilege; - without a tenant the app role sees nothing, and the tenant can't be injected.


**row-level security covers every table**

- every table with a university_id column has row-level security enabled and forced
- each of them has exactly the tenant policy, for every command and role, filtering on university_id both ways
- the new onboarding, privacy and seat-pack tables are among them
- every other table is forced too, so it is deny-all for anyone but the owner
- users and universities keep their own policies: your own university row, and people who hold a role in it

**the app role is bound by row-level security and holds only what it uses**

- is not a superuser, has no BYPASSRLS, can't create roles or databases, owns nothing and isn't in the owner role
- gets select/insert/update/delete on tenant tables (select/insert on the two logs, select on seller_access), and nothing else
- can run only the three Zinny functions in public
- a deploy refuses a DATABASE_URL that would bypass row-level security

**no other role can reach the tables**

- PUBLIC holds nothing on any table in public
- grants a hosting provider's API role picked up (like Supabase's anon) are taken back when the policies are applied

**the tenant comes only from the signed-in actor**

- without a tenant set, the app role sees no row of any table holding university data, nor any person or university
- without a tenant set, the app role can't write a row for any university
- an institute can't give anyone a Zinny team role, even writing to the table directly
- the tenant id is a bound parameter: SQL in it is refused, not run
- the tenant is local to the transaction: the next query on the pool has none

### `tests/security/deploy-db.test.ts` (4)


**deploy-db: the session pooler fallback**

- turns Supabase's direct address into the session pooler, with the project in the user name
- keeps a user name that already names the project
- moves the transaction pooler (6543), which can't take schema changes, to the session pooler
- leaves other databases and the session pooler itself alone

### `tests/security/doors.test.ts` (38)

Admin redesign, part 9: doors and safety (docs/v2/admin-redesign.md 3.3, 3.5 and Part 9).  Every strong tool the Zinny team has is guarded, logged in the institute's own log, and reversible where it can be. Each guard here has an allow test and a deny test, and each deny test fails if its guard is taken out: - the Data console refuses the tables whose rules live in a service, with a pointer to the right tool, and writes every change in the institute's own log too; - "Sign in as" is refused for anyone who holds a Zinny team role; - support mode: quick reasons, Add 60 minutes once (Super Admin), "Changes made in this session" with the roles given first, and "Open in institute" landing on the exact page; - Look inside: a sealed 30-minute cookie bound to the person and the institute, a read-only actor that renders the admin panel, refuses writes in the service layer and rolls back page writes, and its start and stop in the institute's log.


**the Data console's guards (3.5)**

- refuses any change to enrolments, pointing to the batch or student page in support mode, and changes nothing
- refuses roles, sessions, API keys, support sessions and seller access, each with its own tool
- refuses an institute's status and mode, but still changes its name, logged in its own log
- refuses deleting an institute's row, and more than 50 rows at once; 50 or fewer still go
- refuses a delete that cascades into seats or roles, says what would go with it, and changes nothing (S1)
- counts the rows a cascade takes toward the 50 (S1)
- writes every plat.data change in the institute's own log, as well as the platform's view
- is still for Super Admins only

**sign in as is refused for anyone who holds a Zinny team role**

- refuses a Support Agent, an Account Manager and another Super Admin, in the panel and in the session layer
- refuses a team member who also works at an institute
- ends a sign in as session the moment the person is given a team role, and never carries Zinny powers (S2)
- still signs in as an institute's person, and as a former team member whose role ended

**support mode**

- takes a quick reason, or the person's own words of 5 or more characters
- lets a Super Admin add 60 minutes to their own open session, once
- refuses adding time for a Support Agent, to someone else's session, and to an ended one
- is never entered by someone signed in as someone, or a limited or viewing actor
- on leaving, lists every change made in the session with the roles given first
- names a custom role by its own name, and a person's role by its label, in the leaving summary
- "Open in institute" lands on the exact admin page, and never outside the institute's panel

**look inside: who may**

- is open to every role holding platform.inspect, and to nobody else
- is refused to someone signed in as someone, a limited session, a viewer and an API key

**look inside: the read-only actor**

- can read the institute, holds no Zinny role inside it, and counts as viewing and limited
- refuses five representative changes in the service layer
- rolls back anything a page writes while looking inside, and still answers

**look inside: the admin panel's actor (the Institute Admin's grants, nothing written)**

- holds the Institute Admin's grants, so the rail matches the institute admin's
- writes nothing through any service, even with the Institute Admin's grants

**look inside: start, stop and the institute's log**

- logs its start and stop in the institute's own log
- refuses a team role without platform.inspect, and writes nothing

**look inside: the cookie and spaceContext**

- builds the read-only actor in spaceContext, lets it into the admin panel, and refuses every action
- refuses every server action, read-only ones too, before it runs
- refuses the route handlers' writes (uploads, Start class, video progress, documents) for the look-inside actor
- is refused by the proxy before any handler runs: every write but a server action or the team panel's
- ignores a cookie that was edited, ended, belongs to someone else or names another institute
- stops working the moment the person loses platform.inspect
- can't be carried into a session signed in as someone else

**look inside: the admin panel**

- renders the institute's own admin panel with the info bar, and no create menu
- shows no info bar without a look inside

**view as: the cookie is sealed and bound to the Super Admin who opened it**

- lets the Super Admin who opened it view, and nobody holding a copy

### `tests/security/web-env.test.ts` (8)

Production secrets: the app refuses to serve in production until the secrets it would otherwise replace with public development constants are set.


**productionSecretProblems**

- is happy with every secret set
- needs AUTH_SECRET and CRON_SECRET, at least 32 characters each
- needs a 32-byte KYC_ENCRYPTION_KEY, except on a demo deployment
- needs RAZORPAY_WEBHOOK_SECRET once live Razorpay keys are set
- needs APP_URL wherever the host doesn't give the app's address itself, and checks it when it is set
- checks SITE_FALLBACK_DOMAIN when it is set: a bare domain without the word zinny (without it, no institute can be made white label)
- never echoes a secret's value
- applies only to a production server

### `tests/security/web-headers.test.ts` (22)

Browser security headers: the Content-Security-Policy the proxy sets on each request, the fixed headers next.config.ts sets on every response, and the build check that keeps prerendered pages on the static policy.


**Content-Security-Policy**

- allows scripts only with the request's nonce on pages rendered per request
- refuses plugins, &lt;base> tags, other sites framing us and form posts to other sites
- allows only the third parties the app loads: Razorpay checkout and the video players
- adds eval and the hot-reload websocket only in development
- upgrades stray http sub-resources only when served over https
- needs a nonce for the nonce policy
- makes a fresh 128-bit nonce each time
- gives prerendered pages the static policy and every other page the nonce policy
- leaves route handlers (files, JSON, webhooks) to set their own policy
- adds the file bucket's origin for media, frames and fetches when files live in S3

**Fixed security headers**

- sends nosniff, a strict referrer policy, COOP and frame denial; HSTS comes per address (tests/site)
- switches off camera, microphone and location, and allows full screen only for us and the players
- next.config.ts removes X-Powered-By, keeps browser source maps private and applies the headers everywhere

**Proxy**

- sets a nonce CSP on the response and hands the same policy to Next.js through the request
- uses a different nonce on every request
- gives prerendered pages the static policy without touching the request
- sets no policy on route handlers, so their own (stricter) headers stand
- fails closed in production when a required secret is missing
- serves normally in production once the secrets are set

**Build check for prerendered pages**

- turns a route pattern into a concrete path
- flags a prerendered HTML page that would get the nonce policy, and ignores images and feeds
- flags a page that would get no policy and a route handler that would get a page policy

### `tests/security/web-origin.test.ts` (9)

Cross-site request forgery: writes from another site are refused before any route handler or server action runs; our own pages, webhooks and non-browser callers still get through.


**checkWriteOrigin**

- lets reads through whatever their origin
- allows a write from our own pages
- refuses a write from another site, including a sibling subdomain
- refuses an opaque origin (sandboxed frames, data: pages)
- compares with the forwarded host behind a proxy (Vercel)
- lets the Razorpay webhook and one-click unsubscribe through: they carry their own signature
- lets a caller that isn't a browser through (no Origin, no Sec-Fetch-Site): it can't carry a victim's cookies

**Proxy**

- answers a cross-site write with 403 and a plain explanation
- passes a same-origin server action on to Next.js

### `tests/security/web-rate-limit.test.ts` (11)

Rate limits: the in-memory sliding window (public searches) and the Postgres-backed guard against guessing joining codes (/signup?code=, /join?code= and the join form).


**slidingWindow**

- allows `limit` hits in the window, then refuses with the seconds to wait
- slides: the oldest hit leaves the window and frees a slot
- counts each key separately and forgets the least recently used keys past maxKeys
- rejects a limiter that could never allow anything

**Marketplace search limit in the proxy**

- answers 429 with Retry-After once a network has searched 60 times in a minute
- C6: a caller who writes a new first X-Forwarded-For entry on every search is still limited
- C6: the search limit counts hops the way sign-in does (TRUSTED_PROXY_HOPS)

**Joining-code guard (Postgres)**

- counts per network and, when signed in, per person
- locks a person out after 10 wrong codes in an hour, for an hour
- locks a whole network only after 60 wrong codes, so a class typing its code isn't stopped
- a wrong-code window starts again after an hour

### `tests/security/web-xss.test.tsx` (12)

Cross-site scripting and open redirects: every place user content becomes HTML or a link. Rich text is sanitised with allow-lists (blog posts, lesson text, assignment instructions), links only keep web schemes, emails escape their text, and sign-in only goes to our pages.


**Rich text sanitisers**

- blog posts drop %s
- lesson text drops %s
- assignment instructions drop %s
- keep ordinary formatting and safe links, opened safely in a new tab
- the public blog page sanitises again when it renders, so a row changed outside the editor can't run script

**User-entered links**

- website links (social, map, team LinkedIn) keep only http(s)
- link lessons keep only http(s)
- meeting and recording links keep only http(s)
- React blocks a javascript: href that reaches it anyway

**Emails**

- template text is escaped, so a template can't add markup
- the demo request email (filled in by anyone on the website) escapes every field

**Redirect after sign-in (?next=)**

- keeps a page on Zinny

## shell

### `tests/shell/access-parity.test.ts` (12)

Access parity (admin redesign 6.13, part 5): the shell's areas come from actions, and for each demo role and some custom ones: - every page the menu before the shell opened is still in the menus, apart from a written list of excused pages, each with its reason (OLD_MENU and EXCUSED are fixed lists, so the shell can't quietly drop a page); - every page the shell shows passes that page's own guard: what the page or its service really checks (GUARDS), written out separately from AREAS, so a page shown to someone its page refuses fails here; - the areas and their reach are the table in 4.1.


**the guards table**

- names every page the menus can show
- still reaches every page the old menu opened, but for the excused ones
- is shown only pages whose own guard lets them in

**pages the shell adds**


**the areas and their reach (4.1)**

- follow the table, role by role
- give everyone who sees batches Today, the Timetable and Batches, in Live classes (part 6), and part 8's pages by action
- show nothing to a student
- come from actions, so a custom role gets exactly what it grants
- give Settings page by page: a privacy-only role gets the Overview and Privacy, a details-only role the Overview and Institute details

**the team panel for a %s**

- opens exactly the pages it opened before the shell, over today's addresses, and part 7's by their actions

**the institute areas completed (part 12 a-c)**

- give People its Admissions, Parents and one Staff list
- open Insights › Activity log only with audit.view across the institute
- give Home › Announcements to whoever sends them (batch.teach), never by role name

### `tests/shell/area-tabs.test.tsx` (3)


**area tabs**

- fit as many as there is room for, with the rest under More and the page you are on shown
- start afresh in an area with fewer pages (Back from People to Finance doesn't crash the panel)
- are measured again when Hide pages shows them, so they never overflow without More

### `tests/shell/banner-place.test.tsx` (4)


**banners in the shell**

- show in full on Home and Plan and usage and as a bar elsewhere, as the browser moves, with no server trip
- don't change on a click, only when the page arrives
- an entry placed in some areas shows only there
- Hide for a day keeps the bar hidden on later pages, in a cookie the server reads

### `tests/shell/banners.test.tsx` (8)

The adminBanners slot in the shell (admin redesign 4.2, part 5): the licence banner shows in full on Home and Settings › Plan and usage only; in the licence's last 7 days a bar shows on every other page; otherwise nothing there. The layout draws each banner once, with both its forms; the browser picks the one for the page on screen (tests/shell/banner-place.test.tsx). A bar hidden for a day is left out by the server, so it never flashes on a page load.


**which page a banner is on**

- reads the page below /admin from the path asked for, on either address
- shows the full banners on Home and Plan and usage only
- are placed everywhere, so each decides from the page; the layout draws every one in reach

**the licence banner**

- in its last 7 days: in full on Home and Plan and usage, as a bar everywhere else, whatever page drew it
- earlier in its last 30 days: on Home and Plan and usage only
- after it ends: still a bar on every other page
- nothing while the licence has long to run
- a bar hidden for a day is never drawn by the server (no flash on a page load); the full banner stays

### `tests/shell/create-menu.test.tsx` (4)


**every Create item for a fresh institute**

- is the full menu for its Institute Admin
- Add an extra class's sheet says what to do first with no batch, and is the form once there is one
- says to add a student before recording a payment, and the button opens Add a student
- opens the form itself once there is something to work with

### `tests/shell/overflow.test.ts` (3)

Nothing in the shell's menus overflows (admin redesign 6.6 and 6.13): every rail label fits its 80 px item on one line, and the top-bar tabs never run past the room they have, at the widths the redesign measures. Labels are measured in a real browser with Lexend, the panels' font, at the shell's own sizes (caption 12/500 on the rail, body 14/500 for tabs).


**the $name**

- fits every rail label on one line in its 80 px item

**fitTabs**

- shows every tab when they fit, and puts the rest under More in order
- keeps the page you are on visible, dropping tabs before it

### `tests/shell/route-map.test.ts` (4)

The route map (admin redesign 6.13, part 5): every page under /admin and /platform maps to exactly one area and page, so the shell always knows what to light up and which crumbs to show. The test lists the page.tsx files when it runs, so a new page can't be forgotten.

- has the pages the route map was written for (update this count with the map)
- gives every page a unique address, and every menu page an existing page.tsx

**the map itself**

- keeps batch pages with Live classes › Batches, and the old marketplace pages with Listings

**one trail per page**

- a page that names its records in PageHeader's crumbs draws no trail of its own above them

### `tests/shell/search.test.ts` (8)

The admin panel's search (admin redesign 4.2, part 5): records by name, mobile and student ID, only within the person's reach; modules add theirs through `adminSearch`; the palette's page and Create commands are the menus' own.


**finding a student**

- by student ID, in any letter case
- by mobile, however it is typed
- by name, linking to the student's page
- a HOD finds their own department's students and never another department's
- faculty find students on their batch pages, not here; a student finds nothing

**other records**

- finds courses and batches in reach
- adds modules' results through adminSearch, and one module failing breaks nothing
- needs two letters

### `tests/shell/shell.test.tsx` (12)


**where you are**

- lights up the area on the rail and the page in the column
- lights up Live classes › Batches on a batch's page, with crumbs to it
- shows no crumbs on a menu page itself

**the command palette**

- opens with Ctrl K, Cmd K or /, and Escape closes it
- opens from the top bar's search button
- goes to every page the menus list, by old names too

**a palette command opens the same thing as its button**

- matches the Create menu, item for item
- Send an announcement: the command opens the Announcements sheet, where sent announcements are kept (4.3)
- %s: the command's address opens the form the board's button opens

**the phone menu**

- opens from its button with the areas and the current area's pages, and Escape closes it

**white label**

- shows the institute's own mark, and no Zinny mark anywhere in its panel
- uses the institute's logo when it has one

### `tests/shell/two-clicks.test.ts` (9)

Two clicks (admin redesign 6.13): every page is within 2 clicks of its area's first page, at every layout. With the page column, every page of the area is listed: 1 click. As top-bar tabs (tablets, or the column hidden), a page is a tab (1 click) or under More, under the same group labels (2 clicks). On a phone, Menu opens the area's pages: 2 clicks. Pages below a menu page (a record, a form) belong to it in the route map, so the menus light it up.


**for the %s**

- every page is within 2 clicks of its area's first page, with %i px for tabs
- lists every page under More in its group, in order, so nothing folds away

**the Marketplace (part 7 in the shell)**

- opens on its Overview, with its eight pages in 4.8's order, each within 2 clicks
- on Zinny's side opens on its Overview for the Marketplace Manager, and on Orders for Finance

**People, Finance, Insights and Settings (part 12 a-c in the shell)**

- open People on Students, with Admissions, Parents and Staff in their groups, each within 2 clicks
- open Finance on its Overview, then Orders, Invoices, Fees and Refunds (4.7)
- open Insights on its Overview, with Reports and the Activity log (4.10)
- open Settings on its Overview, with every settings page of 4.11 within 2 clicks
- give Home its Announcements

### `tests/shell/white-label.test.tsx` (1)

White label in the shell (admin redesign 6.6, part 5): a white-label institute's admin panel carries its own mark (logo or monogram) on the rail, and no Zinny mark anywhere: not on the rail, not in the bars, not in the menus. The Zinny team panel keeps the Zinny mark.


**a white-label institute's admin panel**

- has the institute's own mark on the rail and no Zinny mark in its tree

## site

### `tests/site/addresses.test.ts` (32)

An institute's web addresses: the table (tenant_domains), the core API that changes it (setUniversityModeTx, ensureFallbackAddressTx: Zinny team only), the host lookup the proxy uses (resolveHost), and the links built from it (links, originFor, hrefs).


**tenant_domains**

- is isolated between institutes
- lets a hostname be claimed by one institute only, while unproved claims don't block anyone
- keeps one primary address per purpose, with 'both' counting for the app and the website
- checks each purpose's primary on its own: a website primary blocks a 'both' one with no app primary, and the other way round
- keeps one fallback address per institute; a removed one makes room for the next
- lets a redirect row hold its hostname against every other institute
- stores host names only as normalised: lowercase, no port, no trailing dot

**setUniversityModeTx (Zinny team only)**

- sets the mode in the transaction that creates the institute, and logs it
- is refused to anyone outside the Zinny team, the institute's own admin included
- can't change an institute that already exists: today's institutes stay shared

**ensureFallbackAddressTx (Zinny team only)**

- makes &lt;slug>.&lt;fallback domain>, active and primary for the app and the website, once
- keeps the stored address when the slug changes later
- is refused to anyone outside the Zinny team
- is refused, with what to set, while Zinny's neutral domain isn't set
- is only for a white-label institute
- refuses a host another institute already holds, and leaves the transaction usable

**resolveHost**

- never asks the database about Zinny's own addresses, Vercel's included
- finds an institute's active address, whatever case or port the visitor typed
- knows unknown hosts, unproved claims and addresses being verified apart
- answers a redirect row only with a stored, active address of the same institute
- keeps answers, unknown ones too, for SITE_HOST_CACHE_SECONDS, until cleared
- asks once for many requests at the same moment, and forgets a failed lookup
- gives up on a database that doesn't answer in time, and asks again next time
- keeps a host's last answer through a database outage, for up to an hour, asking again every few seconds
- forgets every host of an institute when asked to (a slug rename)

**links and originFor**

- give a shared institute Zinny's address with slug paths
- give a white-label institute its own address with short paths
- prefer the primary address, then the fallback, per purpose, and keep development's port
- cache an institute's addresses with the hosts, and clear them with it

**siteContext and hrefs**

- is Zinny's own address without the proxy's headers, and the institute's with them
- refuses a half-set or malformed set of headers rather than guess
- gives short paths on the institute's address and slug paths on Zinny's

### `tests/site/api-address.test.ts` (3)

The keyed API on an institute's own web address answers only that institute's keys (src/server/api/handler.ts reads the x-site-university header the proxy sets).


**keyed API on an institute's address**

- answers the institute's own key there
- answers another institute's key as if it didn't exist
- answers every institute's key on Zinny's own address, as before

### `tests/site/chrome-render.test.tsx` (12)

White label, part 1, push 3: what the chrome's client parts render, on an institute's own address (the app at /learn, /admin, the website at /) and on Zinny's (slug paths, unchanged). No database: the layouts' own decisions are checked in chrome.test.tsx.


**the learner app's links**

- have no marketplace for a white-label institute's student, in the tabs, the tab bar and the account menu
- keep My library and Marketplace for a shared institute's student on Zinny's address
- give no marketplace to someone the marketplace itself won't let shop

**the error and not-found pages inside the app**

- link to the short paths on the institute's own address
- link to the slug paths on Zinny's address

**the root error page**

- carries no one's name or logo, and leads to this address's home

**the chrome on a slug path the browser was left on**

- reads a slug path as its short form only where the app has short paths
- keeps the trail on the institute's own address
- is unchanged on Zinny's address
- highlights the learner tab

**the cookie notice**

- shows on public paths, and on any path of a page marked public
- is marked public by the website's layout, at every path

**the root not-found page**


**the core app's server actions**


### `tests/site/chrome.test.tsx` (20)

White label, part 1, push 3: the app's chrome on short paths, and no marketplace inside a white-label institute's portal.  - Links in the chrome come from hrefs(): short on the institute's own address, slug paths on Zinny's (unchanged there). - The learn and admin layouts never send someone with no role here to the website on an institute's address: they say this account has no access. - marketplaceVisible: false for a white-label institute; its own people get no marketplace links, buyers keep theirs (on Zinny's address). - A slug rename forgets the institute's addresses and expires its website under both slugs. - The app's not-found shows nothing of Zinny's on an institute's own address; the root one stays Zinny's and reads nothing of the request (it is in every page's tree). - Redirects built by the layouts and the core actions use the address's own paths.


**links in the chrome**

- are short on the institute's own address and slug paths on Zinny's
- send the website's not-found home to the address's own home

**the learn and admin layouts, for someone with no role here**

- show the no-access page on the institute's own address, never its website
- send them on as before on Zinny's address
- send a student marked as left from the admin panel to the learner app, which tells them
- send a learner from the admin panel to the learner app at the short path

**the app's root for the error and not-found pages**

- is the short paths' root on the institute's own address and the slug path on Zinny's

**the marketplace inside an institute's portal**

- shows for a shared institute and not for a white-label one
- gives a white-label institute's own people no links to it, on either address
- hides the marketplace's learner home card inside a white-label institute's app
- keeps it for a shared institute's people, as today
- leaves it out of what the learn and profile layouts render for a white-label institute's student
- keeps it in what the learn and profile layouts render for a shared institute's student
- keeps it for people who only bought there: on Zinny's address, from either address

**a slug rename**

- forgets the institute's addresses and expires its website under both slugs
- expires nothing when the slug stays
- names the website builder's own tag

**the not-found pages**

- show nothing of Zinny's inside an institute's app on its own address
- are today's page on Zinny's address, inside an institute's app and at the root

**redirects to the learner home**

- send a parent to the short path on the institute's address and the slug path on Zinny's

### `tests/site/hosts.test.ts` (15)

Web addresses (src/server/site/hosts.ts): how a Host header is read, which hosts are Zinny's own (from settings alone, Vercel's included), the fallback address, and HSTS per kind of address as the proxy sends it.


**normaliseHost**

- lowercases and drops the port and trailing dots
- writes international names in punycode, as they are stored
- takes the first of a forwarded list
- refuses anything that isn't a host name, rather than repairing it

**Zinny's own addresses**

- come from APP_URL, PLATFORM_HOSTS and the three addresses Vercel gives a deployment
- are localhost in development and tests when APP_URL isn't set, and never without settings in production

**fallback addresses**

- are &lt;slug>.&lt;SITE_FALLBACK_DOMAIN>, and &lt;slug>.localhost in development and tests
- never say zinny when the domain doesn't
- are their own kind of address, as is everything under the domain

**HSTS per kind of address**

- keeps the full value (two years, subdomains, preload) on Zinny's own addresses and the fallback domain
- gives an institute's own domain one year for that host only, never its other subdomains
- sends none on a host nobody named (an unlisted alias, or a domain an institute has left), so the browser keeps what it has
- with no neutral domain set, white label is off and every host is Zinny's: the full value everywhere, as before
- never takes a look-alike host for Zinny's
- counts the website's and the certificates' public addresses as Zinny's own

### `tests/site/paths.test.ts` (24)

The mapping table for an institute's own web address (src/server/site/paths.ts): every kind of path, on each kind of address (app and site, app only, site only), and the reverse direction links() uses. It also checks the table against the app's folders, so a new page can't be added without deciding what an institute's address does with it.


**the table covers the app**

- knows every folder of the learner app and admin panel, and of the website
- decides every top-level page: shared, refused, the website, or the API
- serves every file in public/ as a file
- reserves every short path, so no institute's slug can be one

**an address with the app and the website (both)**

- rewrites the learner app, admin panel, profile and joining poster onto /&lt;slug>/…
- rewrites / and the website's pages onto /site/&lt;slug>/…
- serves the shared pages as they are
- serves the institute's own paused page at /suspended, so Zinny's stays prerendered
- refuses Zinny's own pages and other institutes with the institute's not-found page
- redirects old slug links (GET and HEAD) to the short path, once
- never redirects to a path a browser would read as another site (//host or /\\host)
- serves writes to old slug links where they were sent, so a body is never lost to a redirect
- gives Next's own files and the dev server's endpoints straight through

**an app-only address**

- serves the app, sign-in pages and the institute's home in the app at /
- has no website: its pages and old links to it are not found

**a website-only address**

- serves the website, its public pages and files
- has no app: the app, sign-in pages, the keyed API and old app links are not found

**the same table, the other way round (links)**

- builds the slug path the proxy rewrites to, and reads it back
- round-trips every app and website path: short → served path → short

**refusedOnPlatform**

- refuses the institute's own paused page on Zinny's address, however it is spelled
- leaves every other path alone, Zinny's own /suspended included

**isInstitutePage**

- is true for the institute's app and website, short or by its old slug path, with a query
- is false for shared pages, Zinny's pages, other institutes and anything not there
- follows the address's purpose

### `tests/site/proxy.test.ts` (26)

The proxy on an institute's own web address (src/proxy.ts): spoofed x-site-* headers, rewrites with the security work done on the served path, old slug links, redirect rows, unknown hosts, other institutes, and a database that can't be reached.


**spoofed x-site-* headers**

- are deleted on Zinny's own address, whatever the page
- are replaced by the address's own on an institute's address
- leave a request on Zinny's address untouched when none were sent

**an institute's address**

- serves its website at / with the static policy its prerendered pages need
- serves the learner app with a fresh nonce, handed to Next.js on the rewritten request
- leaves files and feeds to set their own policy, judged on the served path
- serves public files and shared pages as they are
- shows its own not-found page for Zinny's pages and for other institutes
- redirects old slug links once (GET and HEAD) and keeps the query
- keeps an old slug link with a double slash on the institute's own address
- never redirects a write to an old slug link: it is served where it was sent
- refuses a write from another site, judged after the rewrite, and says so without Zinny's name

**the institute's own paused page**

- is served for /suspended on an institute's address
- is not found on Zinny's own address, as before it existed, while Zinny's /suspended is unchanged

**redirect rows**

- send the visitor to the stored address they point at, with the path and query

**unknown hosts**

- are Zinny's own site in development and tests
- are Zinny's own site in production too, as before addresses existed
- under the neutral domain, with no institute holding the name, are not found in production, never Zinny's site
- an institute's address being verified is not found, never Zinny's site, in every environment

**when the database can't be reached**

- an institute's address answers 503, never Zinny's site; Zinny's own address is unaffected

**HSTS from the proxy**

- gives Zinny's own addresses and the fallback domain the full value, on pages, redirects and refusals alike
- gives an institute's custom address one year for that host only, live or being verified
- sends none on a host no setting or address names, so a browser keeps what it holds
- with white label off (no neutral domain in production), sends the full value on every host, as before
- isn't fixed at build time any more: next.config.ts sets none

**next.config.ts**

- lets the PDF viewer's frame work on short paths too

### `tests/site/slug-links.test.ts` (1)

A ratchet on links built by hand from an institute's slug. On an institute's own address the app lives at /learn, /admin, /profile and the website at /, so a link written as `/${uni}/…`, `/${slug}/…` or `/site/${…}` only works there through a redirect (and not at all in an email or a PDF). The proxy's 308 keeps old links working; this stops new ones.  The counts may only fall. When you convert some, lower the baseline here to the new count.


**links built from a slug**

- has no more ${literal} than before (${baseline})

### `tests/site/space-context.test.ts` (23)

White label, part 1, push 2: spaceContext follows the web address (src/server/context.ts).  - On an institute's own address only that institute is there: another slug is not found, signed in or not, and the redirects use the address's short paths. - On Zinny's address a white-label institute's people go to its own address; the Zinny team and people who only bought its courses on the marketplace stay. Shared institutes, and a white-label one with no live app address, are as before. - SpaceHome never sends someone with no role back to itself.


**on an institute's own address**

- lets that institute's people into its spaces
- finds no other institute there, signed in or not
- sends signed-out people to its own sign-in page, with a short path to come back to
- sends people of a suspended institute to /suspended without naming it in the address
- sends a frozen institute's student to /frozen, without naming it in the address
- sends signed-out people back to the page they asked for, read from the request
- sends a frozen institute's people to its own short paths

**a white-label institute on Zinny's address**

- sends its people to its own address
- goes to the same page on its own address when the page is known
- sends people of a suspended one straight to its paused page there, which needs no sign-in
- sends a frozen one's students straight to its paused page there, and its admins to choose a plan there
- keeps the Zinny team on Zinny's address through support mode
- keeps the Zinny team on Zinny's address while looking inside, and only then
- keeps the Zinny team on Zinny's address while viewing as one of its learners
- keeps the Zinny team on Zinny's address while signed in as one of its people
- goes to the page they asked for, read from the request
- keeps people who only bought its courses on the marketplace
- stays on Zinny's address while it has no live app address
- reads an institute's status and mode in one query
- leaves shared institutes exactly as they were

**an institute's bare address (SpaceHome)**

- sends people into their app: slug paths on Zinny's address, short ones on its own
- never sends someone with no role back to itself

**hrefs().fromLegacy**

- makes an institute's old slug paths the address's own, and leaves other paths alone

## students

### `tests/students/actions.test.ts` (19)

What staff can do with a student (v2 first release, step 3, part 3). Each action is allowed to an admin anywhere and to a HOD for students of their own department, refused to everyone else, and leaves an audit row.


**edit details**

- changes the institute's copy and never the login
- is refused to anyone else

**send a sign-in link**

- emails the login's own address a link that signs the student in to this institute only
- is refused to anyone else, to a limited session, and for a student who has left

**sign out everywhere**

- ends the student's sessions
- ends only this institute's sessions for someone who is more than a student here
- is refused to anyone else and to a limited session

**move batch**

- moves a student to another batch of the same course in one action
- refuses a full batch, a clash, another course's batch and a move to where they already are, each with the reason
- is refused to anyone else

**remove from a batch**

- frees the seat and ends the enrolment with the reason; the records stay
- leaves a buyer's recordings alone
- needs a reason, an active seat, and the right person

**mark as left and bring back**

- closes the institute's portal to the student and keeps every record
- is refused to anyone else, both ways
- returns the role they had, and never revives a record erased at the person's request
- is a student again when staff add them again after they left
- marks a student as left when their student role is removed the old way

**the student ID format**

- is set by people who manage settings, and changes new students only

### `tests/students/csv.test.ts` (4)

The students list as a file (v2 first release, step 3, part 1): what goes in each cell, and that nothing a student or a website typed can run as a formula in a spreadsheet.


**the students file**

- has a heading row and one row per student, with the batch and whether they wait for a seat
- makes plain text of anything a spreadsheet would run
- writes a mobile so it is not read as a sum
- says so when the list was longer than the file

### `tests/students/list.test.ts` (8)

The students list (v2 first release, step 3, part 1): search by name, mobile or student ID, the filters with their counts, and who sees whom.


**the students list**

- lists everyone by name, with the batch they are in
- finds a student by name, by mobile however it is typed, and by student ID
- counts each filter and lists only its students
- shows a viewer only the students in their reach

**the parents under the list**

- lists parents for people who see everyone, and for nobody else

**who is waiting for a seat**

- gives the record ids of students who paid on the website and have no seat

**fees on the list**

- says what is due and what is paid, to people who may see money

**the last classes as dots**

- shows a student's recent classes to people who may see attendance

### `tests/students/money.test.tsx` (2)

Money on the students list and a student's page is in whole rupees (section 6.11 of the admin redesign): paise belong only on invoices, receipts, order sheets and payment forms. Part 3b kept "₹3,540.50 due" on the list's fee pill.


**students' money**

- is whole rupees with Indian grouping, never paise
- reads so on the list's fee pill: what is due and by when, or what is still to come

### `tests/students/page.test.ts` (10)

The student page (v2 first release, step 3, part 2): one student's record, seats, payments and what has happened to them, for the staff who may see them.


**the student page**

- gives the record, the departments, the seat with its first class, the payment and its invoice
- tells what has happened in plain sentences, newest first
- keeps amounts and invoices from a viewer who may not see money
- is only for staff whose reach includes the student

**what a viewer with a narrower reach is told**

- leaves out a payment, a seat and their sentences in another department

**the journey line**

- marks nothing in gold for someone who has left or is alumni, and counts a seat that has ended
- marks in gold the step the student is on: the one after the last they finished
- leaves a step open when it never happened: a student staff added has paid nothing here
- stops at Placed for a student who paid and waits for a seat

**a student's raised invoices**

- lists them for people who may see money, and for nobody else

## ui

### `tests/ui/format.test.ts` (29)

Numbers, money, dates and times read the same on every screen (section 6.11 of docs/v2/admin-redesign.md), with the exact strings section 6.13 names.


**the strings the redesign names**

- writes them exactly
- uses a real minus sign and an en dash

**formatMoney**

- groups in lakhs and crores
- rounds to whole rupees, half away from zero
- never shows minus zero
- keeps the paise when asked, always two places
- shows a dash for something that isn't a number

**formatCount and formatPercent**

- counts with Indian grouping
- writes whole percentages, with one decimal below 10%

**formatDate**

- never writes a date in numbers only
- drops the year within the current year when asked
- writes the long form for boards
- reads a moment on the institute's day
- knows the year from the institute's clock, not the server's
- is empty for nothing, and for a date that doesn't exist
- reads the date part of a longer value

**formatTime and formatRange**

- is empty for nothing or nonsense
- reads a moment in the institute's time zone
- names the period once when both ends share it
- names both periods across noon
- shows the one end it has
- ranges moments in the institute's time zone

**formatRelative**

- says how long ago within a day
- gives the date from a day back, without the year in the current year
- counts forward for a moment later today
- is empty without a moment
- puts the full date and time in the tooltip text

**todayIn**

- is the institute's own today
- reads a time zone it doesn't know as India time, rather than failing the page

### `tests/ui/kit.test.tsx` (23)

The restyled kit (section 6.8 of docs/v2/admin-redesign.md): its components keep their props, tables line their headings up with their numbers, fields let a page's own size win, and the development-only kit page is never served in production or on an institute's address.


**Table**

- puts a heading on the right when its column's numbers are
- draws the head on the sunken band and centres 48 px rows
- still takes plain headings, and rows with a cell across the table

**fields**

- give a page's own size, shape, padding and colours priority over the kit's
- follow a new default value until someone changes them, like native fields
- are 40 px with a visible edge and a brand focus ring, never gold

**the other restyled components**

- keep their props and gain only optional ones
- PageHeader opens About in a popover that stays on the screen, not a panel hung off the button
- PageHeader centres its actions on the title row, and keeps 24 px under its tabs
- CardTitle lets a long hint wrap or drop under the title, never squeezing it
- CardTitle renders an action as a quiet button link
- Badge has the six tones, info and warn among them, and marks gold for counting
- Notice shows an icon with its text, Empty an icon and no dashed border
- Tabs keep up to seven and put the rest under More, always showing the open one
- Tabs open More from a button, through the kit's Popup (Escape and a click outside close it), with a chevron that respects reduced motion
- Tabs keep the focus ring whole: room round the scrolling row, the ring inside a filter pill
- Tabs scroll sideways on a phone with the open tab brought into view
- Tabs as filters are pills on a sunken track, not a second row of page tabs

**the date range filter**

- draws a preset's focus ring inside the pill, where the scrolling track can't clip it
- shows when a custom range is the one applied

**the new action verbs**


**the kit page**

- is not found in production
- renders every section in development
- is served on Zinny's own address only, and no institute can take /dev

### `tests/ui/learner-tab-bar.test.tsx` (2)

The learner app's tab bar on phones (390 px): the tab you're on must read at a glance on the green bar, without gold (section 6.3). Part 3b turned it from a gold pill into cream at 12%, about 1.4:1 against the bar.


**the learner tab bar**

- shows the tab you're on as a cream pill with green words, never gold
- leaves the other tabs as cream words on the green

### `tests/ui/lint-baseline.test.ts` (2)


**design lint baselines**

- no design rule has more warnings than its baseline
- count every text-[…], an institute website's own colours too, so none is added unseen

### `tests/ui/page-checks.test.ts` (7)

Checks on the pages' own source that the lint rules can't make (section 6.13 of docs/v2/admin-redesign.md). Each comes from a mistake the part 3b build check found: a shell that held everything inside to a fixed line height, morphs that clipped at an old radius, a green button on the green board, an outlined red button in a list row, sizes that collapsed or stayed half converted across breakpoints, and a list's "this year" read in India time.


**the panel shells**

- set the body size with a line height that scales, so text not on a token yet isn't held to 20 px

**morphs**

- clip to one of the four radii, so a card shrinks back onto its own corners

**buttons**

- on a green board are on-dark or a light pill: primary green sinks into it, and gold is only for live classes
- in a list or table row are quiet when red: danger (outlined) is for a page's own button

**text sizes across breakpoints**

- never repeat the same token at a breakpoint, or mix a token with a pixel size

**dates in an institute's lists**

- leave out the year by the institute's own calendar: year "auto" always comes with its time zone

**the learner home on a phone**

- lets both columns shrink, so every card stays inside the screen's margins

### `tests/ui/people-filters.test.tsx` (3)

The Zinny team's Users page filters from the address through FilterBar: the group pills, then search, institute, role, account, mobile number and the joined dates (from and to, the same address parameters as before, so old links still work). FilterBar's own Clear removes them (tests/components/filter-bar.test.tsx); here the page reads them.


**the Users page's filters**

- keep the joined dates on their old address parameters, under More filters
- apply the joined dates from the address to the count
- show the groups as filter pills, named for screen readers

### `tests/ui/public-sizes.test.ts` (3)

Public pages keep Playfair Display and their own sizes (section 6.2 of docs/v2/admin-redesign.md): the landing page, sign-in and sign-up, the public marketplace, institute websites and the pages around them. The panels' size codemod skips every file here, and a shared component a public page renders is a public file too: in part 3b the codemod reached the public blog's text, the sign-in phone box, the cookie banner and the privacy pages through such components, and changed their sizes.  PUBLIC is the list the codemod's follow-up skips. A file a public page renders that uses the panels' size tokens must be on it, keeping its own sizes, or be named in SHARED_WITH_PANELS with the reason the panels' sizes are right there.


**public pages keep their own sizes**

- no public file uses the panels' size tokens
- every shared file the lists name still exists
- a file a public page renders is public, or named as shared with the panels

### `tests/ui/status-tone.test.ts` (12)

One word and one tone per state, everywhere (section 6.3 of docs/v2/admin-redesign.md), and gold only where the redesign allows it.


**statusTone**

- gives every state a word and one of the six tones
- gives each word one tone within a kind of thing
- gives each word one tone everywhere, apart from the few the table sets by thing
- uses gold only for Live now, a seat held while someone pays, To review on Zinny's side and an open support session
- only Live now pulses, and only a cancelled class is struck through

**the words in the redesign's table**

- institutes
- sellers, as the institute and as Zinny see them
- licences, listings and batches
- classes, seats, registers, orders and fees
- jobs, support sessions and accounts

**details and unknown states**

- joins a detail the way each state reads
- shows a state it doesn't know as itself, in neutral

### `tests/ui/submit-button.test.tsx` (6)

Delete and Remove are red in every variant of SubmitButton (section 6.8 of docs/v2/admin-redesign.md); before the redesign only the quiet variant turned red. A page's own red button (`danger`) stays outlined: only `dangerSolid` is solid.


**SubmitButton**

- is red for Delete in the %s variant
- is red for Remove in the %s variant, at both sizes
- keeps the variant's own shape: solid stays solid, outlined stays outlined, quiet stays quiet
- keeps a page's red button outlined, as heavy as a secondary one: only dangerSolid is solid
- only reads the first word: a red word later in the label isn't enough
- shows the label with its icon and submits the form

### `tests/ui/tokens.test.ts` (11)

The tokens in src/app/globals.css meet the contrast the redesign promises (section 6.13 of docs/v2/admin-redesign.md): words at least 4.5:1, the focus ring and field edges at least 3:1. Read from the file itself, so a colour changed there is checked here.


**the tokens**

- define every colour the redesign names, and keep today's names
- make warn its own orange, never the same as gold
- define the 7 type sizes plus figures, the 4 radii and the 4 shadows
- set the stacking order and the shell's measurements

**contrast**

- the focus ring is at least 3:1 on canvas and on paper, and cream on the board
- a field's edge is at least 3:1 on paper, and faint at least 3:1 on canvas
- the figures written beside the tokens are the real ratios, rounded to one place

**the focus ring**

- is 2 px, outside the element, in the colour its surface picks: brand when none does
- turns cream on dark surfaces, and is brand again on a light one inside them
- lets .on-dark and .on-light win over the background tokens
- lives in the base layer, so a field's own focus style wins

## website-builder

### `tests/website-builder/builder.test.ts` (12)


**website-builder: the home page builder**

- starts with every section once, in a sensible order, as an unpublished draft
- moves, hides and edits sections in the draft, and every change is audited
- publishing needs at least one visible section; discarding needs something published
- cleans whatever is stored: unknown sections dropped, duplicates removed, missing ones added hidden
- the courses section fills itself from published courses with their next batch and seats

**website-builder: the institute profile**

- saves contact details, social links and images, and the site uses them
- refuses bad input with a message that says how to fix it
- colours: the university's colour within Zinny's palette rules

**website-builder: lists, videos and posts**

- testimonials keep the order the admin sets
- videos accept any YouTube link and nothing else
- posts get a unique web address and need a cover image and some text to publish
- formats money and timings the way the rest of Zinny does

### `tests/website-builder/cross-tenant.test.ts` (3)


**website-builder: one university's site never shows another's content**

- crafted ids and slugs from university B return nothing on university A's site
- an enquiry or review naming another university's course is saved without it
- A's admin can't read or change B's records, or attach B's images

### `tests/website-builder/enquiries.test.ts` (9)


**website-builder: the enquiry form**

- saves the enquiry, emits enquiry.received once and notifies everyone who manages the website
- rejects the honeypot: nothing is saved and nothing is emitted
- rate-limits each sender, per hour, without affecting other senders
- caps a whole site's enquiries per hour, so a flood can't bury the inbox
- reviews are rate-limited too
- checks what people type, and says how to fix it

**website-builder: the enquiries inbox**

- statuses, assignee and notes build a history; the assignee is notified
- only people who manage the website can be assigned an enquiry
- allow and deny: website managers work the inbox; others can't see it

### `tests/website-builder/faculty-left.test.ts` (6)

A teacher who has left (no active staff role any more) comes off the public Faculty section and their profile page, unless the institute chooses to keep showing them.


**website: a teacher who has left**

- comes off the Faculty section and their profile page once they hold no staff role
- stays when the institute keeps showing them, and comes off again when it stops
- comes back by itself when they rejoin the staff
- being only a student here doesn't count as being on staff
- the admin's list says who is no longer on staff and whether they are kept
- only someone who manages the website can keep a profile showing

### `tests/website-builder/isolation.test.ts` (13)


**website-builder: tenant isolation of every table**

- site_media
- site_profiles
- site_pages
- site_testimonials
- site_team
- site_reviews
- site_gallery
- site_videos
- site_posts
- site_enquiries
- site_enquiry_notes
- site_faculty_profiles
- site_submissions

### `tests/website-builder/media.test.ts` (3)


**website-builder: image uploads**

- re-encodes to WebP, resizes for its use, strips metadata and stores under the university's key
- refuses SVG, non-images, empty and oversized files
- gallery photos get captions (also their alt text); deleting one removes its file

### `tests/website-builder/module.test.tsx` (3)


**website-builder: dashboard cards**

- admins see what needs attention; faculty see their own profile card; others see neither

**website-builder: housekeeping job and enquiries report**

- forgets old rate-limit records and deletes images nothing uses, keeping everything in use
- lists enquiries in a date range (days in the university's time zone)

### `tests/website-builder/permissions.test.ts` (6)


**website-builder: only website.manage holders edit the site**

- deny: HOD, faculty, Board, Accounts and students are refused every website admin call
- allow: the Institute Admin gets past the permission check on every call

**website-builder: faculty edit only their own public profile**

- allow: a faculty member writes, uploads a photo for and sends their own profile
- deny: not someone else's profile, not even as an admin; and not for people who don't teach
- the approval flow: send, send back with a note, fix, approve; editing again keeps the approved version live

**website-builder: public submissions need no account but are bounded**

- anyone may send a review; it waits for moderation

### `tests/website-builder/public.test.ts` (6)


**website-builder: drafts never appear on the public site**

- nothing is public before the first publish; then only the published page, never later draft edits
- draft posts are never public: not listed, not by slug, not in the sitemap; unpublishing takes a post down
- faculty profiles show only once approved, show the approved version while changes wait, and disappear when hidden
- reviews are public only once approved, never with the reviewer's email; hidden testimonials stay hidden
- enquiries are never part of anything public
- draft and archived courses have no public page; a suspended university has no site

### `tests/website-builder/sanitize.test.ts` (5)


**website-builder: blog HTML is sanitised**

- removes scripts, styles, frames, images, event handlers and inline styles
- turns unsafe links into plain text and marks external links
- keeps the formatting the editor produces, and normalises the rest
- text helpers read the words, not the markup
- posts are stored sanitised, so the public page never serves the attack

### `tests/website-builder/seed.test.ts` (1)


**website-builder: demo seed**

- builds a complete, published site for the Demo University

## zinny-team-panel

### `tests/zinny-team-panel/accounts.test.ts` (19)

Super Admin powers over any account: set a password, find anyone, and sign in as them.


**set password**

- is for Super Admins only
- stores a hash that the password opens, and signs the person out everywhere by default
- keeps their sessions when "Sign them out everywhere" is off
- applies the usual password rules
- is logged as its own action in the platform log and the institute's log, without the password
- a Super Admin setting their own password keeps the session they are using
- the first admin of a new institute can be given a password straight away, by a Super Admin only

**finding any account**

- finds institute people, the Zinny team and accounts with no role at all
- lists an institute's people for its page, admins and staff first, for Super Admins only

**where a person lands**

- is their admin panel, learner app, the marketplace or the Zinny panel
- the banner says who they are and where

**sign in as**

- only an active platform Super Admin can start
- a Super Admin whose role has ended, or been removed, can't start
- the browser's own session decides who is asking, not the actor passed in
- can't be yourself, and the person must exist
- starts a real session for the person, marked with who is behind it, and keeps the way back
- can't be nested
- everything done while signed in as someone is logged as them, with the Super Admin alongside
- "Return to the Zinny panel" ends the session and restores the Super Admin's own, logged in both logs

### `tests/zinny-team-panel/billing-automation.test.ts` (20)

Plans and billing automation: billing settings, automatic renewals at the plan's current price, payment reminders on a schedule, "Run billing now", and the "Plans and billing" menu.


**billing settings**

- start at the defaults, and Super Admins and Finance can read and change them
- are refused to everyone else
- check their values
- set the due date of a licence's invoice

**automatic renewal**

- renews once, at the plan's current price, with the discount carried over
- drops the discount when the settings say so
- waits until the licence is within the lead time
- does nothing when auto-renew is off
- raises a warning instead of renewing a licence on an archived plan
- only runs as an institute's system actor

**renew now and auto-renew by hand**

- need platform.licences
- show in Coming up with the amount the renewal will be invoiced for

**payment reminders**

- follow the schedule: 3 days before, on the due date, then every 7 days up to 3
- go to the institute's admins, show in the invoice's history and never repeat

**run billing now**

- is for Super Admins only

**the menu**

- shows Plans and billing to licence and finance roles, not to support or content QA

**licence-end reminders**

- come at 30, 14, 7 and 1 days, only the latest missed step, once per step and end date
- say whether the licence renews or ends
- notify and email the institute's admins, and never repeat a step
- run only as the institute's system actor

### `tests/zinny-team-panel/demo-requests.test.ts` (7)

"Book a demo" on the website: checked, recorded in the activity log, and emailed to every active Super Admin and nobody else. Bots that fill the hidden field get nothing; one network can't send more than a few an hour.


**checking a request**

- tidies what was typed
- says what to fix

**who gets it**

- is every active Super Admin, and not a revoked or ended one, or another team role

**sending a request**

- emails the Super Admins with a reply-to of the sender, and records it in the activity log
- escapes what was typed in the HTML email
- does nothing for a bot that fills in the hidden field
- refuses more than a few an hour from one network, and doesn't send a bad request at all

### `tests/zinny-team-panel/isolation.test.ts` (6)

Tenant isolation for every plat_ table with university_id, and no app access to Zinny's own tables.


**plat_ tables are isolated per university**

- plat_licences
- plat_alerts
- plat_course_reviews
- plat_content_flags
- plat_invoices
- Zinny's own tables (plans, partners, contacts, notes, invoice counters) are closed to the app role

### `tests/zinny-team-panel/licence-invoices.test.ts` (23)

A licence charges the institute, and an unpaid invoice can be revised.


**the sum**

- is list price less discount, plus GST, split by state

**a new licence charges the institute**

- copies the plan's price onto the licence and raises its invoice in the same step
- charges IGST to an institute in another state
- takes a discount off before GST, and needs a note saying why
- uses the invoice date and due date it is given, and refuses a due date before the invoice date
- the price can be set by hand for what was agreed
- "Don't create an invoice" saves the licence and its price with no invoice
- a price of 0, or a discount of the whole price, creates no invoice
- a failed invoice leaves no licence behind
- needs the Licences permission; finance alone can do it, support can't

**renewing and changing a licence**

- editing a cap, the modules or the notes bills nothing
- a renewal (a new term) and a change of plan each raise an invoice for the same licence
- the licence page lists the invoices raised for it with their status
- the form's defaults for a plan are its caps, modules, term and price

**creating an institute with a licence**

- creates the institute, its licence and the invoice for the plan
- a mistake in the licence stops the institute being created at all

**revising an invoice**

- changes the amount, discount, description, period and dates; GST and total follow; the number stays
- keeps the invoice's own GST rate and state split
- refuses a due date before the invoice date, a discount without a note, and no change at all
- a paid invoice is locked until it is marked unpaid
- needs the finance permission
- logs every revision with the values before and after, in the institute's log, and shows them as a history
- an invoice issued by hand takes a discount too, and one from before discounts shows its amount as the list price

### `tests/zinny-team-panel/licences.test.ts` (6)


**usage counts across two universities**

- counts each university's own people once, ignoring revoked and expired roles

**licence rules**

- validates plan, caps, modules and dates
- one licence per university; changes are logged in the university's audit log
- warns from 90% of a cap and 30 days before the end; critical at 100% and after the end
- raises, updates, acknowledges and resolves alerts; suspended universities have none
- the hourly job raises warnings for each university under row-level security

### `tests/zinny-team-panel/marketplace-manager.test.ts` (12)

The Marketplace Manager (admin redesign, part 2; 7.2 and appendix B, decision 9): a custom team role the seed makes with "Decide who sells on the marketplace", "View analytics" and "Look inside institutes". It decides on sellers beside the Super Admin, because the seller pages and services check the action, never the role. It opens nothing that stays the Super Admin's: Team, Roles, Accounts, the Data console, or editing billing.


**the seeded role**

- is a custom team role, made once however often the seed runs
- holds exactly its three actions, and no other Zinny team action
- opens the panel on Home, Marketplace and Analytics only

**what the Marketplace Manager may do**

- decides on a seller: reads the queue and the seller page, approves the application, pauses and resumes
- reads analytics, and looks inside an institute read only

**what stays out of the Marketplace Manager's reach**

- the whole activity log and the monitors
- Team: listing it, inviting, giving roles
- Roles: the team's and any institute's, so it can never widen its own role
- Accounts: the people list, a person's page, passwords, sign in as and view as
- the Data console
- editing billing: invoices, licences, plans, billing settings and running billing
- institutes, support mode and content review, which other roles hold

### `tests/zinny-team-panel/own-words.test.tsx` (3)


**In my own words**

- saves words typed without clicking the choice first
- picks the choice as soon as the box is focused
- keeps a quick reason picked after typing, and own words win only with their choice

### `tests/zinny-team-panel/panel-fixes.test.ts` (8)

Fixes from the pre-delivery review: hidden marketplace batches, student counts, readable log details, people's names for roles.


**content review**

- leaves the hidden marketplace batch out of the preview and the batch count

**analytics**

- counts active students only among people who hold a student role

**new invoice terms**

- gives each licensed institute's term and description, for finance only

**activity log details**

- labels details, formats money and dates, and leaves out ids
- doesn't repeat a support session's reason, and shows a licence warning by its title

**people**

- names custom roles in the list and on the person's page
- leaves background jobs out of a person's activity
- stays closed to everyone but Super Admins

### `tests/zinny-team-panel/people-paging.test.ts` (4)

The Users list pages through every account in 25, 50 or 100 rows (admin redesign, part 4, Pagination): it says how many rows match across every page, so the page can read "26–50 of 312", and a page past the end comes back empty with the total still right.


**paging the Users list**

- counts every matching row across the pages and honours the page size
- narrows the total with the filters
- gives an empty page past the end, still with the total
- falls back to 50 rows for a size it doesn't offer

### `tests/zinny-team-panel/people.test.ts` (10)


**the Users directory**

- is for Super Admins only, not the rest of the Zinny team
- lists people from one institute at a time, and logs the view
- shows a person's details without their password, and logs it in their institute
- sorts by name, joined date and account, either way, and keeps the order stable
- filters by role, account, mobile number and joined date

**editing a user**

- is for Super Admins only
- saves name, email and mobile, and logs what changed here and in the institute
- refuses a bad email, a bad mobile, and an email another account uses

**searching users by role or institute**

- reads a role from plain words, plurals and possessives included
- finds every institute's admins by typing the role, and an institute by its name

### `tests/zinny-team-panel/permissions.test.ts` (9)

Every section refuses people without its platform.* action (contracts.md section 9): an allow and a deny case per action, plus the sidebar showing only allowed sections.


**each section allows its roles and refuses everyone else**

- universities: Super Admin and Account Manager only
- licences: Super Admin, Account Manager and Finance Admin
- support mode: Super Admin and Support Agent; Content QA can't enter
- content review: Content QA reviews; Account Managers only read the flags
- partners: Super Admin and Partnerships
- Zinny billing: Super Admin and Finance Admin; Support Agent can't open it
- analytics: Super Admin, Account Manager and Support Agent
- team: Super Admin only

**the shell shows only the areas a person's roles allow**

- per role

### `tests/zinny-team-panel/plans.test.ts` (14)

Plans are data: the defaults, who can change them, archive rules, and what a price change touches.


**default plans**

- Pilot, Standard and Enterprise appear the first time an empty table is read, without a seed
- are only added to an empty table: running again, or with a custom plan there, adds nothing
- a licence form can use them straight away

**who can see and change plans**

- anyone with Licences can see them; others can't
- only a Super Admin creates, edits, archives and restores

**creating and editing a plan**

- makes the key from the name, keeps modules in catalogue order and logs it
- refuses a key that is taken, a badly shaped key and values that make no sense
- a free plan (price 0) is allowed
- an edit never changes the key, and logs the values before and after
- a new price affects future licences and invoices only

**archiving**

- an archived plan can't be chosen for a new licence, stays on existing ones, and can be restored

**deleting**

- a Super Admin deletes a plan no licence uses; one in use is refused with a way out

**plans across the panel**

- counts the institutes on each plan and shows a licence's plan by its name
- a licence can't be saved on a plan that doesn't exist

### `tests/zinny-team-panel/records.test.ts` (5)

Content review, partners, Zinny billing, team and analytics.


**content review**

- queues published courses, flags them with notes, and never edits the course

**partners**

- keeps contacts with one main contact, notes and status changes

**Zinny billing**

- splits GST by state, numbers invoices per financial year, and tracks paid and unpaid

**team**

- Super Admins invite people and give or remove roles through core

**analytics**

- counts universities, active students, weekly enrolments and money collected

### `tests/zinny-team-panel/search.test.ts` (18)

Search in the Zinny team panel: the palette's own commands (the shell's pages, with old names and everyday words as keywords, and the team's actions), ranking, what each role gets, and the records the grouped search finds against a real database.


**keyword lookup in the palette**

- finds Billing settings for gst and seat packs
- finds Sign-ups for kyc, pan and trial
- finds the right page for dpdp, consent, breach, role and suspend
- finds pages by their old names (3.7)
- finds the Marketplace's pages and New plan
- puts a label that starts with the word first
- returns nothing for nonsense

**ranking**

- puts prefix matches before word and substring matches

**promises only what exists (3.7)**

- finds nothing for bank details, refunds, exports or MRR

**what each role is offered**

- gives content QA content review but no invoices, people or institutes
- gives finance invoices, billing settings, New invoice and the marketplace's orders, but no New plan
- gives New plan to Super Admins only

**grouped search**

- content QA finds courses but never invoices, people, plans or institutes
- finance finds invoices by institute name, but not people or courses
- a Super Admin finds institutes, people and plans, each group capped
- an account manager finds institutes but not invoices
- looks up records only: with nothing typed nothing, and never a page group (the palette has its own pages)
- refuses someone who is not on the Zinny team

### `tests/zinny-team-panel/seat-packs.test.ts` (14)

Seat packs: the pro-rating sums, packs moving the caps, the invoice and its GST, platform.seat_pricing (allow and deny), renewal at the then-current price, the institute buying only for itself, and plat_seat_packs' tenant isolation.


**the pro-rating sums**

- charges the year price for the days left, rounded once to the rupee
- charges a term shorter than a year its share of the year price
- rounds halves up and keeps every amount in whole rupees
- renews packs at today's price, by their people when the pack size has changed
- takes a plan's own pack terms over the defaults, field by field

**packs on a licence**

- raise and lower the cap, invoice the days left with GST, and are logged
- splits GST into CGST and SGST for an institute in Zinny's state
- can't be added after the licence has ended
- carry over on renewal at the price then

**platform.seat_pricing**

- Super Admins and custom roles given it can edit pack prices and caps
- everyone else is refused, even with Manage licences

**the institute's Seats page**

- an admin buys packs for its own university only, at the price shown
- refuses people without settings.manage and the Zinny team's own connection

**isolation**

- plat_seat_packs

### `tests/zinny-team-panel/seed-marketplace-manager.test.ts` (1)

The demo seed gives the Zinny team its Marketplace Manager (admin redesign, part 2; 7.2 and appendix B, decision 9). marketplace-manager.test.ts calls seedMarketplaceManager itself, so this runs the real demo seed: Manav holds custom_platform, pointed at a live Zinny team role named Marketplace Manager that decides who sells, views analytics and looks inside institutes.


**the demo seed's Marketplace Manager**

- gives Manav custom_platform, pointed at a live Zinny team role named Marketplace Manager with exactly its three actions

### `tests/zinny-team-panel/seed.test.ts` (1)


**seed**

- adds licences for two universities, invoices, partners and a support session, and no content flag, and can run again

### `tests/zinny-team-panel/sellers.test.ts` (9)

What the Zinny team panel shows about selling on the marketplace (admin redesign, part 1, from the review): the seller column and filter on All institutes, the Home row of applications to review (only for whoever decides on sellers), and the Marketplace card on an institute's page (for whoever manages institutes).


**the seller filter on All institutes**

- reads the seller state from the address, and ignores anything else
- lists only the institutes in that state, and counts every state
- counts follow the search and the other filters, but not the seller filter itself

**the search and state chips on Marketplace › Sellers**

- count what matches the search, so each chip says what a click on it shows
- filter by state inside the search, and keep counting every state

**the institutes list and an institute's Marketplace card**

- say Not selling for an institute with no seller row, Applied once it applies, and who decided
- the Marketplace card is for whoever manages institutes

**the Home row of applications to review**

- counts the institutes waiting for a decision, for the Super Admin
- is refused to every other Zinny role

### `tests/zinny-team-panel/support-universities.test.ts` (7)


**support mode**

- entering and leaving are always logged, with the reason
- someone else's session can be force-ended, which is logged with who and why
- the activity log filters by university, person, action and date, and exports CSV

**universities**

- creates a university through core with its admin invited and its licence set
- edits basics through core updateUniversity and logs suspensions with the reason

**no platform action writes into university tables except through the core API**

- the module never inserts, updates or deletes a core table itself
- a licence change leaves the university row untouched and logs through core audit

### `tests/zinny-team-panel/view-as.test.ts` (3)


**view as student**

- is for Super Admins only
- only opens learners, and logs the start and stop in the institute's own log
- rolls back anything written while viewing, and still returns the result
