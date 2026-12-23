/**
 * Runs before `next build` (prebuild), after deploy-db. On Vercel only, with the S3 driver:
 *
 * 1. Checks the bucket: uploads, reads back and deletes a small probe file. A bucket that
 *    refuses fails the build, so Vercel keeps serving the previous deployment instead of new
 *    code that can't store or open files.
 * 2. Uploads files staged in the database, if any: rows of `zinny_restore.files (key,
 *    content_type, body)` go into the bucket under their own keys, then the schema is dropped.
 *    This is how a demo database loaded from elsewhere gets its seeded files (certificates,
 *    invoices, lesson videos, images) when nothing but the build can reach the bucket.
 *    `zinny_restore` sits outside `public`, so the schema push never touches it.
 */
import postgres from "postgres";
import { storageFromEnv } from "../src/contracts/storage";
import { reachableOwnerUrl } from "./deploy-db";

const PROBE_UNI = "00000000-0000-0000-0000-000000000000";

async function main() {
  if (!process.env.VERCEL) return;
  if (process.env.STORAGE_DRIVER !== "s3") {
    console.log("deploy-storage: files are kept on local disk (STORAGE_DRIVER is not s3); nothing to check.");
    return;
  }
  const store = storageFromEnv();
  const probe = `${PROBE_UNI}/deploy/probe-${process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || "build"}.txt`;
  await store.put({ key: probe, body: "ok", contentType: "text/plain" });
  const back = await store.get(probe);
  if (back?.body.toString() !== "ok") throw new Error("the probe file came back different, or not at all.");
  await store.delete(probe);
  console.log(`deploy-storage: the bucket takes uploads, downloads and deletes (links ${store.servedByApp ? "go through /api/storage" : "are presigned"}).`);

  const given = process.env.DATABASE_URL_OWNER;
  if (!given) return;
  // The same way in as the schema push: Supabase's direct address doesn't answer a Vercel build.
  const url = await reachableOwnerUrl(given);
  const sql = postgres(url, { max: 1, prepare: false, connect_timeout: 20, onnotice: () => {} });
  try {
    const [{ staged }] = await sql<{ staged: boolean }[]>`select to_regclass('zinny_restore.files') is not null as staged`;
    if (!staged) return;
    const keys = await sql<{ key: string }[]>`select key from zinny_restore.files order by key`;
    let bytes = 0;
    for (const { key } of keys) {
      const [row] = await sql<{ content_type: string; body: Buffer }[]>`select content_type, body from zinny_restore.files where key = ${key}`;
      await store.put({ key, body: row.body, contentType: row.content_type });
      bytes += row.body.length;
    }
    await sql`drop schema zinny_restore cascade`;
    console.log(`deploy-storage: uploaded ${keys.length} staged files (${Math.round(bytes / 1024)} KB) and dropped zinny_restore.`);
  } finally {
    await sql.end();
  }
}

main().catch((e) => {
  console.error("deploy-storage: file storage isn't working, so this deployment stops here.");
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
