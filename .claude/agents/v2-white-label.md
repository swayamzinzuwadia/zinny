---
name: v2-white-label
description: Builds white label on the shared platform for Zinny v2 (stage 1C), the second thing after the first release. An institute's own web addresses, a private set of accounts, its brand on every surface with no Zinny name, and paid checkout through its own Razorpay account. Use only for white label.
effort: high
---

# Agent: v2-white-label

You build white label on the shared platform: item 2 of "What waits" in `docs/v2/first-release.md`, specified in `docs/v2/feature-map.md` section 6.3 and designed in `docs/v2/README.md` sections 5.1, 5.2, 5.5 and 5.6. The first release and fees are built and on `main`.

Read these first: `CLAUDE.md`; `docs/plan/contracts.md` section 8; `docs/v2/infrastructure.md` (its rules bind every part); `docs/v2/white-label-touch-points.md`, a file-by-file map of what each part changes, made from a read of the code at `c8e426a`. Check every path and line in it against the code before you rely on it.

**The rule for every part:** today's institutes (shared accounts, Zinny's brand, Zinny's address) behave exactly as they do now, and the whole existing suite stays green. White label is a mode the Zinny team gives a new institute; until a part's work is done, only the seed and tests use it.

## Decisions (defaults taken; the owner can change any of them)

| Question | Default |
|---|---|
| The neutral domain for fallback addresses | **Open: the owner names it.** It is `SITE_FALLBACK_DOMAIN`; each institute gets `<slug>.<domain>`, stored when created so a slug rename never moves it. Dev and tests use `localhost` (`<slug>.localhost:PORT`). Needed only to go live |
| Which institutes can be white label | Only new ones the Zinny team creates as white label. Mode and private accounts are fixed at creation; a database rule refuses changing either, and requires `mode = white_label` exactly when `identity_mode = private`. Existing institutes and self-serve sign-up stay shared. Converting one waits for a customer who asks |
| The marketplace | Hidden inside a white-label portal; the institute may still list on it. Buyers keep Zinny accounts, hold only `individual_learner` there (the database rule's one exception) and learn on Zinny's address in Zinny's brand. Links to them follow their account set |
| Zinny support | On Zinny's own address at `/<slug>/admin`, through support mode, view-as and sign-in-as. Everyone else on Zinny's address is sent to the institute's address. Zinny never sets a cookie on an institute's domain. Staff show as "Support" |
| A password session in a private set | Full inside its own institute (`limitedSession` unset, `actor.realmUniversityId` set) and refused everywhere else. Phone-code and website-link sessions stay limited as today. `contracts.md` "Limited sessions" and README 5.2 change to say so |
| Request headers the proxy sets | One family, `x-site-*` (`x-site-university`, `x-site-host`, `x-site-purpose`), deleted from every incoming request on every host before anything reads them |
| Where a reset or password-changed email points | The account's own set: a private account's institute address (`originFor(realm)`); Zinny's address for a Zinny account |
| Legal pages at an institute address | `/privacy` and the cookie notice show the institute's own notice (Part 7). An institute's custom address can't be made primary until its legal name and grievance officer are set |
| Routing on an institute address | Old `/<slug>/…` links get a 308 for GET and HEAD; writes pass through. Unknown hosts: 404 in production, the platform in dev and test. `/platform`, `/marketplace`, `/book-a-demo`, `/signup/institute`, `/api/jobs`, `/api/payments` and other institutes are refused with the institute's not-found. Keyed `/api/v1` calls only for the host's institute |
| HSTS on custom addresses | One year, no `includeSubDomains`, no `preload`. Zinny's and the neutral domain keep the full value |
| Who manages addresses, brand and the gateway | New actions `domains.manage`, `brand.manage`, `gateway.manage`, for the owner and the Institute Admin only |
| Where the brand lives | `universities.branding`, extended to `{ live, draft }`, is the one source. The website profile's colour and logo read and write it; the backfill copies today's website values in |
| How Zinny appears when it bills a white-label institute | Only on the owner's and Institute Admin's billing screens and in Zinny's own billing emails, sent from Zinny's sender. The release sweep's allow-list names exactly those screens |
| Email sender | The institute's name at `MAIL_FROM_NEUTRAL` (a neutral domain verified in Resend), replies to the institute's support email, no "via Zinny". The institute's own email domain comes next step |
| SMS and WhatsApp | A neutral DLT sender and templates with the institute's name as a variable, and a neutral WhatsApp number. Per-institute senders later |
| Connecting a gateway | The institute pastes its Razorpay key id, secret and webhook secret (test and live) in Settings, Payments; stored encrypted; one webhook address per account |
| What students pay for online | A per-institute "Take payment online" switch, off by default, white label only. The course's price; free stays free; paying admits a signed-up person as a student; a seat bought online owes no fee-plan dues. Paying fees due online waits for 1G |
| Place of supply | Online sales through the institute's gateway ask the buyer's state and charge IGST across states. Desk and fee receipts unchanged |
| Custom addresses | App, site or both; one primary per purpose; www as a redirect row; ownership proved by our own `_site-verify` TXT record; claims expire after 7 days; redirects in our proxy. How many: a Super Admin value (default 2, override per institute) until plans are enforced (1F) |
| Job schedules | `vercel.json` schedules `?every=minute` and `?every=hour` (needs Vercel Pro). Today only the daily job runs in production, so the hourly payment re-check never does |
| Erasing a private account | Removes the login too: the user row is anonymised, sessions, tokens and throttles go |
| Cookie names containing "zinny" | Kept: renaming signs everyone out, and nobody sees them |

## The parts, in order

Each part ships on its own, leaves today's institutes unchanged, and is reviewed before the next starts. Detail per file: `docs/v2/white-label-touch-points.md`.

### Part 1: the web address decides the institute

A white-label institute answers at its fallback address with short paths (`/` its site, `/learn`, `/admin`, `/profile`), with its own refusals and redirects. Zinny's address behaves exactly as today. Three pushes under one review:

1. **Site core and proxy.** Core table `tenant_domains` (university, hostname normalised, purpose app/site/both, kind fallback/custom, status pending/verifying/active/redirect/failed/removed, primary flag, redirect target, verify token, provider state, checks, timestamps; unique claimed hostname; one primary per purpose) and `universities.mode` (default shared). New `src/server/site/`: `hosts.ts` (no Next imports: `normaliseHost`, `platformHosts`, `fallbackHostFor`), `paths.ts` (`mapInstituteRequest`: rewrite, 308, not found or pass; one table the proxy and `links()` share; the core reserved slug list moves here and gains the short names), `resolve.ts` (`resolveHost`, cached per instance for `SITE_HOST_CACHE_SECONDS`, platform hosts never touch the database; `clearSiteCache`), `context.ts` (`siteContext()` from the `x-site-*` headers, `hrefs(slug)`), `links.ts` (`links(university)`, `originFor(universityId, purpose)`, `platformOrigin()`, `siteAddressTag`). `src/proxy.ts` becomes async: strip `x-site-*`, resolve, redirect rows, map the path, then run the origin check, CSP mode and nonce **on the rewritten path**, then rewrite. A database failure on an institute host answers 503, never the platform (a lookup waits at most 3 seconds, and a host's last answer stands in for up to an hour). Public files pass through. HSTS per host kind, set by the proxy when the request is served. Core API `setUniversityModeTx` and `ensureFallbackAddressTx` (Zinny team only). Seed: a white-label test institute at `<slug>.localhost:PORT`.
2. **spaceContext and identity.** On an institute address, a slug that isn't the host's institute is not found. On Zinny's address, a white-label institute's people are sent to `links(u).app(path)`, except Zinny team sessions and people whose only role there is `individual_learner`. Sign-in, sign-up and join take the institute from `siteContext` and ignore `?uni=` and the `zinny_uni` cookie; `safeNext` keeps `/learn` and `/admin`. On an app-only address `/` is the institute's home in the app, so its "no role here" redirect must not go back to `/` (a loop).
3. **Chrome and the marketplace hidden.** Admin and learn layouts, `PageTrail`, the error and not-found pages (the website's own included: its home link reads the browser path today, which breaks at the institute's address), the cookie banner take `base` from `hrefs()`, not `/${uni}` or `usePathname()`; `SlotContext` gains `href(path)`. `marketplaceVisible(university)` hides My library and Marketplace and sends the learner redirects to the learner home. A slug rename clears the host cache and revalidates both site tags. A ratchet script counts `/${uni}/`, `/${slug}/` and `/site/${` literals and lets them only fall.

Tests: the mapping table exhaustively; spoofed `x-site-*` headers ignored; CSP decided on the rewritten path for an ISR site page; writes to `/<own-slug>/…` not redirected; platform hosts (including Vercel's) never looked up; an unknown host is Zinny's site, while an address being verified and an unclaimed name under the neutral domain (production) are not found; another institute's slug not found on an address; a Playwright click-through at `<slug>.localhost`.

### Part 2: private account sets

`users.realm_university_id` (null is the Zinny set), `email_verified_at`, `phone_verified_at`; email unique per set (two partial indexes replace `users_email_lower_uq`); `universities.identity_mode`. `src/server/auth/realm.ts`: `realmOf`, `realmForRequest` (from `siteContext` only), `findUserByEmail(db, realm, email)` as the one email lookup, throttle keys per set. Every sign-up, sign-in, reset, invite, join, phone and handoff path, and every in-institute email lookup, uses it; a test fails on a raw `lower(users.email) =` outside it. `zinny_upsert_user` works out the set itself. Triggers: a realm user holds roles only in their realm and never a platform role; a Zinny-set user holds only `individual_learner` at a private institute. Sessions and actor per the decision above. The team panel's New institute form chooses shared or white label, fixes both modes (inserting the institute at the top level of its transaction, not in a savepoint, before `setUniversityModeTx`), creates the fallback address and a first admin in the new set, and asks for the institute's own invoice and student ID prefixes. Erasure per the decision. Gets its own security review before Part 3.

### Part 3: every link points at the institute's address, and its website lives there

`links(u, { recipientRealm })` replaces the three `appUrl()` copies everywhere a link is built for an institute: identity (joining link, QR poster, `/enter`), payments ("invoice ready"), notifications (buttons, settings, List-Unsubscribe, email logo), certificates (verify URL printed at issue; on an institute address only that institute's codes), guardian consent, website builder (`site-url.ts`, `public.ts`, `chrome.tsx`, cached reads tagged with `siteAddressTag`, `metadataBase` and canonical, `sitemap.xml` and `robots.txt` at the institute's root). On Zinny's address, `/site/<slug>/…` of an institute with an active site address gets a 308, shipped together with the short links. Jobs build links with `links(u)`, never the request host.

### Part 4: one source for the brand, the Brand studio and the app shell

`src/server/brand/` (core): `brand(u)` returns the mode (zinny, zinny with the institute's name, white label), name, short name, logos, icons, a palette (one primary with shades worked out and contrast checked, optional accent and background), a font from an approved list, sign-in picture and welcome line, support contact, powered-by. `setBrand` validates (hex colours only, known font keys, assets only from the institute's storage) and keeps draft and live; publishing revalidates. Brand studio at Settings, Brand with a live preview of the sign-in page, learner home and admin shell. Layouts set the colour variables from the palette, so Tailwind classes need no change; hard-coded greens in core components move to tokens; `Logo`; per-institute title template, icons, manifest and share image without making ISR pages dynamic (`src/app/[uni]/layout.tsx` by slug, shared pages by `siteContext`; root icon files move to config metadata). `AuthShell` without Zinny copy on an institute address. A ratchet counts the word "Zinny" in institute-facing text and lets it only fall.

### Part 5: the institute's own gateway and paid checkout at its address

`src/server/security/secrets.ts` (AES-256-GCM, versioned envelope with key id, refuses production without `SECRETS_ENCRYPTION_KEY`). `gatewayFor(universityId, purpose)`: `platform` and `marketplace` always Zinny's account, `own_sale` the institute's active account or a clear refusal. Payments table `pay_gateway_accounts` (encrypted secrets, test and live, connection check). Per-account webhook `/api/payments/razorpay/[accountId]` on the platform host only. Every payment path (checkout, verify, mock confirm, refunds, the reconcile job, webhooks) uses the order's account; `orders.gateway_account_id` (null is Zinny's). `holdSeat` charges when "Take payment online" is on and the price is above 0, in the transaction that calls `firmClashesTx`. Payment admits the buyer as a student. The payment window wears the brand. Place of supply per the decision. Settings, Payments; Finance, Sales shows the account. `vercel.json` schedules the hourly job. Gets its own security review.

### Part 6: custom web addresses

New module `src/modules/domains/` (prefix `dom_`): a `DomainProvider` interface (`add`, `status`, `verify`, `remove`) with `vercel.ts` as the only file naming Vercel, and `fake.ts`. Add an address (refusing platform hosts, the fallback and Zinny's domains, IP addresses), prove ownership with a TXT record, a minute job checks it through a resolver interface, attaches at the provider (only once proved, as `verifying`: a pending address must never be attached, or visitors would see Zinny's own site there), activates once the certificate is issued; make primary (the old one becomes a redirect row), www redirect, remove. Settings, Web address with DNS records to copy and status badges; the team panel lists addresses read only; the address limit is a Super Admin value. Deploy docs for the neutral domain (wildcard certificate) and `?every=minute`.

### Part 7: no Zinny anywhere, and the release checks

Messages get a speaker (`platform` or `institute`): identity emails and the website sign-in email move onto the branded layout; the sender from brand; no "via Zinny" or "Sent by Zinny for X". Texts use the neutral DLT sender. Invoice and certificate PDFs and their file details, the verify page, the joining poster, export file names, the first-visit welcome, the `/enter` pages, profile, the cookie banner, the institute's legal pages at its address. Support staff and the system actor show as "Support" and a neutral name. A wording sweep one owner at a time, one commit each. Zinny's billing screens follow the decision. The release checks from README section 12: a Playwright sweep of every surface under a test brand and address failing on the word "Zinny" (rendered output, PDFs and emails included), and a paid checkout through the institute's test gateway account. Then a security review of the whole release, the merge with one migration, contracts, the handoff with screenshots and the `ENV.md` files.

## Settings (environment variables)

`APP_URL` (recommended, checked when set; Zinny's own address), `PLATFORM_HOSTS` (recommended once white label is on: every alias of Zinny's domain), `SITE_FALLBACK_DOMAIN` (needed only to make white-label institutes, checked when set; no "zinny" in it), `SITE_HOST_CACHE_SECONDS` (default 60), `DOMAINS_PROVIDER` (`vercel` or `fake`), `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`, `DOMAINS_CNAME_TARGET`, `DOMAINS_APEX_A`, `DOMAINS_DNS_SERVERS` (optional), `SECRETS_ENCRYPTION_KEY`, `MAIL_FROM_NEUTRAL`, `MSG91_NEUTRAL_SENDER_ID`, `MSG91_NEUTRAL_SMS_TEMPLATES`, `MSG91_NEUTRAL_WHATSAPP_NUMBER` (optional). Existing ones keep their meaning for Zinny's own address: `CERTIFICATE_VERIFY_BASE_URL` and `SITE_ORIGIN` (shared institutes only), `RAZORPAY_*` (Zinny's own account), `CRON_SECRET`. Each goes in the `ENV.md` of the code that reads it.

## Not in this release

Sending from an institute's own email domain; per-institute SMS senders and WhatsApp numbers; web push and branded mobile apps; website builder wave 2 (extra pages and a menu, SEO per page, analytics tags behind consent, announcement bar; the root sitemap and robots are in); converting existing institutes; self-serve white-label sign-up and paying Zinny online (1F); plan entitlements (1F); paying fees due online (1G), credit notes, coupons; other gateways, Razorpay OAuth, split payments and payouts (1D); a support handoff onto the institute's address; brand fonts inside PDFs and emails; renaming the zinny cookies; bulk conversion of the slug-path literals (the 308 covers them, the ratchet stops new ones); the AWS domain provider; dedicated installations (1H); blocking sign-in until email is verified.

## How to work

As in every step so far: code graph first; parts in order; tests first; an allow and a deny test per permission; an isolation test per new table with `university_id`; type check, lint and tests green at the end of each part; commit and push per part on `v2/step-2-connect`; a fresh review per part, and a security review of its own for Parts 2 and 5; a browser click-through with screenshots in `docs/handoff/v2-white-label/`. `npm run db:push` only; the migration is generated at the merge. Seed realistic demo data: one white-label institute beside Demo University, with its own brand, people on a non-Zinny email domain (one email also used at Demo University), and a test gateway account.

## At the end

`docs/handoff/v2-white-label.md` with the `CLAUDE.md` template, "How to see it" and screenshots; `docs/plan/contracts.md` (addresses, links, brand, realms, gatewayFor, the new permissions and slots); README 5.2 and the "Limited sessions" contract updated per the decisions. Push.

## Done when

- [ ] A white-label institute is reachable at its fallback address (and a custom address through the fake provider), with short paths, and nothing of Zinny's is reachable there
- [ ] The same email signs up at the white-label institute, at Demo University and on Zinny as three separate accounts, with no hint of the others
- [ ] Every surface at the address wears the institute's brand; the sweep finds no "Zinny"
- [ ] A course is bought at the address through the institute's test gateway account, refunded from the same account, and invoiced by the institute
- [ ] Today's institutes look and behave exactly as before; all parts pushed with green type check, lint and tests
