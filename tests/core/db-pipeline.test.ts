import net from "node:net";
import postgres from "postgres";
import { afterEach, describe, expect, it } from "vitest";
import { poolOptions } from "@/db/client";

/**
 * Behind a transaction-mode pooler (Supabase port 6543, PgBouncer) a query outside a
 * transaction holds a server connection only until the server says "ready". The library, left
 * alone, writes the next query onto the same socket before that ("pipelining"): the pooler has
 * let go of the server connection by the time the second query's reply comes, the reply is
 * lost, and that connection waits for ever. Three of those and the owner pool on a serverless
 * instance is gone: every page hangs. So with DATABASE_PREPARE=0 nothing may follow a query
 * on the wire until the server has answered it.
 *
 * The test stands between the library and Postgres and reads the wire.
 */

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;

/** A pass-through that counts queries the client started while an earlier one was unanswered. */
function wireTap(target: { host: string; port: number }) {
  let overlaps = 0;
  const sockets = new Set<net.Socket>();
  const server = net.createServer((client) => {
    const upstream = net.connect(target.port, target.host);
    sockets.add(client).add(upstream);
    let started = false; // the startup message has no type byte
    let ready = false; // signed in: the server has said "ready" once
    let unanswered = 0; // Sync or simple Query sent, "ready" not yet back
    let fromClient: Buffer = Buffer.alloc(0);
    let fromServer: Buffer = Buffer.alloc(0);

    client.on("data", (chunk: Buffer) => {
      fromClient = Buffer.concat([fromClient, chunk]);
      for (;;) {
        if (!started) {
          if (fromClient.length < 4) break;
          const len = fromClient.readInt32BE(0);
          if (fromClient.length < len) break;
          fromClient = fromClient.subarray(len);
          started = true;
          continue;
        }
        if (fromClient.length < 5) break;
        const type = String.fromCharCode(fromClient[0]!);
        const len = fromClient.readInt32BE(1);
        if (fromClient.length < 1 + len) break;
        fromClient = fromClient.subarray(1 + len);
        if (!ready) continue;
        // Parse or a simple Query starts a query; Sync or a simple Query ends the client's turn.
        if ((type === "P" || type === "Q") && unanswered > 0) overlaps++;
        if (type === "S" || type === "Q") unanswered++;
      }
      upstream.write(chunk);
    });
    upstream.on("data", (chunk: Buffer) => {
      fromServer = Buffer.concat([fromServer, chunk]);
      for (;;) {
        if (fromServer.length < 5) break;
        const type = String.fromCharCode(fromServer[0]!);
        const len = fromServer.readInt32BE(1);
        if (fromServer.length < 1 + len) break;
        fromServer = fromServer.subarray(1 + len);
        if (type === "Z") {
          if (ready) unanswered = Math.max(0, unanswered - 1);
          ready = true;
        }
      }
      client.write(chunk);
    });
    const close = () => {
      client.destroy();
      upstream.destroy();
    };
    client.on("error", close).on("close", close);
    upstream.on("error", close).on("close", close);
  });
  return {
    listen: () => new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as net.AddressInfo).port))),
    overlaps: () => overlaps,
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}

describe("queries behind a transaction-mode pooler", () => {
  const url = new URL(process.env.DATABASE_URL_OWNER!);
  const open: { close: () => Promise<void> }[] = [];
  afterEach(async () => {
    for (const o of open.splice(0)) await o.close();
  });

  /** The layout's mix: a query with no parameters, and straight after it one with a parameter. */
  async function overlapsWith(options: Record<string, unknown>) {
    const tap = wireTap({ host: url.hostname, port: Number(url.port || 5432) });
    const port = await tap.listen();
    const through = new URL(url);
    through.hostname = "127.0.0.1";
    through.port = String(port);
    // One connection, as when the others are busy; no TLS, so the wire can be read.
    const sql = postgres(through.toString(), { ...options, max: 1, ssl: false, fetch_types: false, onnotice: () => {} });
    open.push({ close: () => sql.end({ timeout: 2 }) }, tap);
    await sql`select 1`; // connect and sign in first
    const before = tap.overlaps();
    const rows = await Promise.all([sql`select 1 as n`, sql`select ${7}::int as n`, sql`select 2 as n`, sql`select ${"x"}::text as n`]);
    expect(rows.map((r) => r[0]!.n)).toEqual([1, 7, 2, "x"]);
    return tap.overlaps() - before;
  }

  it("the library on its own sends a query before the last one is answered (what the setting must stop)", async () => {
    expect(await overlapsWith({ prepare: false })).toBeGreaterThan(0);
  });

  it("with DATABASE_PREPARE=0 nothing is sent until the server has answered the query before", async () => {
    const options = poolOptions(env({ DATABASE_PREPARE: "0", DATABASE_POOL_MAX: "3" }));
    expect(options.prepare).toBe(false);
    expect(await overlapsWith(options)).toBe(0);
  });
});
