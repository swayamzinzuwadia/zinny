---
name: v2-wordpress
description: Builds the Zinny WordPress plugin, the first thing after the v2 first release. Sends an institute's WordPress and WooCommerce sign-ups and paid orders to Zinny through the four API calls, adds the "Go to my classes" button and a course list. Use only for the WordPress plugin.
effort: high
---

# Agent: v2-wordpress

You build the WordPress plugin: the "first thing after launch" in `docs/v2/first-release.md`, and stage 1B's "WordPress plugin" in `docs/v2/README.md`. Steps 1 to 3 of the first release are finished: the four API calls in `docs/v2/api.md` are what you build on. You add nothing to Zinny's server.

Read these first. They override anything here where they are more specific.

1. `CLAUDE.md` (the copy and design rules apply to every screen the plugin shows).
2. `docs/v2/api.md`, all of it. It is the plugin's contract.
3. `docs/v2/first-release.md` sections 1 and 5, and `docs/v2/connection-playbook.md`.
4. `docs/handoff/v2-connect.md` (what the calls do and why).

**You own:** `integrations/wordpress/` (outside `src/`), `docs/handoff/v2-wordpress.md` and `docs/handoff/v2-wordpress/`, a "WordPress" section in `docs/v2/api.md`, and a `test:wordpress` script in `package.json`. Nothing under `src/` changes; if the API is missing something, write it under "Requests for other owners".

## What the plugin does

One plugin, `integrations/wordpress/zinny-connect/`, for WordPress 6.2+ and PHP 7.4+, with WooCommerce optional.

- **Settings, Zinny**: the Zinny address and the website key (or a `ZINNY_KEY` constant in `wp-config.php`, which wins and is never shown). "Check the connection" answers with the institute's name and whether the key is live or test. A plain list of what was sent lately, in sentences, with anything that failed and when it will be tried again.
- **Sign-ups**: a person who registers (and a WooCommerce customer) is sent as a student. Their WordPress user ID is the student `ref`. Changes to their profile are sent again. The student ID Zinny gives is shown in the Users list.
- **Paid orders**: when a WooCommerce order is paid, each course in it is sent as an order: the order number and line as the `ref`, the product (or the variation, which is how a site sells "Morning" and "Evening") as the course, what was paid for that line with its tax. The answer goes into the order's notes: placed, or waiting and why.
- **Which products are courses**: every product by default; a site that also sells books can tick "Only products I mark", and mark each course.
- **"Go to my classes"**: a button for signed-in students, on WooCommerce's My account page and on the order confirmation by default, and anywhere else as a shortcode or a block. It asks for a sign-in link at the moment of the click and redirects. A student not sent yet is sent first.
- **Course list**: a shortcode and a block listing the courses, fees, batch timings and seats left from `GET /api/v1/courses`, kept for five minutes.
- **Nothing is lost**: a call that fails with a timeout, a 5xx, a 429 or `request_in_progress` is kept and tried again by WP-Cron with growing waits. A 4xx refusal is not retried; it is shown in Settings with Zinny's message.

## Rules

- The key never reaches a browser, a page, a log line or an error message. Calls go from the server only (`wp_remote_request`).
- Every admin screen checks `manage_options` and a nonce; every value printed is escaped.
- A sign-in link is asked for only on the student's own click, for `get_current_user_id()`, and the browser is sent only to an address on the configured Zinny site.
- The Zinny address must be `https`, except for a local address while developing.
- Each call is safe to repeat: the same `ref` and an `Idempotency-Key` per attempt.
- Copy follows `CLAUDE.md`: sentence case, buttons say what happens, no exclamation marks.

## How to work

Tests first. The check from `docs/v2/README.md` section 12, stage 1B: **a sample WordPress site in a container sends a sign-up and a paid order; the student appears in Arrivals with an ID; the handoff link signs them in to that institute only; replaying the same order changes nothing.** Build it as `npm run test:wordpress`: WordPress, MariaDB and WooCommerce in containers, the plugin mounted, the plugin's own tests run inside WordPress with WP-CLI (HTTP faked with `pre_http_request`), then the end-to-end run against the Zinny dev server. One fresh reviewer at the end, with a security focus. Commit and push in small pieces. No pull request, no push to `main`.

## At the end

`docs/handoff/v2-wordpress.md` with the `CLAUDE.md` template plus "How to see it" and screenshots in `docs/handoff/v2-wordpress/` (the settings page, an order's notes, the button, the course list at 390 px). Push.

## Done when

- [ ] The 1B check passes in containers, end to end against Zinny
- [ ] Every failure path has a test: no key, wrong key, Zinny down (queued and retried), a refusal (shown, not retried), a student who was never sent clicking the button
- [ ] `php -l` is clean on PHP 7.4 syntax and 8.3; no notices with `WP_DEBUG` on
- [ ] Settings, notes, button and course list screenshotted
- [ ] Handoff written, all work committed and pushed
