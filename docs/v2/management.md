# Zinny v2: how a direct institute is managed

This is the management level for a direct institute: one that keeps its own website and runs everything else from Zinny. It covers students, teachers, courses, curriculum, batches, daily running and marketplace listing. White-label institutes get the same management in their own brand.

Each part says what exists **today** (checked against the code), and what **v2 adds**. Items marked **proposed** were not in the master plan; they are added here because the flows need them, and they are yours to confirm or drop.

## 1. The simple flow

An institute goes through these steps once to set up, then repeats steps 6 to 10 for every intake.

1. **Set up the institute.** Name, GST choice, documents, plan. Connect the website (Settings, Website connection).
2. **Create departments.** For example Science, Commerce. Each gets a code and a Head of Department (HOD).
3. **Add teachers.** Each teacher joins a department. This only makes them available; it gives no powers yet.
4. **Create courses.** A course belongs to a department and has a fee and a GST rate.
5. **Build the curriculum.** Sections and lessons inside the course: videos, PDFs, text, links, live classes.
6. **Open batches.** A batch is one run of a course: dates, weekly timings, seat limit, teachers. Its teaching plan splits the course into sections, each with its own teacher and class days.
7. **Students arrive.** They sign up and pay on the institute's website. Zinny receives them, gives each a student ID, and places them in a batch by rule, or lists them in Arrivals for staff to place.
8. **Teach.** Classes run from the timetable. Attendance is taken, lessons are released, tests and assignments are set and graded.
9. **Collect and record fees.** Website payments arrive by themselves. Desk payments and instalments are recorded in Zinny.
10. **Finish.** Course completion issues a certificate. Students graduate to alumni.
11. **Sell more widely, if wanted.** List the course, a single lecture or seats in a live batch on the Zinny marketplace.

## 2. Who does what

| Person | Works on | Reach |
|---|---|---|
| Institute Admin | Everything | The whole institute |
| Board or Owner | Reads people, products, money and insights | The whole institute |
| Accounts and Fees | Sales, invoices, fees, refunds | The whole institute |
| HOD | Courses, batches, teachers, students, tests, certificates | One department |
| Teacher (permanent or visiting) | Teaching, attendance, grading, own curriculum edits | The batches they are assigned to |
| Custom role | Whatever the admin ticks | Institute or one department |
| Student, alumni, parent | The learner portal | Their own records |
| The institute's website | Sends sign-ups and orders through its key | Only what its key allows (new in v2) |

Every action is checked on the server against the person's role and reach, and every change is written to the institute's activity log with who did it and when.

## 3. Students

### 3.1 Where a student's data is kept

Four separate things, so each can change without disturbing the others.

| Record | Holds | Owned by |
|---|---|---|
| Login account | Email, mobile, password, sign-in history | The person. One Zinny account can belong to several institutes. |
| Student record (new in v2) | Student ID, name and contact details as the institute holds them, where they came from, the website's own ID, status, guardian, custom fields, documents | The institute |
| Enrolment | Which course and batch, status, dates | The institute |
| Orders and invoices | What was paid, where, GST invoice | The institute; kept 8 years by law |

Learning records (lesson progress, attendance, test attempts, submissions, XP, certificates) hang off the enrolment.

Today there is no student record: a student is a login with a "student" role, and the institute cannot hold its own details for them or give them an ID. The student record is the main v2 change at this level.

### 3.2 Create: five ways a student comes in

| Way | Steps | Today or new |
|---|---|---|
| From the institute's website | Student signs up and pays there. The site sends the student and the order. Zinny creates the account if needed, the student record, the ID and the order, then places or lists in Arrivals. | New in v2. The main way for a direct institute. |
| Added by staff | Users, Students, Add: name, email, optional phone, department, optional batch, optional "Paid now". An invitation email follows. | Today |
| Bulk import | Upload a CSV (`name`, `email`, `role`, optional `phone`, `department`, `access_ends`), optionally one batch for all. Every row is checked; nothing saves unless all rows are valid. | Today. v2 adds the website's ID and order columns. |
| Joining code | Student enters the institute's 6-character code at sign-up. Joins at once, or waits for an admin or HOD to accept and choose departments. | Today |
| Marketplace purchase | A buyer of a live seat is added as an Individual Learner. | Today |

Student ID (new in v2): each institute sets a format such as `SCC/26/0001` (prefix, year, optional department code, running number). It is given on admission or on placement, can be overridden or assigned in bulk, and is unique inside the institute.

### 3.3 Read: finding students

- **Today:** Users, Students lists everyone in the viewer's reach. A HOD sees their department; a teacher sees students on batch pages. Batch rosters list each student.
- **New in v2:** search by student ID, name, phone or the website's ID. Filters for source, batch, fee status and status. A student page with a timeline: joined, paid, placed, attended, tested, certified. Export to CSV. ID card with photo and QR code.

### 3.4 Update: who can change what

| What | Who | How | Today or new |
|---|---|---|---|
| Name, phone, email on the student record | Admin; HOD for own department | Edit on the student page. This changes the institute's copy, never the person's own login. | New in v2. Today institute staff cannot edit a student's details at all. |
| Details sent again by the website | The website's key | Updates the student record only. It can never change an existing login. | New in v2 |
| Own name, photo, mobile, password | The student | Profile page. A new mobile saves only after a code. | Today |
| Departments | Admin; HOD for own department | Student row, Departments | Today |
| Batch | Student asks, HOD approves; or staff place directly | Batch switch request; Add to batch | Today |
| Status (applicant, active, on hold, left, alumni) | Admin; HOD for own department | Student page, with a reason | New in v2 |
| Student ID | Admin | Override, with the old ID kept in history | New in v2 |
| Parent link | Admin | Student row, Link a parent | Today. v2 adds linking by code. |
| Custom fields, guardian, documents | Admin, HOD | Student page | New in v2 |

### 3.5 Delete: three levels, never a silent wipe

| Level | What happens | Who | Today or new |
|---|---|---|---|
| Remove from a batch | The seat is freed and the enrolment ends with a reason. Attendance, marks and invoices stay. | Admin; HOD for own department | **Proposed.** Today staff can add a student to a batch but cannot take one out. |
| Mark as left, or put on hold | The student can no longer open the institute's portal (left), or sees a "paused" notice (on hold). All records stay and the status can be reversed. | Admin; HOD for own department | New in v2 |
| Graduate | Student becomes alumni: keeps certificates and invoices, enrolments in programme courses end. | Admin | Today |
| Erase on request | Name, email, phone and password are anonymised, the KYC row is deleted, roles end, the person is signed out. GST invoices and the consent log are kept, and the website is told. | Admin, through Privacy requests | Today. Telling the website is new. |

A student record is never hard-deleted while invoices exist, because tax law requires the invoice trail.

### 3.6 Credentials (new in v2)

Staff can send a sign-in link, reset a password, sign a student out everywhere, lock and unlock the account, and see sign-in history. A student who came from the website signs in the first time through the "Go to my classes" button, confirms their mobile with a code, and can then sign in to Zinny directly.

## 4. Teachers

### 4.1 How a teacher is set up

1. **Add the person.** Users, Teaching, Add: name, email, role (permanent or visiting faculty), department. A visiting teacher needs an "Access ends" date. An invitation email follows.
2. **Department membership.** This makes the teacher appear under Teaching and available to be put on batches. It grants nothing else.
3. **Assign to a batch.** On the batch, add the teacher. Now they can run and mark that batch's classes, edit its curriculum, set and grade its tests and assignments, and accept its enrolment requests.
4. **Assign to sections.** Inside the batch's plan, each section names the teacher who takes it (see 6.3).
5. **Optionally make them batch incharge.** One person per batch who students see as their point of contact.

### 4.2 Create, change, remove

| Action | Who | Rules | Today or new |
|---|---|---|---|
| Add a teacher | Admin; HOD for own department | Visiting teachers need an end date | Today |
| Bulk add | Admin | CSV with department code | Today |
| Put on a batch, take off a batch | Admin; HOD for own department | A batch always keeps at least one teacher. Sections the removed teacher took are left without a teacher and listed so they can be reassigned. | Today |
| Change role or department | Admin; HOD for teachers in own department | Old role is ended, not deleted | Today |
| End access | Admin; HOD | Ends the role. A visiting teacher's access ends by itself on the date; the HOD is warned 14 days before. | Today |
| Make HOD | Admin | One HOD per department | Today |
| Substitute for one class | Admin; HOD | Another teacher of the department takes a single class; students are told | **Proposed** |
| Leave days | Admin; HOD | Marks days a teacher is away, so their classes show as needing a substitute | **Proposed** |

### 4.3 What a teacher sees and does

- **My timetable:** only the classes they teach, by week and month.
- **Today board:** today's classes with Start class, Take attendance and Mark everyone present.
- **Their batches:** roster, attendance register, curriculum, tests, assignments, polls, results.
- **Grading queue:** short answers and assignments for their batches.
- **Public profile:** photo, headline, bio and subjects, sent to the admin for approval before it shows on the website.
- A teacher cannot create courses or batches, change fees, see finance, or see students outside their batches.

Insights already shows each teacher's load for last, this and next week.

## 5. Departments and courses

### 5.1 Departments

- **Create and edit** (admin): name and a code used in CSV import. Set the HOD.
- The list shows each department's HOD, teacher count and course count.
- A student sees only the courses of their departments.
- Programmes group courses inside a department; graduating a student ends their enrolments in programme courses.

### 5.2 Courses

| Action | Who | Rules |
|---|---|---|
| Create | Admin; HOD for own department | Title, description, department, fee, GST rate (0, 5, 12, 18 or 28 percent). The quick flow creates the course, its first batch, teachers and an optional marketplace listing in one save. |
| Edit | Admin; HOD | Changing the fee affects new orders only |
| Publish | Admin; HOD | Needs at least one open batch |
| Archive | Admin; HOD | Hidden from new students; existing students keep access |
| Delete | Admin; HOD | Refused once any student has enrolled; archive instead |

Statuses: draft, published, archived.

For a direct institute the course fee in Zinny is the reference fee. The website charges the student; Zinny records the order and flags any difference between the amount paid and the fee.

## 6. Curriculum and the teaching plan

Two things are called "sections" today, and they do different jobs. The plan keeps both and, as a proposal, links them.

### 6.1 The course curriculum (what is taught)

Belongs to the course, so every batch of that course shares it.

1. Open the course, Curriculum tab.
2. **Add sections** (for example "Mechanics", "Thermodynamics") and reorder them.
3. **Add lessons** inside a section. Types: video (upload up to 250 MB, or a YouTube or Vimeo link), PDF (up to 50 MB), text, link, live.
4. For each lesson set: required or optional, duration, and when it opens: at enrolment, N days after the batch starts, or on a fixed date.
5. Move lessons up, down or to another section. A lesson with no content is marked "Needs content" and hidden from students.
6. Delete a section or lesson. Students' completed work on it is kept in their history.

Who can edit: admin and HOD anywhere in their reach; a teacher for courses where they teach a batch.

Progress is completed required lessons divided by required lessons. At 100 percent the course is complete and a certificate can issue. Staff can also mark a course complete for work done offline.

### 6.2 The batch's teaching plan (who teaches it, and when)

Belongs to the batch, so two batches of the same course can be taught by different people on different days.

1. Open the batch, Plan.
2. **Add plan sections**, each with a title, a description and **one teacher**, who must already be on the batch.
3. **Set the days** each section is taught, as day numbers of the batch: for example `1-5, 8, 10-12`. Day 1 is the batch's first class date. Dates are worked out from the batch's timings, so moving a class moves the plan with it.
4. **Add a topic per day** ("Day 7: Newton's laws") and, where two sections share a day, each section's own times.
5. Reorder sections, move a section, or copy the whole plan from another batch.
6. Students see the day number, section, teacher and topic on their timetable. Teachers see only their own sections' classes in My timetable.

If a teacher leaves the batch, their sections are left without a teacher and flagged.

### 6.3 Linking the two (proposed)

Today a plan section and a curriculum section are not connected: a teacher is named on the plan, but the lessons do not know which teacher or which days they belong to. Proposed for v2:

- A plan section can point at one or more curriculum sections.
- Lessons can then open by plan day ("open on the day this section starts") in addition to today's three rules.
- The section's teacher gets that section's lessons, tests and assignments in their own work list.
- A coverage view per batch shows planned topics against classes actually held, so a HOD sees who is behind.

### 6.4 What v2 adds to content

Uploads straight to storage that resume if the connection drops; videos converted for smooth streaming; signed links that expire; the viewer's name floating over the video; captions; a shared content library so one video can be used in several courses; recordings of live classes attached as lessons automatically.

## 7. Batches

### 7.1 Create a batch

1. Open the course, Batches, Add.
2. Enter name, start and end dates, seat limit (at least 1), weekly timings (day and time), at least one teacher, and how the class is held: built-in classroom (new in v2) or an outside meeting link.
3. Tick "approval required" if a teacher should accept each student first. It is ticked by default.
4. Save. The weekly timings become dated classes between the start and end dates. Nothing dated is stored, so any change shows at once.

### 7.2 Change a batch

| Action | Who | Rules |
|---|---|---|
| Edit name, dates, timings | Admin; HOD for own department | Every student is told; timetables update by themselves |
| Change the seat limit | Admin; HOD | Cannot go below seats already taken |
| Cancel, move or add a single class | Admin; HOD | Students are told. A teacher cannot do this. |
| Add or remove teachers | Admin; HOD | At least one teacher always |
| Set the incharge | Admin; HOD | One per batch |
| Open, close, archive | Admin; HOD | Closed takes no new students. Archived is hidden. |

Statuses: draft, open, closed, archived.

### 7.3 Seats and clashes

- Seats count students who are active, accepted, or holding an unexpired seat.
- A clash is two batches whose classes overlap.
- **Today** a clash only warns: a student enrolling or switching may continue, staff may "Add anyway", and bulk adds go through and report the count.
- **From the first release a clash stops the action.** A student cannot join, be added to, be switched into, or buy a seat in a batch that clashes with one they are already in. Bulk adds leave clashing students out and list them. A website order that would clash goes to Arrivals, because the student has already paid. Changing a batch's weekly timings is refused if it would create a clash for any student. A single moved or extra class is still allowed and shows in gold. The full rules are in `first-release.md`, section 2a.
- **New in v2:** a waitlist. When a batch is full, the next student waits and is offered the seat when one frees.

### 7.4 Putting students into batches

| Way | Steps | Today or new |
|---|---|---|
| Placement rule from the website | Each website product maps to a course and either a fixed batch, the next open batch with a free seat, or "hold for staff". A full batch sends the student to the waitlist or to Arrivals. | New in v2 |
| Arrivals | Staff see everyone who paid and is not yet placed, and place one or many. A student who already paid is admitted even if the batch is full, and the batch is flagged. | New in v2 |
| Staff add | From the batch or the dashboard, one or up to 200 at once | Today |
| Student picks | In the learner portal: joins at once, or sends a request the teacher, incharge, HOD or admin accepts | Today |
| Switch | Student asks, HOD of the target batch approves; the same enrolment moves and XP follows | Today |

## 8. Running each day

1. **Today board** (dashboard): each class today with its state. Start class, Take attendance, Mark everyone present. Admins and HODs can also cancel or move a class.
2. **Attendance:** joining a class marks the student present, or late after 10 minutes. The teacher corrects the register and locks it; unmarked students become absent. In v2 the built-in classroom marks attendance from real presence.
3. **Alerts:** students below the attendance threshold (75 percent by default) are warned weekly; each HOD gets a department summary.
4. **Announcements** to one or more batches. Extra classes added from the dashboard.
5. **Tests:** built from the department's question pool, with timing and proctoring options; objective questions mark themselves, short answers go to the teacher.
6. **Assignments and polls:** due dates, file hand-ins, late rules, grading with feedback.
7. **Needs you** (dashboard): join requests, Arrivals (new), failed website syncs (new), overdue fees, enquiries, refunds, privacy requests, work to grade.

## 9. Fees

- **From the website:** the order arrives already paid. Zinny records it against the student, course and batch. Whether Zinny or the website issues the GST invoice is a setting per connection.
- **At the desk (today):** Record a fee payment: student, course, amount, mode, reference. A numbered invoice is issued.
- **Invoices (today):** create for any category (course, exam, hostel, library), record payment, cancel, download.
- **New in v2:** fee structures per course or batch, instalment plans, a dues list with reminders, a pay link through the institute's own gateway, concessions, late fees, credit notes, fee reports by batch and by source.

## 10. Finishing

- A course completes at 100 percent of required lessons, or when staff mark it complete.
- The certificate issues automatically unless switched off for the course, with a public verify page.
- Graduate moves a student to alumni.
- Reports: enrolments, transactions, attendance, test scores, progress, enquiries, each limited to what the viewer may see.

## 11. Marketplace listing

Any institute can list. A direct institute lists from the same courses it already runs.

### 11.1 What can be listed

| Listing | What the buyer gets | Needs |
|---|---|---|
| A course | Its recorded lessons, to watch any time | At least one ready video lesson |
| A lecture | One video lesson as its own product | A ready video lesson |
| A live batch seat | A real seat in a running batch, with its classes | A batch that is open, not full, does not need approval, and has not ended. A subscription (seller-only institutes sell recordings). |
| A combo | 2 to 10 courses at one price | Each with ready recorded lessons |

### 11.2 Listing, step by step

1. Open Marketplace, Listings, or the course's Marketplace tab. This needs the right to edit the course: admin, or HOD for their department.
2. Choose what to list and set the title, description and price (at least ₹1). An optional compare-at price shows struck through.
3. The price is before GST. GST is added at checkout at the course's rate, unless the institute has GST off.
4. Save. **New in v2:** an institute's first listing is reviewed by Zinny before it goes live.
5. Pause, relist or remove at any time. A live-seat listing stops by itself when the batch fills, closes or ends, and the page says why.

### 11.3 Offers

- **Discount codes:** a percentage (up to 90) or a fixed amount, for one listing or the whole store (admin only), with optional dates and a use limit. A code cannot take the price below ₹1.
- **Combos** as above.
- **New in v2:** codes paid for by Zinny, and featured shelves chosen by Zinny.

### 11.4 What happens on a sale

1. The buyer pays on Zinny. One cart can hold items from several institutes.
2. **New in v2:** the payment is split. Zinny keeps its commission; the institute's share is held until the refund window closes, then paid on a schedule with a statement.
3. Access appears in the buyer's library at once. A live seat also joins their timetable.
4. The buyer is added to the institute as an Individual Learner. A live-seat buyer appears on the batch roster, marked as from the marketplace.
5. The invoice is in the institute's name.
6. A full refund ends the buyer's access and, in v2, pulls back the institute's share.

### 11.5 What the institute sees

- **Today:** live and paused listings, buyers, total earned and earned this month; seats sold through the marketplace shown apart from its own students; orders in Finance, Sales.
- **New in v2:** payout statements with bank references, a views to cart to purchase funnel, buyer ratings and reviews with replies, questions from buyers, refund requests, Zinny's commission invoices.

### 11.6 What buyers get in v2

Categories and exam tags, filters, free preview lessons, ratings from real buyers, a refund policy with a time window, and correct GST by the buyer's state.

## 12. What v2 adds at this level, in build order

| Stage | Additions |
|---|---|
| 1A Foundation | Student record and student ID in the database; orders that record where they came from and can be marked paid outside Zinny |
| 1B Direct | Website connection, product mapping, placement rules, Arrivals, sign-in handoff, student page with timeline, edit details, status, ID cards, credential tools, remove from a batch (proposed) |
| 1D Marketplace | First-listing review, commission and payouts, reviews, categories, refund requests |
| 1E Classroom and video | Built-in classroom, attendance from presence, recordings as lessons, streaming and protection |
| 1G Completing the suite | Fees and instalments, waitlist, enquiry pipeline, parents, doubts, linking the plan to the curriculum, coverage view, substitute teacher and leave days (the last four proposed) |
