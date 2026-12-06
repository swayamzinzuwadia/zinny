# Admin redesign, part 7 handoff: the Marketplace area with analytics

Lane C, branch `wt/lane-c`, from c9bdee5 (main with parts 1 to 4). Spec: `docs/v2/admin-redesign.md` Part 7, 4.8, 5 (5.5, 5.6, 5.8), 3.2's Marketplace rows, 3.4 (c), 4.15, 6.9 to 6.13 and Appendix A's `adminCourseSummary`.

## Built

**The institute's Marketplace area** (`src/app/[uni]/admin/marketplace/`), eight pages, each with the area's page strip at the top (`MarketplaceAreaNav`, `src/modules/marketplace/components/area.tsx`) until part 5's `AREAS` holds them:

| Page | Address | What it does |
|---|---|---|
| Overview (area home) | `/admin/marketplace` | This month against last month (Marketplace sales, Orders, Buyers, Refunds, Net sales), each opening Analytics for the month. Needs you: live batches that left the marketplace by themselves (with the reason and Open the batch), full batches, codes ending within 7 days, marketplace refunds due. Top 5 listings by net sales. New listing, See your storefront. While Not selling, Applied or Not approved it redirects to Seller status (5.5) |
| Listings | `/admin/marketplace/listings` | Tabs All, On sale, In review, Changes needed, Paused, Off sale (with its reason in the badge), Removed, with counts that follow the search and kind. FilterBar: search, Kind (Recorded course, Recorded lecture, Combo, Seat in a live batch), sort. DataTable: listing, kind, price + GST with the compare-at struck through, sold, sales, status. Row: Pause or Put back on sale (locked, with why, when Zinny's decision stops it); More: Edit listing, Open the listing, See it as buyers do, Make a code for it, Remove (seats in a live batch, confirmed). **New listing** is a sheet in 4 steps, in the address (`?sheet=new-listing&sell=<kind>&source=<id>`, `course=<id>` fills in the course): what to sell (each kind says what is ready or why not), the source, the details, and a preview as buyers see it, then Put on sale. It replaces both inline forms and the combo form |
| Listing | `/admin/marketplace/listings/[id]` | The same record for every kind, removed ones too. Header: title, status, kind, price; Put back on sale (while paused), Edit listing (sheet), More: See it as buyers do, Pause, Make a code for it, Remove. Tabs: Overview (sales, orders, buyers, refunds, the paid share of its checkouts; where it stands and why; what buyers see; for a live batch its seats with Open the batch), Buyers, Codes (with New code). The header shares `morphName("listing", id)` with its row |
| Discount codes | `/admin/marketplace/codes` | Code, what it takes off, what it works on, dates, uses, discount given, paid orders. New code (sheet, `listing=<id>` fills it in). Pause, Switch back on |
| Orders | `/admin/marketplace/orders` | Marketplace orders only: buyer, listing, date, amount, GST, status (Part refunded included). Search, status and date filters, pages. An order opens in a sheet (`?sheet=order&order=<id>`); with `finance.refund`, Send a refund opens it in Finance › Orders, which holds the refund form |
| Buyers | `/admin/marketplace/buyers` | One row per buyer: what they bought, spend before GST, first and last purchase, progress, and "New through the marketplace" or "Already your student" (a filter too). A row opens the student |
| Analytics | `/admin/marketplace/analytics` | 5.8 in full: period (7, 30, 90 days, this month, last month, this financial year, custom dates), two figure strips against the previous period, net sales by day, week or month with today's bucket in gold and the previous period dashed, top listings sortable by net sales, orders, refunds and paid rate, By kind, Codes, Buyers (new, returning, new to you), the live seats table, the definitions behind "About these numbers", and Download CSV |
| Storefront | `/admin/marketplace/storefront` | Name, about and logo (PNG or JPEG, 512 KB) with a preview; Edit storefront (sheet); "Show my recordings on my website", on by default; Open storefront |
| Seller status | `/admin/marketplace/seller` | As built in part 1, with the strip, tokens, and its figures from Analytics |

**Old addresses** (4.15), each a one-line `permanentRedirect` built with `hrefs(slug)`, so short paths on an institute's own address: `/admin/marketplace/[id]` → `/admin/marketplace/listings/[id]`; `/admin/marketplace/combos` → `/admin/marketplace/listings?kind=combo`; `/admin/products/marketplace` → `/admin/marketplace/listings`; `/admin/products/marketplace/[id]` → `/admin/marketplace/listings/[id]`.

**Data**
- `mkt_storefronts` (`university_id` primary key, name 3–60, about 120–600, `logo_key`, `show_recordings_on_website` default true, `updated_at`, `updated_by`). Made from the application's name and about the first time Zinny approves (`marketplace.make-storefront`, on `marketplace.access_changed`). Buyer pages read it first, then the website profile (`storefrontsFor`, `marketplaceInstitute`, `marketplaceDirectory`, `instituteFaces`). The website shelf asks `browseMarketplace({ institute, onWebsite: true })`, which is empty while the switch is off.
- `mkt_refunds` (one row per marketplace order: `listing_id`, `order_id` unique, `amount_paise`, `base_paise` = amount × base ÷ total rounded down in exact integer arithmetic, `refunded_at` = the latest processed refund). Written by the existing `payment.refunded` handler (`recordMarketplaceRefund`, rewritten in full each time, so a redelivery changes nothing). `src/db/backfill.sql` fills in orders refunded before, and storefronts for institutes already selling or paused; both `on conflict do nothing`.
- Core `orders`: index `orders_uni_channel_paid_idx` on `(university_id, channel, paid_at)`.

**Analytics** (`src/modules/marketplace/analytics.ts`): one set of definitions (`METRICS`, the metric dictionary's names and tooltips) for the institute's Analytics, the Overview strip, the dashboard's This month line, Seller status and Zinny's Overview. Days are the institute's own (bounds worked out in Postgres with its time zone); `salesSummary`'s India midnight is fixed too. Abandoned = pending after 1 hour, expired or failed.

**Course page**: the Marketplace tab is gone (`adminCourseTabs.marketplace` removed, `course-tab.tsx` deleted). `adminCourseSummary.marketplace` (order 200, `marketplace.view`) gives one line: how the course sells (its own listings, lectures from it, combos it is in) and, for people who sell it while Selling, **Sell on the marketplace**, which opens New listing with the course filled in.

**Zinny's side** (`src/app/platform/marketplace/`), with a page strip by action (`ZinnyMarketplaceNav`):
- **Overview** (`/platform/marketplace`, was a redirect): period picker, the same figures summed across institutes, checkout conversion, Abandoned, applications sent, the **median time from applying to a decision**, marketplace learners, net sales chart, top sellers, top listings, sellers by state, applications waiting. `platform.marketplace`, or `platform.view_analytics` to read.
- **Orders** (`/platform/marketplace/orders`): every institute's marketplace orders with institute, listing, amount, GST, refund and status; filters for institute, status, dates and search; a read-only order sheet with Open in institute. `platform.marketplace` or `platform.finance`.
- **Buyers** (`/platform/marketplace/buyers`): marketplace learners with purchases, spend, institutes bought from, first and last purchase, own sign-up or an institute's student. `platform.marketplace`; opening the person is for Super Admins.
- Every cross-institute read on these pages and in `seller.ts` (`sellerQueue`, `sellerDetail`) goes through `withPlatformRead`; `seller.ts` and `zinny.ts` hold no `systemDb()`. CLAUDE.md rule 3 no longer names the marketplace's Zinny pages as an exception (only rule 3 changed).

**Finance › Orders** (`src/modules/payments/sales.ts`, `src/app/[uni]/admin/finance/sales/page.tsx`): a Channel filter (`?channel=portal|desk|marketplace|website`), the channel in the CSV, and the page's buttons on the kit (ButtonLink, ActionAnchor, SubmitButton).

**Tokens** across the marketplace module, its admin and Zinny pages and the New course form: sizes to the 7 tokens (public marketplace pages keep theirs), radii to the 4 tokens, raw hex to tokens (`cat-2`, `cat-3`, `danger`, `brand-deep`, `gold`), faint text to muted, `format.ts` for money and dates (`dayText` and the sellers pages' rupees), native date inputs to `DateField`, `buttonClass()` replaced where a kit component fits. `SellerBadge` and the team panel's `SellerStateBadge` both read `statusTone()`'s one seller table, so "Not approved" is warn on both sides; `SELLER_LABEL` comes from it too. Gold: the batch "Full" and "Needs approval off" badges (gone with the old pages) and the clash note (now warn) no longer use it. Lint baseline lowered (`tests/ui/lint-baseline.json`): text 958 → 843, radius 26 → 15, raw hex 85 → 75, buttonClass 204 → 194, native date 4 → 0, toLocaleDateString 5 (unchanged).

**Seed**: three months of marketplace sales at the Demo Institute (six learners who signed up on their own, WELCOME10 used twice, one checkout abandoned and one in its first hour), so the Overview, Analytics and Zinny's Overview have something to show. The storefront comes from the Demo Institute's application.

## Area pages for `AREAS` (one line each at merge)

Institute, area **Marketplace** (every page opens with `marketplace.view` or `marketplace.manage`):

| Label | Address | Action |
|---|---|---|
| Overview | `/admin/marketplace` | `marketplace.view` or `marketplace.manage` |
| Listings | `/admin/marketplace/listings` | `marketplace.view` or `marketplace.manage` |
| Discount codes | `/admin/marketplace/codes` | `marketplace.view` or `marketplace.manage` |
| Orders | `/admin/marketplace/orders` | `marketplace.view` or `marketplace.manage` |
| Buyers | `/admin/marketplace/buyers` | `marketplace.view` or `marketplace.manage` |
| Analytics | `/admin/marketplace/analytics` | `marketplace.view` or `marketplace.manage` |
| Storefront | `/admin/marketplace/storefront` | `marketplace.view` or `marketplace.manage` |
| Seller status | `/admin/marketplace/seller` | `marketplace.view` or `marketplace.manage` |

The list is also exported as `AREA_PAGES` from `src/modules/marketplace/components/area.tsx`. The area's first page is Overview, which sends a not-yet-selling institute to Seller status.

Zinny, area **Marketplace** (`ZINNY_MARKETPLACE_PAGES` in `src/modules/marketplace/components/zinny-nav.tsx`):

| Label | Address | Action |
|---|---|---|
| Overview | `/platform/marketplace` | `platform.marketplace` or `platform.view_analytics` |
| Sellers | `/platform/marketplace/sellers` | `platform.marketplace` |
| Orders | `/platform/marketplace/orders` | `platform.marketplace` or `platform.finance` |
| Buyers | `/platform/marketplace/buyers` | `platform.marketplace` |

## Click counts (from the area's first page, Overview; typing not counted)

Checked in the browser on 6 Dec 2026 as asha@demo.edu (`npm run dev`, Playwright, 1280 px): every job below was done end to end.

| Job | Clicks | How |
|---|---|---|
| List a recorded course | 6 | New listing (on the Overview or Listings) · Recorded course · the course · Continue · Preview · Put on sale |
| List a recorded lecture | 6 | New listing · Recorded lecture · the lecture · Continue · Preview · Put on sale |
| List a combo | 7 | New listing · Combo · two courses · Continue · Preview · Put on sale |
| List a seat in a live batch | 6 | New listing · Seat in a live batch · the batch · Continue · Preview · Put on sale (late joining one more tick) |
| Edit a listing | 4 (2 from its page) | Listings · More · Edit listing · Save listing (on the listing: Edit listing · Save listing) |
| Pause / put back on sale | 2 | Listings · Pause, or Put back on sale on the row (Paused tab) |
| Remove a seat in a live batch | 4 | Listings · More · Remove · Remove listing (confirm) |
| Make a code | 3 | Discount codes · New code · Make the code (from a listing: More · Make a code for it · Make the code) |
| Pause a code | 2 | Discount codes · Pause |
| Read an order | 2 | Orders · the row (sheet) |
| Read buyers / open a buyer | 1 / 2 | Buyers · the row (the student) |
| Read analytics / another period / CSV | 1 / 2 / 2 | Analytics · a period · Download CSV |
| Edit the storefront | 3 | Storefront · Edit storefront · Save storefront |
| Show recordings on the website or not | 2 | Storefront · Stop showing them, or Show them again (the website's shelf went from 3 matches to 0 and back) |


## Not built (and why)
- **The menu entry.** `src/server/authz/menu.ts` belongs to part 5 this wave, so its Marketplace section still lists Seller status, Listings (`/marketplace`, now the Overview), Combos (redirects to Listings, kind Combo) and Discount codes. Every one of them works. See requests.
- **"Send to Zinny" and the In review / Changes needed listings.** Listing review is part 14: the tabs are there and count 0; New listing always ends in Put on sale.
- **Listing views and conversion from views** (5.8 "later", appendix B).
- **Payouts** (stage 1D) and Zinny's commission share.
- **Refund form inside the marketplace.** The order sheet sends people with `finance.refund` to Finance › Orders for the order, where the payments module's refund form lives, rather than importing that module's panel.

## Contracts used / provided
- **Events handled:** `payment.refunded` (`marketplace.refund-ends-access`, now also writing `mkt_refunds`), `marketplace.access_changed` (`marketplace.tell-admins-seller-access` as before, and the new `marketplace.make-storefront`).
- **Slots:** `adminCourseSummary.marketplace` added; `adminCourseTabs.marketplace` removed (Appendix A).
- **Core API used:** `withPlatformRead`, `canPlatform`, `assertPlatform`, `withTenant`, `audit`, `assertCan`, `can`, `reach`, `storage`, `marketplaceAccessOf`, `confirmPayment` (seed), `todayIn`.
- **Provided:** `METRICS`, `periodFor`, `marketplaceAnalytics`, `analyticsCsv`, `zinnyMarketplaceOverview` (analytics.ts); `listingRows`, `listingRecord`, `marketplaceOrders`, `marketplaceOrder`, `marketplaceBuyers`, `listingBuyers`, `codeRows`, `needsYou`, `newListingOptions`, `courseListingSummary`, `standOf` (area.ts); `getStorefront`, `updateStorefront`, `setShowRecordingsOnWebsite`, `setStorefrontLogo`, `removeStorefrontLogo` (storefront.ts); `zinnyMarketplaceOrders`, `zinnyMarketplaceOrder`, `zinnyMarketplaceBuyers` (zinny.ts); `browseMarketplace({ onWebsite })`, `showsOnWebsite`, `storefrontsFor` (service.ts); `SALES_CHANNELS`, `CHANNEL_LABEL` and `SalesFilters.channel` (payments).
- **Actions:** `newListingAction` (every kind), `updateStorefrontAction`, `storefrontWebsiteAction`, `storefrontLogoAction`, `removeStorefrontLogoAction`; `removeListingAction` now returns to Listings, Removed (or stays, from a row).
- **Audit actions:** `marketplace.storefront_update`, `marketplace.storefront_website`, `marketplace.storefront_logo`, `marketplace.storefront_logo_remove`, `marketplace.analytics_export`.

## New packages
None.

## New environment variables
None.

## Requests for other owners
1. **Part 5 / lead (menu):** add the two tables above to `AREAS`, and until `menuFor` goes, make the Marketplace section of `MENU` a single item, `{ label: "Marketplace", href: "/marketplace" }` (the Overview redirects a not-yet-selling institute to Seller status). On Zinny's side, `navFor`'s Marketplace entry should point at `/marketplace` and open for `platform.marketplace`, `platform.view_analytics` or `platform.finance` (`src/modules/zinny-team-panel/lib/access.ts`), so a Finance Admin reaches Orders.
2. **Courses owner (part 12):** the course page doesn't render `adminCourseSummary` yet, so until its Overview exists the course has no way into the marketplace. Render the lines (each has `href` and `link`), and put "Sell on the marketplace" in the course's More menu with `listings?sheet=new-listing&course=<id>`.
3. **Website builder:** `src/app/site/[uni]/page.tsx` now passes `onWebsite: true` to `browseMarketplace` (one word). The page is cached for 5 minutes; the storefront actions revalidate `/site/<slug>`.
4. **Payments:** a Finance › Orders FilterBar and an order sheet (4.7) are still to come; the channel filter is a select in today's form.
5. **Lead:** `docs/plan/contracts.md` should list the new slot entry, the storefront and refund tables, and `browseMarketplace({ onWebsite })`.

## Fixes from the build check

1. **Refunds count in the period their order was paid**, as Finance › Orders counts them (the lead's decision: match Finance). `refundsBetween` joins `mkt_refunds` to `orders` and picks by `orders.paid_at` in the institute's days; the figures, the per-listing and per-seller refunds and the chart use the order's paid day. So any period equals Finance to the paisa. A later refund of an older order adds to that older order's period, in both screens. `METRICS.refunded` and 5.8's Refunded row say so.
2. **Abandoned in Orders.** A checkout still waiting for payment after an hour is now `abandoned` (`orderState`, with the order's start), "Abandoned" through `statusTone("order", "abandoned")` (one new line in `src/components/status.ts`, neutral), and Abandoned is a Status filter on the institute's and Zinny's Orders (`orderStateCond`, shared). Waiting for payment now means the first hour only. Expired and failed keep their own words; with Abandoned they make up the Abandoned figure in Analytics (the page's About says so).
3. **Periods that crashed.** `periodFor("fy", "2028-02-29")` compares with 1 Apr 2026 to 28 Feb 2027 (a year before, capped at the month's last day). Custom dates and Orders' date filters (institute and Zinny) take only real calendar days (`isCalendarDay`, round-tripped through `Date.UTC`); 2026-02-30 falls back to the default.
4. **Money sums in bigint**: `salesSummary` (listings.ts), the seller queue's 30-day sales and the seller page's numbers (seller.ts), and the refund sums in events.ts, read with `Number()`. No other `sum(...)::int` on money is left in the module.
5. **Public marketplace links** ("See it as buyers do", "Open storefront", "See your storefront", Seller status's "See it as buyers do") go through `marketplaceLinks()` (`src/modules/marketplace/public-links.ts`): short paths on Zinny's address, Zinny's full address on an institute's own. New listing's "Open the batch" is built with `hrefs(uni).app(...)` (the page passes `batchesHref`).
6. **CSV**: only text that would run as a formula gets the `'`; numbers, negative ones included, stay numbers (`csvCell`). The Kind column has the words people see (`SELL_LABEL`, now in `src/modules/marketplace/kinds.ts`, which `SELL_KINDS` reads too).
7. **Motion**: the Top listings tables on the Overview and in Analytics carry `rowMorph` with `morphName("listing", id)`, once per page, as Listings does.
8. **Seed**: each sales-history learner's student record dates from their first paid order (and their marketplace sign-up from 10 minutes before), so "New to you" and Buyers agree.
9. **Copy**: "ready to sell on their own" for more than one lesson; Listings' price column "Price before GST"; the Kind column says Recorded course, Recorded lecture, Combo, Seat in a live batch, as the filter does; step 1 says "Every course with a ready video lesson is already listed." when that is why no course can be sold (`newListingOptions().allCoursesListed`).
10. **Zinny's Buyers** no longer imports the team panel: who may open the person is `hasRole(actor, ["super_admin"])` from `@/server/core` (People opens for Super Admins only, and no platform action says that).
11. **Tests added**: analytics.test.ts (refunds against the order's month, Finance equal for Nov and Dec through two December refunds; 29 Feb and 30 Feb periods; 30 Feb in Analytics and Orders; the CSV; Abandoned in Orders and its filter), zinny.test.ts (Account Manager and Support Agent read the Overview through `platform.view_analytics`; sums past ₹2.15 crore; the Zinny pages import no other module), area-pages.test.tsx (new, 7: the links on an institute's address and on Zinny's, the morph names, Listings' words, step 1's copy, Open the batch), seed.test.ts (students date from their first purchase).

## Known issues
- **Buyers' progress** reads `content_course_progress` (content-progress's table) for the buyers' marketplace enrolments, as the buyer library in `service.ts` already does. A progress event or core read would be cleaner.
- **Reads that need a contract change** (left for now, by the lead): `recordMarketplaceRefund` and the refund handler in `events.ts` read `pay_refunds` (Payments' table) for the processed refunds of an order; the `payment.refunded` payload or a core read should carry the total. Buyers' progress (below) reads `content_course_progress`.
- **`refunded_at` is the latest refund's time.** Analytics no longer uses it (refunds count by the order's paid day); the order sheet shows it as when money last went back.
- **A later refund changes an earlier period.** Matching Finance means a refund in December of a November order adds to November's refunds (and Finance's) when it is made.
- **Analytics loads both periods' orders and aggregates in memory.** Fine for an institute; Zinny's Overview over a financial year of every institute will want SQL aggregates if volumes grow.
- **Public marketplace pages** keep their sizes and their gold chips ("starts soon", "few seats left", the cart badge), which 6.3 doesn't list; restyling the public catalogue was out of scope.
- **The old PageTrail pill** above each area page still reads "Listings" (it comes from the old menu), until part 5's shell.
- Not run: `npm run check:ownership` (the brief says it doesn't know this role).

## Tests
- `tests/marketplace/analytics.test.ts` (12): periods and their comparisons, buckets, change words and the median; **reconciliation** (four recorded sales and a live seat, a part refund of ₹333.33 and a full refund, plus a portal order Finance shows and the marketplace doesn't): for today, the last 30 days and this month, Marketplace sales = Finance gross − GST, GST, refunds incl. GST, paid orders, and net before GST to the paisa (each refund's base rounded down from Finance's own rows); per-listing, by-kind and chart totals add up; Orders shows Part refunded and Refunded; **time zone**: an institute in America/New_York, an order paid 30 Nov 10:30 pm there (1 Dec in India) is November's in Analytics, Finance and `salesSummary`; **Abandoned** (one in its first hour, one after two hours, expired, failed: 3 of 5); a HOD sees only their department (analytics, listings, orders, an order of another department is not found, buyers); Board and Accounts and fees read every figure and are refused listing; students and faculty are refused.
- `tests/marketplace/storefront.test.ts` (10): the website switch (on by default; off empties the website shelf only; asks for a storefront first), buyers see the storefront's name and about, only marketplace.manage across the institute changes it (HOD and Board refused, both read; students refused), name/about/logo checks, the storefront made from the application on approval, `mkt_refunds` (base rounded down, one row per order, a redelivery changes nothing, a second refund adds up, the backfill fills it in once and again changes nothing, other channels left alone), and **tenant isolation for `mkt_storefronts` and `mkt_refunds`**.
- `tests/marketplace/zinny.test.ts` (6): Overview for platform.marketplace (Super Admin, Marketplace Manager) and refused for Content QA and an institute admin; Orders for Super Admin, Marketplace Manager and Finance Admin, refused for Content QA, Account Manager, an institute admin; Buyers for platform.marketplace only; the page strip by the same rules; refused while signed in as or viewing as someone (overview, orders, the seller queue and page); the Overview's sales equal the sum of every institute's marketplace orders over the same India days; applications and the median time to a decision; no `systemDb` in `seller.ts` or `zinny.ts`.
- `tests/marketplace/area.test.ts` (9): New listing puts each of the four kinds on sale through `newListingAction` and says what went wrong; `standOf` for each status and reason; Pause and Put back on sale; Needs you (a code ending within 7 days, refunds due, for the admin and the HOD); a code's discount, orders and sales; the course's Marketplace line (Sell on the marketplace with the course filled in; nothing for a student); **old addresses** redirect with 308, on Zinny's address and on an institute's own (short paths).
- Moved with their pages: `tests/marketplace-access/gate.test.tsx` (every area page refuses outsiders), `tests/marketplace-access/screens.test.tsx` (Listings, the listing record and Orders in place of the old Listings, listing page and Combos; the course line in place of the course tab), `tests/payments/sales.test.tsx` (the CSV's Channel column), `tests/marketplace/seed.test.ts` (a longer timeout for the bigger seed), `tests/ui/lint-baseline.json` (lowered).
- Full suite (`npm test`): 3035 passed and 2 failed (the CSV header and `year: "auto"` without a time zone in five new places), both fixed and re-run green with every marketplace, marketplace-access, ui, payments, slots and Zinny marketplace test (578 passed). `npm run typecheck` clean; `npm run lint` 0 errors, only the design warnings in the baseline.

**Reconciliation result:** for every period tested the two screens agree exactly: sales, GST, refunds, orders, and net before GST to the paisa.


## Screenshots (`docs/handoff/admin-redesign/part7/`)
Desktop 1280 and 1440 unless noted (file names end in the width):
- Institute admin (asha): `area-overview`, `area-listings`, `area-listing-batch`, `area-listing-combo`, `area-listing-buyers`, `area-codes`, `area-orders`, `area-buyers`, `area-analytics`, `area-storefront`, `area-seller`, `new-listing-step1`, `new-listing-step2`, `finance-orders-marketplace`.
- The jobs, at 1280: `new-listing-preview-recorded-course`, `-recorded-lecture`, `-combo`, `-seat-in-a-live-batch`, `listings-after-new`, `edit-listing-sheet`, `listings-paused-tab`, `remove-dialog`, `new-code-sheet`, `codes-after`, `order-sheet`, `analytics-90-days`, `storefront-sheet`, `website-recordings-off`, `website-recordings-on`.
- HOD (hema), 1280: `hod-overview`, `hod-listings`, `hod-analytics`, `hod-orders`. Board (bharat), 1280: `board-overview`, `board-listings`, `board-analytics`, `board-storefront` (read only: no New listing, Pause or Edit).
- Zinny: Super Admin (zara) `zinny-overview`, `zinny-orders`, `zinny-buyers`, `zinny-sellers`; Marketplace Manager (manav), 1280: `manager-overview`, `manager-orders`, `manager-buyers`.
- Public pages at 390 and 1280: `public-storefront` (the storefront's name), `public-listing`, `public-marketplace`, `public-website`.
- No page scrolled sideways at any width checked.

