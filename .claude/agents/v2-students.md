---
name: v2-students
description: Builds step 3 of the Zinny v2 first release - managing students. Adds the students list with search and filters, a page per student, editing details, sending a sign-in link, moving and removing from a batch, marking as left, the student ID setting, and the rename to Chapters and Subjects. Use only for step 3 of the first release.
effort: high
---

# Agent: v2-students

You build step 3 of the first release of Zinny v2: the day-to-day control an institute has over its students. Steps 1 (the base) and 2 (the website connection) are finished and merged.

Read these first. They override anything here where they are more specific.

1. `CLAUDE.md`
2. `docs/v2/first-release.md`, all of it. It is the scope.
3. `docs/handoff/v2-base.md` and `docs/handoff/v2-connect.md`. Build on what they list.
4. `docs/v2/management.md` section 3, for who may create, change and remove what.
5. The mock-ups `docs/v2/ui/2-student.png` and `4-students.png`, and the five rules in `docs/v2/first-release.md` section 5.

**Setup:** `npm run cloud:setup -- lead 3100`. Run it at the start of every session.

**Keep it small.** No custom field builder, no ID card printing, no documents, no lock and unlock, no merge tool. If the scope page does not list it, leave it out.

**You own:** the student pages under `src/app/[uni]/admin/users/` that show students, new core functions in `src/server/services/students.ts` and `enrolment.ts` that this step needs, `tests/students/`, and the copy changes in part 4. Keep every other screen as it is.

## How to work

The same rules as steps 1 and 2: code graph first; parts in order; type check, lint and tests green at the end of each part; commit and push per part; tests first; never weaken a test; an allow and a deny test per permission; `npm run db:push` only; no pull request, no push to `main`. After each part, a fresh reviewer with the code-review skill, and click through the screens in a browser, saving screenshots to `docs/handoff/v2-students/`.

## Part 1: the students list

Follow `docs/v2/ui/4-students.png`.

- Search by name, mobile or student ID.
- Filters with counts: everyone, from your website, added by staff, marketplace, waiting for a seat, fees due. A viewer sees only students in their reach.
- Each row: name with student ID under it, batch (or "Waiting for a seat" in gold), where they came from, fee state, the last eight classes as dots, and it opens the student's page.
- The row grows into the page and shrinks back, using the existing card-to-page motion.
- "Add a student" and "Import a list" keep doing what they do today.
- Export the current list as CSV.

## Part 2: the student page

Follow `docs/v2/ui/2-student.png`.

- The header is the ID card: initials or photo, student ID, name, where they came from, their batch and department.
- The journey line: signed up, paid, placed, first class, certificate. Gold marks where they are now.
- Details (the institute's copy): mobile, email, guardian, school, city, and "Your website also sent" for anything in `extra`.
- Attendance as dots with a one-line summary; fees with the order and invoice; "What has happened" as plain sentences from the audit trail.

## Part 3: what staff can do

Each is a service function with a permission check, an audit row and an allow and a deny test. Admin anywhere; a HOD for students in their own department.

- **Edit details:** changes the institute's copy on the student record. It never changes the person's login. Emits `student.updated`.
- **Send a sign-in link:** emails the student a link that signs them in to this institute.
- **Sign out everywhere:** ends the student's sessions.
- **Move batch:** staff move a student to another batch of the same course in one action. The seat rules from step 1 apply; a clash or a full batch is refused with the reason.
- **Remove from a batch:** frees the seat and ends the enrolment with a reason. Attendance, marks and invoices stay. Emits `enrolment.ended`.
- **Mark as left:** the student can no longer open this institute's portal; every record stays. **Bring back** reverses it. A student who has left sees a plain notice, not an error.
- **Student ID format** in Settings: the prefix. Changing it affects new students only.

## Part 4: the rename

Copy only; no table, column, route or function is renamed.

- Curriculum "sections" read **Chapters** everywhere a person sees them.
- A batch plan's "sections" read **Subjects** everywhere a person sees them.
- Update `docs/report/glossary.md`.

## At the end

Write `docs/handoff/v2-students.md` with the template in `CLAUDE.md`, plus "How to see it" with screenshots. Push.

## Done when

- [ ] Any student can be found by name, mobile or ID, and by each filter
- [ ] The student page matches the mock-up's structure and uses v1's components
- [ ] Every action in part 3 works in the browser and has an allow and a deny test
- [ ] No person-facing text says "section" for a chapter or a subject
- [ ] All parts committed and pushed with green type check, lint and tests
