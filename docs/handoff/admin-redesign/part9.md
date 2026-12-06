# Admin redesign, part 9 handoff: doors and safety

Lane D, branch `wt/lane-d`, from 43deaa4 (main with parts 1 to 5 and 7). Spec: `docs/v2/admin-redesign.md` Part 9, 3.1, 3.3 ("How module data reaches the control room", "Two kinds of link"), 3.5, 3.6, 3.8, 6.6, 6.13 and 7.4.

Every strong tool the Zinny team has is now a guarded door: it checks who you are on the server on every request, it is written in the institute's own log, and what can be undone can be undone.

## Built

**The Data console guards** (`src/modules/zinny-team-panel/data-console.ts`, pages under `src/app/platform/data/`)
- `GUARDED_TABLES`: inserts, updates and deletes are refused on `enrolments`, `role_assignments`, `sessions`, `api_keys`, `support_sessions` and `seller_access`. Each refusal says what would be skipped and where to do it instead, for example: "Seats in batches can't be changed here, because the clash check and the seat count would be skipped. Give or take back a seat from the batch or the student's page in the institute's admin panel: open the institute in support mode."
- `GUARDED_COLUMNS`: `universities.status` (Suspend or reactivate it from its page in Institutes) and `universities.mode` (fixed when the institute is made) can't be set on insert, or changed on update. Sending them unchanged, as the row form does, is fine, so the rest of the row still saves.
- Deleting a `universities` row, or more than `DELETE_ALONE_MAX` (50) rows at once, is refused: both need a second Super Admin, which arrives with part 13.
- `audit_log` and `domain_events` stay read only, as before.
- Every `plat.data.*` entry now lands in the institute's own log too (one row with `university_id` set, still `plat.*`, so Monitor › Activity and the platform log keep showing it). Rows with no institute stay platform entries.
- The pages: a guarded table shows its pointer as a notice and "Read only" in place of Add a row (`/new` sends you back to the table); a guarded row has no Save and no Delete, and says why; a guarded column (`status`, `mode`) is shown, never sent, with its pointer as the hint. An institute's row has no Delete card.

**Sign in as is refused for anyone holding a Zinny team role** (built in or custom, any active platform assignment): in the panel (`startImpersonation`, with the message "Zinny team members can't be signed in as. To see what they see, ask them to share their screen.") and again in the session layer (`beginImpersonation`, `holdsTeamRole`, read from the database). The person page shows no Sign in as for a team member, and says why. A former team member (role ended or revoked) can be signed in as again.

**Support mode**
- **Quick reasons**: "Helping them set up", "Fixing a problem they reported", "Checking data they asked about", or "In my own words" (5 or more characters). `SUPPORT_REASONS`, `reasonFrom` in `src/modules/zinny-team-panel/lib/support-links.ts`.
- **Add 60 minutes once, Super Admins only**: core `extendSupportMode` (`src/server/services/support.ts`) adds an hour to your own open session, logs `support.extend` in the institute's log (that entry is also the "already done" marker, so no schema change), and locks the session row while it runs, so two clicks can't add two hours. The Support sessions page shows "Add 60 minutes" on your own open session until it is used.
- **"Changes made in this session"**: leaving (from the gold bar in the admin panel or from the Support sessions page) goes to `/platform/support?left=<session>`, which shows every entry the session wrote in the institute's log, roles given first ("Gave Ravi Kumar the Accounts & Fees role"), then the rest, oldest first, with a link to the activity log. `sessionChanges` in the team panel's support service; any `platform.support_mode` holder may read it, as the activity log already allows.
- **"Open in institute"**: `openInInstituteHref(universityId, to)` opens the start form with the institute picked and the admin page to land on (`?to=/products/courses/<id>`); `startSupport(…, { to })` returns the landing. `safeAdminPath` only lets through a path below `/admin` (one leading "/", path and query characters, no "//", "\\", "..", "." or scheme), so a link can never land outside that institute's admin panel. `OpenInstitute` takes `to`; used on a person's page (their institute's People page, searched by their email) and on Content › course preview (the course's page). Already inside, the link goes straight there.
- Core `enterSupportMode` and `extendSupportMode` now refuse an actor signed in as someone, a limited session, someone viewing as someone or looking inside, and an API key.

**Look inside** (new)
- `src/server/auth/inspect.ts`: the `zinny_inspect` cookie, sealed with the new `sealCookie` / `openCookie` (`src/server/auth/view-as.ts`): `<universityId>.<staffUserId>.<ends ms>.<HMAC-SHA256 over all three with AUTH_SECRET>`. 30 minutes, httpOnly, `SameSite=Strict`, `Secure` in production. Opening it again renews it.
- `src/server/services/inspect.ts`:
  - `inspectActorFor(staff, universityId, until?)` refuses an actor signed in as someone, a limited session, a viewer and an API key, checks `platform.inspect`, and returns an actor with one assignment in that institute (`board_owner` with `grants: INSPECT_GRANTS`, labelled "Looking inside, read only"): every `*.view` and `*.view_*` action that isn't `self.*` or `platform.*`, which covers the finance, attendance, marketplace, audit and insights views. It carries no Zinny team role, sets `viewedBy` (so `withTenant` rolls back any write and `withPlatformRead` refuses it) and `limitedSession` (so every rule 15 service refuses it too).
  - `startInspect` (checks, then logs `plat.inspect.start` in the institute's log) and `stopInspect` (`plat.inspect.stop`).
- `spaceContext` (`src/server/context.ts`): a sealed, current cookie for this institute, opened by the person signed in now, who is themselves (not signed in as someone, not limited) and still holds `platform.inspect` (from the database, every request) gets the read-only actor. Every server action and form post is then refused before it runs ("You're looking inside Demo University, read only, so nothing can be changed. To make a change, enter support mode."). `isAdminUser` is true for it, it counts as the Zinny team for suspended, frozen and white-label institutes, and the result carries `inspecting: { expiresAt }`. A look inside wins over a support session in the same browser (the safer of the two); starting support mode ends the look inside.
- The info bar (`LookInsideBar`, `src/modules/zinny-team-panel/components/look-inside-bar.tsx`, part 5's `ShellBar tone="info"`, stacked third per 6.6): "You're looking inside Demo University, read only. Ends in 28 min.", with **Make changes in support mode** (the start form, landing back on the page you are on) and **Leave**. POST forms on the page are stopped in the browser with "Read only: that wasn't saved." (GET forms, like search, still work); the server refuses them anyway.
- Doors into it: **Look inside** on the institute's page (`LookInsideButton`) and a "Look inside, read only" card with an institute picker on Support sessions (`LookInsidePicker`). Both open the panel with a normal page load (a redirect from the action would render the panel inside the action request, which a look inside refuses), as view as already does.
- `src/app/[uni]/admin/layout.tsx`: renders the info bar, and leaving support mode from the gold bar goes to the summary.

**View as** (`src/server/auth/view-as.ts`): the `zinny_view_as` cookie is now sealed the same way, and bound to the Super Admin who opened it and its 30-minute end, checked on the server. A copy in another browser, an edited one or an old unsigned one counts for nothing. `stopViewAsAction` logs the stop only for the viewer who opened it.

**Activity log labels**: `support.extend`, `plat.inspect.start`, `plat.inspect.stop`, `role.assign`, `role.revoke`. The "support" scope of the activity log includes `plat.inspect.*`.

## Not built (and why)
- **Two-person approval** for deleting an institute or more than 50 rows: part 13. Until then the console refuses both outright.
- **`plat.inspect.view` once per person per institute per 30 minutes** for the control room's module sections: the control room is part 10. Look inside logs its own start and stop.
- **A stop entry when a look inside simply runs out**: nothing runs at that moment; the start entry carries its end time (`expiresAt`).
- **Look inside from the palette, Live now, the institutes row More and the seller page**: those screens are parts 10 and 11 (and the seller page is the marketplace module's). Holders of `platform.inspect` without `platform.support_mode` (the Marketplace Manager) can only reach the door from the institute's page today, which needs `platform.manage_universities`; part 10's control room is its home.
- **"Start a support session" as a sheet** (3.2): it stays the card on Support sessions, with `id="start"`; part 10 moves it into a sheet.

## Contracts used / provided
- Core API used: `enterSupportMode`, `exitSupportMode`, `assertPlatform`, `canPlatform`, `withTenant`, `withPlatformRead`, `loadActor`.
- New in core (not yet re-exported from `@/server/core`, see requests): `inspectActorFor`, `startInspect`, `stopInspect`, `INSPECT_GRANTS` (`src/server/services/inspect.ts`); `extendSupportMode`, `supportSessionExtended`, `SUPPORT_SESSION_MINUTES`, `SUPPORT_EXTEND_MINUTES` (`src/server/services/support.ts`); `readInspect`, `writeInspect`, `clearInspect` (`src/server/auth/inspect.ts`); `sealCookie`, `openCookie`, `cookieValue` (`src/server/auth/view-as.ts`); `holdsTeamRole`, `TEAM_MEMBER_REFUSAL` (`src/server/auth/impersonation.ts`). `spaceContext` returns `inspecting`.
- No events, slots or schema changes.

## New packages
None.

## New environment variables
None. The seals use `AUTH_SECRET` (already required in production by `src/server/auth/tokens.ts`).

## Requests for other owners
1. **Core (`src/server/core/index.ts`)**: re-export `inspectActorFor`, `startInspect`, `stopInspect`, `extendSupportMode` and `holdsTeamRole`, so module code reaches them through `@/server/core` (the team panel imports them from their files today, as it already did for `beginImpersonation` and `writeViewAs`).
2. **Core (`src/server/authz/engine.ts`)**: give `Actor` its own `inspectedBy` (or `limitedSession: "inspect"`). Today the look-inside actor uses `viewedBy` plus `limitedSession: "website"`, the strictest existing values, so every existing refusal applies; a message from a rule 15 service would say "You signed in from your institute's website", though no action can reach it, since spaceContext refuses actions first.
3. **Part 10**: Look inside in the control room header, the institutes row More, the palette ("Look inside…") and Live now; the start form as a sheet; "Open in institute" on orders and listings (Marketplace › Orders' sheet can pass `to`).
4. **Part 13**: replace the Data console's outright refusals (an institute's row, more than 50 rows) with the second Super Admin's approval.

## Threat list (for the security review)

| Door | Attack | Guard | Test |
|---|---|---|---|
| Look inside | Forge or edit the cookie to look at another institute, or extend its end | HMAC seal over institute, person and end; end checked on the server | `doors.test.ts` "ignores a cookie that was edited, ended, belongs to someone else or names another institute" |
| Look inside | Copy a team member's cookie into another person's browser | Bound to the person signed in now | same test ("someone else's"), and `space-context.test.ts` "keeps the Zinny team … while looking inside, and only then" |
| Look inside | Keep using it after losing the role | `platform.inspect` read from the database on every request | "stops working the moment the person loses platform.inspect" |
| Look inside | Write through a server action or a form post | spaceContext refuses `next-action` and multipart requests before anything runs | "builds the read-only actor in spaceContext, … and refuses every action" |
| Look inside | Write through a service called by a page | Only read grants; `viewedBy` rolls back `withTenant` | "refuses five representative changes in the service layer", "rolls back anything a page writes" |
| Look inside | Escalate into Zinny powers inside, or read across institutes | No platform assignment on the actor; `withPlatformRead` refuses viewing and limited actors; other institutes out of scope | "can read the institute, holds no Zinny role inside it, and counts as viewing and limited" |
| Look inside | Account-wide changes (rule 15) | `limitedSession` set | same test; createApiKey refused in the five |
| Look inside | Start it as someone signed in as a team member, a limited session, a viewer or an API key | `inspectActorFor` refuses them; spaceContext ignores the cookie in such a session | "is refused to someone signed in as someone…", "can't be carried into a session signed in as someone else" |
| Look inside | Unlogged visits | start and stop in the institute's log | "logs its start and stop in the institute's own log" |
| Support mode | Add more than one hour, or to someone else's session, or as a Support Agent | Super Admin check, own open session only, `support.extend` marker under a row lock | "lets a Super Admin add 60 minutes … once", "refuses adding time for a Support Agent…" |
| Support mode | An "Open in institute" link that lands outside the panel (open redirect) | `safeAdminPath` | "\"Open in institute\" lands on the exact admin page, and never outside" |
| Support mode | Entered by someone signed in as a team member, a limited session or a viewer | `refuseIndirect` in core | "is never entered by someone signed in as someone, or a limited or viewing actor" |
| Support mode | Roles given quietly | Summary on leaving, roles first | "on leaving, lists every change made in the session with the roles given first" |
| Sign in as | Become a team member and use their Zinny powers | `holdsTeamRole` in the panel and in `beginImpersonation` | "refuses a Support Agent, an Account Manager and another Super Admin…", "refuses a team member who also works at an institute" |
| Data console | Skip a service's rules (clash, seats, roles, sessions, keys, support time, seller decisions) | `GUARDED_TABLES`, `GUARDED_COLUMNS` | "refuses any change to enrolments…", "refuses roles, sessions, API keys…", "refuses an institute's status and mode…" |
| Data console | Mass delete or delete an institute alone | Refused until two-person approval | "refuses deleting an institute's row, and more than 50 rows at once" |
| Data console | Changes the institute never sees | `plat.data.*` in its own log | "writes every plat.data change in the institute's own log" |
| View as | Copy, edit or keep the cookie | Same seal, bound to the Super Admin | "view as: the cookie is sealed and bound to the Super Admin who opened it" |
| All | CSRF | Server actions only (Next checks the Origin against the host); the look-inside cookie is `SameSite=Strict` | — (framework) |
| All | Secrets in logs | Audit rows hold ids, names, reasons and times; never cookie values, tokens or the HMAC | review |

## Tests
- **New: `tests/security/doors.test.ts` (29)**: the Data console (enrolments refused with its pointer and unchanged; the other five tables each with their tool; status and mode refused, name allowed and logged in the institute's log; an institute's row and more than 50 rows refused, 2 rows allowed; every `plat.data.*` in the institute's own log; still Super Admin only). Sign in as (a Support Agent, an Account Manager and another Super Admin refused in the panel and in the session layer, no session made; a team member who also works at an institute refused; an institute's person and a former team member allowed). Support mode (quick reasons and own words; Add 60 minutes once, with two clicks at once adding one hour; refused for a Support Agent, someone else's session and an ended one; never entered indirectly; the leaving summary with the roles given first, readable by support holders only; "Open in institute" landing and eight unsafe `to` values). Look inside (who may; indirect actors refused and nothing logged; the read-only actor's reads, no Zinny role, viewing and limited, `withPlatformRead` refused, other institutes out of reach; six representative writes refused while the institute's admin may; page writes rolled back; start and stop logged; refused without `platform.inspect`; spaceContext builds the actor, `isAdminUser`, refuses an action and a form post; seven bad cookies ignored; losing the role ends it; not carried into "sign in as"; the admin layout renders the shell with the info bar and no create menu, and no bar without a look inside). View as (the sealed cookie works for its Super Admin and nobody holding a copy, edited or unsigned one).
- Every deny test fails when its guard is taken out: checked by removing, one at a time, the institute-log flag, the look-inside action refusal, the table guard, the once-only marker, the `//` check in `safeAdminPath`, the cookie's person binding, `viewedBy`, the session layer's team-member refusal and the view-as binding (each run: 1 to 3 tests fail).
- **Moved, not skipped**:
  - `tests/site/space-context.test.ts`: its view-as cookies are now sealed (`sealCookie`), and it gains "keeps the Zinny team on Zinny's address while looking inside, and only then" (white label).
  - `tests/zinny-team-panel/accounts.test.ts` "can't be nested": signing in as another Super Admin is now refused (ForbiddenError, no session), so that branch of the nesting check asserts the refusal.
  - `tests/security/auth-impersonation.test.ts` AUTH-07: entering support mode while signed in as a team member is now refused, so it asserts that instead of logging `support.enter`/`support.exit` with `impersonatedBy`.
  - `tests/shell/route-map.test.ts`: the page counts were stale before this part (part 7's six admin and two team pages arrived after part 5 set them; they failed on 43deaa4 too): 82 → 88 and 37 → 39. Every page already mapped to one area.
- Results: `npm run typecheck` clean; `npm run lint` 0 errors (1132 warnings, all from before; no new arbitrary sizes, radii or colours); `npm test` 282 files, 3302 tests, all passing.

## Browser check
`npm run dev` on port 3106 with the machine's Playwright, screenshots in `docs/handoff/admin-redesign/part9/`:
- **zara@zinny.demo (Super Admin)**: the start form with quick reasons and an "Open in institute" landing (`support-start-quick-reasons-1280`); entering landed on `/demo/admin/users/students` (`support-open-in-institute-landed-students-1280`); Add 60 minutes (the session then ends "in 3 h" and the button is gone, `support-added-60-minutes-1280`); the gold bar (`support-bar-admin-1280`); after a department and a role were given inside the session, Leave support mode from the gold bar showed "Changes made in this session" with "Gave Nisha Accounts the Accounts & Fees role" first (`support-left-summary-1280`, `-390`). Sid's person page has no Sign in as and says why (`sign-in-as-team-member-refused-1280`). The Data console: enrolments with its pointer and Read only (`data-console-enrolments-guarded-1280`, `data-console-enrolments-row-1280`), and the Demo Institute row with status and mode locked (`data-console-universities-status-locked-1280`).
- **sid@zinny.demo (Support Agent)**: the Look inside card (`inspect-start-card-support-agent-1280`); Demo Institute's own admin panel with the info bar, "View only" reach, no Create (`inspect-admin-home-1280`, `inspect-admin-home-390`, `inspect-departments-1280`); a POST form put on the page by hand was stopped with "Read only: that wasn't saved." (`inspect-write-refused-1280`, taken before the note was shortened to that); the same post sent to the server was refused (Next answered 400 before any page code ran; the spaceContext refusal itself is covered by the tests); Leave went back to the institute's page with Look inside in its header (`inspect-left-1280`). Sid can't add 60 minutes (no button; the service refuses).
- **asha@demo.edu (Institute Admin)**: her panel with no bars (`asha-admin-home-1280`, `-390`), Insights (`asha-insights-1280`).
- No page errors and no error overlay. The dev server was stopped after.

## Known issues
- While looking inside, every server action is refused, read-only ones too (the spec's rule). Pages that load data through a server action after the first render show nothing new: the shell's banners for the next page (the layout passes no `loadBanners` while looking inside, so the first page's stay), and any module page that searches or loads more through an action.
- A look inside that simply runs out writes no stop entry (see Not built).
- The look-inside actor's `limitedSession` is "website" (see request 2).
- `tests/marketplace/seed.test.ts` ("stocks the recorded shelf…") failed once in the first full run and passed alone and in the second full run; it reads seeded demo data and looks order-dependent. Not touched by this part.
- Support sessions keeps its title "Support mode" (part 5 request 3, part 10).
- Gold on Support sessions: the gold bar while you are in a session, the now dot and the "Open" badge, as part 5 left them; part 10 reworks the page.
