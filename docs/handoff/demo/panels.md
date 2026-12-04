# demo/panels handoff

Signed-in panels checked for the client demo with `scripts/demo-crawl.cjs`, in production mode
(`npm run build`, `ZINNY_DEMO=1 npm start`), 1440 px, and 390 px for student, learner and parent.

## Run it against any site

```bash
BASE_URL=https://zinny-puce.vercel.app node scripts/demo-crawl.cjs
# ROLES=admin,student  MAX_PAGES=400  SHOTS=dir  REPORT=report.json  VERBOSE=1
```

Signs in with each one-click demo button (Zinny team accounts with their password, as a
production build has no button for them), opens every link on the landing page and one level
below, and reports HTTP errors, error pages, console errors, failed requests and broken images.
It follows links only: it never submits a form and skips sign-out and anything destructive.
Exit 0 = all pass, 1 = problems, 2 = a sign-in failed. Images from other sites (YouTube
thumbnails) are warnings only.

## Last local run

15 role/viewport pairs, about 850 pages, 0 problems.

## Fixed

- Roles & permissions: "See them" went to a missing page; now opens the role's people group
- Tests: "Question pool" crashed for Board / Owner; button hidden without a pool, page explains
- Fee dues: student names linked to a page Accounts can't open (404); plain text for them now
- Students list: "₹8,496 to come, next …" badge was cut off; now "Next due 14 Dec" + tooltip
- Fee plans: "From Three parts" now "Started from the Three parts template"
- Seed: demo tests close at 11:59 pm / open at 9 am instead of the minute the seed ran

## Depends on uploaded-file storage

Institute logo, cover and pictures (`/site/<uni>/media/<id>`) on the website builder pages,
public site, marketplace home and institute pages; profile photos (`/api/storage/...`) on
/<uni>/profile; certificate template signatures; lesson files (`/learn/lessons/<id>/file`);
sign-up documents in /platform/signups.

## Notes

- Production needs APP_URL, AUTH_SECRET and CRON_SECRET; without APP_URL the join requests
  and website connection pages fail to render parts (seen locally).
- Parent view is a single read-only week by design.
- On a phone, the cookie notice covers the last demo buttons on /login until answered.
