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
 *
 * Reaching the database: Vercel's build machines have no IPv6, and Supabase's direct address
 * (db.<project>.supabase.co) answers only on IPv6, so a push there waits until the build is
 * killed. So the address is tried first, briefly; if it doesn't answer and it is a Supabase
 * address, the same owner login is tried through Supabase's session pooler (port 5432, which
 * keeps one connection per session and so takes schema changes; the transaction pooler on 6543
 * doesn't). Only host and port are ever printed, never the login.
 */
import postgres from "postgres";
import { pushDatabase, verifyAppRole } from "./db-push";

/** Supabase's session pooler for the project's region (Mumbai). Override with SUPABASE_POOLER_HOST. */
const POOLER_HOST = process.env.SUPABASE_POOLER_HOST || "aws-0-ap-south-1.pooler.supabase.com";

const where = (url: string) => {
  const u = new URL(url);
  return `${u.hostname}:${u.port || "5432"}`;
};

/** Does `url` answer a query within 15 seconds? */
async function answers(url: string): Promise<boolean> {
  const sql = postgres(url, { max: 1, connect_timeout: 15, idle_timeout: 1, onnotice: () => {} });
  try {
    await sql`select 1`;
    return true;
  } catch (e) {
    console.warn(`deploy-db: ${where(url)} did not answer (${e instanceof Error ? e.message.split("\n")[0] : e}).`);
    return false;
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

/** The same owner login through Supabase's session pooler, or null when `url` isn't a Supabase address. */
export function sessionPoolerUrl(url: string, poolerHost = POOLER_HOST): string | null {
  const u = new URL(url);
  const direct = u.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/);
  const pooled = u.hostname.endsWith(".pooler.supabase.com");
  if (!direct && !pooled) return null;
  if (pooled && (u.port || "5432") === "5432") return null; // already the session pooler
  const out = new URL(url);
  if (direct) {
    out.hostname = poolerHost;
    // The pooler finds the project from the user name: postgres.<project>.
    if (!decodeURIComponent(out.username).includes(".")) out.username = `${out.username}.${direct[1]}`;
  }
  out.port = "5432";
  return out.toString();
}

/** The owner address to use from a build: the given one if it answers, else the session pooler. */
export async function reachableOwnerUrl(url: string): Promise<string> {
  // The transaction pooler can't take schema changes; go straight to the session pooler.
  if ((new URL(url).port || "5432") !== "6543" && (await answers(url))) return url;
  const pooler = sessionPoolerUrl(url);
  if (pooler && (await answers(pooler))) {
    console.log(`deploy-db: using Supabase's session pooler (${where(pooler)}) for the schema.`);
    return pooler;
  }
  throw new Error(
    `The database at ${where(url)} can't be reached from this build${pooler ? `, nor through ${where(pooler)}` : ""}. ` +
      "Set DATABASE_URL_OWNER in Vercel to Supabase's session pooler address (Supabase › Connect › Session pooler, port 5432).",
  );
}

async function main() {
  if (!process.env.VERCEL) return;
  if (process.env.ZINNY_SKIP_DB_PUSH === "1") {
    console.log("deploy-db: ZINNY_SKIP_DB_PUSH=1, leaving the database as it is.");
    return;
  }
  const given = process.env.DATABASE_URL_OWNER;
  if (!given) {
    console.warn("deploy-db: DATABASE_URL_OWNER is not set in Vercel, so the database schema was not updated.");
    return;
  }
  const started = Date.now();
  const url = await reachableOwnerUrl(given);
  console.log(`deploy-db: updating the schema at ${where(url)}.`);
  await pushDatabase(url);
  // The app connection must be bound by row-level security; refuse to deploy otherwise.
  if (process.env.DATABASE_URL) await verifyAppRole(process.env.DATABASE_URL);
  else console.warn("deploy-db: DATABASE_URL is not set in Vercel, so the app role could not be checked.");
  console.log(`deploy-db: schema and row-level security are up to date (${Math.round((Date.now() - started) / 1000)}s).`);
}

if (process.argv[1]?.endsWith("deploy-db.ts")) {
  main().catch((e) => {
    console.error("deploy-db: could not update the database schema.");
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
