# Demo: the direct channel

An institute's own website sends students and paid orders into Zinny through the website API (docs/v2/api.md). `/sample-website` is a small stand-in for that website, so the client can watch it happen live.

## The sample institute website

- `/sample-website`: the institute's courses, fees (with GST) and seats left, live from `GET /api/v1/courses`.
- "Enrol in <batch>" opens a sign-up form with a clearly marked demo payment step. "Pay ₹…" makes the sample site's server call `PUT /api/v1/students/{ref}` then `PUT /api/v1/orders/{ref}` over HTTP with its key, and shows Zinny's answer in plain words: placed in a batch, or waiting in Arrivals and why.
- "Go to my classes" (a form post to `/sample-website/classes`) asks `POST /api/v1/students/{ref}/sign-in-link` at the moment of the click and sends the browser there: the student's first visit.
- The website sells each batch as its own product (`course_id` = `sw-<batch id>`, name "Course (Batch)"). The first order for a product therefore waits as "not matched" until the institute matches it once under Settings, Website connection; from then on its buyers are placed by rule.
- The key lives in `SAMPLE_WEBSITE_API_KEY` on the server only (src/modules/connect/ENV.md). Without it the page says the sample site isn't connected yet. The visitor's "account" is an httpOnly cookie signed with an HMAC of the key, so nobody can ask for someone else's sign-in link.

## Connect it in production

1. Sign in to production as the Institute Admin of the Demo Institute (`/login`, demo button "Institute Admin").
2. Settings, Website connection, Keys: name "Sample website", kind **Live key**, "Make the key". Copy it (it is shown once).
3. Set `SAMPLE_WEBSITE_API_KEY=<that key>` on the Vercel project (Production) and redeploy. `APP_URL` is used for the API address when set; otherwise the address the page was opened at.
4. Open `/sample-website`: the Demo Institute's courses should be listed.

A test key works too, but saves nothing and its sign-in link opens nothing; use live for the demo.

## Screenshots

| File | What |
|---|---|
| `desktop-sample-1-home.png`, `phone-sample-1-home.png` | The sample site's courses |
| `desktop-sample-2-enrol.png`, `phone-sample-2-enrol.png` | Sign-up and the demo payment step |
| `desktop-sample-3-answer.png` | Placed by rule after the product was matched |
| `phone-sample-3-answer.png` | Waiting in Arrivals (product not matched yet) |
| `phone-sample-4-first-visit.png`, `phone-sample-5-code-sent.png` | "Go to my classes": the student's first visit at 390 px |
| `admin-1-dashboard.png` | Dashboard, Arrivals count in the menu |
| `admin-2-website-connection.png`, `admin-3-matched.png` | Website connection: the new product appeared, then matched |
| `admin-4-arrivals.png`, `admin-5-choose-another.png`, `admin-6-after-placing.png` | Arrivals before, choosing another batch, after placing |
