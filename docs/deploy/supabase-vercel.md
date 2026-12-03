# Zinny v2 on Supabase and Vercel

This sets up the hosted copy of Zinny v2: a Supabase project for the database and files, and a Vercel project for the app, deployed from GitHub. It takes about 30 minutes. Why it is set up this way, and how it later moves to AWS, is in `docs/v2/infrastructure.md`.

Keep a private notes file open for the values you copy. Never paste a password or key into a chat.

Menu names on Supabase and Vercel change from time to time. If a label differs slightly, look for the nearest match.

## 1. Supabase: the database

1. Go to **supabase.com**, sign in, and click **New project**.
   - Name: `zinny-v2`
   - Database password: let Supabase generate one. Save it as `DB_PASSWORD`.
   - Region: **South Asia (Mumbai)**.
2. When the project is ready, open **Project Settings → Data API** and turn the Data API **off** (or remove `public` from its exposed schemas). Zinny never uses it, and switching it off closes a door to the tables.
3. Click **Connect** at the top of the project. Copy two strings and put `DB_PASSWORD` into each:
   - **Session pooler** (port 5432). Save it as `OWNER_URL`. Its user looks like `postgres.abcdefghijkl`.
   - **Transaction pooler** (port 6543). Save it as `POOLED_URL`.
   - Do not use the Direct connection string. Vercel and GitHub cannot reach it.
4. Make up a long random password for the app's own database user, letters and digits only, 24 or more characters. Save it as `APP_PASSWORD`.
5. Open **SQL Editor**, paste this with your `APP_PASSWORD` in place of the dots, and run it:

   ```sql
   create role zinny_app login nosuperuser nobypassrls password '........';
   ```

6. Build `APP_URL_DB` from `POOLED_URL`: replace the user `postgres.abcdefghijkl` with `zinny_app.abcdefghijkl` (keep your own project letters) and the password with `APP_PASSWORD`.

## 2. Supabase: file storage

1. Open **Storage** and create a bucket named `zinny`. Leave it **private**.
2. Open **Storage → Settings** (S3 connection). Turn the S3 connection on, copy the **endpoint** and **region**, and create a new **access key**. Save the endpoint, the access key id and the secret.

## 3. Vercel: the app

1. Go to **vercel.com**, sign in with GitHub, click **Add New → Project**, and import the `zinny` repository. Name the project `zinny-v2`.
2. Under **Settings → Environments**, set the **Production branch** to the v2 branch, so this project only ever builds v2.
3. Leave the framework (Next.js) and build settings as they are. Add these environment variables:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | `APP_URL_DB` |
   | `DATABASE_URL_OWNER` | `OWNER_URL` |
   | `DATABASE_PREPARE` | `0` |
   | `DATABASE_POOL_MAX` | `3` |
   | `AUTH_SECRET` | a new random string of 32 or more characters |
   | `CRON_SECRET` | another new random string of 32 or more characters |
   | `STORAGE_DRIVER` | `s3` |
   | `S3_ENDPOINT` | the Storage S3 endpoint |
   | `S3_REGION` | the Storage region |
   | `S3_BUCKET` | `zinny` |
   | `S3_ACCESS_KEY_ID` | the Storage access key id |
   | `S3_SECRET_ACCESS_KEY` | the Storage secret |
   | `ZINNY_DEMO` | `1` while this is a test site |
   | `ZINNY_SEED_ON_EMPTY` | `1` to have the first deploy load the demo data by itself |
   | `APP_URL` | `https://<project>.vercel.app` |
   | `CERTIFICATE_VERIFY_BASE_URL` | the same as `APP_URL` |

4. Click **Deploy**. The build creates every table and applies row-level security before the app goes live. If the build stops with a message about `zinny_app`, the message says exactly which SQL statement to run in Supabase.
5. If the address Vercel gives differs from `APP_URL`, correct `APP_URL` and `CERTIFICATE_VERIFY_BASE_URL`, then redeploy.

## 4. Demo data (optional)

With `ZINNY_DEMO=1` and `ZINNY_SEED_ON_EMPTY=1` set in Vercel, the first deploy loads the demo data once, while the database holds no institute, and never again. Nothing below is needed then. The steps below are the other way to do it, and the way to restore the demo data later.

1. On GitHub, open the repository's **Settings → Secrets and variables → Actions** and add:
   - `PREVIEW_DATABASE_URL_OWNER` = `OWNER_URL`
   - `PREVIEW_APP_DB_PASSWORD` = `APP_PASSWORD`
2. Open **Actions → Preview database → Run workflow**, choose the v2 branch under "Use workflow from", leave **reset** unticked, and run it.
3. Demo accounts then appear on the sign-in page. Every demo password is `zinny123`.

If these two secrets already point at an older Neon preview, they will now point at Supabase instead.

## 5. What is not switched on yet

- **Jobs that run every minute and every hour.** Vercel's free Hobby plan only allows daily schedules, and Hobby is not for commercial use. Move the project to Pro before real institutes use it; the extra schedules are added to `vercel.json` then.
- **Email, SMS and WhatsApp.** Add `RESEND_API_KEY` and the `MSG91_*` keys when you want messages sent. Until then they only appear in Vercel's logs.
- **Real payments.** Add the `RAZORPAY_*` keys when ready. Until then the test gateway is used.
- **Zinny's own invoice details.** Set `ZINNY_GSTIN` and the other `ZINNY_*` values before issuing real invoices.

## Checks after the first deploy

- `/login` opens, and a demo account signs in.
- In Supabase **Table Editor**, the tables exist and show a lock (row-level security on).
- Uploading a profile photo works and the file appears in the `zinny` bucket.
