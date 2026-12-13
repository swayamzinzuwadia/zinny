# Zinny v2 infrastructure: Supabase and Vercel now, AWS later

Zinny v2 starts on Supabase (database and files) and Vercel (the app). It will move to AWS later. This page says how each piece is used today, what it becomes on AWS, and the rules that keep the move a change of settings and not a rewrite.

## The rule

**Supabase is a Postgres database and an S3-compatible bucket, nothing more. Vercel is a place that runs a Next.js app and calls a URL on a schedule, nothing more.** Everything Zinny needs from either one reaches the code as an environment variable.

## What runs where

| Piece | Today | On AWS later | What changes at the move |
|---|---|---|---|
| Database | Supabase Postgres 16, Mumbai | RDS or Aurora Postgres 16, Mumbai (`ap-south-1`) | `DATABASE_URL`, `DATABASE_URL_OWNER` |
| Connection pooling | Supabase pooler | RDS Proxy or PgBouncer | The same two URLs; `DATABASE_PREPARE` if the pooler mode changes |
| Files | Supabase Storage through its S3 endpoint | S3 | `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` and the keys |
| App | Vercel, Mumbai region (`bom1`) | A container on ECS Fargate or App Runner behind CloudFront | The build and deploy pipeline; no app code |
| Scheduled jobs | Vercel Cron calling `/api/jobs/run` and `/api/jobs/events` with `CRON_SECRET` | EventBridge Scheduler calling the same URLs | The scheduler only |
| Schema updates on deploy | `scripts/deploy-db.ts` in the Vercel build | The same script as a step in the deploy pipeline | Where it is called from |
| Email, SMS, WhatsApp | Resend and MSG91 | The same, or SES behind the mail transport | Provider keys |
| Payments | Razorpay | Razorpay | Nothing |
| Custom web addresses (stage 1C) | Vercel Domains API | CloudFront with ACM certificates | One provider behind the `domains` module's interface |
| Secrets | Vercel environment variables | Secrets Manager or SSM Parameter Store | Where the values are kept |

## Rules for every agent

1. **No Supabase products beyond Postgres and the S3 endpoint.** No Supabase Auth, Realtime, Edge Functions, Vault, database webhooks, `pg_net`, or the Data API. No `supabase-js` and no `@supabase/*` package.
2. **No `auth.uid()`, `auth.jwt()` or the `anon`, `authenticated` and `service_role` roles** in schema, policies or code. Row-level security stays keyed on `app.university_id`, set by `withTenant`, with the two roles Zinny creates itself: an owner and `zinny_app`.
3. **Only Postgres features that RDS also has.** Any new extension must be on the RDS for PostgreSQL supported list, and is listed in the agent's handoff.
4. **No Vercel-only packages or services.** No `@vercel/kv`, `@vercel/blob`, `@vercel/postgres`, Edge Config, or Edge runtime. Route handlers and pages run on the Node.js runtime.
5. **Files go through `storage()`** (`src/contracts/storage.ts`). Never call a provider's file API directly.
6. **Scheduled work is an HTTP endpoint guarded by `CRON_SECRET`**, registered as a job. Never a provider's own scheduler feature, and never `pg_cron`.
7. **Provider calls sit behind an interface** with the provider named in one file: mail, SMS, payments, storage, and from stage 1C the web address provider and the video provider.
8. **Every setting is an environment variable**, documented in the module's `ENV.md`. Nothing reads a hostname, a project id or a region from code.
9. **Database work inside a request runs in a transaction** (`withTenant` already does this). No session-level state: no `SET` without `LOCAL`, no session advisory locks, no `LISTEN`. This keeps Zinny working behind a transaction-mode pooler on either host.
10. **Tests never need the hosted services.** They run against the Postgres in the container with local file storage, as today.

## Settings that differ by host

| Variable | Supabase and Vercel | AWS |
|---|---|---|
| `DATABASE_URL` | Transaction pooler URL (port 6543), user `zinny_app.<project ref>` | RDS Proxy or direct URL, user `zinny_app` |
| `DATABASE_URL_OWNER` | Session pooler URL (port 5432), user `postgres.<project ref>` | Direct URL, owner role |
| `DATABASE_PREPARE` | `0`, because the transaction pooler cannot keep prepared statements. It also makes each connection send one query at a time, which that pooler needs (`src/db/client.ts`) | Unset, unless the proxy needs it |
| `DATABASE_POOL_MAX` | `3`, because each serverless instance holds its own pool | `10` or more per container |
| `STORAGE_DRIVER` | `s3` | `s3` |
| `S3_ENDPOINT` | The project's Storage S3 endpoint | `https://s3.ap-south-1.amazonaws.com` |
| `S3_REGION` | `ap-south-1` | `ap-south-1` |

## Moving to AWS, when the time comes

1. Create RDS Postgres 16 in `ap-south-1` with an owner role and `zinny_app`, exactly as `docs/deploy/supabase-vercel.md` does on Supabase.
2. Copy the data: `pg_dump` the `public` schema from Supabase and restore it, or use logical replication to keep the outage to minutes. Zinny has nothing in Supabase's own schemas, so only `public` moves.
3. Run `npm run db:push` against RDS so row-level security and grants are applied by Zinny's own script.
4. Copy the files bucket to S3 with any S3 sync tool; keys stay the same.
5. Build the app as a container and point its environment variables at RDS and S3.
6. Create the EventBridge schedules for the job URLs.
7. Switch DNS. Keep Supabase read-only for a week, then remove it.

Nothing in the code changes in these steps. If a step needs a code change, a rule above was broken and that is a bug.
