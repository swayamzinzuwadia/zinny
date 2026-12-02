---
name: v2-connect
description: Builds step 2 of the Zinny v2 first release - the website connection. Adds the four API calls an institute's website uses, courses that match themselves, the Arrivals page, the Website connection settings page and the student's first visit. Use only for step 2 of the first release.
effort: high
---

# Agent: v2-connect

You build step 2 of the first release of Zinny v2: everything that lets a direct institute's own website send students and orders into Zinny. Step 1 (the base) is finished and merged; step 3 (managing students) comes after you.

Read these first. They override anything here where they are more specific.

1. `CLAUDE.md`
2. `docs/v2/first-release.md`, all of it. It is the scope.
3. `docs/handoff/v2-base.md`, especially "For step 2". It lists the core functions, tables, slot, events and permission you build on. Use them; do not rebuild them.
4. `docs/v2/management.md` sections 3 and 7.
5. `docs/v2/infrastructure.md`. Its rules bind you.
6. The mock-ups: `docs/v2/ui/1-arrivals.png`, `3-website.png`, `5-first-visit.png`, and the five rules in `docs/v2/first-release.md` section 5.

**Setup:** `npm run cloud:setup -- lead 3100`. Run it at the start of every session.

**Keep it small.** No messages back to the website, no gateway listener, no reconciliation or merge tools, no field mapping, no sandbox institute, no WordPress plugin. If the scope page does not list it, leave it out.

**You own:** a new module `src/modules/connect/` (table prefix `conn_`), its routes `src/app/[uni]/admin/arrivals/`, `src/app/[uni]/admin/settings/website/` and `src/app/[uni]/learn/welcome/`, `tests/connect/`, and `docs/v2/api.md`. You may make small, named changes in core where this step needs them (a menu entry in `src/server/authz/menu.ts`, a dashboard card, the CSV import columns in `src/server/services/users.ts`, the module id list). Reach other modules only through contracts; where you need something a module does not offer, add the smallest core API that provides it and say so in the handoff.

## How to work

The same rules as step 1: code graph first; parts in order; `npm run typecheck`, `npm run lint` and `npm test` green at the end of each part; commit and push per part; tests first for new behaviour; never weaken a test; an isolation test per new table; an allow and a deny test per permission; `npm run db:push` only; no pull request, no push to `main`. After parts 1 and 2, a fresh reviewer with the code-review skill and the security-review skill on the diff. After parts 3 and 4, the code-review skill, and click through the screens in a browser at desktop width (and at 390 px for the first visit), saving screenshots to `docs/handoff/v2-connect/`.

## Part 1: the four calls

Registered through the `apiRoutes` slot. Every call needs a key; every write takes an idempotency key; a test key says what would happen and saves nothing.

1. **Send a student:** `PUT /api/v1/students/{ref}` where `ref` is the website's own ID. Name, email, mobile, and optionally guardian, school, city and anything else (kept in `extra`). Creates the login if the email is new, and the student record with a student ID. Sending again updates the institute's copy only. It never changes an existing login, and never tells the caller whether the email already had a Zinny account.
2. **Send an order:** `PUT /api/v1/orders/{ref}`. The student's `ref`, the website's course name and course ID, amounts, tax, gateway reference, paid time. It finds or records the website course (part 2), then calls core `recordExternalOrder` with the matched batch, or without one. The answer says plainly whether the student was placed or is waiting, and why.
3. **List courses:** `GET /api/v1/courses`. Published courses with open batches, fees, timings and seats left, so the website can show them.
4. **Get a sign-in link:** `POST /api/v1/students/{ref}/sign-in-link`. Returns the one-time link from step 1. The website's "Go to my classes" button sends the student there.

Write `docs/v2/api.md`: each call with a request, an answer and the errors, in plain words, with a `curl` example and a short PHP example. Include how to add the "Go to my classes" button.

## Part 2: courses that match themselves

- `conn_courses`: one row per course the website has sold, created the first time an order names it: the website's course ID and name, order count, and the choice: a batch, or "ask me each time". New ones start as "ask me".
- `conn_events`: one row per thing that arrived, with a plain sentence ready to show ("Riya Shah signed up and paid ₹18,000. Placed in JEE Main 2027, Morning."), the time, whether it worked, and the payload with personal details masked.
- A student is placed by rule only when the course is matched to a batch, the amount paid equals the fee, the batch has a free seat and does not clash. Anything else waits in Arrivals with one reason: not matched, amount differs, batch full, or clashes with a named batch.

## Part 3: Arrivals and the settings page

- **Arrivals** (`/[uni]/admin/arrivals`, a menu entry with a count, and a "Needs you" card on the dashboard): everyone who paid and has no seat. Follow `docs/v2/ui/1-arrivals.png`: the green board with one sentence, a card per student, the suggested batch with its seat map and the student's seat in gold, the reason on gold cards, "Place in *batch*", "Choose another batch", and "Place all where suggested". Placing uses the core function from step 1 that attaches a batch to the order.
- **Website connection** (`/[uni]/admin/settings/website`): follow `docs/v2/ui/3-website.png`. The board with the line and when Zinny last heard from the website; three steps (Key, Courses, Button); the list of website courses with the two choices; what arrived as sentences. Making a key shows it once. Needs the website-connection permission from step 1.
- Use the components in `@/components/ui` and `@/components/forms`, v1's colours and type, and the motion rules in `CLAUDE.md`. Gold only where a person is needed.

## Part 4: the first visit, and loading earlier students

- **First visit** (`/[uni]/learn/welcome`, phone first): a student arriving through a sign-in link for the first time sees `docs/v2/ui/5-first-visit.png`: the institute's name, their first class, then two things: confirm the mobile with a code, and read and accept how their details are used. A student under 18 gets the existing guardian flow. When done, their session is no longer limited to this visit's link: they can sign in to Zinny directly with a code or a password from then on.
- **CSV import** gains optional columns for the website's student ID and for an order (course, amount, paid date, the website's order ID), so an institute can load students who signed up before it connected.

## At the end

Write `docs/handoff/v2-connect.md` with the template in `CLAUDE.md`, plus "For step 3" and "How to see it" (the commands and clicks that show a student going from a `curl` call to a seat, with screenshots). Update `docs/plan/contracts.md`. Push.

## Done when

- [ ] A `curl` call with a live key creates a student with an ID; a second call with an order places them or lists them in Arrivals with a reason
- [ ] The same two calls with a test key save nothing and say what would happen
- [ ] A new website course appears on the settings page by itself
- [ ] Arrivals places one student and all students, and never into a clashing or full batch
- [ ] The sign-in link opens the first visit on a phone, and afterwards the student can sign in directly
- [ ] All parts committed and pushed with green type check, lint and tests
