# Zinny admin redesign: the final plan

Final plan, 4 December 2026. It starts from the judges' winner (the "institute" proposal) and adds everything both judges named to graft from the "ux" and "operator" proposals. It was checked read-only against `/home/user/zinny`, branch `v2/step-2-connect`, including the uncommitted work in the tree, where part 1 ("Zinny decides who sells") is being built now. Paths are relative to the repository root.

Two kinds of numbers in this plan were measured rather than estimated:

- **Label widths**, with HarfBuzz from the Lexend font the app bundles (`@fontsource-variable/lexend`), at the sizes given.
- **Contrast ratios**, computed with the WCAG formula from the hex values given.

Contents: 1 what changes for the owner · 2 the shell · 3 the super admin panel · 4 the institute admin panel · 5 marketplace approval · 6 visual system · 7 permissions · 8 build order · 9 risks · appendix A, contract changes · appendix B, decisions for the owner

---

## 1. What changes for the owner

- **One clear layout, the same in both panels.** A dark rail on the left lists the areas, one icon and one word each. Beside it, every page of the current area is always listed, with nothing to open or expand. You can hide that list to give tables more room; the pages then sit as tabs along the top. Search (Ctrl K), Create, updates and your account are in the top bar.
- **The Zinny team panel becomes a control room for the whole platform.**
  - Home shows what needs you, what is happening right now, and how Zinny is growing.
  - Open any institute to see every part of it, read only, without entering it. One click enters support mode to change things.
  - Monitors show live classes, every change anyone made, payments, messages, scheduled jobs and server errors, across all institutes.
- **You decide who sells on the marketplace.**
  - An institute applies. Zinny approves, declines, pauses, resumes, ends or turns on its selling, with a reason the institute sees.
  - Only approved institutes appear anywhere on the marketplace. Demo Institute and Riverside College keep selling.
  - This is built in the working tree and is being finished first.
- **Live classes is its own area for institutes.** It opens on Today: classes live now, what is next, and what needs attention. It also holds the timetable across all batches, every batch in one list, each batch's workspace, each class's page, attendance across the institute, class recordings, changes and holidays, and its settings. Faculty land here.
- **Marketplace is its own area for institutes.** Overview, listings, discount codes, orders, buyers, analytics, storefront and seller status, apart from courses and finance. Until Zinny approves, it shows the institute where it stands and how to apply.
- **Institute admins get complete control of their own institute.** They can:
  - edit their own details;
  - see their own activity log, including every Zinny visit;
  - change staff roles in place;
  - archive and delete courses;
  - cancel one day for every batch with "Add a holiday";
  - answer every kind of admission request in one inbox;
  - find anything with search.
- **Pages show what is going on; forms open in side panels.** No page is a wall of open forms.
- **A precise visual system:**
  - 7 text sizes instead of 30, and 4 corner radii instead of about 17;
  - gold only for "now" and "waiting for you", and warnings in their own orange;
  - one table, one filter bar and one pager;
  - one date format and one money format;
  - everything animating from where it came from.
- **Every Zinny action is accountable.** It needs a reason, it is time-limited when it acts inside an institute, and it is written in that institute's own log. Destructive actions need a second Super Admin.
- **It ships in 16 parts.** Each part works on its own and keeps today's links working, because old addresses redirect. Appendix B lists the decisions still yours to make; each has a default, so building can start now.

---

## 2. The shell both panels share

```
 rail 88       page column 248          content: 880 px at 1280; 1128 px with the page column hidden
+-------------+------------------------+------------------------------------------------------------------+
| [logo]      | Live classes           | [Search          Ctrl K]          [Create] [Updates] [?] [AA]    |
|             | Demo Institute         +------------------------------------------------------------------+
| Home        |                        | Live classes / Batches / Data Analytics                          |
| Live classes| Today               (*)| Weekday morning (Running)  [Change a class] [Add students] [More]|
| People      | Timetable              | Mon to Fri, 9-11 am . 7 Dec 2026 to 7 Mar 2027 . 18 of 25 seats  |
| Courses     | Batches                | Overview   Schedule   Students   Plan   Attendance   Settings    |
| Finance     | Attendance             | ---------------------------------------------------------------- |
| Marketplace | Class recordings       |                                                                  |
| Website     | Changes and holidays   |   tab content                                                    |
| Insights    | Settings               |                                                                  |
| ----------  |                        |                                                                  |
| Settings    | [Hide pages]           |                                                                  |
+-------------+------------------------+------------------------------------------------------------------+
```

- **Rail.** One item per area. "Live classes" (69.9 px) and "Marketplace" (73.7 px) each fit on one line in an 80 px item. Count badges appear only for things waiting for you.
- **Page column.**
  - Lists every page of the current area, grouped, never folding.
  - Its head names the area, then the institute and your reach in it, for example "Demo Institute · Own department" or "Demo Institute · View only". The reach is left out when you have full access.
- **Top bar.**
  - With the page column shown, it holds search, Create, updates, help and your account.
  - With the page column hidden (any width), and always on tablets (768 to 1279 px), the area's pages sit in the top bar as tabs, with a More menu for the rest. The page you are on is always one of the visible tabs.
- **Phones.** A Menu button opens a full-screen sheet with the areas as a grid, then the current area's pages.
- **Bars above the top bar** (36 px each):
  - support mode, in gold;
  - signed in as someone, in ink;
  - looking inside an institute or viewing as a learner, in info blue.
- **Record pages** (a batch, a course, an institute, a person, a listing) have crumbs above the title, a header with facts and actions, then underline tabs.
- **Each area has its own home page and address.** Exact measurements are in 6.6.

---

## 3. The super admin panel (Zinny team panel, `/platform`)

### 3.1 Three kinds of power

| Kind | What it covers | How |
|---|---|---|
| **Decide** | Platform decisions no institute can make | Directly on the panel. Includes: approve, decline, pause, resume, end or turn on sellers; review and take down listings; switch modules and set limits; change institute status (suspend, freeze, archive, delete); edit basics, licences, plans, invoices, fee rules and any institute's roles; lock accounts and end sessions; resend messages; rerun jobs; retry refunds |
| **See** | Every part of every institute, and the whole platform | The institute control room shows every section of one institute, read only. Monitors cover classes, activity, payments, messages, jobs and errors across institutes. Home has one "Needs attention" queue |
| **Act inside** | Anything an Institute Admin or one person can do | Support mode, one click from any institute, person, listing or order. Look inside, which opens the institute's own admin panel read only. Sign in as. View as a learner |

None of these bypass the rules that stand today:
- `can()` never passes just because someone is a Super Admin.
- Platform roles never match institute targets (`scopeContains`, `src/server/authz/engine.ts`).
- Every write inside an institute names who really did it, through the support session, `impersonatedBy`, or the Zinny person's actor pointed at that institute. The write lands in that institute's own audit log.
- No clash override exists for anyone (CLAUDE.md rule 13).

### 3.2 Areas and pages

Rail order: Home, Institutes, Marketplace, Monitor, People, Billing, Content, Analytics. System and Team sit at the rail's foot.

**Home**

| Page | Address | Shows | You can | Needs |
|---|---|---|---|---|
| Overview | `/platform` | Title "Overview", with no greeting. The subtitle is a sentence of links, for example "4 need you · 3 classes live · 1 job failing". Then four blocks:<br>1. **Needs attention**: the queue in 3.4, with filter chips and counts per kind. At most 8 rows, then "See all" expands it in place.<br>2. **Right now**: classes live (and in how many institutes), people active in the last 15 minutes, support and sign-in-as sessions open, payments in the last hour (count and ₹), server errors in the last hour. Refreshes every 30 s; each figure opens its monitor.<br>3. **Growth**: a period picker (This month, Last 30 days, This financial year, Custom). New institutes, new students, enrolments, money through Zinny by channel, marketplace sales and Zinny revenue, each with "was …" for the previous period. One chart, with tabs choosing the metric.<br>4. **Licences ending in 30 days**: the top 6 | New institute (primary). Start a support session (sheet). One action on each attention row | Any team role. Each block follows its own permission |

**Institutes**

| Page | Address | Shows | You can | Needs |
|---|---|---|---|---|
| All institutes | `/platform/institutes` | 25 per page, sorted, filtered and counted in SQL. This replaces `listUniversities()`, which loads every institute and filters in memory. Columns:<br>- institute, with its web address under the name, so two institutes with the same name can be told apart<br>- status<br>- plan and licence end ("24 Dec · in 20 days", worked out when the page renders)<br>- students against the cap, as a meter<br>- seller state<br>- mode<br>- last active<br>- a health dot whose tooltip lists the issues<br>Filters: status, plan, seller state, mode, licence ends within 30 days, has issues. Search by name, web address, GSTIN or admin email | Open an institute: the row grows into its control room. Row More: Enter support mode, Look inside, Edit licence, Suspend. New institute. Download CSV | `platform.manage_universities` |
| Sign-ups | `/platform/signups` (onboarding owns it) | Self sign-ups with their documents and trial state. Search. Status chips: Documents waiting, Trial running, Frozen, Done. Paging | Approve or reject a document, with a note. Extend a trial | `platform.manage_universities` |
| Support sessions | `/platform/support` | Open sessions, each with who, where, reason, time left and changes made. Latest sessions | Start a support session: a sheet with an institute picker and a quick reason ("Helping them set up", "Fixing a problem they reported", "Checking data they asked about") or your own words of 5 or more characters. Leave. Add 60 minutes to your own session, once (Super Admin). Force-end someone's session, with a reason. "See changes" opens Monitor, Activity filtered to that session | `platform.support_mode` |
| New institute | `/platform/institutes/new` | One of the few full-page forms. It asks for:<br>- name and web address<br>- mode: shared or white label, fixed once made<br>- time zone and GST state<br>- the Institute Admin<br>- an optional licence<br>- seller state: Not selling or Selling (Selling calls `setMarketplaceAccess` with "turn on" in the same request) | Create institute | `platform.manage_universities`. The licence also needs `platform.licences`, and Selling needs `platform.marketplace` |
| Control room | `/platform/institutes/[id]/…` | See 3.3 | | `platform.manage_universities` or `platform.inspect`; each section follows its own permission |

**Marketplace.** The marketplace module owns `src/app/platform/marketplace/**`.

| Page | Address | Shows | You can | Needs |
|---|---|---|---|---|
| Overview | `/platform/marketplace` (it redirects to Sellers today) | A period picker. Sales before GST, orders, buyers, refunded and net, each against the previous period. Checkout conversion. A sales chart. Top sellers and top listings. Sellers by state. Applications waiting. Median time to a seller decision | Open a seller or a listing | `platform.marketplace`, or `platform.view_analytics` for reading the figures |
| Sellers | `/platform/marketplace/sellers` (built) | Chips with counts: To review, Selling, Paused, Not approved, Not selling. Columns: institute, plan or trial, applied on, ready to sell, listings on sale, sales in 30 days, open content flags, state | Open the seller page | `platform.marketplace` |
| Seller page | `/platform/marketplace/sellers/[universityId]` (built) | The state, with who decided, when and why. The application. Readiness. Listings. Sales. The decision history, read from the audit log | The decisions in 5.6. Open storefront. Enter support mode. History of this record | `platform.marketplace` |
| Listings | `/platform/marketplace/listings` (part 14) | Every listing on Zinny. Chips: To review, On sale, Changes needed, Paused, Off sale, Taken down, Removed. Filters: institute, kind, price. Search | Approve. Send back with a note. Take down, with a reason. Put back | `platform.marketplace` |
| Orders | `/platform/marketplace/orders` | Marketplace orders across institutes: date, buyer, institute, listing, amount, GST, status, refund | Open the order, read only. Open in institute | `platform.marketplace` or `platform.finance` |
| Buyers | `/platform/marketplace/buyers` | Marketplace learners: purchases, spend, institutes bought from, first and last purchase | Open the person | `platform.marketplace` |

The contact address and the seller terms stay environment settings (`src/modules/marketplace/ENV.md`). A Settings page arrives with listing review (part 14). It will hold who may apply, the default review mode, live seats by default, the terms version and link, and the reply time shown to applicants.

**Monitor**

| Page | Address | Shows | You can | Needs |
|---|---|---|---|---|
| Live now | `/platform/monitor/live` | **Classes now and in the next 60 minutes**, across institutes (live-classes panel): institute, course and batch, teacher, link set or not, started from Zinny or not, joined out of expected.<br>**Zinny inside institutes** (team panel): support and sign-in-as sessions, with time left.<br>**People online** (identity): active in the last 15 minutes, by institute.<br>Refreshes every 30 s | Look inside that class's page. Enter support mode. Force-end a session, with a reason (`platform.support_mode`) | `platform.inspect` |
| Activity | `/platform/monitor/activity` (team panel; `/platform/support/log` redirects here) | Every audit entry on Zinny, by anyone. Columns: when (IST); who, with a badge such as "Zinny team", "In support mode", "Signed in as them", "API key: Website" or "System"; institute; what happened, from a label map that falls back to the action key; the record, linked; details, which expand into before and after.<br>Saved views: Changes in support sessions, Database changes, Role changes, Money changes, Marketplace decisions, Zinny team.<br>Filters: institute; person (anyone); kind of change; record type and id; from and to. Compact rows, cursor paging on `(at, id)` | Open the record. Download CSV of up to 50,000 rows; the download is logged | `platform.activity`. Someone with only `platform.support_mode` sees Zinny and support activity, which is today's rule |
| Payments | `/platform/monitor/payments` (payments panel) | Orders across institutes by status and channel. Refunds due and failed, with their age. Gateway webhooks that failed, with attempts and the last error | Retry a failed refund. Replay a webhook. Both run as the Zinny person pointed at the institute, and are logged there | `platform.finance` or `platform.monitor` |
| Messages | `/platform/monitor/messages` (notifications-delivery panel) | Email, SMS and WhatsApp deliveries by channel and status, over 24 hours and 7 days. Failures with their last error. Recipients masked. A Suppressions tab | Resend. Remove a suppression | `platform.monitor` |

**People**

| Page | Address | Shows | You can | Needs |
|---|---|---|---|---|
| Accounts | `/platform/people` | One row per person, not one per person per institute. Columns: name and email, mobile, institutes (the count and the first two), roles, last seen, account state. Chips: Everyone, Learners, Staff, Parents, Zinny team. Filters: institute, role, last seen, state. Search by name, email, mobile or student ID. Every view is logged (`plat.people.view`) | Open. Sign in as. More: Set password, Sign out everywhere, Lock account | Super Admin |
| Person | `/platform/people/[id]` | Tabs:<br>- Overview: institutes and roles, totals<br>- Sessions: method, device, IP with the last block hidden, last seen<br>- Sign-ins<br>- Orders<br>- Activity | Edit identity. Set password. End one session or all. Lock or unlock. Sign in as. View as (learner roles). Enter support mode at one of their institutes. History of this record | Super Admin |
| Sessions | `/platform/people/sessions` | Every signed-in session now: person, method, institute limit, device, last seen. Sign-in-as and support sessions are marked | Sign out a session | Super Admin |
| Privacy requests, Breach register | `/platform/privacy`, `/platform/privacy/breaches` | As today (privacy module) | As today | `platform.manage_universities` |

**Billing.** These are the existing pages, regrouped, plus one new page.

| Page | Address | Change |
|---|---|---|
| Plans and prices | `/platform/plans` | List pattern. Editing stays Super Admin only |
| Licences | `/platform/licences` | Chips: All, Renewing in 30 days, Over 90% of a cap, Warnings, No licence. Renewals live here; the "Coming up" card leaves Invoices |
| Invoices | `/platform/billing` | Status chips. An institute picker replaces the address-only `?university=` filter |
| Fee rules | `/platform/fees` | Unchanged features, new layout |
| Billing settings | `/platform/billing/settings` | Unchanged |
| Zinny's details (new) | `/platform/billing/details` | Zinny's legal name, GSTIN, state, address, invoice prefix, bank details, and the support contact shown to institutes. Today these come only from environment variables, which stay as the fallback. Super Admin |

**Content**

| Page | Address | Change |
|---|---|---|
| Course review | `/platform/content` | Tabs: To review, Flagged, Reviewed. The filter bar replaces "Show". New: Unpublish course, which needs a reason and is written in the institute's own log (`platform.content_review`). From part 14, also "Take down its listings" |
| Flags | `/platform/content?tab=flags` | Open and resolved flags. Account Managers read only |

**Analytics** (`platform.view_analytics`). Each page has one period picker, and a "How it's counted" popover under every figure.

| Page | Address | Figures |
|---|---|---|
| Growth | `/platform/analytics` | Institutes by status and plan over time; sign-up to trial to paid; new and active learners; enrolments |
| Revenue | `/platform/analytics/revenue` (also needs `platform.finance`) | Invoiced, collected, outstanding and overdue each month. MRR is the sum, over licences running today, of net price ÷ months in the term; ARR is MRR × 12. Renewals due in 30, 60 and 90 days. Licences that ended without renewal |
| Money through Zinny | `/platform/analytics/money` | Orders by channel (portal, desk, website, marketplace) across institutes: gross, GST, refunds, net |
| Usage | `/platform/analytics/usage` | Classes held, attendance recorded, tests submitted, active learners, from module panels |
| By institute | `/platform/analytics/institutes` | Today's per-institute table, with names linking to the control room |

**System** (rail foot)

| Page | Address | Shows | You can | Needs |
|---|---|---|---|---|
| Jobs and events | `/platform/system/jobs` | Every registered job: schedule, last run, typical duration, institutes failing, failing since, next run expected. A job opens its state per institute, with the last error. Event deliveries that keep failing: event, handler, institute, attempts, last error, next attempt | Run now, for one institute or all (logged as `plat.job.run`). Retry a delivery. Skip a delivery, with a reason | `platform.monitor`. Run now and Skip are Super Admin only |
| Errors | `/platform/system/errors` | Server errors grouped by fingerprint: route, message, count, institutes affected, first and last seen. A group opens its occurrences | — | `platform.monitor` |
| Data console | `/platform/data` | As today, with the guards in 3.5 | As today | Super Admin |

**Team** (rail foot): Members (`/platform/team`) and Roles and permissions (`/platform/roles`), both Super Admin only, as today.

### 3.3 The institute control room

At `/platform/institutes/[id]` the page column changes. It shows "Back to all institutes", then the institute's name and seller badge, then its sections. Each section is its own route under `/platform/institutes/[id]/`.

**The header** is the same on every section:
- The name, with status, plan and seller badges.
- One line of facts: web address · on Zinny since · Institute Admin · licence ends.
- **Enter support mode** (primary). It reads "Go to its admin panel" while you are in a session there.
- **Look inside** (secondary).
- More: Open website, Open storefront, Sign in as an admin, Copy web address, History of this record.

| Section | Shows | You can | Data from |
|---|---|---|---|
| Overview | A health checklist. Each line is a green tick, or a dot with an action, for: licence, caps, seller state, website connection, web addresses, failed jobs, failed messages, refunds due, privacy deadlines, open flags. These are the Needs attention rows for this institute only. Then a stat strip: students, staff, published courses, running batches, classes this week, collected this month, marketplace sales this month. The Institute Admins to contact. The last 10 activity entries | Edit basics, in a sheet | Core tables, the team panel, `platformAttention` |
| People | Tabs: Staff, Students, Parents | Open the person. Sign in as. View as a learner. "Change roles in support mode" opens the institute's staff page inside support mode | Core |
| Classes | Today's classes; running and upcoming batches; attendance this week; students below the threshold; classes in the next 7 days with no link | Look inside Live classes | live-classes panel |
| Courses | Each course with status, batches, students, review state and open flags | Review. Flag. Unpublish, with a reason | Core and content review |
| Money | Orders by channel. Refunds due or failed. Overdue fees | Open an order through Look inside | Core and the payments panel |
| Marketplace | The seller page component, the same one as Marketplace › Sellers › seller | The decisions in 5.6. Take down a listing (part 14) | marketplace panel |
| Website | Web addresses (`tenant_domains`). Whether the hosted site is published. The website connection's state and last call. API keys, by prefix only | Revoke an API key, with a reason, as the Zinny person pointed at the institute | Core, website-builder and connect panels |
| Modules and limits | Modules on or off and why (plan or Zinny). Student and staff caps as meters. Enforcement. Grace end. Trial end | Switch a module, with a reason. Change enforcement. Extend grace. Extend the trial (part 15) | team panel |
| Billing | Licence, seat packs, Zinny invoices | Edit licence. Add seat packs. New invoice | team panel |
| Roles | The institute's role switches | Change any role, including Institute Admin | Super Admin |
| Activity | This institute's whole audit log | Filter. Download | `platform.activity` |
| Settings | Basics in read view. Status and lifecycle | Edit basics (sheet). Suspend or reactivate. Freeze or unfreeze. Archive or restore. Delete, which needs a second Super Admin (part 13). Suspend and Archive ask you to type the web address | `platform.manage_universities` |

**How module data reaches the control room without breaking rule 6.** Core gets `inspectActorFor(staff, universityId)`:
- It checks `platform.inspect`.
- It returns an actor for that institute with read-only grants: every `*.view` action, plus `finance.view`, `attendance.view`, `marketplace.view`, `audit.view` and `insights.view`.
- It sets `viewedBy`, so `withTenant` rolls back any write, as it already does for view-as (`src/server/tenant.ts` L23 to L37).

Module panels receive that actor and call their normal services under the institute's row-level security; they need no `systemDb()`. Each visit writes `plat.inspect.view` once to the institute's log: once per person, per institute, per 30 minutes.

**Two kinds of link** appear across the panel:
- **"History of this record"**, on every record page, opens Monitor › Activity filtered to that record.
- **"Open in institute"**, on every Zinny-side record (an order, a listing, a course, a person's role), starts support mode with the exact admin page as the place to land.

### 3.4 What is monitored, and how

**(a) Needs attention** (Home, and the control room's Overview for one institute). Each module contributes rows through a new `platformAttention` slot. Each row is `{ key, text, detail?, count, tone, href, link }`, where tone is attention, warn or danger.

| Row | Shown when | Tone | Reader | Action |
|---|---|---|---|---|
| Seller applications | `seller_access.state = 'applied'` | attention | marketplace | Review sellers |
| Listings to review | `mkt_listings.status = 'in_review'` (part 14) | attention | marketplace | Review listings |
| Sign-up documents | Documents waiting for review | attention | onboarding | Review sign-ups |
| Courses to review, open flags | `plat_content_*` | attention | team panel | Open review queue |
| Trials ending | Ends within 2 days | warn | onboarding | Open sign-up |
| Licences ending | Ends within 30 days, not renewed | warn | team panel | Renew licence |
| No licence | Active, not on trial, no licence | warn | team panel | Set up licence |
| Over a cap | At or above 100% of a cap | warn | team panel | Open limits |
| Refunds due too long | `refund_due` for more than 3 days | warn | payments | Open payments |
| Messages failing | Over 5%, or over 20, failed on a channel in 24 hours | warn | notifications-delivery | Open messages |
| Jobs late or never ran | No run for twice the job's interval | warn | core | Open jobs |
| Privacy requests due | Due within 3 days | warn | privacy | Open request |
| Zinny invoices overdue | Unpaid past the due date | danger | team panel | Open invoice |
| Refunds failed | `pay_refunds` failed | danger | payments | Open payments |
| Webhooks failing | Failed or rejected in 24 hours | danger | payments | Open webhooks |
| Jobs failing | `job_states.failures_in_row` of 2 or more | danger | core | Open jobs |
| Deliveries stuck | 5 or more attempts | danger | core | Retry or skip |
| New server errors | A new fingerprint in 24 hours | danger | core | Open errors |
| Privacy requests overdue; breach clocks | Past due; any 72-hour clock running | danger | privacy | Open |

How the rows behave:
- **Order.** Rows sort by tone (danger, then attention, then warn), then by age.
- **Dots.** Danger rows have a red dot and warn rows an orange one. Only the first attention row's dot is gold.
- **Counts.** The Home badge on the rail counts only the attention rows: what waits for a Zinny decision.
- **Cache.** Each source is cached for 60 s.
- **One test per source** checks that a row's count equals the number of items on the page its link opens.
- **Optional digest.** A daily email at 8:30 am IST to Super Admins with the same counts (notification kind `platform.digest`).

**(b) The monitors**

| Monitor | Freshness | Computed from |
|---|---|---|
| Live now | Polls every 30 s, cached 60 s | Core `scheduledBatches` and `expandSessions` for today, for active institutes only, joined to `live_sessions` and `live_attendance` by the live-classes reader |
| Activity | On load, cursor paging | Core `audit_log`, with new indexes `(at desc, id desc)` and `(action text_pattern_ops, at desc)` |
| Payments | On load | Core `orders`, and the payments reader over `pay_refunds` and `pay_webhook_events` |
| Messages | On load | The notifications-delivery reader over `notif_deliveries` and suppressions |
| Jobs and events | On load | Core `job_ticks`, `job_states` and `domain_event_deliveries` |
| Errors | On load | Core `app_errors` |

**(c) Reading across institutes: `withPlatformRead`** (`src/server/platform-read.ts`, new in core)
- Signature: `withPlatformRead(actor, action, { universityId? }, fn)`.
- **Checks.** It checks `canPlatform(actor, action)`. It refuses an actor that is signed in as someone, in a limited session, viewing as someone, or using an API key.
- **Read only, enforced by Postgres.** It runs `fn` in a READ ONLY transaction (Drizzle's `accessMode: "read only"`):
  - with a `universityId`, on the app connection, under that institute's row-level security;
  - without one, on the system connection.
- **Who uses it.** Every `platformAttention` and `platformPanels` reader, and every Zinny page that reads across institutes, including the marketplace's Zinny pages, whose `systemDb()` reads in `src/modules/marketplace/seller.ts` move into it in part 7.
- **Test.** An insert inside it throws.
- **CLAUDE.md rule 3** names it as the only way module code reads across institutes for Zinny. This replaces a select-only `systemDb()` exception kept by convention.

**(d) Job health.**
- **`job_ticks`** (core, no `university_id`, so the app role cannot read it): one row per scheduler call. Columns: every (minute, hour, day or events), started_at, finished_at, ms, jobs, institutes, failures. Kept 30 days.
- **`job_states`** (core): primary key `(job_id, university_id)`. Columns: last_run_at, last_ok_at, last_ms, last_error (scrubbed), failing_since, failures_in_row.
  - `src/server/jobs-runner.ts` updates it in place after each job for each institute, so it never holds more than jobs × institutes rows.
  - The app role may only read it; it joins `seller_access` in the read-only list in `src/db/policies.sql`.
- **The schedule today.** `vercel.json` calls only `/api/jobs/run?every=day`. Until that changes:
  - Health shows a banner: "Only the daily run is scheduled here. Jobs that run every minute or every hour, and the event drain, never run."
  - Each such job reads "Never ran here".
  - Adding the hourly and minute calls is an owner decision (appendix B).

**(e) Server errors.** `app_errors` is a core table with no `university_id`, so the app role cannot read it; the institute is kept only as its slug.
- Columns: id, at, fingerprint, route_type, route (the pattern), path (ids replaced by `:id`), method, message, stack (the first 5 frames), uni_slug. The fingerprint is a hash of the route and the message, with numbers and ids replaced.
- It is written by `onRequestError` in a new `src/instrumentation.ts`, through core `recordError()` on the system connection.
- Before anything is saved, a scrubber removes email addresses, phone numbers, API keys (`zk_live_…`, `zk_test_…`), bearer tokens, cookies, query strings and long tokens.
- Rows are kept 30 days; `core.daily-housekeeping` prunes them.

**(f) Personal data.** Every monitor that shows people across institutes logs the view (`plat.<page>.view`), as the people pages do today (DPDP). Recipients are masked in Messages, IP addresses lose their last block, and CSV exports are capped and logged.

### 3.5 The doors into an institute

| Door | Who | How long | What it does | Logged |
|---|---|---|---|---|
| Support mode | `platform.support_mode` | 2 hours. A Super Admin may add 60 minutes once | Act as the institute's Institute Admin, with Zinny's default grants. Quick reasons. One click from the control room, the person page, listings, orders, every "Open in institute" link, and the palette. On leaving, a summary "Changes made in this session" lists every change, roles given first | Enter, exit and force-end in the platform log. Every change in the institute's log, with the session id |
| Look inside (new) | `platform.inspect` | 30 minutes; open it again to renew | The institute's own admin panel, read only. Every server action is refused before it runs, through the existing `isChangeRequest()` guard (`src/server/context.ts` L187), and any write a page makes is rolled back (`viewedBy`). The info bar reads "You're looking inside Demo Institute, read only. Ends in 28 min.", with Make changes in support mode, and Leave | Start and stop in the institute's log |
| Sign in as | Super Admin | 2 hours, never extended | Become one person in every institute they belong to. New: refused for anyone who holds a Zinny team role | Start and stop in the platform log and in each of the person's institutes. Changes are logged as the person, with `impersonatedBy` |
| View as | Super Admin | 30 minutes | A learner's app, read only | Start and stop in the institute's log |
| Data console | Super Admin | — | Any row of any table, with these guards (new):<br>- Writes are refused on `enrolments`, `role_assignments`, `sessions`, `api_keys`, `support_sessions` and `seller_access`, and on the `status` and `mode` columns of `universities`. Each refusal points to the tool that keeps that table's rules.<br>- `audit_log` and `domain_events` stay read only.<br>- A delete of more than 50 rows, or of a `universities` row, needs a second Super Admin (part 13) | `plat.data.*` in the platform log and, new, in the institute's own log |

These refusals stay as they are:
- No clash override for anyone.
- Platform roles never match institute targets.
- Limited sessions stay limited.
- No roles or API keys given to yourself in support mode.

### 3.6 What Zinny can do to each kind of record

Each record's More menu lists exactly its row below. Each row has an allow test and a deny test; for example, an Account Manager cannot sign in as someone, and a Support Agent cannot take down a listing.

| Record | Directly from the panel | Seen in | Through a door |
|---|---|---|---|
| Institute | Edit basics. Suspend, reactivate, freeze, unfreeze, archive, restore. Delete, with a second Super Admin. Licence, seat packs, invoices, fee rules, roles. Seller state. Modules and limits. Revoke an API key | Control room; Look inside | Support mode: anything its Institute Admin can do |
| Person | Edit name, email and mobile. Set password. End one or all sessions. Lock or unlock | Person page | Sign in as; View as (learners) |
| Seller | Approve, decline, pause, resume, end, turn on. Review mode. Live seats | Seller page | Support mode, for its listings and codes |
| Listing | Approve. Send back with a note. Take down. Put back | Marketplace › Listings | Support mode: edit, pause |
| Course | Flag, resolve, mark reviewed. Unpublish, with a reason | Content › Course review; control room Courses | Support mode: edit, archive |
| Order or refund | Retry a failed refund. Replay a failed webhook | Monitor › Payments; Marketplace › Orders | Support mode: send a refund |
| Message | Resend. Remove a suppression | Monitor › Messages | — |
| Job | Run now, for one institute or all (Super Admin) | System › Jobs and events | — |
| Event delivery | Retry. Skip, with a reason (Super Admin) | System › Jobs and events | — |
| Support session | Force-end, with a reason. Add 60 minutes to your own, once (Super Admin) | Institutes › Support sessions; Monitor › Activity | — |
| Any row | — | System › Data console | Data console write, except the guarded tables in 3.5 |

### 3.7 Search and commands (Ctrl K, or `/`)

There is one palette: `src/components/command-palette.tsx`, fed by `/platform/search`.

**Go to:** every area and page. Old names are kept as keywords, so "Users", "Activity log" and "Data" still find their pages.

**Records:**
- institutes, by name, web address or GSTIN
- people, by name, email, mobile or student ID (Super Admin)
- plans
- Zinny invoices, by number
- institutes' invoices and orders, by number or gateway payment id
- courses, listings and batches, each with its institute
- support sessions

**Actions:** Enter support mode at…, Sign in as…, Look inside…, Run job…, Open table…, Review selling requests, New institute, New invoice.
- Each action opens the same sheet or page as its button. Nothing runs from the palette alone.
- Every group is looked up only when the person may open that kind of thing. People searches are logged, as today.
- `lib/search-index.ts` stops promising things that don't exist: bank details, freeze, refunds, export and MRR, until each arrives.

### 3.8 One home per job (Zinny side)

Every shortcut opens the same sheet or page as the home; none copies it. This table is an acceptance test.

| Job | Today | Its one home | Shortcuts that open the same thing |
|---|---|---|---|
| Start support mode | 5 places | The "Start a support session" sheet | Control room header, person page, Home, palette, every "Open in institute" link |
| Sign in as | 5 places | Person page header | Accounts row More, control room People, palette |
| Edit a licence | 5 places | Billing › Licences › licence page | Home row, control room Billing, institutes row More |
| See renewals | 3 places | Billing › Licences, "Renewing in 30 days" | Home "Licences ending" block |
| Decide on a seller | — | Marketplace › Sellers › seller page | Home row, control room Marketplace, institutes column, palette |
| Run a job | — | System › Jobs and events | Palette "Run job…" |

---

## 4. The institute admin panel (`/{uni}/admin`)

### 4.1 Areas in rail order, and who sees them

Areas and pages are worked out from actions (`reach` and `can`), so custom and edited roles get exactly what they grant. Today's built-in table (`SECTION_ACCESS`) becomes the expectation of the access-parity test.

| # | Area | Home address | Institute Admin | Board or owner | Accounts and fees | HOD | Faculty |
|---|---|---|---|---|---|---|---|
| 1 | Home | `/admin` | full | view | money view | own dept | own batches |
| 2 | Live classes | `/admin/live` | full | view | – | own dept, no Settings | own batches; no Changes and holidays, no Settings. **Faculty land here** |
| 3 | People | `/admin/users/students` | full | view: Students, Staff, Departments | – | own dept | – |
| 4 | Courses | `/admin/products/courses` | full | view | – | own dept | own batches |
| 5 | Finance | `/admin/finance` | full | view | full | – | – |
| 6 | Marketplace | `/admin/marketplace` | full; applies to sell | view | view | own dept; can't apply | – |
| 7 | Website | `/admin/website` | full | – | – | – | – |
| 8 | Insights | `/admin/insights` | full | view | Reports, money reports only | own dept | – |
| 9 | Settings (rail foot) | `/admin/settings` | full | – | Invoices and GST | – | – |

Faculty reach "My public profile" from the account menu.

Rail badges are rare and always mean something:
- People: a gold count of admission requests waiting.
- Live classes: a pulsing gold dot while a class is live.
- Marketplace: a red dot while Zinny has paused selling.
- Settings: an orange dot while the licence ends within 30 days or the trial is ending.

### 4.2 Always present: top bar, Create, search and banners

- **Top bar** (56 px, sticky). Search (Ctrl K or `/`), **Create**, Updates (a bell with the unread count), Help (a sheet with Zinny's support contact and short guides), and the account menu. The menu holds Your profile, My notifications, My public profile (faculty), Learner app, Switch institute (if you have several) and Sign out. The sidebar foot no longer holds the account block.
- **Create menu.** Each item is filtered by permission and opens a sheet in place, except where a page is named.

| Item | Opens | Needs |
|---|---|---|
| Add a student | Sheet | `user.create` |
| Import students | People › Import (page) | `user.import` |
| New course | The New course page | `course.create` |
| New batch | Sheet | `batch.create` |
| Add an extra class | Sheet | `batch.update` |
| Add a holiday | Sheet | `batch.update` |
| Record a payment | Sheet | `finance.manage` |
| Create an invoice | Page | `finance.manage` |
| New listing | Sheet | `marketplace.manage`, while Selling |
| New discount code | Sheet | `marketplace.manage`, while Selling |
| Send an announcement | Sheet | `batch.teach` |
| Invite staff | Sheet | `user.manage_roles` |

- **Search.** The palette shows groups of up to 5 results:
  - pages (old names kept as keywords: "Arrivals", "Products", "My timetable", "Seats")
  - actions (the Create items)
  - students, by name, mobile, student ID or email
  - staff
  - courses
  - batches
  - invoices, by number
  - orders, by ID or website reference
  - module results through a new `adminSearch` module field: listings, tests, enquiries

  The core service is `src/server/services/search.ts`, behind `src/app/[uni]/admin/search/route.ts`. It runs in `withTenant`, limited by `reach`.
- **Banners.** The licence and trial banners register through a new `adminBanners` slot, so the layout stops importing modules.
  - They show only on Home and on Settings › Plan and usage.
  - In the licence's last 7 days, or after it ends, a slim 36 px warn bar shows on every page and can be hidden for 24 hours.

### 4.3 Home

| Page | Address | Shows | You can |
|---|---|---|---|
| Overview | `/admin` | 1. **Get set up**: for new institutes, a stepper with its next action; it can be hidden.<br>2. **Today board** (green, at most 220 px tall): the date as the title, one summary line ("6 classes today · 1 live now · 11 things need you"), and today's timeline with the gold now line. Each class opens its class page. Four on-dark buttons with icons: Add a student, Record a payment, Send an announcement, Add an extra class.<br>3. **Stat strip**: students enrolled, classes this week, collected this month, and marketplace sales this month while Selling (otherwise attendance this week). Each figure links to its area and has a definition tooltip.<br>4. **Two columns, 2:1.** Left: **Needs you**, up to 6 rows from every area, each with the area's icon and one action, then "See all 14". Right: **Today's classes** (up to 5, one action each) and **Batches filling up** (5 rows with 6 px bars) | One action per row |
| Needs you | `/admin/inbox` | Every attention row from every area, with filter chips per area | Act on each row; the row opens that job's home |
| Announcements | `/admin/announcements` | Sent announcements: audience, headline, sent by, when, students reached. They are stored in a new core table `announcements`, written by `sendAnnouncement` (`src/server/services/daily.ts`) | Send an announcement (sheet) |
| Updates | `/admin/updates` | The notifications feed. The bell shows the last 10 | Mark read |

Some roles see their own version:
- **Faculty** see their own classes on the board, and their grading and registers in Needs you.
- **Accounts and fees** get a money board: collected this month with 14-day bars, overdue fees and refunds due.

Leaving Home: the second copy of today's classes, the empty Updates card, the invite strip, and the `attendance-today` card, which never shows (`src/app/[uni]/admin/page.tsx` L371).

### 4.4 Live classes (its own area)

The area has seven pages. Each batch has a workspace and each class has a page below them.

| Page | Address | Shows | You can |
|---|---|---|---|
| **Today** (area home) | `/admin/live` | A **board** with today's classes on one timeline across every batch in reach, and the gold now line. Above 12 batches a day, the board shows only a "now" summary and the list carries the rest.<br>**Right now**: one card per live class, with teacher, link state and joined out of expected; refreshes every 30 s.<br>**Later today** and **Ended today**. Each ended class shows its register state: Not taken (orange), Taken or Locked.<br>**Needs attention**:<br>- registers not locked<br>- classes in the next 7 days with no link<br>- class recordings missing for ended classes<br>- visiting teachers' access ending<br>- teachers booked in two classes at once (a warning)<br>- students below the threshold this week | Start class (a POST form; gold only while live). Take attendance. Mark everyone present. Change this class (cancel or move). Add an extra class. Add a holiday |
| **Timetable** | `/admin/live/timetable` (replaces Products › My timetable) | A segmented control switches between **Week** (an hour grid, the default), **Month** and **List**. Filters: department, course, batch, teacher, "Only my classes" (on by default for faculty).<br>A class chip shows time, course · batch, day number and topic, and teacher. An extra class has a dashed border and the word "Extra". A moved class says "Moved here". A cancelled class is struck through and muted. Holidays show as a full-day band.<br>**List** is the class table: date, time, batch, teacher, topic, state, register, present %, link (own, batch or none), class recording. It filters for "Missing link", "Missing recording" and "Register not locked" | Open a class's page. Click an empty slot to add an extra class (`batch.update`). Print. Download CSV for the range shown |
| **Batches** | `/admin/live/batches` | Every batch across all courses. Columns: course › batch; department; days and times; dates (Upcoming, Running, Ended); teachers; seats taken of the limit, with a bar; link set; attendance %, with the number below the threshold; On the marketplace. Filters: status, department, course, teacher. Search | **New batch** (sheet): course, name, timings **per day** (today one time is forced on every day), dates, seats, teachers including visiting ones with their end date, link, approval. A row opens the workspace |
| **Attendance** | `/admin/live/attendance` | Tiles: overall %, classes recorded and not recorded, students below the threshold, registers left unlocked. Students below the threshold across all batches (the list the weekly job already builds, `src/modules/live-classes/jobs.ts`). Batches ranked. The attendance report inline, with filters and CSV, open to faculty for their own batches. Alerts sent this week (`live_alerts`) | Open a student, batch or register. Download CSV. Send alerts now (Institute Admin; `sendWeeklyAlerts` with `force`) |
| **Class recordings** | `/admin/live/recordings` | Ended classes, with or without a recording. Filters: batch, teacher, "Missing only" | Add or edit a recording link in the row (`updateSessionLinks`) |
| **Changes and holidays** | `/admin/live/changes` | Every standing class change across batches, upcoming first: date, batch, kind, note, made by | **Add a holiday** (sheet): one date or a range, and a reason; which batches (all in reach, chosen departments, or chosen batches); then a preview such as "14 classes in 9 batches will be cancelled. Students are told once per batch."; then Confirm. Take back one change, or a whole holiday |
| **Settings** | `/admin/live/settings` | The attendance threshold, now its **only** home. The fixed rules as plain facts (`src/modules/live-classes/time.ts`): joining opens 15 minutes before, late after 10 minutes, Start class from 60 minutes before, alerts on Mondays after 3 counted classes. Links to the notification kinds | Save the threshold (Institute Admin) |

**Batch workspace** (`/admin/live/batches/[id]`)
- **Header.** The course as the eyebrow, the batch name and a status badge. Facts: days · times · dates · incharge · link. Buttons: Change a class, Edit batch, **Add students** (primary). More: Copy plan, Close enrolment, Archive batch, and Delete batch (only with no students).
- **Stat strip:** seats, attendance %, students below the threshold, next class.
- **Tabs:**
  - **Overview:** the next 7 days as an agenda, today's class banner, notices (students in two classes at once, people waiting for a seat), and module sections through the existing `adminBatchSections` slot.
  - **Schedule:** weekly timings (read view, edited in a sheet); a month calendar where clicking a date offers "Cancel classes on 12 Dec", "Move classes on 12 Dec" or "Add an extra class on 12 Dec"; standing changes with Take back; the dated timetable with print and CSV. Every row opens its class page.
  - **Students:** the roster with source badges, attendance % and fee state. Seat requests and switch requests sit on top when there are any. **Move to another batch** and **Remove from batch** sit on every row; today they exist only on the student page.
  - **Plan:** today's `PlanTab`.
  - **Attendance:** today's batch attendance page body.
  - **Settings:** name, enrolment open or closed, approval, class link, seat limit, faculty and incharge, then Archive and Delete.
- **Bugs fixed here:**
  - Adding a visiting teacher keeps their end date. Today the Faculty card always posts `permanent_faculty`, at `products/batches/[id]/page.tsx` L316.
  - Removing a teacher keeps at least one, whichever page does it; today `revokeRole` skips `removeFaculty`'s rules.

**Class page** (`/admin/live/classes/[batchId]/[date]?start=HH:MM`)
- **Header:** "Thu 4 Dec · 9–11 am", with course · batch as the eyebrow and badges (Live now, Extra, Moved). Facts: Day 12 · topic · teacher.
- **Main:** `RegisterForm`, with Mark everyone present.
- **Side:** the join window, links (this class's own link and its recording), Lock or Unlock, and a history of who started, marked and locked it. A segmented switcher appears when the day has two classes.
- **You can:** Start class (POST to `…/start`). Change this class: cancel, move, or take back. Copy the join link. Save the links. Lock or unlock.

**Also in this area:**
- **Teacher double-booking.** A new core check, `teacherClashes`, warns when a teacher's batches overlap and lists the clash. It warns rather than refuses, because rule 13 covers students only; appendix B asks the owner.
- **The course page.** The course's Live classes tab goes. Its Batches tab becomes a short list linking into the workspace, and New batch opens the same sheet as Live classes › Batches.

### 4.5 People

All addresses stay under `/admin/users/`, so fewer pages move.

| Group | Page | Address | Shows | You can |
|---|---|---|---|---|
| Students | Students | `/admin/users/students` (kept) | Today's list, the best in the app, with new filters: batch, department, source, fee state, below threshold, status. Parents move to their own page | Add a student (sheet). Bulk: Add to batch, Send an announcement, Graduate, Export (each previews in a sheet) |
| | Student page | `/admin/users/students/[id]` | **Header:** avatar, name, student ID, status, source. Edit details, Move batch, Send sign-in link (primary). More: Remove from batch, Sign out everywhere, Departments, Link a parent, Graduate, Mark as left.<br>**Tabs:** Overview, Attendance, Results, Progress, Fees and invoices, Certificates, Activity. Module tabs come through a new `adminStudentTabs` slot from live-classes, assessments, assignments-polls, content-progress, payments and certificates; XP shows in Overview, from gamification | As listed |
| | Admissions | `/admin/users/admissions?queue=…` (new) | **One inbox for every way a student arrives**, through a new `admissionsQueues` slot, with five queues, each with a count:<br>- **Paid, no seat yet** (today's Arrivals; connect)<br>- **Asked to join** (join requests; identity)<br>- **Asked for a seat** (seat requests across all batches; core)<br>- **Asked to switch batch** (core)<br>- **Enquiries** (website-builder) | Each queue's own actions: Place, Place all where suggested, Accept, Decline, Answer. "Share joining code" opens the sheet from Settings › Sign-in and joining |
| | Parents | `/admin/users/parents` (new) | Parents and their linked children | Link. Remove as a parent |
| | Import | `/admin/users/import` | As today | As today |
| Staff | Staff | `/admin/users/staff` (new) | One list instead of Administration and Teaching: role and scope, batches taught, last active. Chips: Admins and office, Teaching, Visiting (ending in 30 days), Invited. Filters: role, department | Invite staff (sheet) |
| | Staff page | `/admin/users/staff/[userId]` (new) | Roles with scope, batches taught and their timetable, recent activity (with `audit.view`) | **Change role** in one step: revoke and assign in one transaction, so nobody is left with no role. Set or change a visiting teacher's end date. Resend invite. Send password reset. Remove from the institute. It never edits an account's email or mobile, which are account-wide; it says so |
| | Departments | `/admin/users/departments` | As today | New department. Rename. Set Head of Department. Delete when empty |
| | Roles and permissions | `/admin/users/roles` | As today | As today |
| | Invitations | `/admin/users/invites` | Pending and recent invitations. The sign-in options move to Settings | Resend. Revoke |

### 4.6 Courses

The area keeps the `/admin/products/...` addresses. Breadcrumbs come from area and page labels, so the word "Products" no longer shows anywhere.

| Group | Page | Address | Notes |
|---|---|---|---|
| Courses | All courses | `/admin/products/courses` | Adds search, a department filter, next class and seats |
| | Course page | `/admin/products/courses/[id]` | **Header:** title, status, and facts (department · price + GST · batches · students). Edit course (sheet), and Publish course (primary while a draft). More: Duplicate, Change department, **Sell on the marketplace** (while Selling; opens New listing with this course chosen), Archive (the existing `archived` status), Delete (the existing `deleteCourse`, only with no enrolments or orders).<br>**Tabs:** Overview (the new default; today the page opens on its second tab), Curriculum, Batches, Tests, Assignments, Polls, Certificates, Fees, Settings. Past 7 tabs, the rest go under More. Overview carries summary lines from a new `adminCourseSummary` slot: live classes this week, marketplace listings and sales, progress, fees. The Marketplace and Live classes tabs leave the course |
| | Progress | `/admin/products/content` | Was "Learning progress" |
| Assessments | Tests | `/admin/products/tests` | New test (sheet) |
| | Question pool | `/admin/products/tests/pool` | Was only a header button |
| | Grading | `/admin/products/tests/grading` | Was only a header button |
| | Assignments | `/admin/products/assignments` | Gets the missing "New assignment" |
| | Polls | `/admin/products/polls` (new list) | Polls across courses (assignments-polls) |
| Recognition | Certificates | `/admin/products/certificates` | |
| | Leaderboard | `/admin/leaderboards` | The page is titled "Ranking". "How student names show" moves to a Leaderboard settings sheet |
| | XP rules, Badges, Challenges | `/admin/leaderboards/xp-rules`, `/badges`, `/challenges` | Create forms move into sheets |

### 4.7 Finance

| Page | Address | Shows | You can |
|---|---|---|---|
| **Overview** (new) | `/admin/finance` | Stat strip: collected this month (including GST), revenue (before GST), outstanding fees, refunds due. Collected per day, split by channel (portal, desk, marketplace, website). Needs you: overdue fees, refunds due or failed | |
| Orders | `/admin/finance/sales` (was "Sales") | A new channel filter. Filters apply as you choose them. An order opens in a side sheet, not at the foot of the page | Send a refund. Export |
| Invoices | `/admin/finance/invoices` | As today, with Categories as a tab | As today |
| Fees | `/admin/finance/fees` | Plans, Dues, Rules, with forms in sheets | As today |
| **Refunds** (new) | `/admin/finance/refunds` | A queue: refunds due, failed, and recent | Retry. Open the order |

Reports move to Insights, and invoice settings to Settings › Invoices and GST.

### 4.8 Marketplace (its own area)

| Page | Address | Shows | You can |
|---|---|---|---|
| **Overview** (area home) | `/admin/marketplace` | The figures first: sales this month before GST, orders, buyers, refunded and net, against last month, each linking to Analytics. Then **Needs you**:<br>- listings that went off sale by themselves, with the reason and a link to the batch in Live classes<br>- full batches<br>- listings in review or sent back<br>- codes ending within 7 days<br>- marketplace refunds due<br>Then the top 5 listings | New listing. See your storefront |
| Listings | `/admin/marketplace/listings` (today's page moves here) | Tabs: On sale, In review, Changes needed, Paused, Off sale (each with its reason), Removed. Filter by kind (Recorded course, Recorded lecture, Combo, Seat in a live batch); combos are a kind, not a separate page. Search. Columns: title, kind, price + GST with the compare-at price struck through, sold, sales, status | **New listing**, a sheet in 4 steps. It replaces both inline forms and the combo form:<br>1. What to sell. Each kind says what is ready, or why not.<br>2. Choose the source.<br>3. Title, description, price, compare-at price, late join.<br>4. Preview as buyers see it, then **Put on sale**, or **Send to Zinny** when review applies.<br>On each row: Pause, and Put back on sale |
| Listing | `/admin/marketplace/listings/[id]` | **Header:** title, kind, status, price. Edit listing (primary). More: See it as buyers do, Pause, Put back on sale, Remove (seats in a live batch only).<br>**Tabs:** Overview (this listing's sales, orders, buyers, refunds, conversion, state and reason; for a live batch, seats taken and sold here, with a link to its workspace), Buyers, Codes. Every kind gets the same record; today recorded listings get only a form | |
| Discount codes | `/admin/marketplace/codes` | Code, what it takes off, what it works on, dates, uses, discount given, orders | New code (sheet). Pause. Switch back on |
| Orders | `/admin/marketplace/orders` | Marketplace orders only: date, buyer, listing, amount, GST, status | Open the order sheet. Refunds need `finance.refund` |
| Buyers | `/admin/marketplace/buyers` | One row per buyer: what they bought, spend, first and last purchase, progress, and "already your student" or "new through the marketplace" | Open the student |
| **Analytics** | `/admin/marketplace/analytics` | Section 5.8 | Change the period. Download CSV |
| Storefront | `/admin/marketplace/storefront` | How the institute appears on the marketplace: name, about, logo, with a preview. "Show my recordings on my website" (on by default). The website builder's profile stays the fallback | Edit. Open storefront |
| Seller status | `/admin/marketplace/seller` (built) | The state, the application, review mode, whether live seats are allowed, the terms accepted, and the decision history | Apply to sell. Edit application. Withdraw application. Apply again. Contact Zinny |

- **Before approval.** While the institute is Not selling, Applied or Not approved, the area opens on Seller status. The other pages stay visible but locked, each saying why (section 5.5).
- **While paused.** A red banner shows on every page (built).
- **Payouts** joins the area in stage 1D.

### 4.9 Website

| Group | Page | Address |
|---|---|---|
| Hosted by Zinny | Overview (new: published or not, address, last published, links, and the enquiries count, linking to Admissions) | `/admin/website` |
| | Home page (the builder) | `/admin/website/profile/builder` |
| | Profile | `/admin/website/profile` |
| | Sections | `/admin/website/sections` |
| | Faculty profiles | `/admin/website/profile/faculty` |
| Your own site | Connection | `/admin/settings/website` (address kept) |

Enquiries' home becomes People › Admissions › Enquiries. Each enquiry's page stays at `/admin/website/sections/enquiries/[id]`.

### 4.10 Insights

| Page | Address | Notes |
|---|---|---|
| Overview | `/admin/insights` | One main chart and ranked lists |
| Reports | `/admin/insights/reports` | Moved from `/admin/finance/reports`. Each report keeps its own permission, so Accounts and fees see only money reports |
| **Activity log** (new) | `/admin/insights/activity` | The institute's own audit log, under `audit.view`. Filters: person, kind of change, record, dates. Zinny's visits (support mode, look inside, sign in as, view as) show with a "Zinny" badge, their reason and how long they lasted |

### 4.11 Settings

| Page | Address | Shows and lets you do |
|---|---|---|
| Overview | `/admin/settings` | Every setting as a read summary, grouped, each with its current value and a "Change" link. This replaces today's page of links to other places |
| **Institute details** (new) | `/admin/settings/institute` | Name, legal name, address, GSTIN, state, logo and colour, through a new core `updateOwnInstitute(actor, patch)`. It runs under `assertCan(…, "university.update", …)`, an action that exists today but is checked nowhere, and writes on the owner connection, because the app role may update only two `universities` columns. Web address, time zone and invoice prefix show as "Set by Zinny", with "Ask Zinny to change this" |
| **Plan and usage** | `/admin/settings/seats` (address kept; was "Seats") | Licence and term, usage against caps ("Students: 18 of 25 allowed by your plan"), modules on, seat packs, Zinny invoices with Pay, the documents for Zinny, and Choose or renew a plan. The licence banner's "Renew licence" lands here |
| Sign-in and joining | `/admin/settings/joining` (new) | Joining code, link and mode; mobile sign-in; students making their own account |
| Student records | `/admin/settings/students` (new) | The student ID format |
| Invoices and GST | `/admin/settings/invoices` (new) | GST on or off, SAC code, invoice footer, a link to invoice categories |
| Notifications | `/admin/settings/notifications` | As today |
| Privacy | `/admin/settings/privacy` | As today |

### 4.12 "Complete control": what an admin can now do

| Today an admin cannot… | After | Part |
|---|---|---|
| Edit the institute's own details | Settings › Institute details | 12c |
| See an activity log | Insights › Activity log | 12c |
| See all batches, or a timetable for the whole institute | Live classes › Batches and Timetable | 6 |
| Reach any class's register | Every class chip and row opens its class page | 6, 8 |
| Cancel one date for every batch | Add a holiday | 8 |
| Keep a list of class recordings | Live classes › Class recordings | 8 |
| Move or remove a student from the roster | Batch workspace › Students | 8 |
| Change a staff role in place, or a visiting teacher's end date | Staff page | 12a |
| Archive, delete or duplicate a course or batch | Course and batch More menus | 8, 12d |
| See test results and progress on a student | Student page tabs | 12a |
| See marketplace analytics, buyers or orders by channel | Marketplace area; Finance › Orders channel filter | 7, 12b |
| Find anything quickly | Search and Create | 5 |
| See the history of announcements | Home › Announcements | 12a |

### 4.13 One home per job (institute side)

This table is an acceptance test: every shortcut opens the same sheet or page as the home.

| Job | Today | Its one home | Shortcuts that open the same thing |
|---|---|---|---|
| Add a student | 7 places | People › Students, "Add a student" sheet | Home board, batch workspace › Students (with the batch filled in), Create, palette. Admissions and join requests stay acceptance flows |
| Start class, or take attendance | 5 places | The class page | Live classes › Today rows; Home "Today's classes" |
| Cancel, move or add a class | 3 places | "Change this class" and "Add an extra class" sheets | Today row More, workspace › Schedule, Timetable empty slot, Create |
| Cancel a day for every batch | Not possible | Live classes › Changes and holidays, "Add a holiday" | Create |
| Seat limit | 2 places | Batch workspace › Settings | — |
| Attendance threshold | 2 places | Live classes › Settings | — |
| Class link | 4 places | Workspace › Settings (the batch's link); class page (one class) | — |
| List on the marketplace | 3 places | Marketplace › Listings, "New listing" | Course More "Sell on the marketplace" (course filled in), New course step 5 while Selling, Create |
| Record a fee payment | 3 places | The "Record a payment" sheet | Fees › Dues rows, invoice page, Home board, Create |
| Answer an admission request | Dashboard, course and batch pages | People › Admissions | Home Needs you rows open the queue |
| Joining code | Under Join requests | Settings › Sign-in and joining | Admissions "Share joining code" |
| GST on or off | Under Sales › Invoice settings | Settings › Invoices and GST | — |
| Reports | Under Finance | Insights › Reports | — |

### 4.14 Words that change

| Today | After |
|---|---|
| Products | Courses (the area) |
| Learning progress | Progress |
| Arrivals | Paid, no seat yet |
| "Waiting for a seat" (the Students view) | Paid, no seat yet |
| Enrolment requests; "Waiting for a seat" (course and batch pages) | Asked for a seat |
| Join requests | Asked to join |
| Switch requests | Asked to switch batch |
| Users | People |
| Administration, Teaching (two lists) | Staff, with chips |
| Settings › Seats | Plan and usage |
| Finance › Sales | Orders |
| Leaderboard › Leaderboard | Courses › Leaderboard, titled "Ranking" |
| Recording (of a class) | Class recording |
| Recording (on the marketplace); "List a recording" | Recorded course, or Recorded lecture |
| Manage profile | Website › Profile |
| My profile page | My public profile |
| Roles & permissions; Accounts & Fees | Roles and permissions; Accounts and fees ("&" becomes "and" everywhere) |
| Team panel: Users | People › Accounts |
| Team panel: Activity log, under Support | Monitor › Activity |
| Team panel: Data | System › Data console |
| Team panel: "Sign-ups" and "Self sign-ups" | Sign-ups, everywhere |
| "Details" in breadcrumbs | The record's own name |

### 4.15 Old addresses to new

Each old page becomes a one-line `permanentRedirect` built with `hrefs(slug)` (`src/server/site/context.ts`), so it also works on an institute's own address with short paths. Redirects stay for at least 2 releases.

| Old | New |
|---|---|
| `/admin/products/batches/[id]` | `/admin/live/batches/[id]` |
| `…/batches/[id]/attendance` | `/admin/live/batches/[id]?tab=attendance` |
| `…/batches/[id]/attendance/[date]` | `/admin/live/classes/[id]/[date]`, keeping `?start=` |
| `…/attendance/[date]/start` (POST) | A 308 to the new `…/start` (a 308 keeps the POST). The old handler keeps working for one release |
| `…/batches/[id]/timetable.csv` | `/admin/live/batches/[id]/timetable.csv` |
| `/admin/products/timetable` | `/admin/live/timetable?mine=1` |
| `/admin/marketplace/[id]` | `/admin/marketplace/listings/[id]` |
| `/admin/marketplace/combos` | `/admin/marketplace/listings?kind=combo` |
| `/admin/products/marketplace`, `/admin/products/marketplace/[id]` | `/admin/marketplace/listings`, `/admin/marketplace/listings/[id]` |
| `/admin/arrivals` | `/admin/users/admissions?queue=paid` |
| `/admin/users/requests` | `/admin/users/admissions?queue=join` |
| `/admin/users/administration`, `/admin/users/teaching` | `/admin/users/staff?group=…` |
| `/admin/website/sections/enquiries` | `/admin/users/admissions?queue=enquiries` |
| `/admin/finance/reports` | `/admin/insights/reports` |
| `/admin/finance/sales/settings` | `/admin/settings/invoices` |
| `/platform/support/log` | `/platform/monitor/activity?view=support` |

---

## 5. The marketplace approval model

Most of this section is built in the working tree; part 1 lists exactly what is there and what is left.

### 5.1 States and moves

```
                 apply (institute)                approve (Zinny)
  Not selling ------------------> Applied ---------------------> Selling <-----------+
      ^   ^                         |  |                          |    ^             |
      |   +-------- withdraw -------+  | decline (Zinny)    pause |    | resume      |
      |                                v                          v    |             |
      |                          Not approved <--- end selling --- Paused by Zinny   |
      |                             |    (Zinny, from Selling or Paused)             |
      |   apply again, if allowed   |                                               |
      +-----------------------------+-----> Applied                                 |
  turn on (Zinny): Not selling or Not approved, straight to Selling ----------------+
  A suspended or frozen institute overrides every state: nothing of it is on sale.
```

| State (`seller_state`) | The institute sees | Zinny sees | Meaning |
|---|---|---|---|
| `off`, or no row | Not selling | Not selling | Never applied, or withdrew |
| `applied` | Applied | To review (gold) | Waiting for Zinny |
| `approved` | Selling | Selling | May list. New listings follow the review mode (from part 14) |
| `paused` | Paused by Zinny | Paused by Zinny | Listings are off the marketplace. Only Zinny can resume |
| `declined` | Not approved | Not approved | Declined, or selling ended, with a reason. The institute may apply again unless Zinny turned that off |

| Move | Who | From | To | Needs |
|---|---|---|---|---|
| Apply | Institute: `marketplace.manage` across the whole institute (the Institute Admin) | Not selling; Not approved if allowed | Applied | The application |
| Withdraw | Institute, as above | Applied | Not selling | — |
| Approve | Zinny (`platform.marketplace`) | Applied | Selling | Review mode, live seats, an optional note |
| Decline | Zinny | Applied | Not approved | A reason of 10 to 500 characters; may apply again (on by default) |
| Pause | Zinny | Selling | Paused by Zinny | A reason; typing the web address to confirm |
| Resume | Zinny | Paused by Zinny | Selling | A confirmation |
| End selling | Zinny | Selling, Paused | Not approved | A reason; may apply again; typing the web address to confirm |
| Turn on selling | Zinny | Not selling, Not approved | Selling | As for Approve |

Pausing never reuses suspension, because suspension would also lock out the institute's own staff and its buyers.

### 5.2 Data

- **Core `seller_access`** (built; `src/db/schema.ts`):
  - Columns:
    - `university_id`, the primary key
    - `state`
    - `note`, Zinny's reason as the institute sees it
    - `review`: first, every or none
    - `live_allowed`
    - `may_reapply`
    - `changed_at`, `changed_by`
  - No row means Not selling.
  - The app role may only read it (the read-only list in `src/db/policies.sql`); every write goes through the core API on the owner connection.
  - The history is the `marketplace.access` entries in the institute's own audit log.
- **Marketplace `mkt_seller_applications`** (built):
  - Columns: storefront name (3 to 60 characters), about (120 to 600), what it sells (recorded, live or both), subjects, contact name, phone and email, terms version, status (submitted, withdrawn, approved or declined), submitted and updated times.
  - At most one waits at a time (a unique partial index). The latest row holds the current answers.
- **Marketplace `mkt_storefronts`** (new, part 7):
  - Columns:
    - `university_id`, the primary key
    - name (3 to 60 characters)
    - about (120 to 600)
    - logo (an uploaded file key)
    - `show_recordings_on_website`, a boolean, true by default
    - updated_at, updated_by
  - It is made from the application's name and about the first time Zinny approves, by the marketplace's `marketplace.access_changed` handler.
  - Buyer pages read it first, then the website profile, as today. The institute website's shelf (`browseMarketplace({ institute })`) shows only while the switch is on.
- **Marketplace `mkt_refunds`** (new, part 7):
  - Columns: university_id, listing_id, order_id (unique), amount_paise, **base_paise**, refunded_at. `base_paise` is the refund amount × the order's base ÷ the order's total, rounded down.
  - The existing `payment.refunded` handler writes it, so net sales before GST are exact and the module never reads `pay_refunds`.
  - A one-time fill covers marketplace orders already refunded.
- **Marketplace `mkt_listings`** (part 14):
  - The status gains `in_review`, `changes_needed` and `taken_down`. That widens the `mkt_listing_statuses` check, the `ListingStatus` type and `setListingStatus`.
  - New columns: `review_note`, `reviewed_at`, `reviewed_by`.
- **Core `orders`:** a new index on `(university_id, channel, paid_at)` (part 7).
- **Listing views** are not counted yet. A daily view counter waits until the owner decides how public pages may write it (appendix B).

### 5.3 Core API (built, in `src/server/services/marketplace-access.ts`, exported from `@/server/core`)

```ts
marketplaceAccessOf(universityId) // { state, note, review, liveAllowed, mayReapply, changedAt, changedBy }; once per request; no row is Not selling
requestMarketplaceAccess(actor, { to: "applied" or "off" }) // the institute: marketplace.manage across the institute; refuses API keys, dry runs and viewing as someone
setMarketplaceAccess(actor, universityId, { to, from?, note?, review?, liveAllowed?, mayReapply? }) // Zinny: assertPlatform("platform.marketplace"); "from" refuses a decision made on a state the institute has left
zinnyMovesFrom(state), NEEDS_REASON, SELLER_STATE_LABEL
```

Both write functions do these in one transaction:
- lock the row;
- check the move;
- write it on the owner connection;
- log `marketplace.access` in the institute's own log;
- emit `marketplace.access_changed { from, to, note }`.

The marketplace module (built, `src/modules/marketplace/seller.ts` and `gate.ts`) adds:
- `applyToSell`, `updateApplication` and `withdrawApplication`;
- `sellerStatus`, `sellerQueue` and `sellerDetail`;
- `decideSeller`, `sellerGate` and `assertSelling`.

### 5.4 Where it is enforced (on the server; hiding is never the check)

| Where | Rule | Status |
|---|---|---|
| `liveListings` (`src/modules/marketplace/service.ts`) | `seller_access.state = 'approved'`, and for a seat in a live batch also `live_allowed`. This one condition covers: home, recorded, live, search, storefront shelves, the listing page, buy now, code quotes, cart add and view, the landing page shelf, and the institute website's shelf | Built |
| `marketplaceDirectory`, `marketplaceInstitute` | Only approved sellers have a directory entry or a storefront | Built |
| `createListing`, `createBatchListingTx` (which also covers the quick course), `createCombo`, and `setListingStatus` to live | `assertSelling`: refused unless approved, with copy for each state. A seat in a live batch also needs live seats allowed | Built |
| `updateListing`, codes, pausing, `removeBatchListing` | Allowed in every state, so an institute can fix what Zinny raised | Built |
| Never checked | `myLibrary`, `hasLiveSeat`, the refund handler, core `confirmPayment`. Buyers keep what they bought, and checkouts already started complete | Built |
| Core `setup.ts`, `quick-course.ts` | "Apply to sell on the marketplace" until Selling. The New course form offers a marketplace seat only while Selling with live seats | Built |

### 5.5 What the institute sees in each state

| Surface | Not selling | Applied | Selling | Paused by Zinny | Not approved |
|---|---|---|---|---|---|
| Area home | Seller status: the apply screen | Seller status: your application | Overview | Overview, under a red banner | Seller status: the reason, and Apply again |
| Seller badge | Not selling (neutral) | Applied (info) | Selling (brand) | Paused by Zinny (danger) | Not approved (warn) |
| Other area pages | Visible but locked: "Apply to sell, and Zinny will review your institute." | The same, with "Zinny is reviewing your application." | Full | Read only for anything new. Orders, refunds, edits and codes still work | Locked, with the reason |
| Rail | — | — | — | A red dot | — |
| Course More menu | — | — | "Sell on the marketplace" | — | — |
| New course, step 5 | A line linking to Seller status | The same | Shown (live seats only if allowed) | The line | The line |
| Home "This month" | Hidden | Hidden | Marketplace sales | Shown (still earning from past sales) | Hidden |
| Its listings, storefront and directory entry | — | — | Shown | Hidden | Hidden |

Copy, as built or to build:
- **Not selling.** Title "Sell on the Zinny marketplace".
  - A "Before you apply" checklist, each item ticked live with a fix link: "Institute details are complete"; "At least one course with a ready video lesson, or an open batch with class times"; someone Zinny can contact.
  - **Apply to sell** opens a sheet with storefront name, about, what you'll sell, subjects, contact person, and "I agree to the Zinny seller terms". Its button is **Send application**.
- **Applied.** "Your application is with Zinny", then "Sent 4 Dec by Asha Admin". Edit application. Withdraw application.
- **Selling.** "Selling since 5 Dec 2026", then the review mode in words.
- **Paused by Zinny.** A banner on every marketplace page: "Zinny paused your selling, so nothing new can go on sale. You can still edit listings and codes." It carries Zinny's reason and a Contact Zinny button.
- **Not approved.** "Zinny didn't approve your application" (or "Zinny ended your selling"), with the date and Zinny's reason in a box. Then **Apply again** when allowed, otherwise **Contact Zinny**.

### 5.6 What Zinny sees and does

- **Marketplace › Sellers** (built). The To review queue comes first, oldest first.
- **Institutes list:** a seller column and filter (built).
- **The control room's Marketplace section.**
- **A Home row**, such as "3 seller applications to review".

**Decision dialogs.** Each button says what happens.

| Dialog | Fields | Button |
|---|---|---|
| Approve | New listings: Zinny reviews the first listing (recommended), every listing, or none. Seats in live batches too (ticked). A note to the institute (optional) | **Approve seller** |
| Decline | A reason (required, 10 to 500 characters, shown to the institute word for word). They may apply again (ticked) | **Decline application** |
| Pause | A reason (required). Type the institute's web address to confirm | **Pause selling** |
| Resume | A confirmation: "Their listings go back on sale." | **Resume selling** |
| End selling | A reason. They may apply again. Type the web address to confirm | **End selling** |
| Turn on selling | As for Approve, for an institute that never applied | **Turn on selling** |

Typing the web address uses the Dialog component (part 4). Until then, it is a field in the decision form, checked on the server (part 1).

### 5.7 The second layer: listing review and take-down (part 14)

- **When a listing goes to review.** A new listing becomes `in_review` when the seller's review mode is `every`, or when it is `first` and the institute has never had a listing go live. Otherwise it goes live.
- **Zinny › Marketplace › Listings:**
  - **Approve** sets it live.
  - **Send back with a note** sets `changes_needed`. The institute edits it, then **Send again**, which sets `in_review`.
  - **Take down with a reason** sets `taken_down`. The institute cannot put it back on sale, but can **Ask Zinny to review again**.
  - **Put back** sets `paused`, so the institute chooses when to sell again.
- **How these writes run.** As the Zinny person's actor pointed at the seller, under its row-level security (the pattern `decideSeller` already uses). They are logged in the seller's log and notified with the new kind `marketplace.listing_reviewed`.
- **Buyers** keep access to a taken-down listing they bought.
- **Content review** gains "Take down its listings" on a course.

### 5.8 Marketplace analytics

**Institute: Marketplace › Analytics** (and the Overview strip). It needs `marketplace.view`, cut by `reach`, so a HOD sees their own department.
- **Period:** 7, 30 or 90 days; this month; last month; this financial year; custom. Each is compared with the previous period of the same length.
- **Days** are counted in the **institute's time zone**. This fixes the India midnight hard-coded in `salesSummary` (`src/modules/marketplace/listings.ts`).

| Figure | Definition | Source |
|---|---|---|
| Sales | Σ `orders.base_paise` (before GST) for `channel = 'marketplace'`, with a gateway payment id, status paid, refund due or refunded, and `paid_at` in the period | Core `orders` |
| GST collected | Σ `orders.gst_paise` of the same orders | Core `orders` |
| Refunded | Σ `mkt_refunds.base_paise` of the orders paid in the period (refunds count in the period of the order's payment, whenever the money went back, as Finance › Orders counts them, so a closed month never changes), and the count | `mkt_refunds`, core `orders` |
| Net sales | Sales − Refunded | — |
| Orders; Buyers | The count of those orders; their distinct buyers | Core `orders` |
| Average order | Sales ÷ Orders | — |
| New to you | Buyers whose student record came from the marketplace (`students.source = 'marketplace'`) and was made in the period | Core `students` |
| Checkouts started, and paid | Marketplace orders created in the period, and the share paid. **Abandoned** means still pending after 1 hour, expired, or failed | Core `orders` |
| Discount given | Σ `mkt_redemptions.discount_paise` on paid orders, per code and in total | `mkt_redemptions` |
| Live seats | For each listed batch: seats sold through the marketplace, taken by your own students, and free | `mkt_seat_sales`, core `batches` |
| Views and conversion | Later, once the owner decides how public pages may count views | — |

Layout:
- the figures strip;
- one sales chart, by day up to 31 days, by week up to 26 weeks, otherwise by month, with the current period in gold;
- top listings, sortable by net sales, orders, refunds and paid rate;
- three cards: By kind, Codes, Buyers (new or returning);
- the live seats table;
- a definitions popover.

**Zinny: Marketplace › Overview.** The same definitions, summed across institutes. Plus: top sellers, sellers by state, new applications, applications decided, the **median time from applying to a decision**, and marketplace learners. Zinny's share appears with commission in stage 1D.

---

## 6. The visual system

### 6.1 Direction

"A precise ledger on cream paper, with one chalkboard."
- **The brand stays:** chalkboard green, cream canvas, one gold mark, Lexend, pill buttons.
- **The green** is the rail and at most one board per screen. Everything else is white paper on cream, with fine lines.
- **Hierarchy** comes from type size and weight, not from boxes. A box never sits inside another box.
- **Colour** appears only where it means something.
- **Every value comes from a token.** Nothing is invented on a page.

### 6.2 Tokens (`src/app/globals.css`)

```css
@theme {
  --font-sans: "Lexend Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;

  /* Text */
  --color-ink: #14261f;          /* 15.8:1 on surface, 14.6:1 on canvas */
  --color-muted: #5a6862;        /* secondary text and placeholders: 5.8:1 surface, 5.4:1 canvas, 5.0:1 sunken */
  --color-faint: #808a84;        /* icons, chevrons, separators, disabled: 3.6:1 surface, 3.3:1 canvas. Never words people must read */

  /* Surfaces and lines */
  --color-canvas: #faf6ea;       /* the page (unchanged) */
  --color-surface: #ffffff;      /* cards, tables, sheets, inputs (was #fffdf7) */
  --color-sunken: #f3eddd;       /* table head band, wells, segmented track */
  --color-line: #e6ddc7;         /* hairlines */
  --color-line-strong: #d6cab0;  /* the table head rule, dividers that must show, seat outlines */
  --color-control: #948b77;      /* input, select and checkbox borders: 3.4:1 on surface, so a field's edge is visible */

  /* Brand (unchanged) */
  --color-brand: #0b5e4c;  --color-brand-strong: #084a3c;  --color-brand-deep: #063a2f;  --color-brand-soft: #e3eee8;
  --color-brand-tint: #f1f7f3;   /* selected rows */

  /* Gold: now, and waiting for you (values unchanged) */
  --color-gold: #d4a72a;  --color-gold-strong: #86650a;  --color-gold-soft: #f7eccb;  --color-gold-hover: #c99a1c;

  /* Status */
  --color-warn: #9a4a0b;    --color-warn-soft: #fbe6d3;    /* 5.2:1. Its own orange: no longer the same as gold */
  --color-danger: #a8402c;  --color-danger-soft: #f8e4dc;  /* 5.0:1 */
  --color-info: #2f4a72;    --color-info-soft: #e7ecf4;    /* 7.6:1 (kept from the tree; its comment says 8.4:1, fix it) */

  /* Chart series and avatars. Gold is never a series */
  --color-cat-1: #0b5e4c;  --color-cat-1-soft: #e3eee8;
  --color-cat-2: #2f4a72;  --color-cat-2-soft: #e6ebf3;
  --color-cat-3: #7a3d66;  --color-cat-3-soft: #f1e6ee;
  --color-cat-4: #8a5a2b;  --color-cat-4-soft: #f3e9dc;
  --color-cat-5: #4d6b2f;  --color-cat-5-soft: #e9efe0;
  --color-cat-6: #56645d;  --color-cat-6-soft: #eceee9;

  /* Type: 7 sizes, plus figures. 12 px is the smallest text anywhere */
  --text-caption: 0.75rem;   --text-caption--line-height: 1rem;      /* 12/16 */
  --text-meta: 0.8125rem;    --text-meta--line-height: 1.125rem;     /* 13/18 */
  --text-body: 0.875rem;     --text-body--line-height: 1.25rem;      /* 14/20 */
  --text-lead: 1rem;         --text-lead--line-height: 1.5rem;       /* 16/24 */
  --text-heading: 1.125rem;  --text-heading--line-height: 1.625rem;  /* 18/26 */
  --text-title: 1.5rem;      --text-title--line-height: 2rem;        /* 24/32 */
  --text-display: 2rem;      --text-display--line-height: 2.5rem;    /* 32/40 */
  --text-stat: 1.5rem;       --text-stat--line-height: 1.75rem;      /* 24/28, tabular */

  /* Radius: named so Tailwind's own rounded-* keep their meaning */
  --radius-chip: 0.5rem;     /* 8: menu items, chips, row hover */
  --radius-control: 0.75rem; /* 12: inputs, selects, menus, popovers, banners, toasts */
  --radius-card: 1rem;       /* 16: cards, tables, stat strips, sheets, dialogs */
  --radius-board: 1.25rem;   /* 20: the green board (unchanged) */

  /* Elevation */
  --shadow-card: 0 1px 2px rgb(20 38 31 / 0.05);
  --shadow-raised: 0 4px 12px -4px rgb(20 38 31 / 0.12), 0 1px 2px rgb(20 38 31 / 0.06);
  --shadow-pop: 0 20px 48px -16px rgb(20 38 31 / 0.28), 0 2px 8px rgb(20 38 31 / 0.08);
  --shadow-sheet: -24px 0 56px -16px rgb(20 38 31 / 0.25);

  /* Motion */
  --ease-standard: cubic-bezier(0.2, 0.8, 0.2, 1);
  --ease-exit: cubic-bezier(0.4, 0, 1, 1);
}
:root {
  --shell-rail: 88px; --shell-column: 248px; --shell-topbar: 56px; --shell-bar: 36px;
  --dur-press: 150ms; --dur-pop: 200ms; --dur-sheet: 260ms; --dur-morph: 320ms;
  --z-sticky: 10; --z-column: 20; --z-topbar: 30; --z-bars: 35; --z-rail: 40;
  --z-pop: 60; --z-scrim: 69; --z-sheet: 70; --z-dialog: 80; --z-toast: 90; --z-progress: 95;
}
:focus-visible { outline: 2px solid var(--color-brand); outline-offset: 2px; }  /* 7.1:1 on canvas; today's gold ring is 2.1:1 */
.on-dark :focus-visible { outline-color: var(--color-canvas); }                  /* 11.8:1 on brand-deep */
.on-dark .on-light :focus-visible { outline-color: var(--color-brand); }       /* a light card or panel inside a dark surface; the surface nearest the element decides */
```

**Codemods that ship with the tokens** (part 3, run by the integrator between waves):
- **Faint text.** `text-faint` becomes truly tertiary. Every readable text using it moves to `text-muted` in the same commit, and placeholders use `muted`.
- **Hard-coded sizes** move to the 7 tokens:
  - 9 to 12 px becomes caption
  - 12.5 to 13.5 becomes meta
  - 14 to 15 becomes body
  - 16 to 17 becomes lead
  - 18 to 20 becomes heading
  - 22 to 28 becomes title
  - 30 to 34 becomes display

  Public pages keep Playfair Display and are left out.
- **Radii.** `rounded-[22px]` and the other one-off radii move to the four radius tokens.
- **Raw hex colours** move to tokens: the avatar and course colours to `cat-*`, the second red `#b4321f` to `danger`, the seat outline to `line-strong`, and the gold hover to `gold-hover`.

### 6.3 Colour rules and status words

**Gold is allowed only for these seven things:**
1. Live now: the Live badge, the pulsing live dot, and the now line on timelines.
2. The current period in a chart.
3. The single most urgent dot in a Needs you list.
4. Waiting for you: count pills on the rail and on tabs, and the "To review" badge on Zinny's side.
5. Start class or Join class, while the class is live.
6. A seat held while someone pays.
7. The support-mode bar, because you are acting inside an institute now.

**Rules for gold:**
- Never gold: the selected menu item, focus rings, plan or trial badges, filter chips, warnings, ordinary chart bars, "Full", or decoration.
- At most two kinds of gold element on one screen.

**Tones:**

| Tone | Means |
|---|---|
| Brand green | Good, active, done |
| Gold | Now, or waiting for you (the list above) |
| Info blue | Scheduled, or waiting on someone else |
| Warn orange | Needs attention soon |
| Danger red | Wrong or blocked |
| Neutral | Plain facts |

**Status words.** One word and one tone per state, everywhere, through one `statusTone()` table in `src/components/status.ts`.

| Thing | Words (tone) |
|---|---|
| Institute | Active (brand) · Trial, ends 7 Dec (info) · Frozen (warn) · Suspended (danger) · Archived (neutral). One status everywhere; today the list says "Trial" and the detail page "Active" for the same institute |
| Licence | Ends 24 Dec (neutral) · Ends 24 Dec, in 19 days (warn, within 30 days) · Ended (danger) · No licence (warn) · Over cap (warn) |
| Seller | Not selling (neutral) · Applied (info), or To review on Zinny's side (gold) · Selling (brand) · Paused by Zinny (danger) · Not approved (warn) |
| Listing | On sale (brand) · In review (info) · Changes needed (warn) · Paused (neutral) · Off sale: reason (neutral) · Taken down (danger) · Removed (neutral) |
| Batch | Upcoming (info) · Running (brand) · Full, Enrolment closed, Ended, Archived (neutral) |
| Class | Upcoming (neutral) · Opens soon (info) · Live now (gold, pulsing dot) · Ended (neutral) · Not recorded (warn) · Cancelled (neutral, time struck through) · Moved, Extra (neutral) |
| Register | Not taken (warn, once the class has ended) · Taken (brand) · Locked (neutral) |
| Order | Waiting for payment · Abandoned (still waiting after 1 hour) · Paid (brand) · Failed · Expired · Refund due (warn) · Refunded · Part refunded |
| Fee or invoice | Unpaid · Due today (warn) · Overdue (danger) · Paid (brand) · Cancelled |
| Job or delivery | Working or Sent (brand) · Running or Queued (info) · Failing or Failed (danger) · Late, Never ran here (warn) · Skipped (neutral) |
| Support session | Open, 1 h 20 min left (gold) · Ended · Timed out |

### 6.4 Type

| Use | Token | Weight | Tracking |
|---|---|---|---|
| Board title; the one hero figure | display 32/40 | 600 | −0.02em |
| Page and record title (h1) | title 24/32 | 600 | −0.015em |
| Section on the canvas; sheet and dialog titles (h2) | heading 18/26 | 600 | 0 |
| Card title (h3) | lead 16/24 | 500 | 0 |
| Body, inputs, buttons (md), tabs | body 14/20 | 400; buttons, tabs and row titles 500 | 0 |
| Secondary text, table head, facts line, labels | meta 13/18 | 400; table head and field labels 500 | 0 |
| Badges, rail labels, captions, chart axes | caption 12/16 | 500 | 0 |
| Figures | stat 24/28 | 500, tabular | −0.01em |

The rules:
- Weights are 400, 500 and 600 only; 600 is for titles.
- Every number is `tabular-nums`.
- Body text is at most 72 characters wide.
- Sentence case everywhere, with no all caps.
- Playfair Display stays on public pages only.

### 6.5 Spacing, radius, elevation and stacking order

- **Spacing.** A 4 px grid. Allowed steps: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64.

  | Gap | Value |
  |---|---|
  | Header to content | 24 |
  | Section to section | 32 |
  | Card padding | 20 (16 compact) |
  | Between cards | 16 |
  | Field to field | 16 |
  | Label to input | 6 |
  | Inline gaps | 8 or 12 |
  | Grid gutter | 24 (16 below 1024 px) |

- **Radius.** The four tokens. Buttons, badges and avatars stay pills. Inside a card, rows are divided by hairlines, with no background.
- **Elevation.**
  - Cards: `shadow-card` and a border.
  - A hovered card that is clickable: `shadow-raised`.
  - Menus, popovers and toasts: `shadow-pop`.
  - Sheets: `shadow-sheet`.
- **Stacking order:**

  | Layer | z-index |
  |---|---|
  | Sticky table head | 10 |
  | Page column | 20 |
  | Top bar | 30 |
  | Bars above the top bar | 35 |
  | Rail | 40 |
  | Popovers and menus | 60 |
  | Sheet scrim | 69 |
  | Sheet | 70 |
  | Dialog | 80 |
  | Toast | 90 |
  | Page-load bar | 95 |

### 6.6 Shell measurements and breakpoints

| Element | Value |
|---|---|
| Rail | 88 px wide, `brand-deep`, sticky, full height, 12 px padding top and bottom.<br>**Logo tile:** 44 × 44, radius 12. The institute's logo on a white tile, or a monogram; the Zinny mark in the team panel. It links Home. No Zinny wordmark, so white-label institutes stay unbranded.<br>**Items:** 80 × 60, with a 4 px margin either side and radius 12. A 20 px icon (stroke 1.6), a 4 px gap, then the label at caption 12/16, weight 500, never wrapping. Inactive: cream at 70%. Hover: a cream 6% background. Active: a cream 12% background, full cream text, and a 3 px cream bar at the left edge, not gold.<br>**Label widths, measured:** "Marketplace" 73.7 px, "Live classes" 69.9, "Institutes" 56.9, "Analytics" 54.1. The longest leaves 6.3 px, and a test fails the build if any label overflows its item.<br>**Badges:** a gold count pill (at least 18 px, caption 600, `brand-deep` text) at the icon's top right; an 8 px gold pulsing dot for live; an 8 px red or orange dot.<br>**Foot:** a cream 10% hairline, then Settings (institute), or System and Team (Zinny) |
| Page column | 248 px, `surface`, a right border in `line`.<br>**Head (64 px):** the area name (heading 18/26, 600), and a meta line: the institute, then your reach when it isn't full ("Demo Institute · Own department", "Demo Institute · View only"). An optional "+" icon button for the area's main create.<br>**Items:** 36 px, body 14/20 weight 500, radius 8, padding 0 12, a 16 px icon and a 12 px gap, with a count pill at the right. Active: `brand-soft` background, `brand-strong` text, brand icon. Group labels: caption 12/16 weight 500, muted, 20 px above and 4 px below, never folding.<br>**Label widths, measured:** the longest is "Roles and permissions" at 154 px, inside a 172 px label box.<br>**Foot:** "Hide pages". The choice is remembered per panel in the existing `zinny-sb-admin` and `zinny-sb-platform` cookies |
| Top bar | 56 px, sticky, canvas at 90% with a backdrop blur, a bottom border in `line`.<br>**With the page column shown:** a 360 px search button ("Search… Ctrl K") on the left; Create (primary, small), Updates, Help and the 32 px avatar on the right.<br>**With it hidden, and on tablets:** the area's pages as tabs on the left (14/20 weight 500, 12 px side padding, a 2 px brand underline under the active tab, which slides), then More; search becomes a 36 px icon button |
| Bars above the top bar | 36 px each, in this order: signed in as someone (ink), support mode (gold with `brand-deep` text), looking inside or viewing as (info, white text, 9.0:1), licence in its last 7 days (warn). Each bar is one sentence and at most two quiet buttons with icons, never underlined text |
| Main padding | 32 px at 1280 and wider, 24 from 768 to 1279, 16 below 768 |
| Content width | **Wide**, up to 1440: lists, monitors, the month timetable. **Standard**, up to 1200: records and overviews. **Narrow**, up to 760: settings and long forms |
| Content left at common widths | 1280 with the page column: 880 px. 1280 without it: 1128. 1440 with it: 1040. A 1024 tablet: 888. A 768 tablet: 632 |

**Breakpoints:**
- **1280 px and wider:** the rail and the page column (open by default; can be hidden).
- **768 to 1279 px:** the rail, with the area's pages as top-bar tabs and a More menu; no flyouts.
- **Below 768 px:** no rail. The top bar shows Menu, the area name, a search icon and the avatar. The menu sheet shows the areas as a 3-column grid, then the current area's pages. Record tabs scroll sideways.

**How many page tabs fit, measured at 14/500 with 12 px padding**, with the rest under More:
- At 1280 with the column hidden: every page fits for Live classes (7), People (8), Marketplace (8) and Website (6). Courses fits 8 of 12, Settings 5 of 8, and the control room 8 of 12.
- At 1024: Live classes 5 of 7, People 6 of 8, Marketplace 6 of 8, Courses 5 of 12.
- At 768: 2 to 4 per area (Settings 2, the control room 4, the rest 3).

The More menu lists the rest under the same group labels as the page column, so every page stays within 2 clicks.

### 6.7 Page anatomy

```
PageHeader
  crumbs (meta, muted; nested pages only): "Live classes / Batches / Data Analytics"
  Title 24/32  [status badge]                           [secondary] [secondary] [Primary] [More]
  facts line (meta, muted, one line, " · " between items; it truncates)
  underline tabs (record pages)                                       24 px gap before content
Summary StatStrip (optional)                                          24 px
Content sections, 32 px apart
```

- **Actions** sit centred on the title row. Today `items-end` pushes them down to the subtitle.
- **At most one primary button and two secondary ones;** the rest go under More.
- **The subtitle is one line,** at most 90 characters. Definitions move behind an "About these numbers" popover.

| Template | Used for | Body |
|---|---|---|
| Overview | Area homes | An optional board, then Needs you, a StatStrip, and a 12-column grid with 24 px gutters (8 and 4, or 6 and 6). Columns never stretch to equal height |
| List | Collections | The FilterBar on the canvas, then a DataTable card, then the pager. The bulk bar slides up from the bottom |
| Record | One thing | Header and tabs. At 1280 and wider, a fluid main column and a 320 px side panel, "Facts and actions"; below 1280, the side panel stacks under the main column |
| Settings | Settings pages | Narrow width. Read views with "Change", or inline forms with a save bar that appears once something changes. The **only** template where a form sits open on a page |
| Board | The "now" block | At most one per screen, only for today or now: Home, Live classes › Today, the Zinny Overview's Right now |

### 6.8 Components to change and to build

All in `src/components/`. Changed components keep their props, so every page improves at once.

| Component | Change or build | Spec |
|---|---|---|
| Button | Change | md 40 px (padding 0 16, body 500); sm 32 px (padding 0 12, meta 500); icon-only 40 or 32 px round, with `aria-label` and a tooltip. On coarse pointers, sm grows to 40.<br>Variants: primary, secondary (surface with a `line-strong` border), quiet, quietDanger, danger (outlined red, for a red button on a page), dangerSolid (solid, inside confirm dialogs only, and what a solid button becomes for Delete and Remove), onDark, and gold (Start or Join class while live, only).<br>`SubmitButton` turns red for Delete and Remove in **every** variant; today only quiet does. New verbs in `action-icons.tsx`: look inside, leave, extend, add 60 minutes, lock, unlock, run, retry, skip, replay, approve, send back, take down, put back, archive, place, share. The tree already added apply, withdraw, pause, resume, end selling, turn on, contact and review |
| Input, Select, Combobox, Date, Time | Change | 40 px, `radius-control`, a `control` border (3.4:1), surface background. Focus: brand border and a 3 px ring of brand at 15%. Error: danger border and a meta-size message with an icon. One `DateField` ("7 Dec 2026") and one `TimeField` ("9:30 am") everywhere. Native `type="date"` is banned; it is replaced in `date-range-filter.tsx`, `platform/people/page.tsx` and `licence-fields.tsx` |
| Badge | Change | 20 px tall, padding 0 8, caption 500, a pill, an optional 6 px dot. Tones: neutral, brand, gold, info, warn, danger, only through `statusTone()`. Marketplace's `SellerBadge` and the team panel's `SellerStateBadge` become one |
| Tabs | Change, same API | Underline style: 40 px, body 500, muted going to ink when active, a 2 px brand underline, 24 px between tabs. Counts sit in a caption pill on `sunken`. Past 7 tabs, the rest go under More. Pills stay only for filters (`variant="pills"`, with a `label` for screen readers) and segmented controls |
| PageHeader | Change, plus new props | `crumbs`, `status`, `facts`, `tabs`, `width`, `about`. Actions centred on the title row |
| Card, CardHeader | Change | `radius-card`, a border, `shadow-card`, padding 20. CardHeader is a title (lead 500) and an **`action`** slot that renders an `ActionLink`, replacing `hint` used for actions. Never nested |
| Stat | Change, then StatStrip | One card holding 2 to 5 figures, divided by vertical lines, each at least 160 px. Each figure has a label (meta, muted), a value (stat) and a change (caption, with an arrow: brand when better, danger when worse, only where direction matters). A definition tooltip on the label. An optional link makes the whole figure clickable |
| Empty | Change, to EmptyState | A 24 px icon in a 40 px `sunken` circle, a lead 500 title, at most 2 muted lines, one primary button. No dashed border |
| Notice | Change, to Banner | Inside a page: `radius-control`, padding 12 × 16, a 16 px icon, body text, small actions, optionally dismissible |
| Table, Td | Change, then DataTable | Section 6.9. It replaces the team panel's `PanelTable`, whose headers sit 4 px off their columns |
| Section | Build | A borderless heading (heading 600) with an optional description and an action on the right |
| KeyValue, Timeline, Meter | Build | **KeyValue:** label above or beside value, for side panels and read views. **Timeline:** entries with actor, action, time, and an optional before and after. **Meter:** 6 px in brand; warn from 90%, danger above 100%; "18 of 13" in tabular figures |
| Segmented | Build | A 32 px track on `sunken`, pill-shaped; the active item on surface with `shadow-card`. For Week, Month and List, for example |
| FilterBar | Build | Section 6.9 |
| Pagination | Build | Section 6.9 |
| Sheet | Build | A panel from the right: 440 px (simple), 560 (default), 720 (multi-step or detail). It floats with an 8 px inset, `radius-card` and `shadow-sheet`; full screen below 768.<br>Header 56 px; body padding 24, scrolling; a sticky 64 px footer with Cancel, then the primary on the right.<br>**Driven by the address** (`?sheet=new-batch&course=…`): Back closes it, refresh keeps it, a link can share it. Focus stays inside; Esc closes it, asking first if something changed; focus returns to the button that opened it. It works with server actions; on success it closes, a toast shows and the new row moves into place |
| Dialog | Build | 440 px, padding 24, for confirmations only. A destructive dialog names the thing and its effect. The most severe ones need typing: the web address for Suspend, Archive, Pause selling and End selling; "delete" and the name for deleting an institute or a Data console delete |
| Menu | Build, on `Popup` | 220 to 320 px wide, `radius-control`, padding 4. 36 px items with 16 px icons. Destructive items last, after a divider, in red |
| Toast | Build | 360 px, bottom right, 24 px from the edges (bottom centre and full width minus 32 on phones). It stays 5 s, pauses on hover, and offers "Undo" where the service supports it. Successes only; errors stay next to what caused them. `role="status"` |
| AttentionRow | Build | 56 px. A 32 px tile with the area's icon or an avatar; text (body 500) starting with the count; a meta detail line; one action. The dot's colour follows the row's tone (6.3) |
| Charts | Build, one set for both panels | `BarChart` and `LineChart` in `src/components/charts/`, replacing the team panel's `bar-chart.tsx` and the reports-board chart card. Main 240 px tall, small 160. Bars in brand at 85%, with a 4 px top radius; the current period in gold; the previous period as a dashed `line-strong` line. Axes in meta, muted; gridlines in `line`; tooltips on surface with `shadow-pop`. "Show as a table" in the same place in every card header |
| CommandPalette | Build | 640 px, centred 15% from the top. Groups, a recent list, and full keyboard use. Every action opens the same sheet or page as its button |
| Board | Change | `brand-deep` with the subtle grid texture, `radius-board`, padding 32 (20 on phones). Title in display, cream. On-dark buttons, at most one gold one |
| Shell | Build | `src/components/app-shell/`: rail, page column, top bar, area tabs, account menu, phone menu, bars |
| Motion helpers | Build | `src/components/motion.tsx` (`Morph`, `MorphLink`, `MoveList`, `SheetMorph`), generalised from `src/modules/zinny-team-panel/components/data-motion.tsx`; names from one helper, `morphName("batch", id)` |
| Formatters | Build | `src/components/format.ts`, for server and client: `formatMoney`, `formatDate`, `formatTime`, `formatRange`, `formatRelative`, `formatCount` |

**Deleted:**
- now: the team panel's `PanelTable` and the pill-shaped `FIELD` on `platform/people/page.tsx`;
- after the shell: `sidebar-nav.tsx`, `admin-nav.tsx`, the `PageTrail` pill and `sidebar-account.tsx`;
- in the sweep: `ManageRow` and the pill `Tabs` variant.

### 6.9 Tables, filters and pages of results

**DataTable**
- **Columns:** `{ key, header, align, width?, priority, sortable?, render }`, where priority is 1, 2 or 3.
- **Container queries** hide priority 3 below a container width of 840 px, and priority 2 below 640 px. So:
  - at 1280 with the page column (880 px of content), every column shows;
  - at 820 the priority-3 columns hide;
  - the content column never scrolls sideways.
  - A table's priority 1 and 2 columns must fit 640 px.
- **Head:** 40 px, meta 500, muted, on the `sunken` band, with a `line-strong` rule below. It stays under the top bar while you scroll, and never wraps; long text truncates with a tooltip. Sortable heads show the direction in brand, with `aria-sort`.
- **Rows:**
  - **Height:** 48 px and **vertically centred** (today they are `align-top`); 40 px with meta text in the compact monitors (Activity, Jobs and events, Messages, Live now, Data console); 52 px on coarse pointers.
  - **First column:** the record's name (body 500, ink) and one meta line, the only cell allowed two lines.
  - **Numbers:** right-aligned and tabular. Money in whole rupees.
  - **Hover and selection:** hover is canvas; selected is `brand-tint`. No zebra stripes.
- **Clicking a row.** The title's link stretches over the row, Enter opens it, and a faint chevron sits at the end. The row and the record header share a view-transition name.
- **Actions:** one quiet action, then More, always visible.
- **Selection:** a 44 px checkbox column. While rows are ticked, a bulk bar slides up: "3 selected · Add to batch · Export · More · Clear".
- **Below 768 px,** rows become stacked blocks: the name, two key values and the status.
- **Loading:** 8 skeleton rows after 160 ms. The empty state sits inside the card.

**FilterBar**
- A 288 px search box that applies after 250 ms.
- Filter buttons (32 px secondary pills, such as "Status: Active"), each opening a Menu.
- "More filters" in a popover.
- Saved views as underline tabs above, where useful.
- Sort on the right, the result count, and Clear.
- Every filter is in the address and applies at once, through `router.replace` in a transition. There are no Apply or Show buttons anywhere.

**Pagination**, one component everywhere:
- "1–25 of 312"; Previous and Next icon buttons; a page size of 25, 50 or 100.
- Logs ordered by time use cursor paging, and the same component labels its buttons "Newer" and "Older".

### 6.10 Empty, loading, error and locked states

| State | Pattern | Example |
|---|---|---|
| Nothing yet | What it is, and the first action | "No batches yet. A batch is a group of students with class days and times." [New batch] |
| No results | What didn't match, and how to fix it | "No students match 'Ria'. Search by mobile number or student ID too." [Clear search] |
| Nothing to do | A plain sentence, no button | "Nothing needs you right now." |
| No access | Who can give access | "Only people who manage finance can see orders. Ask your Institute Admin." |
| Locked by Zinny | The state and the next step | Section 5.5 |
| Locked by plan (part 15) | The module and who to ask | "Tests aren't part of your plan. Ask Zinny to add them." [Contact Zinny] |
| Loading | A skeleton that matches the template, after 160 ms | No spinner for a whole page |
| Error | What went wrong and what to do | At the field; at the top of a sheet for the whole form; on a page, "This part couldn't load." [Try again], with the error code for support |

### 6.11 Numbers, dates and the metric dictionary

- **Money:**
  - whole rupees with Indian grouping ("₹12,34,567") on dashboards, lists and analytics;
  - paise ("₹48,621.64") only on invoices, receipts, order sheets and payment forms;
  - negative amounts as "−₹1,200".
- **Dates:** "7 Dec 2026", or "7 Dec" within the current year in lists; "Saturday, 5 December" on boards. Never all-number dates.
- **Times:** "9 am", "9:30 am", "9–11 am", "11 am–1 pm".
- **Time zones.** All in the institute's time zone. The Zinny panel uses IST and names the zone when an institute's differs.
- **Relative time:** "2 h ago", only within 24 hours, with the full date in a tooltip.
- **Countdowns** are worked out when the page renders, never stored. Today a licence alert's title says "20 days" while the banner says 19.
- **Percentages:** whole numbers ("82%"), with one decimal below 10%.

**The metric dictionary.** One name per figure, with its definition in the figure's tooltip. A reconciliation test asserts that every screen showing the same name gives the same number for the seed data. Today Demo Institute shows ₹48,622 "collected" on one screen and ₹3,798 "revenue" on another.

| Name | Definition |
|---|---|
| Students enrolled | People with at least one active enrolment |
| Students on record | Active student records |
| Collected | Money received, including GST, before refunds |
| Revenue | Collected minus GST |
| Refunds | Money sent back |
| Net | Collected minus refunds |
| Marketplace sales | The base price (before GST) of paid marketplace orders |

### 6.12 Motion

| Moment | Motion | Time |
|---|---|---|
| A row or card opens its page | A shared `<ViewTransition name>` on both sides, following `data-motion.tsx`: the row's title grows into the page title. Back shrinks it into the exact row | 320 ms, `ease-standard` |
| A sheet | Grows from the button that opened it and folds back into it. Opened straight from an address, it slides 24 px and fades | 260 ms in, 200 ms out with `ease-exit` |
| Menus, popovers, palette | Scale from 0.96 at the trigger's edge, and fade | 200 ms |
| Tabs and areas | The underline slides; the content crossfades | 200 ms |
| Filtered or sorted lists | Rows move to their new places by key. Arriving and leaving rows scale from 0.98 and fade | 200 ms |
| Toast | Rises 8 px and fades | 200 ms |
| Hover and press | Colour and shadow | 150 ms |

- Only `transform` and `opacity` animate; never a table's width or height.
- With `prefers-reduced-motion`, only opacity changes, in 100 ms or less, with no morphs.
- View transitions are a progressive enhancement: no state depends on them.

### 6.13 Checks that keep it precise

**The page checklist**, required in every part's "done when":
1. Only `PageHeader` makes an h1.
2. Spacing only from the 4 px scale; no `-[Npx]` values.
3. Only the 7 sizes, and weights 400, 500 and 600.
4. At most one primary button per view. Every action is a button with an icon.
5. No nested cards.
6. Numbers are tabular, and right-aligned in tables. Money and dates follow 6.11.
7. Status words and tones only through `statusTone()`.
8. Gold only from the list in 6.3, and at most two kinds of gold element on a screen.
9. Text truncates with a tooltip; table heads never wrap.
10. Every control has hover, focus (the brand ring), active, disabled and pending states.
11. Every list has empty, filtered-empty, loading and error states.
12. No sideways scroll at 390, 820, 1024, 1280 (with and without the page column) and 1440.
13. Everything that opens animates from its trigger, and reduced motion is respected.
14. One name per thing (4.14). Every page has a full keyboard path.
15. Screenshots at 1440 and 1024; learner screens also at 390.

**Automated gates:**
- **`tests/ui/tokens.test.ts`** parses `globals.css` and checks:
  - every text pair is at least 4.5:1 (ink and muted on canvas, surface and sunken, and each tone on its soft colour);
  - the focus ring is at least 3:1 on canvas and surface;
  - `control` is at least 3:1 on surface, and `faint` at least 3:1 on canvas.
- **`tests/ui/format.test.ts`** checks "₹12,34,567", "₹48,621.64", "7 Dec 2026", "9:30 am", "9–11 am" and "−₹1,200".
- **`tests/ui/status-tone.test.ts`**: every status word has one tone, and gold appears only from the list.
- **The route-map test** (part 5): every page under `/admin` (81 today) and `/platform` (37 today) maps to exactly one area and page. The test lists the `page.tsx` files when it runs, so new pages can't be forgotten.
- **The access-parity test** (part 5): for each demo role and one custom role, every page today's menus open is still reachable, and nothing appears that the role's services refuse.
- **The 2-click test:** every page is within 2 clicks of its area's first page.
- **Overflow:** a rail-label overflow test, and a top-bar tab overflow test.
- **`scripts/demo-crawl.cjs`**, signed in as each demo role, reaches every route with no server or console errors and no more than two kinds of gold element on any screen. Gold uses carry `data-tone="gold"`, so they can be counted.
- **axe** finds no AA contrast violations on 20 key pages.
- **ESLint rules**, as warnings first with a recorded baseline that may only go down, then errors in part 16:
  - no `text-[`, `rounded-[` or raw hex colours in `src/app/**` and `src/modules/**/components/**`;
  - no `buttonClass(` outside the kit;
  - no native `type="date"`;
  - no `toLocaleDateString`;
  - no bare text links used as actions.

---

## 7. Permissions changes

### 7.1 Institute side

| Change | Detail | Status |
|---|---|---|
| `marketplace.view` | Listings, figures, buyers, orders. Institute Admin (through `ADMIN_ALL`), Board or owner, Accounts and fees, HOD (department) | Built |
| `marketplace.manage` | List, price, pause, remove, codes, the storefront, the application. Institute Admin and HOD (department). Applying and withdrawing need it across the whole institute | Built |
| Abilities | "See marketplace sales" and "Sell on the marketplace", in section `marketplace`, at department reach | Built |
| Menu | Marketplace opens from those two actions, no longer from course editing (`menuFor`) | Built |
| New section key `live` | The Live classes area. The abilities for `live.manage`, `attendance.view` and `attendance.mark` move to section `live`. Their keys and actions don't change, so saved roles keep working and nothing needs a backfill | Part 6 |
| Areas from actions | `areasFor(actor, universityId)` derives each area and page from the actions its pages need. `menuFor` stays as an adapter until part 16 | Part 5 |
| `university.update` | Exists, but is checked nowhere today. `updateOwnInstitute` checks it. "Edit institute details" is already in the grid | Part 12c |
| `audit.view` | Exists but is hidden. It is shown in the grid as "View the activity log", and opens Insights › Activity log. Institute Admin by default | Part 12c |
| Faculty landing | The admin home sends people whose only admin roles are faculty to Live classes › Today | Part 6 |

### 7.2 Zinny side

| Action | Covers | Held by default | Status |
|---|---|---|---|
| `platform.marketplace` | Seller decisions; listing review and take-down; marketplace figures | Super Admin. Part 2 removes the ability's `locked` flag so a team role can hold it, and seeds **Marketplace Manager** as a custom team role (`custom_platform`) with "Decide who sells", "View analytics" and "Look inside institutes". There is no `role_name` enum change. This deliberately changes the part 1 test "no other Zinny role can be given it" | Built; changed in part 2 |
| `platform.inspect` (new) | The control room's module sections; Look inside; Live now | Super Admin, Account Manager, Support Agent, Marketplace Manager | Part 2 |
| `platform.activity` (new) | The full activity log across institutes | Super Admin, Support Agent | Part 2 |
| `platform.monitor` (new) | Jobs and events, errors, messages, the payments monitor | Super Admin; any team role can be given it | Part 2 |

Each new action is added to `ACTIONS`, to `PLATFORM_ABILITIES` and `PLATFORM_SECTIONS` (`src/server/authz/abilities.ts`), and to `PLATFORM_ACTIONS` (`src/modules/zinny-team-panel/lib/access.ts`), so its holders can open the panel.

**Still Super Admin only, by code:** Accounts, Sessions, Lock account, Sign in as, View as, Set password, the Data console, Team, Roles, editing plans, Run billing now, Zinny's details, and deleting an institute (which also needs a second Super Admin).

**What each team role sees:**

| Area | Super Admin | Account Manager | Finance Admin | Support Agent | Content QA | Marketplace Manager |
|---|---|---|---|---|---|---|
| Home | yes | yes | yes | yes | yes | yes |
| Institutes | yes | yes | – | Support sessions | – | – |
| Marketplace | yes | – | Orders | – | – | yes |
| Monitor | all | Live now | Payments | Live now, Activity | – | Live now |
| People | all | Privacy pages | – | – | – | – |
| Billing | all | Plans (read), Licences | all but editing plans | – | – | – |
| Content | yes | Flags, read only | – | – | yes | – |
| Analytics | yes | yes | – | yes | – | yes |
| System, Team | yes | – | – | – | – | – |

### 7.3 Backfills (`src/db/backfill.sql`, safe to run any number of times)

- **Built: sellers.** Every institute with a listing that isn't removed becomes Selling. The review mode is none, live seats are allowed, the note reads "Approved when approvals began", and it is logged. An institute that already has a row keeps it, so a later Zinny decision is never undone.
- **Built: saved roles.** Every saved role that grants `course.update` also gets `marketplace.view` and `marketplace.manage`, once, logged in its institute's log. A marker row in Zinny's log stops the repair from running twice.
- **No other part needs a backfill.** New tables start empty or treat "no row" as the default; in part 15, an institute with no `plat_feature_overrides` row simply follows its licence, and today's institutes start on "Warn only".

### 7.4 What stays refused (rules 2, 3, 13 and 15)

- No service skips its permission check, its tenant transaction or its audit. Zinny's screens call the same services, with no "skip" flag.
- Platform roles never act directly inside an institute: they go through support mode, Look inside, sign in as, view as, or a write as the Zinny person pointed at the institute, under its row-level security.
- A hidden menu item is never the permission.
- **No clash override for anyone,** including Super Admin, support mode, sign in as and API keys. From part 9 the Data console can no longer write `enrolments` either.
- No `systemDb()` writes in module code. Zinny's reads across institutes go through `withPlatformRead`.
- Limited sessions (phone code, website link) never hold a Zinny team role, never open `/platform`, and never make account-wide changes.
- Nothing changes while viewing as someone or looking inside.
- Support mode cannot give its holder roles or API keys. Sign in as cannot change the person's credentials, and cannot be started from inside another sign-in-as.

---

## 8. Build order

**Every part also meets CLAUDE.md's definition of done:**
- `npm run typecheck`, `npm run lint`, `npm test` and `npm run check:ownership` pass.
- Every permission rule has an allow test and a deny test.
- Every new table has an isolation test (`expectTenantIsolated`).
- Schema changes go through `db:push`; the integrator generates migrations at merge.
- Seeds are updated.
- Screenshots go in `docs/handoff/<agent>/`, and a handoff file is written.
- Old addresses redirect; nothing is deleted.
- Every part that changes a screen also passes the checklist in 6.13.

**Lanes:**

| Lane | Who | Parts |
|---|---|---|
| A | Marketplace agent | 1, then 7, then 14 |
| B | Integrator (core) | 2, 3, 4, 5 in order, then the core halves of 6, 8, 9, 10, 11, 12, 13, 15 |
| C | Live-classes agent | 6, then 8 |
| D | Zinny-team-panel agent | 9, 10, 11, 13 |
| E | Payments, identity, connect, website-builder, assessments, assignments-polls, content-progress, certificates, gamification, reports-board, notifications-delivery, privacy, onboarding | Their slices of 7, 10, 11 and 12 |
| — | Everyone | 16, last |

**When each part can start:**
- Parts 1, 2 and 3 can run now.
- Part 4 needs 3.
- Parts 6 and 7 need 2 and 4. If part 5 hasn't landed, they add their area to today's menu.
- Part 5 needs 2 and 4.
- Part 8 needs 6.
- Parts 9 and 12 need 5.
- Part 10 needs 9.
- Parts 11, 13 and 15 need 10.
- Part 14 needs 7.

The core files of each part change first, before the module agents start.

### Part 1. Finish "Zinny decides who sells"

**Owner:** the integrator together with the marketplace agent, who are building it now.

**Already in the working tree** (4 December 2026, not committed):
- **Core:**
  - the `seller_state` enum and the `seller_access` table, read only for the app role;
  - both backfills;
  - the `marketplace.view`, `marketplace.manage` and `platform.marketplace` actions, with their grants and abilities;
  - the Marketplace menu, built from the actions, with Seller status;
  - `marketplace-access.ts`, including the stale-decision `from` guard;
  - the `marketplace.access_changed` event;
  - the setup checklist and the quick course following the state.
- **Marketplace:**
  - `mkt_seller_applications`, with `seller.ts`, `gate.ts` and `config.ts` (contact address and terms link from the environment);
  - the buyer gates (`SELLING`, `SELLS`) and `assertSelling`;
  - the paused banner in the area layout, the Seller status page, and locked states on Listings, Combos, Codes, the listing page and the course tab;
  - Zinny's Sellers queue and seller page, with the decision forms;
  - the admins' notification;
  - the seed: Demo Institute applies and is approved, Riverside College is turned on, Sunrise Academy has applied;
  - the test helpers `approveSeller` and `setupSellingCourse` in `tests/fixtures.ts`.
- **Team panel:** Marketplace › Sellers in the menu, and the seller column and filter on the institutes list.
- **Notifications-delivery:** the kind `marketplace.access_changed`.
- **Tests** in `tests/marketplace-access/`: transitions, surface, paused, backfill, isolation, menu and setup, notification, seller.

**Left to finish.** Tick off whatever is done by the time you read this.
1. **Typed confirmation.** Pause selling and End selling ask for the institute's web address, checked on the server, through `src/modules/marketplace/components/decisions.tsx` and `decideSeller`.
2. **Docs:**
   - `docs/plan/contracts.md`: §2 (the event), §8 (a new "Added in the admin redesign, part 1" block with the core API) and §9 (the actions).
   - `CLAUDE.md` rule 3: the marketplace's Zinny pages (`seller.ts`) read across institutes for reads only, after `assertPlatform`, and write under the seller's row-level security. Part 7 moves these reads into `withPlatformRead`.
   - `docs/plan/ownership.json`: the marketplace agent gets `src/app/[uni]/admin/marketplace/` (owned by no agent today) and `src/app/platform/marketplace/`.
3. **Ownership.** The authz and contract files this part changes are listed under the privacy agent today, so part 1 lands as an integrator change. Part 2 moves those files back to core.
4. **Handoff.** `docs/handoff/marketplace.md`, with screenshots of the five institute states, the Sellers queue and a seller page.

**Files still to change:** `src/modules/marketplace/{seller.ts,components/decisions.tsx}`, `docs/plan/{contracts.md,ownership.json}`, `CLAUDE.md` and `docs/handoff/marketplace*`. The files already changed are the ones `git status` lists today, under `src/db`, `src/server`, `src/contracts`, `src/modules/{marketplace,zinny-team-panel,notifications-delivery}`, `src/app/[uni]/admin/marketplace`, `src/app/platform/{marketplace,institutes}` and `tests`.

**Tests**, the suite in `tests/marketplace-access/` and the updated marketplace tests:
- every move allowed and refused, for each role;
- reasons of 10 to 500 characters;
- a stale decision is refused;
- two decisions at once: only one passes;
- an unapproved seller is missing from every buyer surface;
- live seats hidden when not allowed;
- while paused, the library, live-seat classes and checkouts already started keep working;
- the backfill is idempotent and never undoes a decision;
- the app role cannot write `seller_access`;
- isolation of both tables;
- the admins are notified once, even when the event is delivered again;
- a HOD lists only their own department's courses.

**Done when:**
- The suite passes with typecheck, lint and check:ownership.
- Pause and End need the typed web address.
- The docs and the handoff are written and the work is committed.
- In the demo, a Super Admin approves Sunrise Academy from the To review queue; its admins are told, its Seller status reads Selling, and New listing works for it.

### Part 2. Contracts, ownership and the platform reader

**Owner:** the integrator, alone. There is no screen change.

**Scope:** freeze everything the parallel parts need.

**Files:**
- **`docs/plan/ownership.json`:**
  - Move `src/server/authz/*`, `src/modules/zinny-team-panel/lib/access.ts`, `src/contracts/module.ts`, `docs/plan/ownership.json`, `tests/authz.test.ts` and `tests/zinny-team-panel/permissions.test.ts` from the privacy agent back to core (`docs/v2/README.md` asks for this).
  - Give the new route folders their owners: `src/app/[uni]/admin/live/` to live-classes; `src/app/[uni]/admin/finance/refunds/` and the single file `src/app/[uni]/admin/finance/page.tsx` (the Finance Overview) to payments; and `src/app/[uni]/admin/products/polls/` to assignments-polls. Every other new admin route (`users/admissions`, `users/staff`, `users/parents`, `settings/*`, `inbox`, `announcements`, `updates`) stays core. The Zinny-side routes are already the team panel's (`src/app/platform/`), and reports-board already owns `src/app/[uni]/admin/insights/`.
- **`src/contracts/module.ts`** (types only):
  - new slots `adminBanners`, `admissionsQueues`, `adminStudentTabs`, `adminCourseSummary`, `platformPanels` and `platformAttention`;
  - module fields `adminSearch` and `entitlements`;
  - `area?` on `DashboardRow` and `DashboardCard`.
- **`src/server/registry.ts`:** readers for the new slots.
- **`src/server/authz/{roles,abilities}.ts`:** `platform.inspect`, `platform.activity` and `platform.monitor` with their grants; the `platform.marketplace` ability loses `locked`.
- **`src/modules/zinny-team-panel/lib/access.ts`:** the new actions in `PLATFORM_ACTIONS`.
- **`src/modules/zinny-team-panel/seed.ts`:** the Marketplace Manager custom team role.
- **`src/server/platform-read.ts`:** `withPlatformRead` (3.4 c).
- **`CLAUDE.md`:**
  - rule 3 names `withPlatformRead`;
  - "Design and copy" gains the shell, sheets, the gold list, "tokens only" and DataTable.
- **`docs/plan/contracts.md`:** §3, §8 and §9.

**Tests:**
- `tests/core/slots.test.tsx`: a test module filling every new slot compiles and renders.
- `tests/platform-read.test.ts`:
  - an insert inside throws;
  - each refusal: signed in as someone, limited session, viewing as someone, API key;
  - with an institute, row-level security applies.
- Marketplace Manager: allow and deny tests. Flip the part 1 test that pinned the action to Super Admin.

**Done when:**
- `check:ownership` recognises the new paths.
- Every existing test passes unchanged, except the one flipped on purpose.

### Part 3. Tokens, formats and today's kit restyled

**Owner:** the integrator. It runs alongside parts 1 and 2. The codemod runs between waves, while no module agent is working.

**Scope:**
- The tokens in 6.2, with the focus ring.
- Today's kit restyled **without changing its API:** `PageHeader` (actions on the title row), `Card` and `CardTitle` (an `action` prop), `Badge` (tones, including the new warn orange), `Notice`, `Tabs` (underline), `Table` and `Td` (vertical centring, `align`, 48 px rows, numbers on the right), `Stat` (24 px), `Empty`, the buttons, the inputs (`control` border) and `SubmitButton` (red in every variant).
- `statusTone()`. The two seller badges share it, and "Not approved" turns from danger to warn here, once warn is no longer gold.
- The formatters.
- `DateField` replaces every native date input.
- The codemods in 6.2.
- The new action verbs.
- ESLint rules as warnings, with baselines.
- A development-only kit page.

**Files:**
- `src/app/globals.css`
- `src/components/{ui.tsx,forms.tsx,action-icons.tsx,date-range-filter.tsx,date-time-fields.tsx,select.tsx,combobox.tsx,popup.tsx,status.ts,format.ts}`
- `src/modules/zinny-team-panel/components/{bits.tsx,licence-fields.tsx}`, `src/modules/marketplace/components/seller.tsx`, `src/app/platform/people/page.tsx`
- `eslint.config.mjs`
- `src/app/dev/kit/page.tsx` (`notFound()` in production)
- the codemod's changes across `src/app/**` and `src/modules/**`

**Tests:** `tests/ui/{tokens,format,status-tone}.test.ts`, and a `SubmitButton` destructive test.

**Done when:**
- The kit page shows every component in every state at 390, 820, 1024, 1280 and 1440.
- `scripts/demo-crawl.cjs`, signed in as each demo role, reaches every route with no console errors.
- axe finds no contrast violations on 20 key pages.
- There are before-and-after screenshots of the 10 audited screens.
- The lint baselines are recorded.

### Part 4. New kit components

**Owner:** the integrator; the team panel for `PanelTable`.

**Scope:**
- Build Section, StatStrip, KeyValue, Timeline, Meter, Segmented, DataTable, FilterBar, Pagination, Sheet, Dialog, Menu, Toast, Banner, AttentionRow, BarChart, LineChart, CommandPalette and the motion helpers (6.8 and 6.9).
- **The proof page** is the Zinny team's Accounts list (`/platform/people`). It moves to DataTable and FilterBar, which fixes its table overflowing at 1440 px. `PanelTable` is deleted.

**Files:**
- `src/components/{section,stat-strip,key-value,timeline,meter,segmented,data-table,filter-bar,pagination,sheet,dialog,menu,toast,banner,attention-row,command-palette,motion}.tsx`
- `src/components/charts/*`
- `src/modules/zinny-team-panel/components/{bits.tsx,data-tables.tsx}`
- `src/app/platform/people/page.tsx`

**Tests:** `tests/components/{data-table,filter-bar,pagination,sheet,dialog}.test.tsx`:
- FilterBar reads and writes the address;
- page edges;
- Sheet: opens from `?sheet=`, Back closes it, refresh keeps it, focus is trapped, Esc closes it, focus returns to the button;
- Dialog: typed confirmation.

A Playwright check confirms that DataTable hides priority columns by container width at 820 and 1280.

**Done when:** the above pass; reduced motion is checked; the Accounts table fits at 1280 and 1440.

### Part 5. One shell for both panels

**Owners:**
- the integrator;
- the team panel for `src/app/platform/layout.tsx`;
- onboarding and the team panel for their banners.

**Scope:**
- Build the rail, page column, top bar, area tabs, Create menu, account menu, phone menu and the bars above the top bar (6.6).
- Build `AREAS` over today's addresses. Live classes arrives with part 6 and the Marketplace area's new pages with part 7.
- Areas and pages come from actions.
- Crumbs use record names.
- Institute search and the palette.
- The `adminBanners` slot: the licence and trial banners show only on Home and Plan and usage, except in the last 7 days.
- Batch pages highlight their menu item.
- White label: the institute's logo only.
- The team panel's areas (3.2), over today's routes.

**Files:**
- `src/components/app-shell/{rail,page-column,topbar,area-tabs,account-menu,phone-menu,bars}.tsx`
- `src/server/authz/{menu.ts,create-menu.ts}` (`AREAS`, `areasFor`)
- `src/server/services/search.ts`, `src/app/[uni]/admin/search/route.ts`
- `src/app/[uni]/admin/layout.tsx`, `src/app/platform/layout.tsx`
- `src/modules/zinny-team-panel/{lib/access.ts,lib/search-index.ts,components/platform-topbar.tsx,components/global-search.tsx,components/licence-banner.tsx,components/impersonation-banner.tsx}`
- `src/modules/onboarding/components/trial-banner.tsx`
- Retired: `src/components/{sidebar-nav,admin-nav,page-trail,sidebar-account,collapsible-sidebar}.*`

**Tests:**
- `tests/shell/route-map.test.ts`
- `tests/shell/access-parity.test.ts`
- `tests/shell/two-clicks.test.ts`
- `tests/shell/search.test.ts`: a student found by student ID and by mobile; a HOD cannot find another department's student.
- Palette commands open the same sheet as their buttons.
- Rail labels and top-bar tabs don't overflow.
- A white-label institute's panel shows no Zinny mark.

**Done when:**
- Every admin and team page renders in the shell, and nothing in either menu folds.
- Ctrl K and Esc work.
- The phone menu works at 390.
- There is no sideways scroll at the 6.13 widths.

### Part 6. Live classes, step 1: Today, Timetable and Batches

**Owners:** the integrator for the core reads; the live-classes agent for the pages.

**Scope:**
- **Core reads:**
  - `instituteBatches(actor, filters)`: every batch in reach, with timings, seats and teachers.
  - `instituteTimetable(actor, range, filters)`: generalised from `facultyTimetable` (`src/server/services/timetable.ts`) using `reach("batch.view")`, `scheduledBatches`, `expandSessions` and `annotateWithPlansTx`, leaving out recorded batches.
  - Both exported from `@/server/core`.
- **The area:** section key `live`, the moved abilities, and the area in `AREAS`.
- **Pages:** Today, Timetable and Batches (4.4), with a New batch sheet reusing `createBatchWithTeachers`.
- **Links.** The Today board's blocks open the class (today's register route until part 8).
- **Home** keeps only a compact Today list, and the dead `attendance-today` card goes.
- `/admin/products/timetable` redirects.
- Faculty land on Today.

**Files:**
- `src/server/services/{batches,timetable}.ts`, `src/server/core/index.ts`, `src/server/authz/{menu,abilities}.ts`
- `src/app/[uni]/admin/live/{page,timetable/page,batches/page}.tsx`
- `src/modules/live-classes/{overview.ts,index.ts,components/*}`
- `src/components/today-board.tsx`, `src/app/[uni]/admin/page.tsx`, `src/app/[uni]/admin/products/timetable/page.tsx`

**Tests:** `tests/live-classes/live-space.test.ts`:
- reach: the admin sees every class this week, a HOD only their departments, faculty only their batches, Board read only;
- Today's actions behave exactly as on today's dashboard;
- recorded batches are left out;
- the old timetable address redirects, including on an institute's own address.

**Done when:**
- Today's register opens in 2 clicks from anywhere.
- All classes this week are visible in 2 clicks.
- Faculty land on Today.

### Part 7. Marketplace area with analytics

**Owners:**
- the marketplace agent;
- the payments agent for the channel filter;
- the integrator for the `orders` index and the area entry.

**Scope:**
- The 8 pages in 4.8.
- The New listing sheet, replacing both inline forms and the combo form.
- A listing record for every kind.
- `mkt_refunds`, with `base_paise`, its handler and the one-time fill.
- `mkt_storefronts`, with "Show my recordings on my website".
- The analytics in 5.8.
- The course's Marketplace tab is replaced by "Sell on the marketplace" and an `adminCourseSummary` line.
- Zinny's Marketplace › Overview (with the median time to a decision), Orders and Buyers.
- The Zinny pages' cross-institute reads move into `withPlatformRead`.
- Redirects for `/marketplace/[id]`, `/combos` and `/products/marketplace/*`.

**Files:**
- `src/modules/marketplace/{analytics.ts,storefront.ts,listings.ts,schema.ts,events.ts,service.ts,seller.ts,index.ts,components/*}`
- `src/app/[uni]/admin/marketplace/{page,listings,listings/[id],codes,orders,buyers,analytics,storefront,seller}/…`
- `src/app/platform/marketplace/{page,orders,buyers}/…`
- `src/modules/payments/sales.ts`, `src/app/[uni]/admin/finance/sales/page.tsx`
- `src/db/schema.ts` (the index only)

**Tests:**
- For any period, the analytics totals equal Finance › Orders filtered to Marketplace over the same dates, including a partial and a full refund, with net before GST exact.
- Month boundaries follow the institute's time zone, tested with an institute outside IST.
- A HOD sees only their department; Board and Accounts and fees read only.
- "Abandoned" counts pending after 1 hour, expired and failed.
- The storefront switch hides recordings from the institute's website.
- Isolation tests for `mkt_refunds` and `mkt_storefronts`.
- Old addresses redirect.

**Done when:** every marketplace job can be done inside the area (list each of the four kinds, edit, pause, remove, codes, orders, buyers, analytics, storefront), and the click counts are recorded in the handoff.

### Part 8. Live classes, step 2: workspace, class page, attendance, recordings, holidays and settings

**Owners:** the integrator moves the batch route, its core components and services; the live-classes agent builds the pages.

**Scope:**
- **The batch workspace** and its tabs, with its forms moved into sheets.
- **Per-day timings** (`slotsFrom` in `src/app/[uni]/admin/actions.ts`), checked for clashes.
- **The roster's** Move to another batch and Remove from batch.
- **The bug fixes** in 4.4: the visiting faculty end date, and the teacher-removal rules.
- **The class page,** with Change this class for any date. The old routes redirect, and the POST start route gets a 308.
- **Attendance**, including Send alerts now.
- **Class recordings,** a new read of `live_sessions.recording_url`.
- **Changes and holidays:**
  - `previewHoliday`, `addHoliday` and `removeHoliday`;
  - a new core table `holidays` (id, university_id, starts_on, ends_on, note, created_by);
  - `session_overrides.holiday_id`;
  - one transaction, `assertCan(batch.update)` for each batch, and one `timetable.changed` for each batch.
- **Settings:** the threshold leaves the Settings hub and the batch attendance page.
- **`teacherClashes`.**
- **The course page:** Batches becomes a short list, and the Live tab goes.
- **Links** built with `hrefs()`.

**Files:**
- **Core:**
  - `src/server/services/{batches,batch-plan,schedule}.ts`
  - `src/db/schema.ts`
  - `src/components/batch/*`: `batch-calendar`, `plan-tab`, `timetable-tab`, `add-student-form` and `change-row`, moved
  - `src/app/[uni]/admin/actions.ts`
  - redirect stubs for the batch page and its `timetable.csv` in `src/app/[uni]/admin/products/batches/[id]/`
  - `src/app/[uni]/admin/products/courses/[id]/page.tsx`
- **Live-classes:**
  - `src/app/[uni]/admin/live/{batches/[id]/**,classes/[batchId]/[date]/**,attendance,recordings,changes,settings}`
  - redirect stubs in `src/app/[uni]/admin/products/batches/[id]/attendance/**`, which it owns today, including the old POST `start` route
  - `src/modules/live-classes/{staff.ts,overview.ts,recordings.ts,links.ts,index.ts,components/*}`

**Tests:**
- A holiday's preview count equals the overrides it makes. One `timetable.changed` per batch. Taking back one change, or the whole holiday, works. Students are told once per batch.
- A one-off class may overlap and is noted, never refused. A per-day timing change that makes a clash is refused with code `"clash"`.
- A visiting teacher added from the workspace keeps their end date. Removing a teacher keeps at least one.
- Isolation test for `holidays`.
- Old addresses, and short paths on an institute's own address, redirect. The POST start works from the old and the new forms.

**Done when:** each of these takes at most 3 clicks:
- open a past register;
- change a batch's link;
- cancel next Friday's class from the Timetable;
- set a link for a class 3 weeks away.

Also, the threshold has one home.

### Part 9. Doors and safety

**Owners:** the integrator, identity and the team panel.

**Scope:**
- **The Data console guards** in 3.5, and every `plat.data.*` change written in the institute's own log too.
- **Sign in as** is refused for anyone holding a team role.
- **Support mode:** quick reasons; Add 60 minutes once (Super Admin); the "Changes made in this session" summary on leaving, roles given first; and "Open in institute" links that land on the exact admin page.
- **Look inside:**
  - `inspectActorFor`, and `startInspect` and `stopInspect`;
  - a signed 30-minute cookie, modelled on `src/server/auth/view-as.ts`;
  - `spaceContext` builds the inspect actor, and `isAdminUser` allows it;
  - the info bar;
  - start and stop logged in the institute's log.

**Files:**
- `src/modules/zinny-team-panel/{data-console.ts,data-actions.ts,services/accounts.ts,services/support.ts,services/view-as.ts}`
- `src/server/auth/{impersonation.ts,view-as.ts,inspect.ts}`
- `src/server/services/{support.ts,inspect.ts}`
- `src/server/context.ts`
- `src/app/[uni]/admin/layout.tsx`

**Tests** (`tests/security/doors.test.ts`):
- each refusal;
- Look inside renders the admin panel, refuses 5 representative actions, rolls back page writes, and logs its start and stop;
- a Data console update to `enrolments` is refused, with a pointer to the right tool;
- the leaving summary lists the roles given.

**Done when:** each guard has a test, and a security review signs the part off before merge.

### Part 10. Zinny command centre and the institute control room

**Owners:**
- the team panel;
- the integrator for status moves, `unpublishCourse` and the Zinny API key revoke;
- the modules for their panels and attention rows.

**Scope:**
- **Home (3.2):** Needs attention through `platformAttention` and `withPlatformRead`, with tones and a 60 s cache; Right now; Growth; licences ending.
- **All institutes in SQL.**
- **The control room:**
  - its layout;
  - the team panel's sections: Overview, People, Courses, Billing, Roles, Activity, Settings;
  - module sections through `platformPanels` (place "institute") with `inspectActorFor`: Classes from live-classes, Money from payments, Marketplace from marketplace, Website from connect and website-builder.
- **Statuses:** Freeze, Unfreeze, Archive and Restore. `university_status` gains `archived`.
- **Content:** Unpublish course.
- **The Support sessions page,** in the list pattern.

**Files:**
- `src/app/platform/{page.tsx,institutes/page.tsx,institutes/[id]/layout.tsx,institutes/[id]/{page,people,courses,billing,roles,activity,settings}/page.tsx,institutes/[id]/[panel]/page.tsx,support/page.tsx,content/**}`
- `src/modules/zinny-team-panel/services/{universities,signals,control-room}.ts`
- `src/server/services/{core-api,courses,api-keys}.ts`, `src/db/schema.ts`
- the `index.ts` of marketplace, onboarding, payments, notifications-delivery, privacy, live-classes, connect and website-builder

**Tests:**
- every attention row's count equals the list it opens;
- the control room shows the same rows for one institute;
- with 120 seeded institutes, page 3 and the chip counts are right, with a fixed number of queries;
- each visit logs `plat.inspect.view` once;
- allow and deny tests for Account Manager, Support Agent and Content QA on each section;
- status moves need a reason and a confirmation, and are logged in the institute's log;
- a grep test: no `systemDb(` in a platform reader.

**Done when:**
- A Super Admin sees every section of any institute without support mode.
- Needs attention comes first on Home.
- Same-name institutes always show their web address.

### Part 11. Monitoring and platform analytics

**Owners:**
- the integrator: `job_ticks`, `job_states`, `app_errors`, the indexes, `runJobNow`, `retryDelivery` and `skipDelivery`;
- the team panel: Activity, Jobs and events, Errors, Analytics;
- live-classes: Live now;
- payments: Payments;
- notifications-delivery: Messages.

**Scope:**
- Section 3.4 (b) to (f), and the Monitor, System and Analytics areas.
- "History of this record" on every Zinny record page.
- The optional daily digest.
- `vercel.json` gains the hourly and minute calls only when the owner decides; until then, the "Never ran here" banner shows.

**Files:**
- `src/db/schema.ts`, `src/db/policies.sql` (`job_states` read only)
- `src/server/jobs-runner.ts`, `src/app/api/jobs/events/route.ts`
- `src/instrumentation.ts` (new), `src/server/errors-log.ts` (new: the scrubber and `recordError`), `src/server/services/jobs-admin.ts`
- `src/app/platform/{monitor/activity,monitor/[panel],system/jobs,system/errors,analytics/**}`
- `src/modules/zinny-team-panel/services/{activity,health,analytics}.ts`
- `src/modules/{live-classes,payments,notifications-delivery}/platform.ts`
- `vercel.json`, only after the owner decides

**Tests:**
- A forced job failure shows as failing, with its error, after one run. `failures_in_row` counts up and resets. `job_states` stays at jobs × institutes rows.
- The scrubber removes email addresses, phone numbers, `zk_` keys, bearer tokens and query strings. The app role cannot read `app_errors`.
- Activity filters by institute, any person, kind, record and dates, and its saved views work.
- Cursor paging stays stable while rows are added. The CSV download is logged.
- Live now lists a seeded class at a fixed clock.
- Revenue and MRR match their definitions.

**Done when:**
- Activity's first page loads in under 300 ms on 1 million audit rows, and `EXPLAIN` shows the new index in use.
- Retry, Skip and Run now work and are logged.

### Part 12. The institute areas completed

These are four sub-parts, run in parallel.

| Sub-part | Scope | Owners and files | Done when |
|---|---|---|---|
| 12a People | Admissions through `admissionsQueues`. Staff list and staff page (`changeRole` in one transaction; `setRoleEnd`). Parents. Announcements (core table `announcements`). Student page tabs through `adminStudentTabs` | Core: `src/app/[uni]/admin/users/{admissions,staff,parents}/**`, `src/app/[uni]/admin/announcements/`, `src/server/services/{users,students,daily}.ts`.<br>connect: the Paid, no seat yet queue and the `/admin/arrivals` redirect.<br>identity: Asked to join.<br>website-builder: Enquiries.<br>assessments, assignments-polls, content-progress, payments, certificates, gamification, live-classes: student tabs | The five queues show the right counts, and the People rail count matches. A role change never leaves zero roles (test). Old addresses redirect |
| 12b Finance | Finance › Overview with channels. Orders renamed, with the detail sheet. The Refunds queue | payments: the Overview (`src/app/[uni]/admin/finance/page.tsx`), `src/app/[uni]/admin/finance/{sales,refunds}/`, `src/modules/payments/{sales,refunds}.ts`.<br>Core: the Fees and Invoices pages, which no module owns today, move their forms into sheets | Channel totals add up to the overall total. Refund actions behave as today |
| 12c Settings and Insights | Settings › Overview. Institute details (`updateOwnInstitute`, with allow and deny tests). Plan and usage. Sign-in and joining. Student records. Invoices and GST. Reports moved. Activity log (`audit.view` shown) | Core: `src/app/[uni]/admin/settings/{page,institute,joining,students,invoices,seats}`, `src/server/services/core-api.ts`. Plan and usage stays a core page that calls the team panel's seat-pack services, as today.<br>reports-board: `src/app/[uni]/admin/insights/{reports,activity}`.<br>identity: the joining and sign-in fields.<br>payments: the invoice fields | An Institute Admin edits their details, and the change is logged. Zinny's visits show in the Activity log. Every old settings link lands on its new page. No setting lives in two places |
| 12d Courses | Course Overview as the default tab. Archive, delete, duplicate, change department. The Polls list. Grading and Question pool in the page column. The `adminCourseSummary` slot | Core: course pages, `src/server/services/courses.ts`.<br>assignments-polls: `src/app/[uni]/admin/products/polls/` | Delete is refused while the course has enrolments or orders. Archive hides the course from lists but keeps it in reports |

### Part 13. Accounts, sessions and two-person approval

**Owners:** the team panel, identity and the integrator.

**Scope:**
- Accounts with one row per person; the person page's tabs; Sessions.
- **Lock account:** core columns `users.locked_at` and `users.locked_reason`. Identity refuses sign-in and ends the sessions of a locked account.
- **Two-person approval,** through a core table `platform_approvals`, for: deleting an institute; a Data console delete of more than 50 rows or of a `universities` row; removing a Super Admin role.
  - The request lasts 24 hours. The requester cannot approve their own request.
  - With only one Super Admin, the page says "Add a second Super Admin to approve this".
- **Zinny's details:** columns on `plat_billing_settings`, with the environment as the fallback.

**Files:**
- `src/app/platform/people/**`, `src/app/platform/billing/details/`
- `src/modules/zinny-team-panel/services/{people,accounts,approvals}.ts`
- `src/server/auth/*`, `src/server/services/core-api.ts`, `src/db/schema.ts`

**Tests:**
- Lock blocks a password, a phone code and existing sessions.
- An approval expires after 24 hours, and self-approval is refused.
- A person at 2 institutes is one row.
- Each guard has allow and deny tests.

**Done when:** an institute can be deleted only with two Super Admins, and the deletion is logged in both logs.

### Part 14. Listing review and take-down

**Owners:** the marketplace agent and the team panel.

**Scope:**
- Section 5.7.
- Zinny › Marketplace › Listings.
- The marketplace Settings page.
- The institute's Send again and Ask Zinny to review again.
- The notification kind `marketplace.listing_reviewed`.
- Content review's "Take down its listings".

**Files:**
- `src/modules/marketplace/{schema.ts,listings.ts,review.ts,events.ts,index.ts,components/*}`
- `src/app/platform/marketplace/{listings,settings}/…`
- `src/modules/notifications-delivery/kinds.ts`
- `src/app/platform/content/**`

**Tests:**
- First-listing review works for a new seller; every-listing mode works.
- Changes needed, then send again, gives In review.
- A taken-down listing can't be relisted by the institute, and its buyers keep access.
- The writes run under the seller's row-level security and are logged in its log.

**Done when:** these pass, and the queue's count matches Home's "Listings to review" row.

### Part 15. Modules and limits

**Owners:** the integrator, the team panel, and every module lightly.

**Scope:**
- **Entitlements:**
  - an `entitlements` provider: the team panel provides it from `plat_licences`, plus a new `plat_feature_overrides` table;
  - core `entitlementsFor`, `assertModuleOn` and `capState`.
- **Menus and slots** are filtered by module, with a locked page for a module that is off.
- **Caps,** for institutes set to Enforce: a warning at 90%, a 14-day grace at 100%, then adding students or staff is refused with `ConflictError("cap_reached")`.
  - Every existing institute defaults to Warn only.
  - Paid website arrivals and marketplace buyers are never refused.
- **The control room's Modules and limits.**
- **A preview on the licence form,** for example "This switches off Tests for 3 institutes".

**Files:**
- `src/contracts/module.ts` (the provider), `src/server/entitlements.ts`, `src/server/registry.ts`
- `src/server/authz/menu.ts`
- the add and admit paths in `src/server/services/{students,users}.ts`
- the team panel's services and schema
- one `assertModuleOn` line per write entry point in each module

**Tests:**
- Switching Tests off hides its pages and slots, refuses its writes and keeps its data; switching it back on restores everything.
- Caps: warn, grace and block.
- No change for institutes with no rows.

**Done when:** these pass, and the choice between warning and blocking is the owner's (appendix B).

### Part 16. Sweep and lock

**Owners:** every agent, in its own files; the integrator for the rest.

**Scope:**
- The lint rules become errors.
- The 77 bare text-link actions in 51 files become `ActionLink`.
- The 215 hand-styled `buttonClass(` uses outside the kit (counted on 4 Dec 2026) become `ButtonLink` or `ActionLink`.
- A gold audit: each remaining gold use is mapped to the list in 6.3, or to warn, danger or neutral.
- Grow-into-page motion on every row that opens a page.
- Remove the menu adapter (`menuFor`), `ManageRow`, the pill Tabs and redirect stubs older than 2 releases.
- Refresh every screenshot.
- Correct the out-of-date handoffs: `docs/handoff/zinny-team-panel.md`, and the clash wording in `docs/handoff/calendar.md` and `docs/handoff/dailyflows.md`.

**Done when:** lint passes with the rules as errors and no exceptions, and every handoff has fresh screenshots.

---

## 9. Risks

| Risk | Mitigation |
|---|---|
| Part 1 is uncommitted while other parts start, and it touches `menu.ts`, `roles.ts` and `abilities.ts`, which parts 2, 5 and 6 also change | Commit part 1 before part 2 touches authz. Part 3 changes only the kit and tokens, so it can run alongside |
| Moved addresses break bookmarks, emails, tests or the POST start route | Page-level redirects built with `hrefs()`, so short paths on an institute's own address keep working, kept at least 2 releases. A 308 for the POST. A link check in the demo crawl |
| Areas from actions change what a custom or edited role sees | The access-parity test for every built-in role and sample custom roles. The marketplace backfill for saved roles (built) |
| A gate misses a buyer surface, or the backfill stops a real seller | One condition in `liveListings`, plus the directory and storefront. The surface test lists every public entry point (built). The backfill keeps every institute with a live listing selling. "Turn on selling" is one click |
| Pausing a seller harms buyers | The library, live seats, refunds and `confirmPayment` are never gated (tested). Suspension is never reused for pausing |
| Hiding storefronts that aren't approved breaks links people shared | It is an owner decision (B2, default hidden). A "not taking orders" page can follow if the owner prefers it |
| `withPlatformRead` widens rule 3 | Postgres enforces read only (tested). Every reader checks a platform action. Signed-in-as, limited and view-as actors are refused. Views of personal data are logged. CLAUDE.md names it |
| Error capture leaks personal data or keys | The scrubber runs before saving, and is tested. Rows are kept 30 days. The app role cannot read the table. Only the institute's slug is stored |
| The minute and hourly jobs and the event drain never run in production today (`vercel.json` has only the daily call) | Health says so, with "Never ran here". Adding the calls needs a Vercel plan that allows more than one run a day: an owner decision (B20) |
| Home, Activity and Live now run heavy queries | 60 s caches, cursor paging, the new `audit_log` indexes and the `orders` index. Live now covers only active institutes, today. A performance test on 1 million audit rows. `audit_log` retention is a later decision |
| The new tokens shift 200 or more pages at once (white cards, 48 px rows, faint text) | Component props are kept. The faint-to-muted codemod lands in the same commit. Crawl and screenshot diffs at 1440, 1024 and 390. Tests that pin class names are updated, never skipped |
| Three navigation surfaces take room at 1280 px | The page column can be hidden (1128 px of content). DataTable hides low-priority columns by container width. The tab fits were measured (6.6) |
| A rail label overflows on another platform or zoom | The longest label, "Marketplace", was measured at 73.7 px in an 80 px item. An overflow test runs in Chromium, WebKit and Firefox |
| Limiting gold removes signals people rely on | Every current gold use is mapped in the part 16 audit. Needs you keeps one gold dot. Warnings get their own orange |
| Zinny's powers are abused or used by mistake | Reasons, time limits, entries in the institute's own log, two-person approval for destructive actions, the Data console guards, and no sign in as on team accounts. Two-factor sign-in for the team is recommended as a later step |
| Privacy (DPDP): the control room and monitors show personal data across institutes | A read-only inspect actor. One log entry per visit. Minimal columns. Masked IP addresses and recipients. Exports capped and logged |
| Two-person approval stalls with only one Super Admin | The page asks for a second Super Admin. Direct database access by the integrator, outside the app, stays the emergency path |
| Counting listing views from public pages | Deferred until the owner decides how public pages may write (B21). The funnel starts at checkout |
| Parallel agents collide | Part 2 freezes contracts and ownership first. The layout, menu and kit stay core. Modules plug in through slots |
| React's `<ViewTransition>` is a canary API under Next 16, and some browsers lack view transitions | Progressive enhancement. The helpers live in one module, so an API change is fixed in one place |
| The seller terms need legal text | Applications store the terms version (`2026-12`) and the link comes from the environment. Approvals are only as good as the published terms |
| The white-label work in progress (layouts, `hrefs()`, brand) | The shell uses `hrefs()` and the institute's own logo from the start. No "Zinny" text is added to surfaces students see |
| Module switches lock out a paying institute when licence data is wrong | Default on. Warn only first. A preview of the institutes affected before saving. Zinny can switch back instantly. Data is never deleted |
| Figures disagree across screens | The metric dictionary, one function per metric, and the reconciliation test |

---

## Appendix A. Contract changes in one list

**Actions** (`src/server/authz/roles.ts`)
- Built: `marketplace.view`, `marketplace.manage`, `platform.marketplace`.
- New: `platform.inspect`, `platform.activity`, `platform.monitor`.

**Roles:** no change to the `role_name` enum. Marketplace Manager is a seeded custom team role.

**Abilities** (`src/server/authz/abilities.ts`)
- Built: section `marketplace`, with "See marketplace sales" and "Sell on the marketplace"; platform "Decide who sells on the marketplace", which part 2 unlocks.
- New:
  - section `live` for the three live abilities, with keys unchanged;
  - "View the activity log" shown in the grid;
  - platform abilities "Look inside institutes", "See all activity" and "Watch jobs, errors and messages".

**Slots** (`src/contracts/module.ts`)
- `adminBanners`: `{ key, order, action, where, component }`. `where` is "everywhere", "home", "settings" or a list of area keys.
- `admissionsQueues`: `{ key, label, order, action, count(props), component }`.
- `adminStudentTabs`: `{ key, label, order, action, component }`; the target is the student.
- `adminCourseSummary`: `{ key, order, action, lines(props) }`.
- `platformPanels`: `{ key, label, order, place, action, component }`. Its props are `{ staff, inspect?, university?, searchParams }`, and `place` is "institute", "monitor" or "analytics".
- `platformAttention`: `{ key, order, action, rows({ actor, universityId? }) }`.
- `DashboardRow` and `DashboardCard` gain `area?`.
- Removed: the `adminCourseTabs` entries `live` (live-classes) and `marketplace`.

**Module fields:** `adminSearch?: (actor, q) => Promise<SearchHit[]>`; `entitlements?: (universityId) => Promise<Entitlements>`, for zinny-team-panel only.

**Events:** `marketplace.access_changed { from, to, note }` (built).

**Core API**
- Built: `marketplaceAccessOf`, `requestMarketplaceAccess`, `setMarketplaceAccess`, `zinnyMovesFrom`, `NEEDS_REASON`, `SELLER_STATE_LABEL`.
- New, for reading and inspecting: `withPlatformRead`, `inspectActorFor`, `startInspect`, `stopInspect`, `searchInstitute`.
- New, for institutes and people: `updateOwnInstitute`, `changeRole`, `setRoleEnd`, `unpublishCourse`, the Zinny API key revoke, `setUniversityStatus` with frozen and archived, `lockAccount`, `unlockAccount`, `requestApproval`, `approveRequest`.
- New, for live classes: `instituteBatches`, `instituteTimetable`, `previewHoliday`, `addHoliday`, `removeHoliday`, `teacherClashes`.
- New, for monitoring: `recordError`, `runJobNow`, `retryDelivery`, `skipDelivery`.
- New, for entitlements: `entitlementsFor`, `assertModuleOn`, `capState`.

**Core tables**
- Built: `seller_access`.
- New: `holidays` (with `session_overrides.holiday_id`), `announcements`, `job_ticks`, `job_states`, `app_errors`, `platform_approvals`.
- Changed:
  - `users.locked_at` and `users.locked_reason`;
  - `university_status` gains `archived`;
  - the `audit_log` indexes `(at desc, id desc)` and `(action text_pattern_ops, at desc)`;
  - the `orders` index `(university_id, channel, paid_at)`;
  - `policies.sql`'s read-only list gains `job_states`.

**Module tables**
- marketplace: `mkt_seller_applications` (built), `mkt_storefronts`, `mkt_refunds`; listing statuses `in_review`, `changes_needed`, `taken_down`, with `review_note`, `reviewed_at` and `reviewed_by`.
- zinny-team-panel: `plat_feature_overrides`, and Zinny's details as columns on `plat_billing_settings`.

**Notification kinds:** `marketplace.access_changed` (built), `marketplace.listing_reviewed`, `platform.digest` (optional).

**CLAUDE.md**
- Rule 3 names `withPlatformRead`, and the marketplace's Zinny pages, as the ways to read across institutes.
- "Design and copy" gains the shell, sheets, the gold list, "tokens only" and DataTable.

## Appendix B. Decisions for the owner

Each decision has a default, so building can start now.

| # | Decision | Default |
|---|---|---|
| 1 | Do today's sellers keep selling automatically? | Yes (built) |
| 2 | Do institutes that aren't approved get a directory entry or a storefront? | No (built) |
| 3 | Can a trial institute apply? | Yes; Zinny decides |
| 4 | One approval for recordings and live seats? | One approval, with a "seats in live batches" switch |
| 5 | Review mode for new sellers | The first listing (stored now, enforced from part 14) |
| 6 | While paused, may the institute edit listings and codes? | Yes |
| 7 | While paused, may it list something new or relist? | No |
| 8 | While paused, do checkouts already started complete? | Yes |
| 9 | Who decides on sellers? | Super Admin and Marketplace Manager |
| 10 | Do white-label institutes follow the same rules? | Yes |
| 11 | Do Board or owner, and Accounts and fees, see marketplace figures? | Yes, read only (built) |
| 12 | Are modules hidden completely when switched off? | Yes |
| 13 | How are caps enforced? | Warn only for today's institutes; enforce for new licences, with 14 days' grace |
| 14 | Do marketplace buyers count toward the student cap? | No |
| 15 | Does a Support Agent get the full activity log? | Yes |
| 16 | Support mode length | 2 hours; a Super Admin may add 60 minutes once |
| 17 | Two-person approval for destructive actions? | Yes |
| 18 | What may an institute edit itself? | Name, legal name, address, GSTIN, state, logo, colour. Not the web address, time zone or invoice prefix |
| 19 | Teacher double-booking | Warn only |
| 20 | A Vercel plan that runs the minute and hourly jobs and the event drain | Needed for `live-classes.close-sessions`, the event drain and a quiet Health page |
| 21 | May public listing pages count views, and how? | Not until decided; the funnel starts at checkout |
| 22 | Who sees an institute's own activity log? | Institute Admin; others only if their role is given it |
