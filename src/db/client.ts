import postgres from "postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** Anything you can run queries on: the pool or an open transaction. */
export type Conn = Db | Tx;

type Pools = { app?: Db; system?: Db; lookup?: Db; raw: postgres.Sql[] };
const g = globalThis as unknown as { __zinny?: Pools };
const pools: Pools = (g.__zinny ??= { raw: [] });

/**
 * Pool settings that depend on the host, read from env so moving hosts is a settings change
 * (docs/v2/infrastructure.md):
 *   DATABASE_POOL_MAX  connections per process (default 10). Keep it small on serverless
 *                      hosts, where every instance holds its own pool.
 *   DATABASE_PREPARE=0 turns prepared statements off. Needed behind a transaction-mode
 *                      pooler (Supabase port 6543, PgBouncer), which hands each transaction
 *                      a different server connection.
 */
export function poolOptions(env: NodeJS.ProcessEnv = process.env): { max: number; prepare: boolean } {
  const max = Number(env.DATABASE_POOL_MAX);
  return {
    max: Number.isInteger(max) && max >= 1 && max <= 100 ? max : 10,
    prepare: env.DATABASE_PREPARE !== "0",
  };
}

/** Seconds, as postgres.js takes them: give up connecting after, close a connection idle for. */
type PoolTweaks = { max?: number; connect_timeout?: number; idle_timeout?: number };

function make(url: string | undefined, name: string, tweaks: PoolTweaks = {}): Db {
  if (!url) throw new Error(`${name} is not set`);
  const client = postgres(url, { ...poolOptions(), onnotice: () => {}, ...tweaks });
  pools.raw.push(client);
  return drizzle(client, { schema });
}

/** Row-level security applies. Use through withTenant() only. */
export function appDb(): Db {
  return (pools.app ??= make(process.env.DATABASE_URL, "DATABASE_URL"));
}

/**
 * Bypasses row-level security. Only for: sign-in, the Zinny team panel,
 * background jobs and migrations. Never for anything a university user triggers directly.
 */
export function systemDb(): Db {
  return (pools.system ??= make(process.env.DATABASE_URL_OWNER, "DATABASE_URL_OWNER"));
}

/**
 * The proxy's own small pool for looking up web addresses (src/server/site/resolve.ts), on
 * the owner connection: one indexed select at a time, so two connections are plenty. It gives
 * up connecting after 5 seconds and closes a connection idle for 30, so the proxy's instances
 * (on Vercel, a function of their own) hold no pooler connections while nobody is visiting an
 * institute's address. Nothing else uses it.
 */
export function siteLookupDb(): Db {
  return (pools.lookup ??= make(process.env.DATABASE_URL_OWNER, "DATABASE_URL_OWNER", { max: 2, connect_timeout: 5, idle_timeout: 30 }));
}

export async function closeDb() {
  await Promise.all(pools.raw.map((c) => c.end({ timeout: 5 })));
  pools.raw = [];
  pools.app = undefined;
  pools.system = undefined;
  pools.lookup = undefined;
}
