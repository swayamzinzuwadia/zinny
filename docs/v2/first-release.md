# Zinny v2, first release: direct, done well

The master plan (`README.md`) maps everything Zinny v2 can become. This page is the smaller thing that gets built first. Where the two differ, **this page wins for the first release**; the master plan still describes what comes after.

The rule for the first release: **build only what one real direct institute needs to go live, and nothing that only a later customer would need.**

## 1. What was cut, and why

| Area | Master plan | First release | Why |
|---|---|---|---|
| Foundation | Eight core changes, including web addresses per institute, separate sets of accounts and a brand layer | Three: student record and ID, orders that can be paid outside Zinny, a keyed API | The other five serve white label, marketplace payouts and mobile. Changing how accounts work is the riskiest change in the plan and no direct institute needs it. |
| Ways a website connects | API, payment gateway listener, CSV, later Zapier | The API and CSV. | One good door first. |
| API | Students, orders, refunds, catalogue, sign-in link, progress read-back, enquiries, events feed | Four calls: send a student, send an order, list courses, get a sign-in link | These four are the whole direct flow. |
| Messages back to the website | Thirteen kinds, signed and retried | None | The website already knows what it sold. Added when an institute asks. |
| Matching courses | Type the website's product ID, pick a course, pick a placement rule, pick a full-batch rule, map extra fields | A course appears by itself the first time one is bought. Pick "Put in this batch" or "Ask me each time". | Nothing to type, two choices. |
| Placement | Fixed batch, next open batch, hold for staff; waitlist | This batch, or ask me. A full batch means ask me. | Arrivals already covers every unusual case. |
| Student status | Applicant, active, on hold, left, alumni | Active, left, alumni | Two of the five were guesses. |
| Student details | Custom field builder, documents, timeline engine | Fixed fields (guardian, school, city) plus whatever the website sent, shown as it came. A plain list of what happened. | A field builder is a product of its own. |
| Credential tools | Send link, reset password, sign out everywhere, lock, unlock, history | Send a sign-in link; sign out everywhere | A link covers a forgotten password. |
| Test mode | A separate sandbox institute per customer | A test key: Zinny checks the call and says what would happen, and saves nothing | No second institute to manage. |
| Checking the connection | Sync monitor, duplicates merge, reconciliation tool, Integration desk board | One page with plain sentences about what arrived, and a count for the month | Problems show up in Arrivals anyway. |
| Curriculum and plan | Link plan sections to curriculum sections, coverage view, substitute teacher, leave days | Rename only: curriculum sections become **Chapters**, plan sections become **Subjects** | The confusion was two things sharing one name. A rename fixes it with no new data. |
| Agents | Eight standing agents and ten builders in parallel | Three builders in a row, each reviewed and tested before the next starts | Less to coordinate and to watch. |

Of the five proposals in `management.md`, one stays: **removing a student from a batch**. The other four are dropped from the first release.

## 2. What gets built: three steps

Each step ends with all tests passing, an independent review, and a short demo for approval.

### Step 1: the base

- A student record per institute: student ID, the institute's own copy of name and contact, where the student came from, the website's ID, status, guardian, school, city, and whatever else the website sent.
- Student ID with a format per institute (prefix, year, running number), given when the record is created.
- Orders record where they came from and can be marked as already paid outside Zinny.
- API keys per institute (live and test), stored hashed, and a small kit for keyed API routes.
- A sign-in that comes from the website is limited to that institute.
- **The seat rules become firm** (section 2a below): no student in two batches whose classes clash.
- Repairs that make later work safe: the ownership check, the stale rules in `CLAUDE.md` and `docs/plan/`.

### 2a. Seat rules

Today a clash only warns, and the student or the staff member can press "Enrol anyway". From the first release a clash stops the action.

| Rule | What happens |
|---|---|
| One seat per course | A student holds one live seat in a course at a time. (Today's rule, kept.) |
| Never over the seat limit | A full batch takes nobody else. (Today's rule, kept.) |
| **No two batches at the same time** | A student cannot join, be added to, be switched into, or buy a seat in a batch whose weekly classes overlap a batch they are already in. This holds for the student, for staff, for bulk add and import, for website orders and for marketplace live seats. There is no "anyway" button. |

How each way in behaves when there is a clash:

- **Student picks a batch, or asks to switch:** the batch is shown as "Clashes with *Physics, Morning*" and cannot be chosen.
- **Staff add one student:** refused, with the clashing batch named.
- **Bulk add and CSV import:** students who would clash are left out and listed; everyone else is added.
- **Website order:** the student has already paid, so nothing is refused. They go to Arrivals with the reason, and staff choose a batch that does not clash.
- **Marketplace live seat:** the seat cannot be added to the cart; the page says which batch it clashes with. Recorded courses are never affected.

Changes made later by staff:

- **Changing a batch's weekly timings** is refused if it would put any student in two classes at once. The page lists those students, so staff can move them or pick another time.
- **Moving one class or adding an extra class** is allowed. A one-off overlap is shown in gold on the timetable, as today.

Students who are already in two clashing batches when this ships stay where they are and are flagged on both batches for staff to sort out. Nobody is removed automatically.

### Step 2: the website connection

- The four API calls.
- Settings, Website connection: make a key, see what arrived in plain sentences, copy the "Go to my classes" button.
- Courses on your website: each appears when first bought; choose a batch or "Ask me each time".
- Arrivals: everyone who paid and has no seat, with the suggested batch, one-tap placing, and "Place all". A student waits here when the batch is full, the amount differs from the fee, the course is not matched, or the batch would clash with one they are already in.
- The student's first visit: confirm mobile, read the privacy notice, in.
- CSV import gains the website's ID and order columns, for loading earlier students.

### Step 3: managing students

- Students list: search by name, mobile or student ID; filters for where they came from, waiting for a seat, fees due.
- Student page: the ID header, details, attendance, fees, what has happened.
- Edit details, send a sign-in link, move batch, remove from a batch, mark as left.
- Student ID format in Settings.
- The rename: Chapters and Subjects.

## 3. What does not change

Courses, batches, timetable, teachers, curriculum, tests, assignments, attendance, certificates, fees at the desk, invoices, the website builder, the marketplace as it is today, the Zinny team panel, and every screen's look. All 1,969 existing tests keep passing.

## 4. What waits, in order

1. Fees: instalments and a dues list. **Built** (`docs/handoff/v2-fees.md`): every fee rule is data the Super Admin edits in `/platform/fees`.
2. White label on the shared platform: web addresses, private accounts, brand. **Planned** (`.claude/agents/v2-white-label.md`, seven parts; file map in `docs/v2/white-label-touch-points.md`).
3. Marketplace money: commission and payouts.
4. Plans enforced and institutes paying Zinny online.
5. Built-in live classroom and the video pipeline.
6. Mobile apps.
7. Dedicated installations, when a customer asks for one.

Nothing in the first release blocks any of these. Each is added on top; the master plan says how.

## 5. The screens

v1 already has its own look: the green board with the day drawn on it, seats shown as dots, gold for whatever needs attention, pill buttons, Lexend. The new screens use those same parts and add nothing foreign.

### Five rules

1. **The board says the one thing that matters.** Every new page opens with a green board holding one sentence a person could say out loud: "3 students are waiting for a seat."
2. **Seats are dots, and the student's seat is gold.** When placing a student, the batch's seat map shows the exact seat they would take.
3. **Sentences, not logs.** What arrived from the website is written as a person would tell it: "Riya Shah signed up and paid ₹18,000. Placed in JEE Main 2027, Morning."
4. **Gold only for what needs a person.** A new course to match, a fee that differs, a full batch. Never decoration.
5. **Nothing to type that Zinny can already know.** Courses appear by themselves; the suggested batch is already chosen; one button places everyone.

Motion follows v1: a student's row grows into their page and shrinks back; a placed student's gold seat settles into green.

### Mock-ups

Built with v1's own colours and type (`ui/mockups.py` regenerates them).

| Screen | File | What to notice |
|---|---|---|
| Arrivals | `ui/1-arrivals.png` | The gold seat; the reason on each gold card; "Place all 3 where suggested" |
| Student page | `ui/2-student.png` | The header is the ID card; the line shows where the student is in their journey |
| Website connection | `ui/3-website.png` | A line between the website and Zinny with a live dot; three steps; courses that match themselves |
| Students list | `ui/4-students.png` | Student ID under each name; where they came from; the last eight classes as dots |
| First visit, on a phone | `ui/5-first-visit.png` | The institute's name first; the first class shown before any form |

## 6. Hosting

Unchanged from `infrastructure.md`: Supabase and Vercel now, AWS later.
