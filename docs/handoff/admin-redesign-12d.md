# Admin redesign, part 12d handoff: Courses

Branch `worktree-agent-a21107090242ddb4c`, from de9b4d7. Spec: `docs/v2/admin-redesign.md` 4.6 and the Part 12 table, row 12d. Screenshots: `docs/handoff/admin-redesign/part12d/` (desktop 1440, and two at 820 for tablet).

## Built

### Course services (`src/server/services/courses.ts`)
- **`duplicateCourse(actor, courseId)`**: needs `course.view` on the course and `course.create` in its department. Makes a draft in the same department with the description, price, GST rate, certificate setting and programme. The title gets " (copy)", then " (copy 2)". Logged as `course.duplicate`.
- **`changeCourseDepartment(actor, courseId, departmentId)`**: needs `course.update` in the course's department and `course.create` in the new one, so a Head of Department moves a course only between departments they head. Refused (`ConflictError`) when the move would leave records under the wrong department:
  - `"has_batches"`: the course has a batch (a batch copies the department, and its teachers must teach in it), or the recorded batch marketplace buyers hold;
  - `"has_orders"`: the course was ordered (invoices and reports name the department);
  - `"in_use"`: a module's record copied the department (see `courseMoveBlockers` below).
  Every refusal says what to do: duplicate the course and move the copy. A moved course leaves its programme, which belongs to the old department. Logged as `course.move` with `from` and `to`.
- **Archive and restore** needed no new service: `updateCourse(actor, id, { status })` already did both under `course.update`. What was missing was the hiding: `listCourses(actor)` now leaves archived courses out by default; `{ status: "archived" }` is the Archived view and `{ status: "all" }` is for Home's dashboard, which must still read an archived course's running batches. `getCourse`, `courseFacts`, search and the reports still read an archived course, and its students keep their seats.
- **`deleteCourse`** now also refuses a course that was ever ordered (`"has_orders"`); before, only enrolments were checked and an order ended in a raw foreign key error. Both refusals say "Archive it instead". It locks the course first and returns the title for the confirmation.
- **`courseFacts(actor, courseId)`**: batches, open batches, students, enrolments and orders, for the header's facts and for deciding whether Delete is offered.

### Course page (`/admin/products/courses/[id]`)
- **Overview is the default tab** (an unknown `?tab=` also falls back to it): a stat strip (Batches, Open for enrolment, Students), "Across this course" with one row per `adminCourseSummary` line, the first four batches with their seats, and Facts and About cards. A module whose `lines` throws is left out and logged; the page still opens.
- **Header**: crumb back to Courses, status badge, facts (department · price + GST · batches · students), Edit course, Publish course (the one primary, only while a draft), and **More**: Duplicate course, Change department, Sell on the marketplace (from the marketplace's summary line), Archive course or Restore course, Delete course. Each shows only to someone the service would let through; Delete only for a course with no enrolments and no orders, behind a confirm dialog with the destructive button.
- **Change department** is a sheet: a course that must stay says why and offers Duplicate course; otherwise it lists only the departments the person may move it to.
- The header grows out of the course's row in the list (`Morph`, `morphName("course", id)`).

### Courses list (`/admin/products/courses`)
- Archived courses leave the list. Once there is one, pills "Courses" and "Archived" appear; a course is opened and restored from Archived. A deleted course is confirmed by name.

### Courses › Polls (`/admin/products/polls`, assignments-polls)
- **`listStaffPolls(actor)`** (`src/modules/assignments-polls/service/polls.ts`): every poll `poll.manage` reaches: the institute for an admin, a department for its Head, and for a teacher the polls set for a batch they teach plus the course-wide polls of those courses. Open polls first, then ones that open later, then closed, newest first. Totals only, never who voted for what.
- The page: poll, who it reaches, course, votes against students reached, leading answer, when, status; pills filter by state; each row opens the course's Polls tab, where polls are still added, closed and deleted.
- Polls joined the Courses menu under Assessments, for `poll.manage`.

### Status words
- `statusTone` gained `course` (Draft, Published, Archived) and `poll` (Opens later, Voting open, Closed). The course's Polls tab now uses the same words; a closed poll was brand green there and is neutral now. A poll says "Voting open" because a bare "Open" is support mode's word, in gold.

### Tests and checks
- New tests: `tests/courses/course-actions.test.ts` (18), `tests/courses/move-blockers.test.ts` (4), `tests/courses/course-page.test.tsx` (6), `tests/assignments-polls/polls-list.test.ts` (5), `tests/assignments-polls/polls-page.test.tsx` (4). Changed: `tests/shell/access-parity.test.ts` (Polls in the guards and new pages tables), `tests/shell/route-map.test.ts` (110 admin pages).
- `npm run typecheck`: clean. `npm run lint`: 0 errors, 1,107 warnings, the same as `tests/ui/lint-baseline.json`. `npm test`: 302 files, 3,563 tests, all passed.
- Clicked through in a browser as the demo Institute Admin: open a course from the list, the More menu, Change department on a course with batches (the reason and Duplicate), Duplicate, Change department on the copy, Archive, the Archived list, Restore, Delete with its confirmation; the Polls list, its pills and a row opening the course's Polls tab. No page errors.

## Not built (and why)
- **Curriculum is not copied by Duplicate.** Lessons, tests, assignments, polls, fee plans and listings belong to modules, and there is no contract for copying them. The confirmation on the copy says so.
- **The other modules' Overview lines.** `docs/plan/contracts.md` reserves `live` 100, `progress` 300 and `fees` 400 on `adminCourseSummary`; only marketplace registers a line today. The Overview draws whatever is registered, so those lines appear as their modules add them.
- **Edit course as a sheet.** 4.6 asks for a sheet; Edit course opens the existing Settings tab.
- **The redesigned All courses list** (search, department filter, next class, seats) is in 4.6 but not in the 12d row. Only the Archived view and the status badge changed.
- **Learner screens** were not touched, so there are no 390 px screenshots.
- **Change department for a course with batches.** Moving the batches, their teachers and every module's records with the course would need each module to take part; it is refused with the reason instead.

## Contracts used / provided
- **Provided:** `ZinnyModule.courseMoveBlockers` (`src/contracts/module.ts`) and `courseMoveBlockers()` (`src/server/registry.ts`), shaped like part 8's `batchDeleteBlockers`. Core services `duplicateCourse`, `changeCourseDepartment`, `courseFacts`, `listCourses` options. Written up in `docs/plan/contracts.md`, "Added in the admin redesign, part 12d (Courses)".
- **Used:** the `adminCourseSummary` and `adminCourseTabs` slots through `visibleSlots`; `statusTone`; the kit's `PageHeader`, `Menu`, `Sheet`, `StatStrip`, `KeyValue`, `Section`, `Meter`, `Morph`.
- **Audit actions added:** `course.duplicate`, `course.move`. `course.delete` now carries the title and department.
- No events emitted or handled. No new tables.

## New packages
None.

## New environment variables
None.

## Requests for other owners
- **assessments, assignments-polls (course-move part), gamification: please review the blockers added to your modules.** `src/modules/<module>/course-move.ts` and one import plus one field in each `index.ts`. These three are outside part 12d's owner list. They are in because without them a course with a test, assignment, poll or challenge could change department while those records kept the old department's copy, leaving the old Head with access and the new Head without. They are their own commit (85e3875), so they can be dropped or replaced; if they are dropped, `changeCourseDepartment` should refuse any course with module records some other way.
- **live-classes, content-progress, payments:** register your `adminCourseSummary` line (`live` 100, `progress` 300, `fees` 400).
- **reports-board:** `src/modules/reports-board/activity.ts` has no label for `course.duplicate`, `course.move` or `course.delete`; they show with the fallback wording.
- **marketplace:** archiving a course does not pause its listings. Decide whether an archived course's listings should stop selling.
- **Ownership file:** `npm run check:ownership` has no entry for this part's agent (see Known issues). `docs/plan/ownership.json` was not edited.

## Known issues
- `npm run check:ownership` fails with `Unknown agent "courses12d"`, as expected for a part with no entry.
- Deleting a course cascades to whatever modules set up for it (lessons, tests, empty batches, listings with no orders). The plan blocks Delete only on enrolments and orders, so there is no per-module check as there is for moving; the confirm dialog names what goes.
- People › Departments counts a department's courses from `listCourses`, so the count no longer includes archived courses.
- The Overview and the More menu both carry "Sell on the marketplace" when the marketplace offers it.
- Files changed outside the usual core set for this part: `src/app/[uni]/admin/actions.ts`, `src/components/status.ts`, `src/contracts/module.ts`, `src/server/registry.ts`, `src/server/services/dashboard.ts`, `src/server/authz/menu.ts`, `docs/plan/contracts.md`, `tests/shell/access-parity.test.ts`, `tests/shell/route-map.test.ts`.
