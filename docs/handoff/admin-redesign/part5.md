# Admin redesign, part 5 handoff: one shell for both panels

Lane B, branch `wt/lane-b`, from c9bdee5 (main with parts 1 to 4). Spec: `docs/v2/admin-redesign.md` Part 5, sections 2, 3.2, 3.7, 4.1, 4.2, 4.15, 6.6, 6.7, 6.12 and 6.13.

## Built

**The shell** (`src/components/app-shell/`), used by both `src/app/[uni]/admin/layout.tsx` and `src/app/platform/layout.tsx`:

| File | What it is |
|---|---|
| `shell.tsx` | `AppShell`: rail, page column, bars, top bar, banners, page, phone menu, the command palette and one `ToastProvider`. `/` opens the palette too (Ctrl K and Cmd K come from the palette). Hiding or showing the page column is a view transition that moves the column and the page (names only while it moves). |
| `rail.tsx` | 88 px brand-deep, sticky inner part, a 44 px logo tile linking Home, 80 × 60 items (20 px icon, caption 12/500 label that never wraps), cream 6% hover, cream 12% active with a 3 px cream bar, foot under a cream 10% hairline. Badges: gold count pill, red or orange dot, pulsing gold dot (styles ready for part 6's live dot). |
| `page-column.tsx` | 248 px surface. Head: area name (heading 18/600) and "Institute · reach" (reach left out with full access). 36 px items with 16 px icons, group labels, count pills; never folds. Foot: "Hide pages", kept in `zinny-sb-admin` / `zinny-sb-platform` ("1" hidden). |
| `topbar.tsx` | 56 px sticky, canvas 90% + blur. Column shown: 360 px search button left; Create (primary, small), Updates (bell with unread count; last 10), Help, 32 px avatar right. Column hidden or tablet: area tabs + search icon. Phone: Menu, area name, search icon, avatar. Which part shows is plain CSS. |
| `area-tabs.tsx`, `tabs-fit.ts` | Tabs at 14/500 with 12 px padding, measured, as many as fit, rest under a More menu with the column's group headings; the page you are on always visible (`fitTabs`); 2 px underline slides (transform). |
| `account-menu.tsx` | Avatar menu: Your profile, My notifications, My public profile (teachers), Learner app, Switch institute (Zinny's address, several spaces), Sign out. Arrow keys, Home/End, Escape back to the avatar. |
| `phone-menu.tsx` | Below 768: full-screen sheet growing from the Menu button, areas as a 3-column grid, then the picked area's pages; focus trapped, Escape/Close return focus, opening a page closes it. |
| `bars.tsx` | `ShellBar` (36 px; ink, gold, info, warn, ordered by CSS `order` so a bar from the banners slot still lands above the top bar), `BarButton`, `BarLink`, `DismissibleBar` (hidden for 24 hours in this browser). |
| `crumbs.tsx` | Crumbs on nested pages from the menus' own labels ("People / Students"); a `PageHeader` with its own `crumbs` (record names) replaces them (`data-page-crumbs`). |
| `context.tsx`, `commands.ts`, `icons.tsx`, `marks.tsx`, `app-shell.css` | Where-am-I (`useWhere`), palette commands from the same areas and Create items, area and page icons, `InstituteMark` (logo on a white tile or monogram) and `ZinnyMark`, and the measurements and breakpoints. |

**Areas from actions.**
- `src/server/authz/area-map.ts` (pure, client-safe): `ShellArea`, `ShellPage`, `locate(areas, rel)` (longest prefix; `match` prefixes and `[param]` patterns), `relativeTo`, `menuPages`.
- `src/server/authz/menu.ts`: `AREAS` (rail order 4.1) and `areasFor(actor, universityId, { counts, badges })`. Every page has the `action` its own page checks and a `needs` rule on `areaCtx` (`level`, `has(action, "all" | "dept" | "batch")`, `teachesBatch`); no role names. Area reach comes from each area's `writes` and `reads`. Home shows only beside another area. `MENU`, `SECTION_ACCESS` and `menuFor` stay as the menu before the shell: the access-parity test holds the areas to it, and Settings and `capabilities.ts` still read it.
- `src/server/authz/create-menu.ts`: `CREATE_ITEMS` and `createMenuFor(ctx)`: Add a student, Import students, New course, Add an extra class, Record a payment, Create an invoice, Send an announcement, Invite staff.
- Team panel: `PLATFORM_AREAS` and `platformAreasFor(actor)` in `src/modules/zinny-team-panel/lib/access.ts` (3.2 rail order: Home, Institutes, Marketplace, Monitor, People, Billing, Content, Analytics; System and Team at the foot), over today's routes. `navFor` is gone.

**Institute areas over today's addresses.** Home (Overview); Live classes (Today `/live`, Timetable `/products/timetable` for people who teach a batch of their own); People (Students: Students, Paid no seat yet `/arrivals`, Join requests, Import; Staff: Administration, Teaching, Departments, Invitations, Roles and permissions); Courses (Courses: All courses, Progress; Assessments: Tests, Question pool, Grading, Assignments; Recognition: Certificates, Leaderboard, XP rules, Badges, Challenges); Finance (Sales, Invoices, Fees); Marketplace (Seller status, Listings, Combos, Discount codes); Website (Hosted by Zinny: Profile, Home page, Sections, Faculty profiles; Your own site: Connection `/settings/website`); Insights (Overview, Reports `/finance/reports`); Settings at the foot (All settings, Notifications, Plan and usage `/settings/seats`, Privacy, Documents). No page moved address, so no redirects were needed in this part.

**Crumbs with record names.** Every nested page gets "Area / Page" crumbs from the shell. The batch page, its attendance page and a class register name the records above them ("Courses / Data Analytics / …" and "Courses / Data Analytics, Weekday morning / Attendance"). Batch pages light up Courses › All courses (they sit inside their course until part 6).

**Search and the palette.**
- `src/server/services/search.ts` `adminSearch(actor, q)`: students (name, email, student ID, website ID, mobile by its digits), staff (the Administration and Teaching lists the person can open), courses, batches, invoices by number, orders by ID, website reference or gateway payment ID, then modules' `adminSearch` hits grouped by their `group` (a failing module is skipped). Each group checks `reach` and reads under `withTenant`; at most 5 hits a group.
- `src/app/[uni]/admin/search/route.ts`: GET `?q=`, links made with `hrefs(uni)`.
- The team panel keeps `/platform/search` (`globalSearch`); the palette drops its page group and filters pages in the browser. `lib/search-index.ts` builds pages from `platformAreasFor`, keeps old names as keywords ("Users", "Activity log", "Data", "Content review", "Support mode"), stops promising bank details, freezing, refunds, exports and MRR, and adds `platformActionsFor` (Enter support mode at…, Sign in as…, Review selling requests, Open table…, New institute, New invoice).
- Both shells mount `CommandPalette` with "Go to" (every menu page, old names as keywords) and the actions (Create items; the team's actions). Each command is the same link as its menu item or button.
- The Home quick forms follow the address now (`?quick=student|fee|announce|extra`, `history.replaceState`, no server trip), so Create, the palette and the board's buttons open the same form.

**Banners.** `adminBanners` is read in `src/app/[uni]/admin/banners.tsx` (`AdminBanners({ uni, rel })`), so each banner gets the real `area` and `path`. The layout draws them for the page the request asked for (`requestedPath()`, now exported from `src/server/context.ts`), and since a layout isn't drawn again on a client-side move, the shell's `ShellBanners` asks again through a server action (`banner-actions.ts`, `bannersAction(uni, rel)`, read only) whenever the path changes, and swaps them in. (A parallel `@banners` route was tried first: beside the panel's `[...rest]` catch-all it put Turbopack's dev server into a reload loop on every admin page, so it was dropped.)
- `licence` (zinny-team-panel, order 100, `settings.manage`, `everywhere`): `LicenceBannerSlot`. Full warn (danger once ended) banner on Home and Settings › Plan and usage; elsewhere, only in the last 7 days or after the end, a warn bar above the top bar, hidden for 24 hours by "Hide for a day". "Renew licence" opens Plan and usage.
- `trial` (onboarding, order 200): `TrialBannerSlot`, the same rule, info banner on those two pages and a warn bar in the last 7 days.
- Bars from the layouts: signed in as someone (ink, `ImpersonationBanner variant="bar"`; it still floats in the learner app and marketplace), support mode (gold, with "Zinny team panel" / "Go to …" and "Leave support mode"). Look inside and view-as arrive with part 9; `ShellBar tone="info"` is ready.
- Rail badges: People (gold count, paid and waiting), Marketplace (red dot while Zinny has paused selling), Settings (orange dot while the licence ends within 30 days or the trial within 7).

**White label.** The admin panel shows the institute's own logo on a white tile or its monogram, never a Zinny mark, in every institute (white label or not). The team panel shows the Zinny mark.

**Kit additions asked for by earlier parts.** `onDarkPrimary` button variant (cream fill, brand-deep words; red for Delete and Remove); `PageHeader`'s facts line has the whole line as its `title`; `status.ts` `class.open` ("Opening", info).

**Retired.** `src/components/{sidebar-nav,admin-nav,page-trail,sidebar-account,collapsible-sidebar}.*` and `sidebar-mode.ts` (its `text-[14px]` and the other arbitrary sizes went with it), plus the team panel's `platform-nav.tsx`, `platform-sections.ts`, `platform-topbar.{tsx,css}` and `global-search.{tsx,css}`. The learner app's back pill moved to `src/app/[uni]/learn/trail.tsx` (`LearnTrail`), on tokens. Nothing imports the retired files.

**New page: Live classes › Today** (`src/app/[uni]/admin/live/page.tsx`). Today's board and today's classes with their registers, from the services Home already uses, so the rail shows Live classes for everyone who can see batches. Part 6 replaces it with the full Today page.

## How a later part adds to the shell

- **A page in an area (one line):** add an entry to that area's `pages` in `AREAS` (`src/server/authz/menu.ts`), for example in Live classes:
  `{ key: "batches", label: "Batches", href: "/live/batches", icon: "list", action: "batch.view" },`
  Give `needs` when the reach matters (`(c) => c.has("batch.update", "dept")`), `group` for a heading, `keywords` for old names, `match` for other paths it owns (`["/products/batches"]`, and take that `match` off All courses). Team panel: the same in `PLATFORM_AREAS` with `allowed`. The route-map test's page count goes up by one.
- **A Create item / palette action (one line):** add to `CREATE_ITEMS` (`src/server/authz/create-menu.ts`) with the link its button opens (a page, or a sheet address such as `/live/batches?sheet=new-batch`). The palette picks it up from the Create menu. Team: `platformActionsFor` in `lib/search-index.ts`.
- **A record group in search:** a module returns hits from its `adminSearch` field; core shows them under their `group`.
- **Record crumbs:** pass `crumbs` to `PageHeader` with the records above the page; the shell's own crumbs step aside.
- **A banner:** register in `adminBanners` with `where`; the component gets `area` and `path`. Return `<div className="shell-banner"><Banner …/></div>` for a full banner or `<DismissibleBar …>`/`<ShellBar …>` for a bar above the top bar.

## Not built (and why)
- **Live dot on the rail** while a class is live: the style is there; the count of live classes comes with part 6's core reads.
- **Updates page and "See all"**: the bell shows the last 10 notifications only; `/admin/updates` is part 12.
- **Help sheet's guides**: Help is a small menu (search, email support); guides need content.
- **Look inside / view as bar** (info): part 9 adds the doors; the bar component is ready.
- **Create items without a home yet** (New batch, Add a holiday, New listing and New discount code as sheets): they join with parts 6, 7 and 8.
- **Team panel Updates**: the team has no institute notifications; no bell there.

## Contracts used / provided
- Slots read: `adminBanners` (`src/app/[uni]/admin/banners.tsx`), `dashboardCards` untouched. Module field read: `adminSearch` (`adminSearches()`).
- Slots provided: `adminBanners` entries `licence` (zinny-team-panel) and `trial` (onboarding).
- Core API used: `marketplaceAccessOf`, `hasLeftInstitute`, `withTenant`, `studentsInReach`, `listPeople`.
- New core exports (not in `@/server/core`; used by layouts and tests): `AREAS`, `areasFor`, `areaCtx`, `actionsOf` (`menu.ts`), `CREATE_ITEMS`, `createMenuFor` (`create-menu.ts`), `adminSearch` (`services/search.ts`), `locate` (`area-map.ts`).

## New packages
None. The overflow test uses the machine's Playwright (`/opt/node-tools`) and `@fontsource-variable/lexend`, already installed.

## New environment variables
None. Help's support address is `support@zinny.in` in the admin layout.

## Requests for other owners
1. **Part 6:** move the batch pages' `match: ["/products/batches"]` from Courses › All courses to Live classes › Batches; replace `src/app/[uni]/admin/live/page.tsx`; add the live dot (`badges.live = { kind: "live", label }` in the admin layout).
2. **Part 7:** add the Marketplace pages to `AREAS` (Overview first, so the area opens on it once selling), and fix `/platform/marketplace/sellers` at 390 px: a row's action runs 51 px past the screen (marketplace-owned page).
3. **Team panel / part 10:** page titles still say "Support mode", "Activity log", "Users", "Content review" and "Roles & permissions" while the menus say Support sessions, Activity, Accounts, Course review and Roles and permissions (4.14).
4. **Part 12:** `/admin/updates` for the bell's "See all".
5. **Whoever owns `scripts/demo-crawl.cjs`:** in development, narrow its overlay check to `[data-nextjs-dialog]` (also inside the `nextjs-portal` shadow root); `nextjs-portal` alone is on every page in Next 16 dev.

## Known issues
- The Institutes table (`/platform/institutes`) scrolls inside its card on phones rather than fitting (its columns are fixed widths); part 10 rebuilds it on DataTable.
- Banners cost one server action per page change in the admin panel (two cheap reads for people who manage settings); a banner on a new page shows a moment after the page.
- Next's dev indicator sits over the rail's foot item in development screenshots.

## Tests
- `tests/shell/route-map.test.ts` (122): every `page.tsx` under `/admin` (82) and `/platform` (37) maps to exactly one area and page; every menu address is a real page; the map's special cases.
- `tests/shell/access-parity.test.ts` (37): for Institute Admin, Board, Accounts and fees, HOD, faculty, visiting faculty, a HOD who also teaches, and two custom roles: every page the old menu opened stays (unless that page's own service refuses the role), every page shown needs an action the role holds, the 4.1 table of areas and reach, the pages part 5 adds; for six team roles, exactly the pages they had.
- `tests/shell/two-clicks.test.ts` (16): every page within 2 clicks of its area's first page with the column, as tabs (with More) and on a phone; More keeps the groups.
- `tests/shell/search.test.ts` (8): a student by student ID and by mobile however typed; a HOD can't find another department's student; faculty and students find nothing; courses and batches in reach; modules' results and a failing module.
- `tests/shell/overflow.test.ts` (10): rail labels measured in Chromium with Lexend (Marketplace 73.7 px, Live classes 69.9 px) fit 80 px; tabs never run past their room at 768, 1024 and 1280 (column hidden), with the current page visible.
- `tests/shell/shell.test.tsx` (12, jsdom): rail and column light up, crumbs, Ctrl K / Cmd K / `/` open and Escape closes the palette, the search button opens it, palette commands equal the Create items and open the same quick form as the board's buttons (same address), the phone menu, no Zinny mark.
- `tests/shell/banners.test.tsx` (8): the page below /admin from the path asked for, on either address; the full banners only on Home and Plan and usage; the licence banner in its last 7 days (bar elsewhere), earlier (Home and Plan and usage only), after it ends, and with long to run.
- `tests/shell/white-label.test.tsx` (1): the real admin layout for a white-label institute passes `InstituteMark` and no Zinny mark anywhere in its tree.
- Moved to the shell, not skipped: `tests/authz.test.ts` (one active item, via `locate`), `tests/core/admin-layout.test.ts` (the shell's CSS), `tests/ui/page-checks.test.ts` (shell wrapper), `tests/site/chrome-render.test.tsx` (the learner trail), and the team panel's `navFor` tests (`permissions`, `billing-automation`, `marketplace-manager`, `data-console`, `authz-platform-actions`) now read `platformAreasFor`. `tests/zinny-team-panel/search.test.ts` checks old names and that nothing promises bank details, refunds, exports or MRR. `tests/ui/status-tone.test.ts` has `class.open`.

## Browser check
Against `npm run dev` on port 3102, with the machine's Playwright:
- **Every page in the shell** (`shell-check`): signed in as zara@zinny.demo (Super Admin, 10 areas, 19 pages), manav@zinny.demo (Marketplace Manager, 3 areas), asha@demo.edu (Institute Admin, 9 areas, 41 pages), hema@demo.edu (HOD, 6 areas, 26 pages), farah@demo.edu (faculty, 3 areas, 13 pages) and bharat@demo.edu (Board, 7 areas, 20 pages). Each page of each area opened at 1440 and 390: the shell is there, the page column lights the right page, no rail label overflows, the tabs never run past their room and the current page is a visible tab at 820 and 1024, no error text. Ctrl K opened the palette and Escape closed it; "/" opened it; Hide pages put the pages into tabs and Show pages brought the column back; the phone menu opened at 390, and opening a page from it closed it. The only problem left: `/platform/marketplace/sellers` scrolls 51 px sideways at 390 (a marketplace page; request 2). `/platform/institutes` did too (207 px); its table now scrolls inside its card.
- **Banners across client-side moves:** with the demo licence set 5 days from its end, Home showed the full banner and no bar, People the bar above the top bar, Plan and usage the full banner, Home again the banner; then the end date went back.
- **Bars:** support mode (entered from Support sessions, left from the bar), signed in as Asha (from her person page, returned from the bar), and the licence's last days; screenshots below.
- **`node scripts/demo-crawl.cjs`, every role and every route:** 769 pages, 15 role and viewport pairs, **0 problems**. One change was needed to read it in development: Next 16's dev tools keep a `nextjs-portal` element on every page, which the crawler counts as an error overlay, so every page of every role (the learner app's too) failed. The run used a copy with that check narrowed to the error dialog itself (`[data-nextjs-dialog]`); the script in the repo is unchanged and still right against a production build. The first full run also found a Turbopack reload loop caused by the parallel `@banners` route (fixed as described above) and duplicate React keys in the crumbs (fixed).

## Screenshots (`docs/handoff/admin-redesign/part5/`)
- `<who>-home-<width>.png` and `<who>-page-<width>.png` at 390, 820, 1024, 1280 and 1440 for superadmin, manager (Marketplace Manager), admin, hod, faculty and board.
- `<who>-pages-hidden-1280.png` (tabs with the column hidden), `<who>-phone-menu-390.png`, `<who>-palette-1280.png`.
- Bars: `bar-licence-last-days-{1280,390}.png`, `banner-licence-home-1280.png`, `banner-licence-plan-and-usage-1280.png`, `bar-support-mode-{admin-1280,team-1280,admin-390}.png`, `bar-signed-in-as-1280.png`.
