# Admin redesign, part 8 handoff: Live classes workspace, class page, attendance, recordings, holidays and settings

Lane B, branch `wt/lane-b`, from 738c0e1 (parts 1 to 7 and 9). Spec: `docs/v2/admin-redesign.md` Part 8, 4.4, 4.1, 4.13, 4.15, 6.6 to 6.13, appendix A.

Every class job now lives in Live classes: a batch's workspace, a class's page, attendance across batches, class recordings, changes and holidays, and the area's settings. The old batch and register addresses redirect.

## Built

**Core** (`src/server/services/`, `src/db/schema.ts`)
- **`holidays` table** (id, university_id, starts_on, ends_on, note, created_by, created_at; check `ends_on >= starts_on`; index on university and start) and **`session_overrides.holiday_id`** (references `holidays`, on delete set null; indexed). Row-level security applies by `university_id`. No backfill: no row means no holiday.
- **`holidays.ts`**: `previewHoliday`, `addHoliday`, `removeHoliday` (exported from `@/server/core`), plus `instituteChanges` and `holidayChoices` for the page.
  - Input: one date or a range (today or later, at most 31 days), a reason (2 to 200 characters), and which batches: every batch the person may change, chosen departments, or chosen batches.
  - Every usual class on those days is called off: one cancel per batch and date (a cancel takes the day's classes), carrying `holiday_id`. Days already cancelled or moved, and days with a class that has ended, stay as they are; the preview lists them with the reason.
  - `addHoliday` is one transaction: every batch's change lock first (in id order), then the same computation as the preview, so the preview's count equals the cancels made. `assertCan(batch.update)` on each batch (chosen batches out of reach refuse the whole holiday, nothing written), one `timetable.changed` notification per batch (each student told once per batch however many days), an audit row per batch (`batch.override` with `holidayId`) and one `holiday.add`.
  - Take back one change of a holiday: the existing `removeSessionChange`. Take back the whole holiday: `removeHoliday` undoes each cancel whose day hasn't ended (students told once per batch), keeps the rest, and deletes the holiday once nothing of it stands; `holiday.remove` audit.
  - `instituteChanges(actor)`: every standing change across the batches in `batch.update` reach (latest per date and every extra class), upcoming first, then the rest newest first, with who made it, whether it can be taken back and why not; and the holidays with how many of their cancels stand. Refuses faculty and students (no department reach).
- **`teacherClashes(actor, { batchId? })`** (batches.ts, exported from core): a current teacher of two batches in `batch.view` reach whose weekly timings overlap on days both still meet, or whose one-off class lands on the other's class from today. Warning only (rule 13 covers students; appendix B 19). Pairs in a fixed order (course, batch).
- **One-off classes overlap and are noted**: `addSessionOverride` returns `overlaps` (the batch's students with another class in another course at the moved or extra class's time) from `oneOffOverlapsTx`; `overlapNote()` turns it into the message's sentence ("Student A has another class then (Physics, Afternoon); their timetable marks it."). Never refused.
- **Per-day timings**: `slotsFrom` in `src/app/[uni]/admin/actions.ts` reads each ticked day's own `start<d>`/`end<d>` (falling back to one `startTime`/`endTime`). `updateBatchAction` now saves only the fields its form sends, so Settings, Change timings and the link sheet each change their part; a timing or date change that clashes is refused by `updateBatch` with code `"clash"` as before.
- **Teacher fixes (4.4)**:
  - `addFacultyTx`: a person whose department role is visiting is added as visiting with an end date (at most their department access), whatever the form posted. `addFacultyAction` takes `role` and `endsOn` from the Add a teacher sheet.
  - `teacherLeavesBatchTx` (batches.ts): locks the batch, refuses the last current teacher (`ConflictError` `"last_teacher"`), and clears that person's sections. Used by `removeFaculty` and by `revokeRole` (one line in `src/server/services/users.ts`, see Requests).
- **Workspace reads**: `batchStudents` (seat id for Move and Remove, the institute's own name for the student, student ID, how they came: website, staff, import, joining code, marketplace), `deleteBatch` (`batch.delete`; refuses a batch any seat, request or order ever pointed at: archive it instead).
- Moved into `src/components/batch/`: `batch-calendar` (now takes `dayHref` so a month day opens the Change a class sheet, and keeps the page's own parameters), `plan-tab`, `timetable-tab` (takes the workspace's `base`; its filters stay on `?tab=schedule`), `add-student-form`, `change-row`, `timetable-rows`, `print-button`, `plan-actions` (revalidates Live classes).

**Live classes pages** (`src/app/[uni]/admin/live/`)
- **Batch workspace** `batches/[id]`: crumbs "Live classes / Batches / course", the batch name with its state badge (Upcoming, Running, Full, Enrolment closed, Ended, Archived from `statusTone`), facts (days and times, dates, incharge, link). Change a class and Edit batch (secondary), **Add students** (the one primary), More (Copy a plan, Close or Open enrolment, Archive batch, Delete batch only with no students; each with a confirm dialog). Stat strip: seats, attendance %, below the threshold, next class. Tabs:
  - Overview: today's class, the next 7 days as an agenda (cancelled and moved days struck through), notices (students in two classes at once, teachers booked twice, asked for a seat), the teachers, and modules' `adminBatchSections`.
  - Schedule: weekly timings (Change timings sheet, per day), the month calendar (a day opens "Cancel classes on 12 Dec / Move classes on 12 Dec / Add an extra class on 12 Dec"), changes that stand with Take back or Cancel this class, the dated timetable with print and CSV.
  - Students: asked for a seat and asked to switch on top, then the roster (student ID, how they came, attendance %, seat state, since) with **Move to another batch** and **Remove from batch** in each row's More, as sheets.
  - Plan: `PlanTab`. Attendance: the old batch attendance page's body (`BatchAttendanceBody`), on DataTables, no threshold form. Settings (Settings template, narrow): details (name, enrolment, class link `#batch-link`, approval), seats, teachers (`#teachers`, Add a teacher sheet, Remove while more than one), incharge, Archive and Delete.
  - Sheets in the address: `change-class`, `add-students`, `edit-timings`, `batch-link`, `add-teacher`, `move-student`, `remove-student`.
  - `batches/[id]/timetable.csv`: the dated timetable CSV.
- **Class page** `classes/[batchId]/[date]?start=HH:MM`: title "Thu 4 Dec · 9–11 am", badges Live now or Opening, Extra, Moved, Locked; facts Day N · topic · teachers. Start class (gold only while live), **Change this class** (any date: cancel, move, extra, take back, cancel a moved class). Register with Mark the rest present; side panel: join window, links (own link, copy the join link, class recording), Lock or Unlock, What happened (started, marked, locked). Two classes that day: a Segmented switcher. A cancelled or moved date shows why, with Change this class (to take it back) and the way to its new day. `classes/[batchId]/[date]/start` is Start class.
- **Attendance** `attendance`: stat strip (attendance, classes recorded and not, below the threshold, registers not locked), Latest registers (ended in the last 14 days), Below the threshold (the weekly alert's list), Batches ranked, the attendance report inline (dates and batch filters, paged, Download CSV via `attendance/attendance.csv`), alerts this week (`live_alerts`). **Send alerts now** for the Institute Admin (`sendAlertsNow`, live.manage across the institute, then `sendWeeklyAlerts` with `force`). Faculty see their own batches.
- **Class recordings** `recordings`: ended classes of the last 30 days, newest first, filters batch, teacher, Missing only; the recording link edited in the row (`updateSessionLinks`) for people who run the class, a link for others. A new read, `classRecordings`, of `live_sessions.recording_url`.
- **Changes and holidays** `changes`: holidays (Take back holiday) and changes to come and gone by (Take back, Cancel this class, Open the batch's schedule). **Add a holiday** sheet: dates and reason, which batches, Preview (a GET form in the address, worked out by `previewHoliday`), then Confirm. Back to the page with what was done.
- **Settings** `settings`: the attendance threshold (Institute Admin saves; the Board reads it), the fixed rules as facts (from `time.ts`), and a link to Notifications. **Its only home**: the batch attendance form is gone, and the Settings hub's card now only points here.
- **Redirect stubs** (`src/app/[uni]/admin/products/batches/[id]/`): the batch page (tabs mapped: timetable → schedule, plan → plan; week, month, filters kept), `attendance` → `?tab=attendance`, `attendance/[date]` → the class page keeping `?start=` (and `notice`), `timetable.csv` → 308 keeping the query, and `attendance/[date]/start` (POST) → **308** to the new start route (a 308 keeps the POST and its form). All built with `hrefs()`, so an institute's own address gets the short path.

**Elsewhere**
- `AREAS` Live classes (`src/server/authz/menu.ts`): Today, Timetable, Batches (now also owns `/live/classes`), Attendance (`attendance.view`), Class recordings (`attendance.view`), Changes and holidays (`batch.update` at department reach or wider), Settings (`attendance.view` across the institute). So faculty get no Changes and holidays or Settings, a HOD no Settings, the Board Settings read only (4.1).
- Create: **Add a holiday** (`/live/changes?sheet=add-holiday`, `batch.update` at department reach).
- Today: Needs attention has "Farah is booked in two classes at once" rows (`teacherClashes`), with Change a teacher for people who change the batch; its rows open the workspace (`?tab=settings#batch-link`, `#teachers`, `?tab=attendance`) and class pages.
- Live classes › Batches: rows open the workspace; the row's quick action is **Change link** (or Set link), which opens the workspace with the link sheet; More has See classes this week, See attendance, Open its schedule.
- Timetable: chips open class pages; Month opens today's month from this week (it opened the month of the week's Monday, so on 6 Dec it showed November).
- Course page: **Batches is a short list** (name, days and times, start, seats as a Meter) whose rows grow into the workspace; New batch opens Live classes › Batches' sheet with the course picked. The "Add a batch" form, seat forms and the module's Live classes tab are gone (`adminCourseTabs` live entry and `CourseLiveTab` removed; `courseLive` stays).
- Links: `src/modules/live-classes/links.ts` builds every admin link from the admin root as `hrefs(uni).app("/admin")` gives it (a bare slug still works). The Live classes pages, Today, Home's Today list, the batch section, the today board's blocks and search's batch hits use the new addresses.
- Demo seed: a holiday ("Founders' day") on the Friday three weeks ahead, through `addHoliday` as Asha.

## Not built (and why)
- **Fee state on the roster**: fees are the payments module's data; a core-and-live-classes page may not read them (rule 6). Needs a slot or contract (request 3).
- **Holidays as full-day bands on the Timetable** and **clicking an empty slot to add an extra class**: the Timetable is unchanged apart from Month; a holiday shows as its cancelled classes (struck through). Small follow-up.
- **"Add a holiday" on Today's board**: Create and Changes and holidays have it; Today's board keeps its two buttons.

## Contracts used / provided
- New core API: `previewHoliday`, `addHoliday`, `removeHoliday`, `teacherClashes` (types `HolidayInput`, `HolidayPreview`, `HolidayScope`, `TeacherClash`), and (build check) `annotateWithPlansTx`, listed in `tests/core/core-api.test.ts`.
- **New contract (build check): the `batchDeleteBlockers` module field** (`src/contracts/module.ts`, `batchDeleteBlockers()` in `src/server/registry.ts`, documented in `docs/plan/contracts.md` section 8, "Added in the admin redesign, part 8"). `deleteBatch` asks each module, inside its transaction after locking the batch, why the batch can't go; any reason refuses with `ConflictError` `"in_use"` ("This batch can't be deleted: it is listed on the marketplace and it has its own fee plan. Archive it instead."). Implemented by marketplace (listing), payments (fee plan), assessments (test set for it, attempts in it), assignments-polls (assignment or poll set for it, work in it) and gamification (challenge for it), each in its module's `batch-delete.ts`.
- New core table `holidays`; column `session_overrides.holiday_id`. No migration (db:push).
- Notification kind used: `timetable.changed` (one per batch per holiday or take-back).
- Slots: `adminCourseTabs` entry `live` removed (appendix A); `adminBatchSections` still drawn on the workspace's Overview.
- Core used: `instituteBatches`, `moveStudentToBatch`, `removeFromBatch` (each calls `firmClashesTx` in its own transaction), `addSessionOverride`, `removeSessionChange`, `cancelMovedClass`, `updateBatch`, `setSeatLimit`, `assignFaculty`, `removeFaculty`, `getBatchPlan`, `listEnrolmentRequests`, `listSwitchRequests`, `studentsToAdd`, `addStudentToBatch`, `teachersForDepartment`.
- live-classes module: `instituteAttendance`, `classRecordings` (overview.ts), `sendAlertsNow` (jobs.ts), components `batch-attendance`, `change-class-sheet`, `holiday-sheet`, `workspace-sheets`, `day-timings` (shared with New batch), `copy-link`; `day-label.ts`.

## New packages
None.

## New environment variables
None.

## Requests for other owners
1. **Part 12 (lane d), `src/server/services/users.ts`**: one line and one import were added to `revokeRole` (`teacherLeavesBatchTx` before revoking a batch teacher) so People's Remove role keeps a batch's last teacher (4.4's bug fix). Keep it when merging.
2. **Part 12 (lane d), `src/app/[uni]/admin/settings/page.tsx`**: the threshold form there became a card pointing to Live classes › Settings (the threshold's one home, 4.13). Keep it when merging, or drop the card.
3. **Payments**: a way for the workspace's roster to show each student's fee state (a slot or a core read), as 4.4 asks.
4. **Marketplace (part 7) and People (part 12)**: their links to `/admin/products/batches/<id>` (marketplace overview and listing pages, the student page) still work through the 308; point them at `/admin/live/batches/<id>` when next touched. `notifications-delivery/kinds.ts` links `timetable.changed` to the old address too.
5. **Integrator**: `docs/plan/contracts.md` still lists live-classes' `adminCourseTabs` `live` entry; it is gone. New core table `holidays` and column `session_overrides.holiday_id` need the migration.

## Known issues
- `npm run check:ownership` doesn't know the lane agent `lead-b` ("Unknown agent"), as for the earlier parts; nothing was checked by it.
- Set a link for one class puts the link on the day's first class when a batch meets twice that day (the sheet says so; the other is set from its page).
- Turbopack dev once kept a stale chunk that put `live-classes/jobs.ts` into a cycle ("Cannot access 'jobs' before initialization") after `actions.ts` imported it; the import is now inside Send alerts now's action (dynamic), and a fresh `.next/dev` showed no error.
- The workspace's Schedule tab is long for a long batch: the dated timetable lists every class day (as the old Timetable tab did).
- `tests/notifications-delivery/delivery.test.ts`'s quiet-hours retry test can fail at some times of day (see Results).
- Full-page screenshots draw month-calendar days outside the month (opacity 45%) in cyan in headless Chromium; the page itself shows them faded.

## Fixes from the build check

Rules and data (each with a test that fails without the fix):
- **R1 Send alerts now, run twice at once**: `sendWeeklyAlerts` takes a transaction-scoped advisory lock per institute (`live_alerts:<uni>`) and writes each `live_alerts` row first (`onConflictDoNothing().returning()`), telling the person only when the row came back. Test: five runs at once (the job and four Send alerts now) give exactly one alert per student and one summary per HOD (`tests/live-classes/overview.test.ts`).
- **R2 Deleting a batch someone asked to switch into or out of**: `deleteBatch` counts `batch_switch_requests` (from or to) and refuses with `ConflictError` `"has_requests"` ("… Archive it instead.") instead of a raw key error. Deny test.
- **R3 Deleting a batch other modules hang on**: the `batchDeleteBlockers` contract above; core reads no module table. Tests: a batch with a marketplace listing, with a fee plan, and with both is refused with their reasons and nothing is deleted (batches, listings and plans all still there); a truly empty batch still deletes.
- **R4 Holiday input reached SQL first**: `addHoliday` runs `checkInput` before any batch query; a bad date, a batch or department id that isn't a uuid, a missing scope or reason are `ValidationError`s ("One of the batches picked doesn't exist. Pick them again from the list."). Test.
- **R5 One-off classes on holiday days**: the preview's untouched list now names extra classes on those days ("An extra class that day (2 pm–3 pm) stays; change it on its own") and classes moved onto them ("Moved here from Fri, 27 Dec (2 pm–4 pm): it stays; change it on its own"), marked `oneOff`; the sheet shows them as their own line (and no longer lowercases "Sat, 28 Dec" in "Already moved to …"). Test: the preview lists both, and after the holiday both still stand.
- **R6 Tests added**: removing the last two teachers at once (`removeFaculty` and People's `revokeRole` in parallel: exactly one refused with `last_teacher`, one teacher left); a 31-day holiday allowed, 32 refused; taking a holiday back keeps a class moved by hand off one of its days.

Screens (checked in the browser, see below):
- **S1** The class page reads "Day 20 · Regression · Hema Head": `register()` (and every class reference in `staff.ts`) annotates the class with the batch's plan through the new core export `annotateWithPlansTx`. Test.
- **S2** A teacher-clash notice prints the other batch's times: `teacherClashes(actor, { batchId })` computes the clash from the narrowed batch's side, and the notice reads "Also teaches Data Analytics, Weekday morning, which meets Mon 9 am–11 am, … over this batch's classes." Test.
- **S3** "Change a teacher" (a link to the Settings tab's teachers) only for people who staff the batch; others read "Ask your HOD to change a teacher if it is a mistake."
- **S4** The stat strip loads its summary on every tab (seats, attendance %, below the threshold, next class): the same four on all six tabs.
- **S5** `statusTone` has a `seat` kind (Active brand, **Paying now gold**, Accepted, not paid info, Completed neutral); `GOLD_USES` adds `seat.held`; the roster uses it. `tests/ui/status-tone.test.ts` updated.
- **S6** Extra and Moved on the workspace agenda, the class page and the Changes column, and "Enrolment closed" / "Archived" on the course page's batch list, come from `statusTone` (`class` and `batch` kinds).
- **S7** Sheets with nothing to submit show the reason and only Close: Move to another batch with no open batch, Add a teacher with nobody left, Add students to a full batch, Set a link for one class with no batch. jsdom tests (`tests/live-classes/workspace-sheets.test.tsx`).
- **S8** Roster row menus read "More actions for Arjun Singh" (`rowLabel`).
- **S9** Header buttons that open sheets (Add students, Change a class, Change this class, Add a holiday) are the kit's new `SheetButton` (`src/components/sheet.tsx`: a `SheetLink` drawn as a button), so the sheet grows out of the button and folds back into it.
- **S10** Old `?week=` / `?month=` batch links without a tab land on `?tab=schedule` with the calendar. Test.
- **S11** Next class reads "7 Dec, 10 am" (no weekday; the full day in its tooltip) and wraps on a phone; the workspace's and class page's facts wrap on a phone (`PageHeader`'s new opt-in `wrapFacts`), and the agenda's topics and notes wrap below 640 px. Checked at 1024, 1280 and 390: nothing cut.
- **S12** The holidays column says "Classes off". A HOD (or faculty) on a Live classes page they can't open (Settings, Changes and holidays) no longer gets Today highlighted: such pages are given to them as hidden pages (`claimWhenDenied` in `src/server/authz/menu.ts`), so the address reads as itself, and the page keeps its calm refusal. Test with `locate()`.
- **S13** Create has **Set a link for one class** (`batch.update`): a sheet on Live classes › Today (`?sheet=class-link`, `batch=<id>` preselects) with the batch, the day (DateField) and the link, saved by `setClassLinkAction` through `updateSessionLinks` (which checks `live.manage` on the batch first). A day the batch doesn't meet, a cancelled or moved day, a bad day and a missing or non-https link each say what to do. Create now has 11 items for the Institute Admin; `tests/shell/create-menu.test.tsx` updated. Click count from anywhere: **2** (Create, the item).

Results after the fixes: `npm test` (whole suite) 290 files, **3447 tests, all passed** (the notifications-delivery quiet-hours test passed this time; nothing changed there). `npx tsx scripts/gen-registry.ts && npm run typecheck` clean; `npm run lint` 0 errors, 1119 warnings (baseline unchanged).

Browser check (`npm run dev` on 3102, session script `p8fix/check.cjs`): asha at 1024, 1280 and 390; hema at 1280 and 390; farah at 1280 and 390. Every page 200, no error overlay, 0 px sideways scroll. Retaken screenshots in `docs/handoff/admin-redesign/part8/`: `admin-{class-past,workspace-overview,workspace-students,changes}-{1024,1280,390}.png`, `admin-settings-1280.png`, `admin-sheet-{add-students,move-student,add-teacher,class-link}-1280.png`, `hod-{settings,workspace-overview}-1280.png`, `hod-settings-390.png`, `faculty-{class-past,workspace-overview}-{1280,390}.png`.

## Done when: click counts
Counted in the browser (asha@demo.edu, 1280, `npm run dev`), as part 6 counted: each click that moves you, up to the form or page where the job is done (typing and the final Save or Confirm not counted). Script: the session's `p8/flows.cjs`; screenshots `flow-*.png`.

| Job | Path | Clicks |
|---|---|---|
| Open a past register | From Home: Live classes on the rail (Today), Attendance in the page column, the class in Latest registers (any class ended in the last 14 days) → its class page with the register | **3** |
| Change a batch's link | From Home: Live classes, Batches, the row's **Change link** → the workspace with the Class link sheet open | **3** |
| Cancel next Friday's class from the Timetable | Next week, Friday's class (its page), **Change this class** → the sheet open on "Cancel classes on Fri 11 Dec" | **3** |
| Set a link for a class 3 weeks away | From anywhere: **Create**, **Set a link for one class** → the sheet (batch, day, link) open on Live classes › Today; pick the batch and 28 Dec, paste, Save (build check) | **2** (was 4 from another area) |

The threshold has one home: Live classes › Settings. The batch attendance page's form is gone, and the Settings hub only points there.

## Tests
- New `tests/live-classes/workspace.test.ts` (21):
  - Holidays: the preview's count equals the cancels made (5 classes in 3 batches, one cancel per batch and date), one `timetable.changed` per student per batch, nothing left to cancel the second time; take back one change, then the whole holiday (4 restored in 3 batches, each batch's students told once more, holiday row gone); `batch.update` per batch (a HOD's "every batch" is their department; naming another department's batch refuses the whole holiday and writes nothing; faculty and students refused; the admin for chosen departments; another HOD can't take it back); days already moved stay ("Already moved to Sat, 28 Dec"); days gone by, reversed ranges, more than 31 days and no reason refused; `instituteChanges` upcoming first with holidays, a HOD's own department only, faculty and students refused; **isolation test for `holidays`**; the add and take-back actions (redirect with the message; a refusal stays in the sheet).
  - Rule 13: a one-off class overlapping a student's other class is saved and noted (service `overlaps`, and the action's message); a per-day timing change through `updateBatchAction`'s per-day fields that clashes is refused with code `"clash"` (service and action), and one that clashes with nobody saves each day's own times; the roster's Move refused into a clashing batch, allowed into a free one; Remove refused for faculty, allowed for the HOD.
  - Teachers: a visiting teacher added from the workspace keeps the end date picked; one posted as permanent stays visiting until their access ends; the last teacher can't be removed from the batch's Settings or through People's Remove role (`revokeRole`), and can once a second teacher is on; `teacherClashes` finds Farah in two Wednesday classes, narrowed to one batch, nothing for a student.
  - Pages: Send alerts now (admin allowed; HOD and Board refused); Attendance and Class recordings in reach (nothing for a student); delete a batch (faculty refused, a batch with a student refused, an empty one deleted by the HOD).
  - The shell: Live classes' seven pages in order; pages by role (admin all, HOD no Settings, faculty no Changes and holidays or Settings, Board Settings but no Changes); Create's Add a holiday for admin and HOD only; no Live classes tab on the course page.
  - Old addresses: the batch page (tabs, week), attendance, a register (keeping `?start=`) redirect (308) on Zinny's address and to short paths on an institute's own; the timetable CSV answers 308 keeping the query; **Start class from the old form** (308 to the new route) **and the new one** (303 to the meeting), and a class that can't start yet goes back to its page with `notice=too_early`.
- Moved with the pages, not skipped: `tests/live-classes/live-fixes.test.ts` (Needs attention's links now the workspace and class pages), `tests/live-classes/slots.test.tsx` (no course tab; the batch section links the workspace's Attendance), `tests/live-classes/state-words.test.tsx` (the new class page, workspace and attendance body), `tests/live-classes/live-space.test.ts` (Live classes' pages for faculty; Batches owns `/live/classes`), `tests/security/doors.test.ts` (look-inside refuses the new Start class route; the proxy refuses both start addresses), `tests/batch-plan/calendar-chips.test.tsx` (components moved), `tests/shell/route-map.test.ts` (90 → 96 admin pages), `tests/shell/access-parity.test.ts` (guards and new pages for part 8, a `dept` level), `tests/shell/create-menu.test.tsx` (Add a holiday), `tests/core/core-api.test.ts` (the four new core exports).
- `tests/enrolment.test.ts`: the last-teacher refusal now reads "A batch needs at least one teacher…".
- `tests/ui/lint-baseline.json`: `zinny/no-button-class` 188 → 181. Build check: no rule's count went up or down (1119 warnings, 0 errors).

## Results
- `npm test` (whole suite): 289 files, 3432 tests; 3430 passed. The two failures: `tests/enrolment.test.ts` "a batch never drops to zero faculty" (it matched the old refusal's words; updated to the new message, and the file passes), and `tests/notifications-delivery/delivery.test.ts` "a text that comes due during quiet hours (a retry) waits for the morning too", which passes alone (it depends on the time of day; this part doesn't touch notifications-delivery). Both files rerun green (39 tests).
- `npx tsx scripts/gen-registry.ts && npm run typecheck`: clean. `npm run lint`: 0 errors (1119 warnings, the design rules within the lowered baseline).

## Browser check
`npm run dev` on 3102 with the machine's Playwright (session script `p8/shots.cjs`): asha (Institute Admin) at 1024, 1280 and 1440 on every workspace tab, a past and a future class page, Attendance, Class recordings, Changes and holidays, Settings, Today, the Settings hub, and the sheets (Change a class, Add students, Change timings, Add a teacher, Add a holiday and its preview); hema (HOD) at 1280; farah (faculty) at 1280 and 390; bharat (Board) at 1280. Every page 200, one h1, no error overlay, 0 px sideways scroll, at most two kinds of gold. Asha added a holiday (1 to 2 Jan 2027: "6 classes in 6 batches will be cancelled"), confirmed, and landed back on the page with what was done.

## Screenshots (`docs/handoff/admin-redesign/part8/`)
- `admin-<page>-<width>.png` at 1024, 1280 and 1440: `workspace-overview`, `workspace-schedule`, `workspace-students`, `workspace-plan`, `workspace-attendance`, `workspace-settings`, `class-past`, `class-future`, `attendance`, `recordings`, `changes`, `settings`, `today`, `settings-hub`; sheets at 1280 and 1440: `sheet-change-class`, `sheet-add-students`, `sheet-edit-timings`, `sheet-add-teacher`, `sheet-holiday`, `sheet-holiday-preview`.
- `hod-{changes,workspace-overview,attendance}-1280.png`; `faculty-{today,class-past,workspace-overview,workspace-attendance,attendance,recordings,changes}-{1280,390}.png` (faculty's Changes and holidays says who changes classes); `board-{settings,attendance,workspace-overview}-1280.png`.
- Flows: `flow-a-past-register-1280.png`, `flow-b-batch-link-sheet-1280.png`, `flow-c-cancel-friday-sheet-1280.png`, `flow-d-class-3-weeks-1280.png`, `admin-holiday-preview-1280.png`, `admin-changes-after-holiday-1280.png`.
