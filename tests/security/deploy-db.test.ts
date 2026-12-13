import { describe, expect, it } from "vitest";
import { sessionPoolerUrl } from "../../scripts/deploy-db";

/*
 * The deploy's schema push must reach the database from Vercel's IPv4-only build machines:
 * Supabase's direct address is IPv6-only, so the push falls back to the session pooler with
 * the same login (scripts/deploy-db.ts).
 */
describe("deploy-db: the session pooler fallback", () => {
  const POOLER = "aws-0-ap-south-1.pooler.supabase.com";

  it("turns Supabase's direct address into the session pooler, with the project in the user name", () => {
    const out = new URL(sessionPoolerUrl("postgresql://postgres:s%40cret@db.abc123.supabase.co:5432/postgres", POOLER)!);
    expect(out.hostname).toBe(POOLER);
    expect(out.port).toBe("5432");
    expect(out.username).toBe("postgres.abc123");
    expect(decodeURIComponent(out.password)).toBe("s@cret");
    expect(out.pathname).toBe("/postgres");
  });

  it("keeps a user name that already names the project", () => {
    expect(new URL(sessionPoolerUrl("postgresql://postgres.abc123:x@db.abc123.supabase.co:5432/postgres", POOLER)!).username).toBe("postgres.abc123");
  });

  it("moves the transaction pooler (6543), which can't take schema changes, to the session pooler", () => {
    const out = new URL(sessionPoolerUrl(`postgresql://postgres.abc123:x@${POOLER}:6543/postgres`, POOLER)!);
    expect(out.hostname).toBe(POOLER);
    expect(out.port).toBe("5432");
  });

  it("leaves other databases and the session pooler itself alone", () => {
    expect(sessionPoolerUrl(`postgresql://postgres.abc123:x@${POOLER}:5432/postgres`, POOLER)).toBeNull();
    expect(sessionPoolerUrl("postgresql://zinny:x@localhost:5432/zinny", POOLER)).toBeNull();
    expect(sessionPoolerUrl("postgresql://u:x@my-db.example.com:5432/app", POOLER)).toBeNull();
  });
});
