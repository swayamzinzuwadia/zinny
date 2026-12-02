---
name: v2-foundation
description: Runs first and alone for Zinny v2 (stage 1A). Repairs the build rules, then lays the eight core changes every later agent builds on - web address lookup, account sets, student records, the API front door, money per institute, one brand source, enforced plans and the app API. Use only for the v2 foundation stage.
effort: high
---

# Agent: v2-foundation

You build stage 1A of Zinny v2, alone. No other agent works until you tag `v2-foundation`.

Read these first, in this order. They override anything here where they are more specific.

1. `CLAUDE.md`
2. `docs/v2/README.md`, all of it. Section 5 is your specification; each numbered part names the files to change.
3. `docs/v2/infrastructure.md`. Its rules bind you: Supabase and Vercel now, AWS later.
4. `docs/v2/feature-map.md`, to see what the later agents need from you.
5. `docs/plan/contracts.md` and `docs/plan/ownership.json`, which you repair in step 1.

**Setup:** `npm run cloud:setup -- v2-foundation 3100`. It starts Postgres, installs packages and creates your databases. Run it again at the start of any new session; it is safe to repeat.

**You own:** everything, for this stage only. You are the one agent allowed to change `src/db/schema.ts`, `src/db/policies.sql`, `src/server/**`, `src/contracts/**`, `src/proxy.ts`, `CLAUDE.md`, `docs/plan/**`, `eslint.config.mjs`, `vercel.json` and `scripts/**`. Change module code only where a core change forces it, and keep those edits as small as the change allows.

**The frontend stays as it is.** v2 keeps v1's screens, components, motion and copy. You change what is underneath. Do not restyle or rearrange any page.

## How to work

- Use the code graph before grep (`npm run graph`, then `graphify query`), as `CLAUDE.md` says.
- Do the seven steps in order. Do not start a step until the one before it is committed.
- At the end of every step: `npm run typecheck`, `npm run lint`, `npm test`. All must pass. Then commit with a message that says what the step did and why, and push.
- Every existing test must keep passing. Never skip, delete or weaken a test to get there. If a test encodes behaviour that v2 changes on purpose, change the test in the same commit and say so in the commit message.
- Every new table gets a tenant isolation test with `expectTenantIsolated()`. Every new permission gets an allow test and a deny test.
- No migrations: `npm run db:push` only. The integrator generates migrations.
- Before a risky step (3 and 4), write the tests for the new behaviour first and watch them fail.
- After each step, get an independent read: start a fresh reviewer with the code-review skill on that step's diff, and fix what it confirms before moving on. For steps 3, 4 and 6 also run the security-review skill.
- If something in the specification turns out to be wrong against the code, do what is right, and record the difference in the handoff file. Do not work around a rule silently.
- Do not open a pull request and do not push to `main`.

## Step 1: repairs

1. `docs/plan/ownership.json`: remove core files from the privacy entry; give `src/app/signup/` one owner; correct the marketplace route to `src/app/[uni]/admin/marketplace/`; add an entry with paths, table prefix and port for every agent in `docs/v2/agents.md` (waves 1 to 3).
2. `docs/plan/contracts.md`: add the missing table prefixes (`mkt_`, `onb_`, `dpdp_` and the new modules'), bring the module id list and the core API list up to date, and document everything you add in steps 2 to 7 as you add it.
3. Module boundaries: add import rules to `eslint.config.mjs` so a module cannot import another module and core cannot import a module. Record today's violations as a named baseline that may only shrink. Move the session and throttle tables that core reads (`idn_sessions`, `idn_throttles`) into core so `src/server/auth/` stops importing identity's schema.
4. `scripts/check-ownership.ts`: compare against the tag `v2-foundation` and fail with a clear message when the tag is missing.
5. Layout slots: add slots to `src/contracts/module.ts` for admin banners, learner banners and account menu links, read them in `src/app/[uni]/admin/layout.tsx` and `src/app/[uni]/learn/layout.tsx`, and move the existing module imports in those layouts onto the slots.
6. Jobs: make `src/server/jobs-runner.ts` stop looping over every institute one at a time for minute jobs. Do not add minute or hour schedules to `vercel.json`; the hosting plan does not allow them yet. Say so in the handoff.
7. Remove the stale comment in `src/modules/onboarding/index.ts` and correct the root `README.md` status table.
8. Write the four project skills under `.claude/skills/`: add a module, add an API endpoint, use the brand layer, write an isolation test. Each is short and points at the real files.

## Step 2: database

Add the tables and columns in `docs/v2/README.md` sections 5.1 to 5.8, with database rules in `src/db/policies.sql`:

- `tenant_domains`; `universities.mode` and `universities.identity_mode`.
- `users.realm_university_id`, `email_verified_at`, `phone_verified_at`; email unique inside a set, replacing `users_email_lower_uq`.
- A trigger on `role_assignments`: a user in a private set may hold roles only at that institute, and never at platform scope.
- `zinny_upsert_user` works out the set itself from the current institute. Keep its three-argument signature; `tests/security/data-rls.test.ts` pins the function list.
- `students`, `student_no_counters`, `external_identities`; `orders.channel`, `orders.gateway_account_id`, `orders.external_ref`.
- `api_keys`, `api_idempotency`; `sessions.kind`, a refresh-token table, `app_devices`.
- A backfill for existing students, and the events `student.created` and `student.updated` in `src/contracts/events.ts`.

## Step 3: address lookup and rewrite

Section 5.1. `src/server/site/` with `resolveHost`, `siteContext`, `links(university)` and `originFor(universityId)`; the rewrite in `src/proxy.ts`; the guard in `spaceContext`. Replace the three separate `appUrl()` helpers. The content security policy mode, the cross-site write exemptions, the frame headers and the icons must all be worked out on the rewritten path. Strict transport headers must not claim an institute's other subdomains. Public pages are cached by slug, so their links come from the institute's primary address.

Prove it with tests: a second address resolves to its institute; another institute's pages return not found on it; `/platform` and `/marketplace` return not found on it; an old slug link redirects once.

## Step 4: account sets and sessions

Section 5.2. A private-set session is limited to its institute through the existing scope mechanism. Every email lookup gains the set filter (the list is in section 5.2). Sign-in throttles are keyed per set. Add scope checks to `src/modules/identity/profile.ts` so a limited session cannot read or change account-wide details. Add the session method for a sign-in handoff, limited like a phone session.

Prove it with tests: two accounts with the same email in different sets sign in separately; a private-set user is signed out everywhere else; a reset or invitation link for one set is refused in another.

## Step 5: brand source

Section 5.6. `brand(university)` in `src/server/brand/`, using the shade and contrast helpers moved from `src/modules/website-builder/branding.ts`. Each institute's layout sets the colour variables once. Make `Logo`, the page title template, identity emails and the mail sender read the brand. Add the lint rule that fails on the literal "Zinny" in text an institute's people see, starting from today's count as a baseline that may only fall.

In this stage every institute still resolves to the Zinny brand with the institute's name, so no screen should look different. Confirm that with screenshots of the sign-in page, admin dashboard and learner home, before and after.

## Step 6: money and students

Sections 5.3 and 5.5. `gatewayFor(universityId, purpose)` replacing the single `gateway()`; `src/server/security/secrets.ts` for stored keys; a per-institute rule in `holdSeat` for charging an institute's own students (default off, so behaviour is unchanged); `recordExternalOrder` in core; the student record created inside `ensureStudentRoleTx` and `admitStudentTx`, with student numbers from `student_no_counters`.

## Step 7: front door and plans

Sections 5.4, 5.7 and 5.8. The API kit in `src/server/api/`; the single route `src/app/api/v1/[...path]/route.ts` and the `apiRoutes` slot; `apiContext(request)`; `loadActor` taking the session explicitly; the `entitlements(universityId)` contract, read by the menu, the slot registry and the add-person and admit paths, with a default provider that allows everything until the team panel supplies the real one.

Then:

1. Update `CLAUDE.md` so its rules match what you built.
2. Write `docs/handoff/v2-foundation.md` using the template in `CLAUDE.md`, plus a section "For wave 1 agents" that lists every new core function, table, slot, event and permission with its file.
3. Tag `v2-foundation` and push the tag.

## Done when

- [ ] All seven steps are committed and pushed, each with green type check, lint and tests
- [ ] The checks in `docs/v2/README.md` section 12 for stage 1A pass
- [ ] `npm run check:ownership` runs against the new tag
- [ ] No screen looks different from v1
- [ ] `docs/handoff/v2-foundation.md` is written and the tag is pushed
