# Demo check: landing page and public pages

Checked in production mode (`npm run build`, `ZINNY_DEMO=1 npm start`) with Playwright at 1440 px and 390 px, with and without reduced motion.

## What works
- `/` top to bottom: hero, film (desk → "Now," → board → "You taught it once" → sales), recordings calculator, audiences, marketplace shelf, India section, marquee, finale doors, footer. No console errors, no 4xx/5xx, no sideways scroll at 390 px.
- Every link on the landing page goes to a real page with a 200: `/#who-uses`, `/marketplace`, `/login`, `/signup`, `/book-a-demo`, `/verify`, `/privacy`, `/privacy#grievance`, `/privacy#cookies`, the shelf's course pages and `/marketplace/institutes/demo`.
- `/book-a-demo`: free-trial sign-up form, and "Prefer a call first?" → "Request a call". An empty form is stopped by the browser; a filled one shows "We'll call you soon" and the email goes to the server log.
- `/privacy`, `/signup`, `/signup/institute`, `/login`, `/verify`, 404, `/marketplace` (logged out), `/site/demo`: all render cleanly at both widths.
- Every page has a title, the favicon and the Open Graph image (`/opengraph-image.png`, 200, image/png).

## Fixed
- Reduced motion: the "Your institute used to run on WhatsApp…" heading showed as dark text under the green card board. It now sits above "Now,". The scroll hint is hidden in that mode.
- Reduced motion: "Listed once. Sold while you teach." and the yearly total were gold on the gold panel. The sale scene now has its own green background.
- The 404 page's tab title said only "Zinny". It now says "Page not found · Zinny".
- Hero: the book titles on the mini covers ("Spoken English", "Data Analytics") were cut off. They now scale to the cover.

## Screenshots
`before-*` and `after-*`: `desktop-NN` / `phone-NN` are landing page frames down the page; `*-rm-*` are reduced motion; the rest are the public pages.
