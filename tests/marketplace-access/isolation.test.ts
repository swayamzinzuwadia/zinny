/**
 * The two new tables of the seller approval (admin redesign, part 1) keep institutes apart,
 * and an institute can only read its own seller state, never change it.
 */
import { afterAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { sellerAccess } from "@/db/schema";
import { mktSellerApplications } from "@/modules/marketplace/schema";
import { systemActorFor } from "@/server/actor";
import { withTenant } from "@/server/tenant";
import { expectTenantIsolated } from "../helpers/isolation";
import { makeUniversity } from "../fixtures";

afterAll(closeDb);

async function refusal(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    const err = e as Error & { cause?: Error };
    return err.cause?.message ?? err.message;
  }
}

describe("tenant isolation", () => {
  it("seller_access is isolated", () => expectTenantIsolated(sellerAccess, (uni) => ({ universityId: uni.id, state: "approved" as const })));

  it("mkt_seller_applications is isolated", () =>
    expectTenantIsolated(mktSellerApplications, (uni) => ({
      universityId: uni.id,
      storefrontName: "Isolation Institute",
      about: "We teach things. ".repeat(10),
      sells: "both" as const,
      contactName: "Asha Admin",
      contactPhone: "98200 12345",
      contactEmail: "asha@isolation.test",
      termsVersion: "2026-12",
      // One application waits at a time: the helper inserts twice for the same institute.
      status: "withdrawn" as const,
    })));
});

describe("an institute can't change its own seller state", () => {
  it("reads its own row, and is refused writing it in every way", async () => {
    const uni = await makeUniversity("Read Only Seller");
    await systemDb().insert(sellerAccess).values({ universityId: uni.id, state: "declined", note: "Not yet" });
    const own = systemActorFor(uni.id);

    const seen = await withTenant(own, (tx) => tx.select().from(sellerAccess));
    expect(seen).toEqual([expect.objectContaining({ universityId: uni.id, state: "declined" })]);

    expect(await refusal(withTenant(own, (tx) => tx.update(sellerAccess).set({ state: "approved" }).where(eq(sellerAccess.universityId, uni.id))))).toMatch(/permission denied/);
    expect(await refusal(withTenant(own, (tx) => tx.delete(sellerAccess).where(eq(sellerAccess.universityId, uni.id))))).toMatch(/permission denied/);
    const other = await makeUniversity("Wants To Sell");
    expect(await refusal(withTenant(systemActorFor(other.id), (tx) => tx.insert(sellerAccess).values({ universityId: other.id, state: "approved" })))).toMatch(/permission denied/);
    // Not even by locking it.
    expect(await refusal(withTenant(own, (tx) => tx.execute(sql`select 1 from seller_access for update`)))).toMatch(/permission denied/);

    const [after] = await systemDb().select().from(sellerAccess).where(eq(sellerAccess.universityId, uni.id));
    expect(after.state).toBe("declined");
    expect(await systemDb().select().from(sellerAccess).where(eq(sellerAccess.universityId, other.id))).toEqual([]);
  });
});
