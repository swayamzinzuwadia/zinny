# Admin redesign, part 1 handoff

Zinny decides who sells on the marketplace. Built in four commits on `v2/step-2-connect`: the part itself (d447312), the rules, data and tests from the review (82e7c57), the screens and copy from the review (ef1dd3d, which adds this file), and the last fixes from the recheck. The spec is section 5 and Part 1 of `docs/v2/admin-redesign.md`.

## Built

Every institute has a seller state: Not selling, Applied, Selling, Paused by Zinny or Not approved. Only an institute Zinny approved shows anywhere on the marketplace or can put something new on sale. Buyers keep what they bought, and checkouts already started complete.

**Core**
- `seller_access` and the `seller_state` enum (`src/db/schema.ts`). The app role may only read it (`src/db/policies.sql`); every write goes through the core API on the owner connection. No row is Not selling.
- Backfill (`src/db/backfill.sql`, safe to run any number of times): an institute with a listing that isn't removed becomes Selling, with no review of new listings, live seats allowed, the note "Approved when approvals began", dated from its first listing. Saved roles that edit courses get the new marketplace actions. A decision Zinny made is never undone.
- Core API in `src/server/services/marketplace-access.ts`, exported from `@/server/core`: `marketplaceAccessOf` (once per request; `ended` tells a declined application from selling Zinny ended), `requestMarketplaceAccess` (the institute: apply, withdraw), `setMarketplaceAccess` (Zinny), `zinnyMovesFrom`, `NEEDS_REASON`, `SELLER_STATE_LABEL`, `marketplaceRequestRefusal`. Each write locks the row, checks the move, refuses a decision made on a state the institute has left (`from`), logs `marketplace.access` in the institute's own audit log and emits `marketplace.access_changed`.
- Permissions: `marketplace.view` ("See marketplace sales"), `marketplace.manage` ("Sell on the marketplace") and `platform.marketplace` (Super Admin only). The Marketplace section follows them, not course editing, and opens on Seller status.
- Module contract: `lateSeed`, a module's seed step that runs once every module's seed and the white-label institute are done (`lateSeeds()` in `@/server/registry`, run by `src/db/seed.ts`; contracts.md section 6).
- The setup checklist step and step 5 of the New course form follow the state. Not selling, the form says why: not applied, Zinny reviewing, Zinny didn't approve, Zinny ended selling, Zinny paused, or no seats in live batches.

**Marketplace module**
- `mkt_seller_applications`, with `applyToSell` (the answers and the move to Applied in one transaction, so answers that can't be saved never move the state), `updateApplication` and `withdrawApplication`; an answer with a hidden (control) character is refused with the answer to fix; `sellerStatus`, `sellerQueue`, `filterSellerRows`, `sellerDetail` and `decideSeller` (Pause selling and End selling need the institute's web address typed, checked on the server); `sellerGate`, `sellerBanner` and `assertSelling`.
- The buyer gates (`SELLING`: approved, and live seats allowed for a seat in a live batch; `SELLS` for the directory and storefronts) on every buyer surface.
- The institute's screens:
  - Seller status in each state: the apply screen with "Before you apply" ticked from real data; Applied with Edit application and Withdraw application; Selling and Paused with the numbers that exist today; Not approved with Zinny's reason and Apply again or Contact Zinny. Once Zinny has decided, the page keeps the application and the seller terms version agreed to, and says whether seats in live batches are allowed.
  - The paused banner on every marketplace page and the course's Marketplace tab: what the pause means, Zinny's reason, Contact Zinny. It is the one place the pause is explained.
  - Listings, Combos, Discount codes, the listing page and the course tab locked while not selling, with Zinny's whole reason, saying whether Zinny didn't approve or ended selling.
  - "Off sale", with the reason, for anything Zinny's decision keeps off the marketplace though its listing says live: everything while paused, and seats in live batches Zinny hasn't allowed. Seller status leaves those out of its On sale figure. A listing's page says changes show straight away only while buyers can see it: paused by the institute, it says when it can go back on sale; a live batch that left the marketplace on its own says why.
  - Disabled buttons keep their icons; choices inside a card are plain radio rows.
- Zinny's screens: Marketplace › Sellers (the To review queue, oldest first, on one grid; then every institute, searched by name or web address, with state chips that count what the search matches) and a seller page with the application, history, decision facts and the decisions (Approve seller, Decline application, Pause selling, Resume selling, End selling, Turn on selling), each opening its form in place.
- The admins' notification and email when Zinny decides.
- Seed: the Demo Institute applies and is approved. The late seed, once the Zinny team panel and onboarding seeds have made them, turns on Riverside College of Commerce with two live batches and sends Sunrise Academy's application, so one `db:seed` after `db:reset` sets up the whole demo.

**Zinny team panel**: Marketplace › Sellers in the menu, a seller column and filter on Institutes, a Marketplace card on an institute's page, and a Home row "N seller applications to review".

**Notifications-delivery**: the kind `marketplace.access_changed`, to Institute Admins.

**Tests**: `tests/marketplace-access/` (transitions, surface, paused, backfill, isolation, menu and setup, notification, seller, application decisions, gate, refresh, view only, screens), `tests/zinny-team-panel/sellers.test.ts`, `tests/marketplace/marketplace.test.ts` (the sales summary gains `liveBatches`), `tests/marketplace/seed.test.ts` (one seed run gives Zinny an application to review and a second seller) and `tests/core/seed.test.ts` (late seeds run last).

**Screenshots** in this folder: the five institute states (`institute-1` to `institute-5`, with the apply form and the locked and paused Listings), Zinny's queue (`zinny-sellers-queue`), seller page and its Approve and Pause forms, the Home row, the Institutes column and the Marketplace card.

**Click-through, 5 Dec 2026** (dev server, Playwright, 1440 and 1024 px): Zara approved Sunrise Academy from Marketplace › Sellers › To review; Anita (its Institute Admin) had the notification on her dashboard, Seller status read "Selling since 5 Dec 2026", and a new course with "Also sell a seat in this batch on the marketplace" put a listing on sale. The Demo Institute went through Selling, Paused, Not approved (ended and declined), Applied, Not selling and Selling without live seats, with the pages above checked in each. The keyboard focus ring shows whole on Apply to sell, Edit application, Approve seller and Resume selling, and Cancel puts focus back on the button that opened the form.

## Not built (and why)

- **The Marketplace Manager role.** Decision 9 for this part: only the Super Admin decides on sellers. Part 2 adds the Marketplace Manager team role and flips the test that pins `platform.marketplace` to the Super Admin.
- **Listing review and take-down** (final plan 5.7, part 14). Zinny's review mode is stored and shown on Zinny's side; the institute's Seller status doesn't show it and says "Your listings go on sale straight away" until review exists.
- **Marketplace analytics and the Overview** (5.8, part 7). Seller status shows a short summary from the existing sales summary and links to today's pages.
- **Sheets and the Dialog** (part 4). Forms open in place from their button; the typed web address is a field in the Pause and End forms.
- **The docs in Part 1's "Left to finish"**: `docs/plan/contracts.md` (§2 the event, §8 the core API, §9 the actions), `CLAUDE.md` rule 3 (the marketplace's Zinny pages read across institutes after `assertPlatform`) and `docs/plan/ownership.json`. They are the integrator's files; part 2 does them.
- **`npm run check:ownership`** isn't run: the lead's builder role for this part isn't in `ownership.json`.

## Contracts used / provided

- **Event emitted:** `marketplace.access_changed { from, to, note }`, by core on every seller state change.
- **Events handled:** `marketplace.access_changed` (`marketplace.tell-admins-seller-access`: tells the Institute Admins once per event, even when it is delivered again); `payment.refunded` as before.
- **Slots:** `adminCourseTabs.marketplace` (now `marketplace.manage`), `dashboardCards.marketplace-sales` (now `marketplace.view`, its This month line says "See listings" to people who only see sales), `learnerHomeCards.library` unchanged.
- **Core API provided:** `marketplaceAccessOf`, `requestMarketplaceAccess`, `setMarketplaceAccess`, `zinnyMovesFrom`, `NEEDS_REASON`, `SELLER_STATE_LABEL`, `marketplaceRequestRefusal`, and the types `MarketplaceAccess`, `MarketplaceAccessChange`, `SellerMove`, `SellerReview`, `SellerState`.
- **Core API used:** `assertCan`, `can`, `reach`, `assertPlatform`, `withTenant`, `audit`, `notify`, `courseTarget`, `todayFor`, `loadActor`, `confirmPayment` (seed).
- **Notification kind:** `marketplace.access_changed`.
- **Module contract:** `lateSeed` (added, contracts.md section 6), registered by the marketplace.

## New packages

None.

## New environment variables

Both optional, in `src/modules/marketplace/ENV.md`:
- `MARKETPLACE_SELLERS_EMAIL`: where "Contact Zinny" writes to about selling. Default `sellers@zinny.in`.
- `MARKETPLACE_SELLER_TERMS_URL`: the published Zinny seller terms, linked from "I agree to the Zinny seller terms". Without it the words show without a link.

## Requests for other owners

- **Integrator (part 2):** the docs above, the Marketplace Manager role, and `withPlatformRead`, which part 7 moves the cross-institute reads in `src/modules/marketplace/seller.ts` onto. This part also adds `lateSeed` to `ZinnyModule` (`src/contracts/module.ts`), `lateSeeds()` to `src/server/registry.ts` and a paragraph to contracts.md section 6; part 2 changes those files elsewhere, so keep both when merging.
- **Core (dashboard):** the This month line's link is a plain text link (`src/app/[uni]/admin/page.tsx`). `DashboardLine` needs an icon, or the line an `ActionLink`, to follow the rule that actions are buttons with icons.

## Known issues

- Zinny's Sellers list and seller page count "Listings live" by listing status, so with seats in live batches not allowed they still count those seats, which buyers don't see. The institute's own pages say Off sale.
- `MarketplaceDashboardCard` is never rendered (the slot has a This month line, so the dashboard skips the card) and still says "on sale" while paused. Remove it or bring it in line when the dashboard changes.
- The email for a decision goes out with the minute job (`/api/jobs/run?every=minute`). The dev server doesn't run jobs, so in development only the in-app notification shows.
- The Not approved badge is red (danger); the final plan's 5.5 says warn. Part 3's status tones set it.
- `marketplaceAccessOf` reads the institute's audit log, through its entity index, to tell a declined application from ended selling, so a Not approved institute costs one more small query per request.
- The focus ring fix is CSS (`seller-motion.css`); it is checked in the browser, not by a unit test.
