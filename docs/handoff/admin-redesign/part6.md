# Admin redesign, part 6 handoff: Live classes Today, Timetable and Batches

Lane C, branch `wt/lane-c`, from 43deaa4 (parts 1 to 5 and 7). Spec: `docs/v2/admin-redesign.md` Part 6, 4.1, 4.3, 4.4, 4.15, 6.6 to 6.13 and 7.1.

## Built

**Core reads** (exported from `@/server/core`):
- `instituteBatches(actor, filters)` (`src/server/services/batches.ts`): every batch in `reach("batch.view")` (admin and Board everything, a HOD their departments, faculty their own batches), across all courses, recorded batches left out, archived left out unless asked. Each row: course, department, dates and phase (Upcoming, Running, Ended in the institute's time zone), slots and their words, seat limit, seats taken and held, teachers (with role and access end), link set, approval. Filters: `q` (course or batch name; `%` and `_` mean themselves), `phase`, `departmentId`, `courseId`, `teacherId`. Six queries whatever the number of batches.
- `instituteTimetable(actor, range, filters)` (`src/server/services/timetable.ts`): generalised from `facultyTimetable` (which stays) with `reach("batch.view")`, `scheduledBatches`, `expandSessions` and `annotateWithPlansTx`; recorded and archived batches left out. Filters: department, course, batch, teacher, and `mine` (the batches the person teaches right now, less sections another teacher takes; the old page's rule). It also returns `off`: usual classes cancelled or moved away in the range (from the overrides, through `usualClasses`), so the week can strike them through. Default range: this week, Monday to Sunday.
- `newBatchOptions(actor)` (batches.ts): what the New batch sheet offers: courses in `batch.create` reach, each department's teaching staff (visiting ones with the day their access ends), whether the person may add teachers there, and next Monday for 12 weeks.

**Area, abilities, menus** (`src/server/authz/`):
- `abilities.ts`: `live.manage`, `attendance.view` and `attendance.mark` moved to section `live`; keys and actions unchanged, so saved roles keep working and nothing needs a backfill.
- `menu.ts`: section key `live` in `SectionKey`, a Live classes entry in `MENU` (so the role editor's grid shows the three abilities under "Live classes") and `SECTION_ACCESS` rows (admin full, Board view, HOD dept, faculty batches). In `AREAS`, Live classes is Today (`/live`), Timetable (`/live/timetable`, `match` `/products/timetable`) and Batches (`/live/batches`, `match` `/products/batches`, taken off Courses › All courses), each needing `batch.view`, so by action, not role. `writes` gained `batch.create`.
- `create-menu.ts`: New batch (`/live/batches?sheet=new-batch`, needs `batch.create` at department reach or wider).
- `area-map.ts`: `landsOnLive(areas)`: Home reads "Own batches" (from actions) and Live classes is shown.

**Pages** (`src/app/[uni]/admin/live/`):
- **Today** (`page.tsx`, replaces part 5's stand-in): the board (date title, "2 classes today · 1 live now · 4 things need attention", the timeline with the gold now line behind the blocks; above 12 batches a day only a "Live now / Next" line), on-dark Add an extra class (Home's quick form, the Create item's target) and Open the timetable. Right now: one card per live class with teacher, link, joined of expected and the class's actions; refreshes every 30 s. Later today and Ended today, each ended class with its register badge (Not taken warn, Taken brand, Locked neutral, from `statusTone`). Needs attention (AttentionList): registers of the last 7 days not locked (with how many not taken), classes in the next 7 days with no link, classes held in the last 7 days with no recording, students below the threshold in running batches (after 3 counted classes, as the weekly alert), batches whose visiting teachers' access ends within 14 days. Each row opens the first thing to fix.
- **Timetable** (`timetable/page.tsx`): Segmented Week (hour grid, the default), Month and List, all in the address (`view`, `week`, `month`). Filters: department, course, More filters (batch, teacher), "Classes" (Only my classes; on by default for people whose reach is only their own batches, `?mine=all` turns it off; others get it as an option when they teach), and on List "Missing" (link, recording, register not locked). Chips: time, course, batch · Day N, topic, teacher; extra = dashed and "Extra"; moved = "Moved here"; cancelled and moved-away struck through and muted; live = pulsing gold dot; today's column tinted (brand, not gold) with the gold now line. Phones get the same classes by day. List is a DataTable (class, teacher, topic, state, register, present %, link own/batch/none, recording), paged. Print, and Download CSV of the range and filters shown (`timetable/timetable.csv/route.ts`; formula-safe cells).
- **Batches** (`batches/page.tsx`): FilterBar (search, status, department, course, teacher, sort by course, start date or seats), DataTable: batch (course · department), days and times, dates as the batch's state (dates in the tooltip; Full and Enrolment closed while running), teachers, seats as a Meter, link, attendance % with "· N below". Rows grow into the batch page (`morphName("batch", id)` on both sides), More: See classes this week, See attendance, Open its dated timetable. **New batch** sheet (address-driven, also from Create): course, name, per-day timings (each ticked day its own TimeFields; a newly ticked day copies the last set times), dates, seats, teachers (visiting with end date, "(you)"), I'll teach it myself, a new teacher, link, approval. Server action `newBatchAction` (`live/actions.ts`) calls `createBatchWithTeachers`.
- Old address: `/admin/products/timetable` is now a `permanentRedirect` (308) to `/admin/live/timetable?mine=1`, keeping `week` or `month`, built with `hrefs()` so it is a short path on an institute's own address.

**Moved with the area:**
- The batch page, its attendance page and a register now name Live classes in their crumbs ("Live classes / Batches / Data Analytics"; recorded batches keep "Courses / course"). The attendance page's second hand-made trail is gone.
- Faculty land on Today: `/admin` with no parameters, reached from outside the panel (sign-in, the learner app, a typed address; read from the Referer), sends `landsOnLive` people to `/admin/live`. The rail's Home, a quick form (`?quick=`) or a message keep them on Home, so Home stays theirs (4.1 says Home: "own batches").
- Home: "Today's classes" is a compact list (`TodayList`: up to 5, one action each, gold Start class only while live, then "See all N in Live classes"); the full panel left Home. "See all batches" opens Live classes › Batches. The dead `attendance-today` dashboard card and its component are gone.
- `today-board.tsx` is now a generic `DayBoard` (+ `boardStates`, `boardSummary`, `classHref`, `BOARD_MAX_BATCHES`); `TodayBoard` (Home) keeps its props, and its blocks open the class's register (today's class page until part 8). Tokens only (no `rounded-xl`, `toLocaleString`).
- `TodayPanel`'s actions are one component, `ClassActions`, used by Today's rows, Right now cards and Home's old panel, so a class behaves the same everywhere. A cancel or move made on Today returns to Today with its message (`from=live`; `daily-actions.ts` `classDone`). Move uses `TimeField` instead of native time inputs. Start class has its play icon and is gold only while live.

**Rule 13:** a new batch has no students, so the sheet gives no seat and calls no `firmClashesTx`; nothing else in this part puts anyone in a batch.

**Click counts ("Done when"), checked in the browser:**
- Today's register from anywhere: Live classes on the rail (1, opens Today), then the class's row, board block or Take attendance (2). On a tablet or phone the same: the rail or Menu → Live classes, then the class.
- All classes this week: Live classes (1), Timetable in the page column or the tabs (2); Week is the default view.
- Faculty land on Today: farah@demo.edu signs in at `/demo/admin` and arrives at `/demo/admin/live`; typing `/demo/admin` does the same; the rail's Home opens Home. Asha (admin) lands on Home.

## Not built (and why)
- Part 8's pages (batch workspace, class page, Attendance, Class recordings, Changes and holidays, Settings, Add a holiday, `teacherClashes`); Needs attention has no "teachers in two classes at once" row until `teacherClashes` exists.
- **Clicking an empty slot to add an extra class:** the extra-class form is Home's quick form, which takes no date or time; the Timetable offers Add an extra class (the same form) instead. Comes with part 8's "Add an extra class" sheet.
- **"On the marketplace" column** on Batches: that is marketplace data, and a live-classes page may not read another module (rule 6). Needs a contract (request 3).
- **Rail live dot:** `badges.live` is set in `src/app/[uni]/admin/layout.tsx`, which this part may not touch (request 1).
- Holidays as full-day bands: holidays are part 8's table.

## Contracts used / provided
- Core API used: `instituteBatches`, `instituteTimetable`, `newBatchOptions`, `scheduledBatches`, `reach`, `can`, `withTenant`, `todayIn`; services `createBatchWithTeachers`, `addSessionOverride` (via existing actions), `dashboard`.
- New core exports: `instituteBatches`, `instituteTimetable`, `newBatchOptions` and types `InstituteBatch`, `InstituteBatchFilters`, `BatchPhase`, `BatchTeacher`, `BatchFormTeacher`, `NewBatchOptions`, `InstituteTimetable`, `OffClass`, `TimetableFilters`.
- Slots: live-classes no longer registers `dashboardCards` (`attendance-today` removed; `docs/plan/contracts.md` still lists it, request 4).
- live-classes module reads: `classFacts`, `liveAttention`, `batchRates`, `registerStateOf` (`overview.ts`), `timetable.ts` (address, rows, CSV, `timetableReach`), components `live-today.tsx`, `timetable-views.tsx`, `new-batch-sheet.tsx`, `ClassActions`, `PrintButton`.
- No events, no tables, no migrations.

## New packages
None.

## New environment variables
None.

## Requests for other owners
1. **Admin layout (part 9 / shell):** set `badges.live = { kind: "live", label: "A class is live now" }` for Live classes while any class in reach is live (`todaysClasses` or `instituteTimetable` for today).
2. **Shell gold count:** with a live class, Today shows three kinds of gold: the live markers (badge, dot, now line), Start class, and the rail's People count pill. The pill is the shell's; part 16's crawl will count it.
3. **Marketplace:** a way for Live classes › Batches to show "On the marketplace" per batch (a slot or a core read of listed batch ids).
4. **Integrator:** `docs/plan/contracts.md` lists `attendance-today` 200 under `dashboardCards`; it is gone.
5. **Part 5 review lane (b):** the route-map counts were already off at 43deaa4 (88 admin and 39 team pages against 82 and 37, from part 7's merge); this part sets them to 90 and 39 with its own two pages.

## Known issues
- The faculty landing reads the Referer: a browser that sends none (privacy settings) when clicking Home in the rail is taken to Today instead; a reload of Home keeps the document's first referrer.
- `PrintButton` and the Move summary use `buttonClass` (two lint warnings); the baseline still went down (`no-button-class` 194 → 188).
- The dev database of lane C has two extra rows from the browser check: an extra class today on Python Basics › Weekday evening and a batch "Saturday doubt clinic" in Computer Science.

## Tests
- `tests/live-classes/live-space.test.ts` (21): timetable reach (admin and Board every class this week, each HOD only their department, each teacher only their batch; a student and accounts staff nothing), the Board only looks (can't change, add, start; no New batch), filters and Only my classes, cancelled and moved classes in `off`; recorded batches left out of timetable, batches and rates; `instituteBatches` reach, seats, timings, teachers and filters; teachers' access ending; Today's actions equal the dashboard's for admin, HOD, faculty and Board (counts of every action and every form's batch), cancel or move from Today returns to Today; Needs attention for faculty, HOD, another HOD, a student and accounts, and the List's facts and missing filters, and batch rates; New batch options (allow HOD/admin, deny faculty/Board/accounts), per-day slots created, refused outside the department, by Board and faculty, overlapping slots refused; New batch in Create for admin and HOD only; faculty land on Today and nobody else (a HOD who teaches keeps Home); the area's pages; the timetable address and the CSV; the old timetable address redirects (308) on Zinny's address and to the short path on an institute's own address.
- Moved with the pages, not skipped: `tests/shell/route-map.test.ts` (batch pages in Live classes › Batches, `/products/timetable` in Timetable, counts), `tests/shell/shell.test.tsx` (a batch page lights up Batches with Live classes crumbs), `tests/shell/access-parity.test.ts` (old My timetable counts as reached through its redirect; Today, Timetable and Batches for everyone who sees batches; the new pages), `tests/authz.test.ts` (the `live` section in the old menu; the active item), `tests/live-classes/slots.test.tsx` (no dashboard card; Home's Today list renders).
- `tests/core/core-api.test.ts`: the three new core exports are in the contract list.
- `tests/ui/lint-baseline.json`: `zinny/no-button-class` 194 → 188.

## Results
- `npm test`: 282 files, 3295 tests; the one run's two failures (the core API list, and `year: "auto"` without a time zone in the timetable) were fixed and their files rerun green with all of `tests/live-classes` (119 tests).
- `npm run typecheck` (after `npx tsx scripts/gen-registry.ts`): clean. `npm run lint`: 0 errors.

## Browser check
Against `npm run dev` on port 3104 with the machine's Playwright, as asha@demo.edu (Institute Admin), hema@demo.edu (HOD), farah@demo.edu (faculty) and bharat@demo.edu (Board): Today, Timetable (week, month, list), Batches and the New batch sheet at 1024, 1280 and 1440, faculty also at 390. Every page 200, no error overlay, no sideways scroll, one h1. The HOD created a batch from Create → New batch (per-day Saturday and Sunday times, a teacher ticked): the sheet closed, the toast said so and the row appeared. A live extra class showed Right now with gold Start class.

## Screenshots (`docs/handoff/admin-redesign/part6/`)
- `<who>-today-<width>.png`, `<who>-timetable-<width>.png`, `<who>-batches-<width>.png` for admin, hod, faculty and board at 1024, 1280 and 1440 (Today with a class live now).
- `admin-sheet-*`, `hod-sheet-*` (New batch sheet), `hod-new-batch-created-1280.png`, `admin-month-1280.png`, `admin-list-1280.png`.
- Faculty at 390: `faculty-today-390`, `faculty-timetable-390`, `faculty-month-390`, `faculty-list-390`, `faculty-batches-390`.
