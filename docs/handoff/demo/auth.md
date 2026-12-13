# demo/auth handoff (signing in and signing up, demo day)

Checked in production mode (`npm run build`, `ZINNY_DEMO=1 npm start`, no email/SMS/Razorpay keys) with Playwright at 1440 px and 390 px. Screenshots are in `docs/handoff/demo/auth/`.

## Demo accounts on /login (production build, ZINNY_DEMO=1)

Every one uses the password `zinny123`. All are at the Demo Institute (`/demo`) except Neha.

| Button | Email | Lands on |
| --- | --- | --- |
| Institute Admin | asha@demo.edu | /demo/admin |
| Board / Owner | bharat@demo.edu | /demo/admin |
| Accounts & Fees | arun@demo.edu | /demo/admin |
| HOD, Computer Science | hema@demo.edu | /demo/admin |
| Permanent Faculty | farah@demo.edu | /demo/admin |
| Visiting Faculty | vikram@demo.edu | /demo/admin |
| Student (PRD example week) | riya@demo.edu | /demo/learn |
| Student (switch pending) | kabir@demo.edu | /demo/learn |
| Marketplace learner | neha@zinny.demo | /marketplace |
| Parent of Riya | pallavi@demo.edu | /demo/learn |

Zinny team accounts have no one-click button on a production build (by design: a Super Admin can act as anyone). They sign in with email and password: zara@zinny.demo (Super Admin) and sid@zinny.demo (Support Agent), both land on /platform.

Mobile code sign-in at /login?uni=demo&tab=phone: 98200 11010 (Asha), 98200 11012 (Farah), 98200 11011 (Hema), 98200 11002 (Kabir). 98200 11001 is shared by Riya and her mother Pallavi, so it asks which account.

## Built

- Demo mode note (only with `ZINNY_DEMO=1`, never in development or a live space): the reset screen shows a "Choose a new password" button with the link; the mobile-code screens (sign-in and the sign-up number step) show the code; Send/Resend invitation on Users → Invitations shows the invitation link. Zinny team accounts never get their reset link on screen.
- Fixed: a shared family number got stuck on "Enter your code" after the right code (the redirect went to the same address, so the choose step never showed until a reload).
- "Skip for now" on the sign-up mobile step is a button; the demo reset link no longer breaks mid-word on phones; Accept, Decline and Make a new code on Join requests have their icons.

## Not built (and why)

- No fixed demo joining code: the Demo Institute's code is made the first time an admin opens the dashboard or Join requests, and shows there. Its join rule is "Ask Admins or HODs to accept them", so /signup?code=… ends on "Request sent"; Asha accepts it from Users → Join requests (tick a department first). Switch the rule to "Let them in straight away" on that page if the demo should join instantly.

## Contracts used / provided

None changed. `demoCodesShown()` lives in `src/modules/identity/cookies.ts`.

## New packages

None.

## New environment variables

None. Uses the existing `ZINNY_DEMO=1`.

## Known issues

- On the demo site, anyone can reset any non-team account's password from /reset (the link shows on screen). That includes demo accounts, so someone could change asha@demo.edu's password; the one-click buttons keep working regardless.
- A local production run needs `APP_URL` (Vercel sets `VERCEL_URL`, so production is fine).
