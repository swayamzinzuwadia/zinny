import postgres from "postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** Anything you can run queries on: the pool or an open transaction. */
export type Conn = Db | Tx;

type Pools = { app?: Db; system?: Db; raw: postgres.Sql[] };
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

function make(url: string | undefined, name: string): Db {
  if (!url) throw new Error(`${name} is not set`);
  const client = postgres(url, { ...poolOptions(), onnotice: () => {} });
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

export async function closeDb() {
  await Promise.all(pools.raw.map((c) => c.end({ timeout: 5 })));
  pools.raw = [];
  pools.app = undefined;
  pools.system = undefined;
}
