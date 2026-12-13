/**
 * The keyed API on an institute's own web address answers only that institute's keys
 * (src/server/api/handler.ts reads the x-site-university header the proxy sets).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { handleApi } from "@/server/api/handler";
import { createApiKey } from "@/server/core";
import { person, setupCourse } from "../fixtures";
import { makeWhiteLabel, zinnyTeam } from "./fixtures";

let wlKey: string;
let wlId: string;
let otherKey: string;

beforeAll(async () => {
  const { uni } = await makeWhiteLabel(await zinnyTeam());
  wlId = uni.id;
  const admin = await (await person("Admin Wren", "institute_admin", { universityId: uni.id })).actor();
  wlKey = (await createApiKey(admin, { name: "Website", mode: "live" })).key;
  const other = await setupCourse({ name: "Elsewhere University" });
  otherKey = (await createApiKey(other.admin, { name: "Website", mode: "live" })).key;
});
afterAll(() => closeDb());

const ping = async (key: string, site?: string) => {
  const headers: Record<string, string> = { authorization: `Bearer ${key}` };
  if (site) headers["x-site-university"] = site;
  const res = await handleApi(new Request("http://localhost/api/v1/ping", { headers }), ["ping"]);
  return { status: res.status, body: (await res.json()) as { error?: { code: string } } };
};

describe("keyed API on an institute's address", () => {
  it("answers the institute's own key there", async () => {
    expect((await ping(wlKey, wlId)).status).toBe(200);
  });

  it("answers another institute's key as if it didn't exist", async () => {
    const r = await ping(otherKey, wlId);
    expect(r.status).toBe(401);
    expect(r.body.error?.code).toBe("invalid_key");
  });

  it("answers every institute's key on Zinny's own address, as before", async () => {
    expect((await ping(wlKey)).status).toBe(200);
    expect((await ping(otherKey)).status).toBe(200);
  });
});
