import { describe, expect, it } from "vitest";
import { poolOptions } from "@/db/client";

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;

describe("database pool settings", () => {
  it("defaults to 10 connections with prepared statements on", () => {
    expect(poolOptions(env({}))).toEqual({ max: 10, prepare: true });
  });

  it("turns prepared statements off only for DATABASE_PREPARE=0, for a transaction-mode pooler", () => {
    expect(poolOptions(env({ DATABASE_PREPARE: "0" })).prepare).toBe(false);
    expect(poolOptions(env({ DATABASE_PREPARE: "1" })).prepare).toBe(true);
    expect(poolOptions(env({ DATABASE_PREPARE: "" })).prepare).toBe(true);
  });

  it("sends one query at a time on a connection when prepared statements are off, and leaves it alone otherwise", () => {
    expect(poolOptions(env({ DATABASE_PREPARE: "0" })).max_pipeline).toBe(0);
    expect("max_pipeline" in poolOptions(env({}))).toBe(false);
  });

  it("takes the pool size from DATABASE_POOL_MAX and ignores values that make no sense", () => {
    expect(poolOptions(env({ DATABASE_POOL_MAX: "3" })).max).toBe(3);
    for (const bad of ["0", "-2", "2.5", "many", "500"]) {
      expect(poolOptions(env({ DATABASE_POOL_MAX: bad })).max).toBe(10);
    }
  });
});
