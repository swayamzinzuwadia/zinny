/**
 * Shows the parts of step 1 that have no screen yet, on the Demo Institute.
 *
 *   npm run dev      (in another terminal)
 *   npx tsx --tsconfig tsconfig.scripts.json --require ./scripts/server-only-stub.cjs docs/handoff/v2-base/show.ts
 *
 * It makes a live key and a test key as Asha (Institute Admin), calls GET /api/v1/ping with
 * each, revokes the live key and calls again, then makes a one-time sign-in link for Riya.
 * Development only: it prints keys, which exist only in your local database.
 */
import "../../../src/db/load-env";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "../../../src/db/client";
import { students, universities, users } from "../../../src/db/schema";
import { loadActor, systemActorFor } from "../../../src/server/actor";
import { createSignInLink } from "../../../src/server/auth/sign-in-links";
import { createApiKey, revokeApiKey } from "../../../src/server/services/api-keys";

const base = `http://localhost:${process.env.PORT ?? "3000"}`;

async function ping(label: string, key: string) {
  const res = await fetch(`${base}/api/v1/ping`, { headers: { authorization: `Bearer ${key}` } });
  console.log(`${label}: ${res.status} ${await res.text()}`);
}

async function main() {
  const db = systemDb();
  const [uni] = await db.select().from(universities).where(eq(universities.slug, "demo"));
  const [asha] = await db.select().from(users).where(eq(users.email, "asha@demo.edu"));
  const [riya] = await db.select().from(users).where(eq(users.email, "riya@demo.edu"));
  const admin = await loadActor(asha.id, uni.id, { session: null });

  const live = await createApiKey(admin, { name: "Our website", mode: "live" });
  const test = await createApiKey(admin, { name: "Trying it out", mode: "test" });
  console.log(`Live key (shown once): ${live.key}`);
  console.log(`Test key (shown once): ${test.key}\n`);
  await ping("Live key", live.key);
  await ping("Test key", test.key);
  await revokeApiKey(admin, live.info.id);
  await ping("Live key after revoking it", live.key);
  await revokeApiKey(admin, test.info.id);

  const [record] = await db.select().from(students).where(and(eq(students.universityId, uni.id), eq(students.userId, riya.id)));
  const link = await createSignInLink(systemActorFor(uni.id), record.id);
  console.log(`\nRiya is ${record.studentNo}. Her one-time sign-in link (works once, for a minute):\n${link.url}`);
  console.log("Open it in a browser that isn't signed in to Zinny: it lands on her learner home. Open it again: it is refused.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(closeDb);
