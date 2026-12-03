/**
 * Runs before `next build` (prebuild). On Vercel only, brings the deployed database up to
 * the schema of the code being deployed: `drizzle-kit push --force`, then row-level
 * security and grants from src/db/policies.sql. Data is kept; nothing is wiped or seeded.
 *
 * Needs DATABASE_URL_OWNER in the Vercel project's environment variables (the unpooled
 * owner connection string). Set ZINNY_SKIP_DB_PUSH=1 there to turn this off.
 *
 * A failed push fails the build, so Vercel keeps serving the previous deployment instead
 * of new code against an old schema.
 */
import { spawnSync } from "node:child_process";
import postgres from "postgres";
import { pushDatabase, verifyAppRole } from "./db-push";

/**
 * Whether this deploy should load the demo data. Only for a demo site (ZINNY_DEMO=1) that
 * asked for it (ZINNY_SEED_ON_EMPTY=1), and only while the database holds no institute at
 * all, so it can never write over anything real. It runs once: the first deploy fills the
 * database and every later deploy finds it filled.
 */
export function shouldSeedOnDeploy(env: NodeJS.ProcessEnv, universities: number): boolean {
  return env.ZINNY_DEMO === "1" && env.ZINNY_SEED_ON_EMPTY === "1" && universities === 0;
}

async function countUniversities(url: string): Promise<number> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [row] = await sql`select count(*)::int as n from universities`;
    return row.n as number;
  } finally {
    await sql.end();
  }
}

async function main() {
  if (!process.env.VERCEL) return;
  if (process.env.ZINNY_SKIP_DB_PUSH === "1") {
    console.log("deploy-db: ZINNY_SKIP_DB_PUSH=1, leaving the database as it is.");
    return;
  }
  const url = process.env.DATABASE_URL_OWNER;
  if (!url) {
    console.warn("deploy-db: DATABASE_URL_OWNER is not set in Vercel, so the database schema was not updated.");
    return;
  }
  const started = Date.now();
  await pushDatabase(url);
  // The app connection must be bound by row-level security; refuse to deploy otherwise.
  if (process.env.DATABASE_URL) await verifyAppRole(process.env.DATABASE_URL);
  else console.warn("deploy-db: DATABASE_URL is not set in Vercel, so the app role could not be checked.");
  console.log(`deploy-db: schema and row-level security are up to date (${Math.round((Date.now() - started) / 1000)}s).`);

  if (process.env.DATABASE_URL && shouldSeedOnDeploy(process.env, await countUniversities(url))) {
    console.log("deploy-db: the database is empty and ZINNY_SEED_ON_EMPTY=1, so loading the demo data.");
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    const res = spawnSync(npm, ["run", "db:seed"], { stdio: "inherit", env: process.env });
    if (res.status !== 0) throw new Error("The demo data could not be loaded (npm run db:seed failed).");
  }
}

if (process.argv[1]?.endsWith("deploy-db.ts")) main().catch((e) => {
  console.error("deploy-db: could not update the database schema.");
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
