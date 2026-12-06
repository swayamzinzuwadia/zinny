# Zinny — rules for every agent

Zinny is an education platform sold to institutes and universities. Each one gets a private space to run courses, batches, tests and students. The product spec is `docs/prd/Zinny_Product_Requirements.pdf`. The build plan is `docs/plan/README.md`. Your own task is in `.claude/agents/<your-agent>.md`.

Several agents build Zinny at the same time, each in its own git worktree. That only works if everyone follows the rules below exactly. If a rule blocks you, do not work around it: write it in your handoff file (see the end) and carry on with the rest.

## Stack (fixed — do not change or add alternatives)

- Next.js 16 App Router (the request hook is `src/proxy.ts`), React 19, TypeScript (strict), server actions
- Tailwind CSS v4 with the brand tokens in `src/app/globals.css`; font Lexend, with Playfair Display (variable) for h1 and h2 on public pages: landing, sign-in, marketplace, institute sites
- PostgreSQL 16, Drizzle ORM; row-level security for tenant isolation
- Own session auth (bcrypt + httpOnly cookie)
- Razorpay for payments (mock gateway in dev)
- Vitest against a real Postgres; Playwright for click-throughs
- Hosting: Vercel + Supabase (Postgres and S3-compatible files, Mumbai) now, AWS later. Supabase is used only as Postgres and a bucket, Vercel only to run the app and call job URLs; the rules are in `docs/v2/infrastructure.md` and bind every agent

## Commands

```bash
npm run cloud:setup -- <agent> <port>   # in a cloud session: starts Postgres, installs packages, then runs agent:setup
npm install
npm run agent:setup -- <agent> <port>   # once per worktree: creates your own dev + test databases and .env.local
npm run gen                             # rebuilds src/generated/registry.ts from src/modules/*/index.ts
npm run db:push                         # applies the current schema + row-level security + src/db/backfill.sql to your dev database
npm run db:reset                        # wipes your dev database and pushes again (when push asks about a rename); then db:seed
npm run db:seed                         # core demo university, then every module's seed
npm run dev                             # uses the PORT from .env.local
npm test                                # all tests; npm test -- tests/<module> for yours
npm run typecheck && npm run lint
npm run check:ownership                 # fails if you changed a file you don't own
```

## Finding code: use the graph first

The repo has a graphify code graph (about 6,000 symbols). Ask it before you grep or open whole files; it answers "where is X and what touches it" in a few hundred tokens.

```bash
pip install graphifyy                   # once per machine
npm run graph                           # builds or refreshes graphify-out/ from source (no AI calls, about a minute)
graphify query "batch timetable"        # symbols and files for a topic, with line numbers
graphify explain "issueInvoice()"       # one symbol and everything connected to it
graphify affected "gstFor()"            # what breaks if this changes
graphify path "buyAction()" "issueInvoice()"
```

`graphify-out/` is not committed. Run `npm run graph` again after large changes. Then read only the line ranges the graph points to.

## Non-negotiable rules

1. **Business rules live in services.** Module code goes in `src/modules/<module>/`. Pages and server actions only call service functions.
2. **Every service function** checks permission first (`assertCan` for one record, `reach` for lists, from `@/server/authz/engine`), runs its queries inside `withTenant(actor, tx => …)`, and calls `audit(tx, actor, …)` for every write.
3. **Never use `systemDb()`** in module code. Jobs and webhooks use `systemActorFor(universityId)` with `withTenant`. Module code reads across institutes for the Zinny team only through `withPlatformRead(actor, action, { universityId? }, fn)` from `@/server/core`: it checks the platform action, refuses an actor signed in as someone, in a limited session, viewing as someone or using an API key, and runs `fn` in a read-only transaction, under that institute's row-level security when `universityId` is given. The only other exceptions are the one your brief names and the marketplace's two: its buyer side reads across institutes by design (`src/modules/marketplace/service.ts` uses `systemDb()` for reads only, and writes under the seller's row-level security), and, until admin redesign part 7 moves them into `withPlatformRead`, its Zinny pages (`src/modules/marketplace/seller.ts`) read across institutes with `systemDb()` for reads only, after `assertPlatform(actor, "platform.marketplace")`, and write under the seller's row-level security.
4. **Every table holding university data** has `university_id uuid not null` referencing `universities`. Row-level security is applied automatically to any table with that column. Money is integer paise. Dates are `YYYY-MM-DD` strings; times of day are in the university's time zone.
5. **Stay inside your ownership.** Only create or edit files listed under "You own" in your brief. Everything else is read-only for you, including: `src/db/schema.ts`, `src/server/**`, `src/components/**`, `src/contracts/**`, `src/app/globals.css`, `drizzle.config.ts`, `CLAUDE.md`, `docs/plan/**`, other modules' folders, and other agents' routes. `npm run check:ownership` must pass before you finish.
6. **Talk to other modules only through contracts** (`docs/plan/contracts.md`): emit and handle events, register into slots, and call the core API in `@/server/core`. Never import another module's files and never query another module's tables. If you need data another module owns, it must arrive as an event payload. Core tables (the ones in `src/db/schema.ts`) are frozen during a wave: you may read them directly with `select`, but change them only through the core API.
7. **No migrations.** Never run `drizzle-kit generate` and never commit files under `drizzle/`. Use `npm run db:push`. The integrator generates migrations after merging.
8. **Dependencies:** you may `npm install` packages. List every one in your handoff file. New environment variables go in `src/modules/<module>/ENV.md`, not in `.env.example`.
9. **Tables and enums are prefixed** with your module's prefix (given in your brief), so names never collide.
10. **Tests are part of the work.** Every rule you implement gets a test in `tests/<module>/`. Every new table gets a tenant isolation test using `expectTenantIsolated()` from `tests/helpers/isolation.ts`. All core tests must still pass.

## Rules added in the v2 first release (step 1, the base)

The details and signatures are in `docs/plan/contracts.md` (section 8, "Added in v2 first release", and section 11).

11. **A student always has a student record.** Make someone a student only through `ensureStudentRoleTx`, `admitStudentTx` or `assignRoleTxFlagged` (or call `ensureStudentRecordTx` yourself), so they get a row in `students` and a student ID. The record's name and contact are the institute's copy: never write `users` from student code. Fill-ins for existing rows go in `src/db/backfill.sql`, which must be safe to run any number of times.
12. **An order may have no batch.** `orders.batch_id` is empty for a paid website order that is waiting for a seat. Join orders to batches with a left join and show "No batch yet".
13. **No student in two classes at once.** A seat in a batch whose weekly classes overlap one the student already has is refused (`ConflictError`, code `"clash"`), for students and staff alike. Never add an override, an "anyway" button or a flag for it. Any new way into a batch calls `firmClashesTx` first, in the same transaction that gives the seat (it locks the student's seats so two requests at once can't both get in). Only a class moved or added on a single date may overlap; say so in a note.
14. **Keyed API routes** live under `/api/v1` and are registered by a module's `apiRoutes` (core's own are in `src/server/api/routes.ts`). A handler gets an actor for the key's institute, validates with `parse` from `@/server/api`, throws `ApiError` for refusals, calls services, and does its work in one `withTenant` call, so a test key (`actor.dryRun`) rolls all of it back. Keys never appear in logs, audit rows or error messages.
15. **Limited sessions.** A session opened by a mobile code or a website sign-in link counts only inside its institute and sets `actor.limitedSession`. Any service that touches account-wide data (`users` columns, sessions, rows with no institute) must refuse it. `createSignInLink` is only for the website connection, never for a signed-in person.

## Design and copy

- Use the components in `@/components/ui` and `@/components/forms` (Card, Badge, ButtonLink, Field, Input, DateField, Table, Tabs, Stat, Avatar, SeatMap, ActionForm, SubmitButton). Need a new component? Put it in `src/modules/<module>/components/`.
- **Tokens only.** Colours, text sizes and radii come only from the tokens in `src/app/globals.css`, never `text-[13px]`, `rounded-[22px]` or a raw hex colour.
  - Sizes: `text-caption` 12, `text-meta` 13, `text-body` 14, `text-lead` 16, `text-heading` 18, `text-title` 24, `text-display` 32, and `text-stat` for figures. Radii: `rounded-chip`, `rounded-control`, `rounded-card`, `rounded-board`.
  - `text-muted` is for secondary text and placeholders; `text-faint` only for icons, chevrons, separators and disabled things, never words people must read.
  - Public pages (landing, sign-in, the public marketplace, institute websites) keep Playfair Display and their own sizes, and so do the shared components they render (the list is in `tests/ui/public-sizes.test.ts`); an institute website's own colours (`var(--site-…)`) are its tokens.
- **Gold means "now" or "waiting for you", nothing else:** live now (the badge, the pulsing dot, the now line), the current period in a chart, the single most urgent dot in a Needs you list, count pills waiting for you and Zinny's "To review", Start or Join class while it is live, a seat held while someone pays, and the support-mode bar. At most two kinds of gold on a screen. Never gold: warnings (they are `warn`, orange), the selected menu item, focus rings, plan or trial badges, filter chips, ordinary chart bars, "Full", or decoration.
- **Status badges** take their word and tone from `statusTone()` in `@/components/status`: one word and one tone per state, everywhere.
- **Money and dates** go through `@/components/format` (`formatMoney`, `formatDate`, `formatTime`, `formatRange`, `formatRelative`, `formatCount`): whole rupees on dashboards and lists, paise only on invoices, receipts and payment forms; "7 Dec 2026", never all numbers. Never `toLocaleDateString`.
- **Date and time fields** are `DateField` and `TimeField` from `@/components/ui`, never a native `type="date"`.
- **Buttons:** at most one primary per view. A page's own destructive button is `danger` (outlined red); inside table rows and dense toolbars it is `quietDanger`; `dangerSolid` only for the final confirm of a destructive step (a typed confirmation or a confirm dialog). `gold` only for Start or Join class while it is live.
- The lint rules `zinny/*` in `eslint.config.mjs` warn on all of the above that a machine can see; `tests/ui/lint-baseline.json` records their counts, which may only go down.
- Copy: plain sentence case, active voice, buttons say exactly what happens ("Publish test", not "Submit"). No all-caps labels, no "→" on buttons, no exclamation marks. Errors say what went wrong and how to fix it.
- **Actions are buttons with icons, never bare text links.** Row and card actions (Edit, Archive, Delete, Download, Open, See all…) use `ActionLink` / `ActionAnchor` or `actionClass()` with `ButtonLabel` from `@/components/ui`; `SubmitButton` and `ButtonLink` add the icon by themselves. The icon comes from the label's first word (`src/components/action-icons.tsx`); pass `icon` when the label doesn't start with a verb. Delete and Remove show in red. Plain underlined links are only for words inside a sentence.
- **Motion, not hard cuts.** Nothing on screen just appears; everything animates from where it came from, so people never lose their place.
  - A card or row that opens a page grows smoothly into that page, and shrinks back into its exact origin on the way back (React `<ViewTransition name>` with the same name on both sides; see `src/modules/zinny-team-panel/components/data-motion.tsx`).
  - Menus, popovers and panels open outward from the button that triggered them, and fold back into it.
  - Lists that filter or reorder move their items to their new places; items leaving or arriving scale and fade.
  - Respect `prefers-reduced-motion`.
- Admin panel works on desktop and tablet. Learner screens are mobile first; check them at 390 px wide.

## Definition of done

- [ ] Everything in your brief's "Must have" works end to end in the browser
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run check:ownership` pass
- [ ] Every new table has an isolation test; every permission rule has an allow and a deny test
- [ ] Your module's `seed` adds realistic demo data to the Demo University
- [ ] Screenshots of your main screens saved to `docs/handoff/<agent>/` (desktop; learner screens also at 390 px)
- [ ] `docs/handoff/<agent>.md` written (template below), and all work committed on your branch

## Handoff file template — `docs/handoff/<agent>.md`

```md
# <agent> handoff
## Built
## Not built (and why)
## Contracts used / provided   (events emitted and handled, slots registered, core API calls)
## New packages
## New environment variables   (also in src/modules/<module>/ENV.md)
## Requests for other owners   (a missing permission action, a core API, a contract change)
## Known issues
```
