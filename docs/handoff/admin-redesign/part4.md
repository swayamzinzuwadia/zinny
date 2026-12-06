# Admin redesign, part 4 handoff: new kit components

Lane C, branch `wt/lane-c`, from 7f15687. Spec: `docs/v2/admin-redesign.md` 6.8, 6.9, 6.10 and 6.12.

## Built

**New components in `src/components/`.** Each one's API in a line or two:

- **Section** (`section.tsx`): `<Section title description? action? id? className?>`. A borderless h2 (heading 600), an optional muted description and one action on the right (`{ href, label, icon? }` or any node). `id` makes it a link target.
- **StatStrip** (`stat-strip.tsx`): `<StatStrip items={StatItem[]} label?>`, where `StatItem = { label, value, change?: { text, direction: "up"|"down"|"flat", better? }, definition?, href? }`. One card with 2 to 5 figures, hairlines between them, each at least 160 px. The change shows in brand when better, danger when worse and muted otherwise. The definition shows as the label's tooltip. With `href`, the label's link stretches over the figure.
- **KeyValue** (`key-value.tsx`): `<KeyValue items={{ label, value, hint? }[]} layout="stacked"|"inline" columns={1|2|3}>`. An empty value reads "Not set".
- **Timeline** (`timeline.tsx`): `<Timeline entries={TimelineEntry[]} now? timeZone? empty?>`, where `TimelineEntry = { id, actor, action, at: Date, tag?, before?, after?, detail?, tone? }`. Newest first, a dot in the entry's tone, relative times within 24 h and the date and time after that, the full date in a tooltip, and before → after with the old value struck through.
- **Meter** (`meter.tsx`): `<Meter value max={number|null} label showLabel? unit?>` and `meterTone(value, max)`. A 6 px bar, brand below 90%, warn from 90% and danger above 100%. Figures such as "18 of 13" are tabular, and it has `role="meter"`.
- **Segmented** (`segmented.tsx`): `<Segmented label items={{ value, label, href?, icon? }[]} value onChange?>`. A 32 px sunken track with the chosen item raised. With `href` it is navigation (links with `aria-current`); otherwise it is a radiogroup that the arrow keys move through.
- **Banner** (`banner.tsx`): `<Banner tone? title? actions? dismissible? onDismiss?>{text}</Banner>`. Each tone has its icon; danger gets `role="alert"`. It fades out when closed.
- **AttentionRow / AttentionList** (`attention-row.tsx`): `<AttentionRow tone icon title detail? action? href?>` is a 56 px row with a 32 px tile and a dot in the row's tone (gold only when you pass `tone="gold"`). `<AttentionList label?>` wraps the rows.
- **DataTable** (`data-table.tsx`, `data-table-client.tsx`, `data-table.css`): `<DataTable label columns rows rowKey rowHref? rowMorph? rowLabel? actions? select? sort? defaultSort? keys? density? empty? loading?>` with `Column = { key, header, align?, width?: number|string, priority: 1|2|3, sortable?, render, stack?: "status"|"value"|false }`. `actions(row)` returns `{ primary?: MenuAction, more?: MenuEntry[] }`, and `select` is `{ actions: BulkAction[], noun? }`. `RowTitle({ title, meta?, lead? })` is the two-line first cell.
- **FilterBar** (`filter-bar.tsx`): `<FilterBar search?={{ key?, label, placeholder }} filters={FilterDef[]} sort?={SortDef} count? noun pageKey?>`. A `FilterDef` is a choice (`{ key, label, options, anyLabel?, more? }`) or a date range (`{ kind: "dates", label, fromKey, toKey, more? }`). `SortDef` is `{ options, defaultKey, defaultDir?, key?, dirKey? }`.
- **Pagination** (`pagination.tsx`, which re-exports `pagination-client.tsx` and `paging.ts`): `<Pagination page pageSize total sizes? defaultSize? pageKey? sizeKey? noun?>` for numbered pages, or `<Pagination cursor={{ newer, older }} newerKey? olderKey? shown?>` for cursor pages. Helpers: `PAGE_SIZES`, `pageSizeFrom(value, fallback)` and `pageRange(page, size, total)`.
- **Sheet** (`sheet.tsx`): `<Sheet id params? title description? size="simple"|"default"|"wide">` holds `<SheetForm action submitLabel pendingText? cancelLabel?>`, or `<SheetBody>` plus `<SheetFooter>`. `<SheetLink sheet params? morph?>` opens one. Also exported: `SheetClose`, `useSheet()` (which gives `close({ force })`, `setDirty` and `description`), `sheetHref`, `closedHref`, `openSheet(router, href, returnKey?)` and `noteSheetOpened(href, returnKey)`. Without `open`/`onClose` a sheet follows the address (`?sheet=<id>&<params>`). Dropdowns, date pickers and menus opened in a sheet open above it (`PopupLayer`).
- **Dialog** (`dialog.tsx`): `<Dialog open onClose title footer? role? returnFocus?>` is the frame. `<ConfirmDialog open onClose spec action? fields? onConfirm? onSuccess? returnFocus?>` and `<ConfirmButton {...ConfirmSpec} action? fields? variant? size? icon?>` use `ConfirmSpec = { title, body?, confirmLabel, cancelLabel?, destructive?, typed?, typedLabel? }`. `returnFocus()` is where focus goes on closing when what opened the dialog has left the page (a menu item). Also exported: `typedMatches(typed, expected)` and `useIsClient()`.
- **Typed confirmation, on the server** (`typed-confirm.ts`, no "use client"): `typedMatches(typed, expected)` and `confirmTextMatches(formData, expected)`. A typed confirmation posts what was typed as `confirmText`, and **its server action must check it again** with `confirmTextMatches` and refuse otherwise; the dialog's check is only a convenience. The kit's typed demos do this.
- **Menu** (`menu.tsx`, types and helpers in `menu-items.ts`): `<Menu items={MenuEntry[]} label trigger?="more"|{ label, icon?, variant?, size?, caret? } align? searchable? size? onOpenChange?>`. `MenuAction = { label, icon?, href?, sheet?, action?, fields?, confirm?, onSelect?, destructive?, disabled?, hint?, checked? }`, and an entry is also `{ divider: true }` or `{ heading }`. `orderEntries()` puts destructive items last; `menuGroups()` builds headed groups. Built on `Popup`.
- **Toast** (`toast.tsx`): `toast(message, { undo?, undoLabel?, duration? })` returns an id. Also `dismissToast(id)`, `useToast()`, `<ToastProvider />` (the first one mounted draws the region; later ones stay silent), `TOAST_DURATION` (5000) and `resetToasts()` (for tests). The region is drawn straight on the page body, marked `data-stay-live`, so it stays live (read out, Undo pressable) while a sheet, dialog or the palette makes the rest of the page inert.
- **CommandPalette** (`command-palette.tsx`): `<CommandPalette groups={CommandGroup[]} search?={(q, signal) => Promise<CommandGroup[]>} open? onOpenChange? hotkey? placeholder? recentKey? label?>`, where `Command = { id, label, detail?, keywords?, icon?, href?, onSelect?, hint? }`. Also `openCommandPalette()`, `filterCommands()` and `commandScore()`. It is **not** mounted in any layout.
- **BarChart / LineChart** (`charts/`): `<BarChart title hint? data={ChartPoint[]} currentKey? unit="count"|"money"|"percent" size="main"|"small" valueLabel? previousLabel? empty? bare?>`, where `ChartPoint = { key, label, value, display?, previous?, previousDisplay? }`. `LineChart` takes the same props. `charts/index.ts` also exports `ChartTable`, `axisLabel`, `fullLabel`, `niceTicks` and `CHART_HEIGHTS`. The charts are pure SVG.
- **Motion** (`motion.tsx`, which re-exports `motion-names.ts` and `motion-client.tsx`, plus `motion.css`): `morphName(kind, id)`, `<Morph name>`, `<MorphLink direction?="open"|"close"|"none" {...Link props}>`, `<MoveList>` and `<MoveItem>`, `<SheetMorph target opener?>` (`opener` is the button's `data-sheet-return` key, the one it passes to `openSheet`: it goes into the name, `sheetMorphName(key, opener?)`, so only the button used pairs with the sheet and two buttons for one sheet never share a name), `useReducedMotion()` and `prefersReducedMotion()`, `MOTION` (the transition types `morph-open`, `morph-close`, `list-filter` and `sheet-open`), and `ViewTransition` and `addTransitionType` (both safe when React lacks them).
- **Helpers:** `focus.ts` (`useModal(ref, { onEscape, initialFocus?, returnFocus?, alsoLive? })`, which traps focus, makes the rest of the page inert (except `alsoLive`, such as the sheet's scrim beside its panel) and returns focus to the opener; it leaves alone keys something inside already handled (`preventDefault`) and keys pressed while focus is in a popup opened from it; also `focusableIn`, `trapTab` and `inertOthers(keep, also?)`), `popup.tsx` (`<PopupLayer z>`: popups opened inside open one layer above `z`; a popup opened from inside another one counts as inside it, so a press in it doesn't close the older one; panels carry `data-popup`) and `list-nav.ts` (`useListNav()` returns `{ params, pathname, go, hrefWith }`; `withParams()` and `useListPending()`).

**How they behave**

- **DataTable:**
  - It is a real `<table>` laid out as a grid with subgrid rows, so every head sits on its column. Explicit ARIA roles keep it a table for screen readers.
  - The card is a size container. Priority 3 tracks collapse below 840 px of table and priority 2 below 640 px. A numeric width is `minmax(0, Npx)`, so a column gives up width rather than push the page sideways.
  - The head is 40 px on the sunken band and sticks under the top bar (`--dt-sticky-top` changes the offset). Rows are 48 px, 40 px when compact and 52 px on coarse pointers. A name with its meta line still fits 48 px.
  - Numbers are right-aligned and tabular, and long text truncates with a tooltip.
  - The first column's link stretches over the row, a faint chevron sits at the end, and `rowMorph` shares a name with the record page.
  - Each row has one quiet action and then More.
  - Checkboxes sit in a 44 px column, and shift-click ticks a range. The bulk bar reads "3 selected · … · More · Clear" and posts the ticked keys as `ids`.
  - Below 768 px of screen, each row becomes a block: the name and status on top, then two labelled values, then the actions. In a card narrower than 480 px the actions take a line of their own.
  - While new rows load, the old ones dim after 160 ms (`loading` shows 8 skeleton rows). The empty state sits inside the card.
  - Sorting goes through the address (`?sort=name&dir=desc`), and the default sort stays out of the address.
- **FilterBar:**
  - The search box is 288 px. Typing applies it after 250 ms, Enter applies it at once, and Clear stops a pending search. When a search the box sent lands, whatever was typed since stays in the box (a trailing space too); only a change from elsewhere (Back, Clear, a link) replaces the text, and it drops typing still waiting.
  - A dropdown or calendar inside "More filters" or a dates pill takes a mouse or finger pick: the panel no longer closes on the press.
  - Each filter is a 32 px pill ("Role: Student") that opens a Menu. "More filters" is a popover with a count of the active ones.
  - Sort sits on the right ("Sort: Name, descending"), next to the result count and Clear (which clears only the bar's own parameters).
  - Every change is `router.replace` inside a transition, and there is no Apply button.
  - A change resets the page parameter. Quick changes build on each other: the last address asked for is used while the previous one is still loading.
- **Pagination:** it reads "1–25 of 312", with Previous and Next icon buttons (labelled) and "50 per page" (25, 50 or 100). The default size stays out of the address. Past the last page it reads "Past the last page of 312". In cursor mode it shows Newer and Older.
- **Sheet:**
  - Sizes are 440, 560 and 720 px, 8 px from the edges, and full screen below 768 px.
  - The header is 56 px with a close button, the body is padded 24 px and scrolls, and the footer is a sticky 64 px with Cancel and then the primary.
  - **It follows the address:** Back closes it, a refresh keeps it, and a link shares it.
  - Opened from a button, it grows out of the button through a view transition, and closing steps Back. Opened from a link or a refresh, it slides 24 px and fades, and closing takes it off the address.
  - Focus is trapped. Escape, or a click on the scrim, closes it, asking "Discard your changes?" when a field changed. Focus returns to the opener. Escape and Tab in a dropdown or calendar opened in the sheet stay with that popup.
  - `SheetForm` keeps what was typed when the action returns an error (shown at the top), and on success it closes and shows a toast.
- **Dialog:** 440 px. A typed confirmation keeps the confirm button off until the text matches (case and spaces are forgiven), and Enter in the box does nothing until then (the waiting button is a disabled submit button, and the form refuses to submit). A destructive dialog uses `role="alertdialog"` and the solid red button, which appears only here. A failure stays in the dialog, and a success closes it and shows a toast.
- **Menu:**
  - 220 to 320 px wide, with 36 px items and 16 px icons. Destructive items come last, after a divider, in red.
  - Keys: the arrows, Home and End, Enter and Space, Escape and Tab (focus goes back to the button), and type-ahead (typing the same letter again moves on).
  - With 9 or more items it gets a search box. An item marked `checked` shows a check.
  - It opens with a 0.96 scale and a fade.
  - An item can open a sheet that grows from the menu's button, open a page, or post an action. With `confirm` the action asks first, success shows a toast, and a failure opens a dialog. When that confirmation or failure dialog closes, focus comes back to the menu's button.
- **Toast:** 360 px at the bottom right, or full width at the bottom on phones. It stays 5 s and pauses while the pointer or focus is on it. It has an optional Undo, at most 3 show at once, and the region is `role="status"`.
- **CommandPalette:**
  - 640 px wide, 15% from the top. Ctrl K or Cmd K toggles it and Escape closes it.
  - Commands sit in groups, and up to 5 recent ones (kept in localStorage) come first.
  - Typing filters, every word must match, and keywords let old names find their page.
  - Records come from `search` after 150 ms, and typing again cancels the lookup still running.
  - Keys: the arrows, Page Up and Page Down, Ctrl+Home and Ctrl+End, and Enter (the router or `onSelect`).
- **Charts:**
  - Heights are 240 px (main) and 160 px (small).
  - Bars are brand at 85% with a 4 px rounded top, the current period is gold, and the previous period is a dashed line in line-strong.
  - Axis figures are compact Indian (₹3.6L, 1.2K), with full figures in the tooltip and the table.
  - Hover, or focus and use the arrow keys, to see a tooltip. "Show as a table" in the header shows the same numbers as a table.
- **Motion:** moving rows animate their place and arriving or leaving rows scale from 0.98 and fade (200 ms). Under reduced motion only opacity changes (100 ms or less) and nothing morphs: `Morph`, `SheetMorph` and the sheet carry no view-transition name (and the sheet-morph frame paints nothing if a pair forms anyway); a table's rows dim in 100 ms and its skeleton still waits 160 ms, then fades in. The browser check reported the sheet at `kit-fade-in 0.1s`, no animation on the view-transition group, and a 100 ms fade on the old view.

**The Users page (`/platform/people`), rebuilt on DataTable, FilterBar and Pagination**

- The title stays "Users" (see the requests below), with the tabs, a shorter subtitle and an "About this page" popover.
- The filter bar has search, the Institute, Role and Account pills, More filters (mobile number and joined dates), and sort.
- Columns, by priority:
  - Name (avatar, name, email) and Institute: priority 1.
  - Role and Account: priority 2.
  - Mobile and Joined: priority 3.
- Each row has a quiet "Sign in as" (with a confirmation dialog), and More holds Edit details and Set password, both sheets in the address: `?sheet=edit-person&person=<id>` and `?sheet=set-password&person=<id>`.
- Pages of 25, 50 or 100 (`?size=`, default 50).
- Every existing address parameter still works: `q`, `university`, `group`, `role`, `account`, `phone`, `from`, `to`, `sort`, `dir` and `page`. The new ones are `size`, `sheet` and `person`.
- The table is 934 px wide at 1280 with every column shown, and 706 px at 820 with Mobile and Joined hidden. The page never scrolls sideways at 390, 820, 1024, 1280 or 1440.
- The row's name block and the person page's header share `morphName("person", id)`.
- `listPeople` (`src/modules/zinny-team-panel/services/people.ts`) now also returns `total` and `pageSize`, using `count(*) over ()` with a fallback count past the last page, and it takes `pageSize` (25, 50 or 100).

**PanelTable is gone.** Its other users now run on DataTable:
- Plans: Edit, then More with Archive (confirmed), Restore and Delete (confirmed, red). The page now mounts a ToastProvider.
- Content review: a Review or Open action, and the state as a badge.
- Billing: status from `statusTone("fee")`.
- Licences: usage as Meter columns, the term with its renewal, warnings as a warn badge, and Edit or Set up.
- Analytics: kit charts, plus a "By institute" table under a Section.
- Support: the latest sessions with "See changes".
- Support log: a compact table.

The Zinny home page's charts and the team panel's `bar-chart.tsx` now use the kit `BarChart`; `bar-chart.tsx` is a thin adapter that keeps its props. In `bits.tsx`:
- `UsageMeter` wraps `Meter`.
- `RenewalText` uses warn instead of gold.
- `SellerStateBadge` and `StatusBadge` take their words and tones from `statusTone()`.
- `WIDE_ONLY` and `Column` are kept.

**The kit page (`/dev/kit`)** has new sections: Sections and facts, Stat strip, Timeline, Meters, Segmented, Banners, Attention rows, Data table, Sheets, Dialogs, Menus, Toasts, Command palette, Charts and Motion. All of them work:
- **Data table:**
  - The list has 42 batches with search, filters, sort and pages in the address.
  - It has checkboxes with a bulk bar and row menus.
  - Rows grow into a dev record page (`/dev/kit/record/[id]`).
  - There are also compact, loading and empty tables.
- **Sheets:** three, all in the address: New batch (which shows an error at the top when the name is empty), Edit batch, and a wide detail sheet.
- **Dialogs:** simple, destructive, and typed confirmations (the web address, and "delete" plus the name).
- **Menus and toasts:** a menu with a type-ahead, a searchable picker, and toasts with Undo.
- **Command palette:** groups with records found as you type.
- **Charts:** bar and line charts with the previous period.
- **Segmented control and Motion:** a segmented control in the address, and a list that reorders.

## Not built (and why)
- **The command palette and the toast region are not in the shell layouts.** The brief says not to wire the palette in, and the shell belongs to part 5. Until then the Users and Plans pages, and the kit, each mount `<ToastProvider />`.
- **Saved views in FilterBar.** The spec adds them "where useful". The Users page keeps its group tabs above the bar, and FilterBar has no saved-view API.
- **No rename from "Users" to "Accounts".** The page title and the nav are other parts' work. The palette demo already finds "Accounts" by the word "users".

## Contracts used / provided
- No events, slots, jobs, tables or migrations.
- **Services and actions:** the Users page uses the team panel's `listPeople` (extended as above) and `personDetail`, and its server actions `updatePersonAction`, `setPasswordAction` and `signInAsAction`. Plans uses `archivePlanAction`, `restorePlanAction` and `deletePlanAction`.
- **Provided for every page:** the kit components above.
  - Address conventions: `?sheet=<id>` plus the sheet's own parameters, `?sort=&dir=`, and `?page=&size=`.
  - View-transition names: `morphName(kind, id)`.
  - Transition types: `morph-open`, `morph-close`, `list-filter` and `sheet-open`.

## New packages
- `jsdom` ^31.0.1 (devDependency). It runs the component tests (`// @vitest-environment jsdom` at the top of each file in `tests/components/`). The lockfile also moved pdfjs-dist's optional `@napi-rs/canvas` into a nested folder, because jsdom's optional peer changed how it resolves. Nothing else changed.

## New environment variables
None.

## Requests for other owners
1. **Part 5 (shell):** mount one `<ToastProvider />` and one `<CommandPalette groups search />` in the admin layouts, and have the top bar's search button call `openCommandPalette()`. The page-level providers on Users, Plans and the kit can then go; they already stay silent when another provider is mounted.
2. **Core kit (`ui.tsx`):** a `morph` prop on `PageHeader`, so a record page can share its row's view-transition name. Today `/platform/people/[id]` wraps its header block in `<Morph>`, because `ui.tsx` is outside this part.
3. **`forms.tsx` (ActionForm):** check in a browser that typed values survive an action that returns an error. In this part's jsdom tests, React's own `onResetCapture` did not run when React reset the form after the action; React turns its events off while it commits. `SheetForm` therefore uses a native capturing `reset` listener, and ActionForm may need the same.
4. **IA and nav parts:** rename Users to Accounts when the nav changes. The page itself needs only its title.
5. **Popup (`popup.tsx`):** this part added an optional `align?: "start" | "end"` prop (additive, default unchanged), so More menus line up with their button's right edge, and (in the build check fixes) `PopupLayer`, nesting between popups, `data-popup` on the panel and `preventDefault` on its Escape. No prop changed.

## Known issues
- **Lane B may conflict on these pages:** `src/app/platform/{plans,content,billing,licences,analytics,support,support/log}/page.tsx` and `src/app/platform/page.tsx` changed because PanelTable went away.
- **Toasts on phones:** a toast sits over the bottom of an open full-screen sheet for its 5 s.
- **A sheet that a button opened doesn't fold back into it on closing.** Closing steps Back (`router.back()`), and React runs no view transition for a Back (popstate) update, so the sheet goes at once; only a sheet opened straight from an address, which closes with `replaceState`, animates out. Found while checking the build check fixes; not changed here.
- **Browser support:**
  - DataTable needs CSS subgrid and `:has()`: Safari 16 or later and Firefox 121 or later.
  - Morphs need view transitions. Without them, sheets slide and fade, and pages change without a morph.
  - The vitest React (19.1) has no `ViewTransition`, so the tests run the passthrough fallback.
- **`WIDE_ONLY` is still exported** from `bits.tsx`, but nothing uses it now. It was kept because the brief allows removing only PanelTable.
- **Development-only hydration warnings:** a Playwright screenshot taken before the kit page finishes hydrating sets an inline `caret-color` on inputs, and React reports a hydration mismatch. The screenshot script passes `caret: "initial"`. This is not a product issue.

## Tests
- `tests/components/` (new, jsdom, with a shared `harness.tsx` that mocks `next/navigation` and `next/link` on top of `window.history`):

  | File | Tests |
  |---|---|
  | `data-table.test.tsx` | 13 |
  | `filter-bar.test.tsx` | 13 |
  | `pagination.test.tsx` | 8 |
  | `sheet.test.tsx` | 17 |
  | `dialog.test.tsx` | 8 |
  | `menu.test.tsx` | 9 |
  | `toast.test.tsx` | 7 |
  | `command-palette.test.tsx` | 9 |
  | `charts.test.tsx` | 8 |
  | `motion.test.tsx` | 5 |

- `tests/zinny-team-panel/people-paging.test.ts` (4 tests): the total across pages and the page size, the total under filters, an empty page past the end (still with the total), and 50 rows for a size it doesn't offer.
- `tests/ui/kit.test.tsx`: the new section ids, and the new kit rendering on the server.
- **Browser checks** (Playwright Node scripts; run them with `npm run dev` going):
  - `tests/components/e2e/data-table-widths.cjs`: at 820 and 1280 px, priority 3 hides at 820 and shows at 1280, no head runs past the table, and the page never scrolls sideways.
  - `tests/components/e2e/overlays.cjs` (added by the build check fixes), on the kit page, for what jsdom can't show: Enter in a typed confirmation, mouse picks in More filters' dropdown and calendar, a dropdown in a sheet opening above it (Escape and Tab staying with it), the scrim closing the sheet (asking first after a change), toasts staying live under a sheet, focus coming back to a menu's button, unique view-transition names, and reduced motion (no morph, the table's waits and fades).
  - Last run of both: every check passed.

## Screenshots (`docs/handoff/admin-redesign/part4/`)
- **Kit sections**, each at 390, 820, 1024, 1280 and 1440: `kit-display-*`, `kit-data-table-*`, `kit-overlays-*` and `kit-charts-*`.
- **Users page**, at the same five widths: `accounts-*`.
- **Open states**, each at 1280 and 390:
  - `accounts-menu-open-*`, `accounts-sheet-open-*` and `accounts-dialog-open-*`
  - `kit-sheet-open-*`, `kit-dialog-open-*` (a typed confirmation), `kit-menu-open-*`, `kit-palette-open-*` and `kit-toast-*`
- **Reduced motion:** `kit-sheet-reduced-motion-1280`.
