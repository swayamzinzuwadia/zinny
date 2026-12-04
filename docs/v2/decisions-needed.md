# Decisions needed from the owner or the client

| Decision | Needed before |
|---|---|
| Prices, limits and what each plan includes; setup fee for white label | 1F |
| Marketplace commission rate, refund window and payout schedule | 1D |
| Accountant's sign-off on marketplace tax handling (6.14) | 1D |
| Confirmation from Razorpay that split payments fit Zinny's account, and the seller onboarding steps it requires | 1D |
| Video service for the classroom and for recorded video, after the trial | 1E |
| The neutral web address used for white-label fallbacks (`SITE_FALLBACK_DOMAIN`; build runs on `localhost` without it) | 1C go-live |
| The first direct institute to pilot with, and how its site is built | 1B |
| Whether individual teachers (not institutes) may sell on the marketplace later | not blocking |
| iOS purchase policy (section 7) | 2B |
| Whether you want a separate repository for v2 | 1A |


## White label (1C): defaults taken

The white-label plan (`.claude/agents/v2-white-label.md`) takes a default for every question it raised, so building can start: which institutes can be white label (new ones only), the marketplace and Zinny support at a white-label institute, sessions in a private account set, the email and SMS senders, how an institute connects its gateway, what its students pay for online, place of supply, custom addresses, job schedules and erasure. Any of them can be changed; the table in the brief says what each one is.

Three need action outside the code before a white-label institute goes live, and two of them take time:

| Action | Why | Lead time |
|---|---|---|
| Buy the neutral domain, put its nameservers at Vercel (wildcard certificate) | Fallback addresses `<slug>.<domain>` | Days |
| Register a neutral DLT sender ID and SMS templates with MSG91 | Texts without the Zinny name | Weeks |
| Verify a neutral mail domain in Resend; Vercel Pro for minute and hourly jobs | Email sender; address checks and the hourly payment re-check | Days |
