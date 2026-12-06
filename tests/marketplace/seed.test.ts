import { afterAll, describe, expect, it } from "vitest";
import { and, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { orders, students, universities, users } from "@/db/schema";
import { setTestModules } from "@/server/registry";
import { marketplaceAccessOf } from "@/server/core";
import { seedDemo } from "@/db/seed";
import contentProgress from "@/modules/content-progress";
import marketplace from "@/modules/marketplace";
import onboarding from "@/modules/onboarding";
import payments from "@/modules/payments";
import zinnyTeamPanel from "@/modules/zinny-team-panel";
import { mktListings, mktSellerApplications } from "@/modules/marketplace/schema";

afterAll(async () => {
  setTestModules([]);
  await closeDb();
});

async function quietSeed() {
  const quiet = console.log;
  console.log = () => {};
  try {
    return await seedDemo();
  } finally {
    console.log = quiet;
  }
}

describe("marketplace seed", () => {
  it("stocks the recorded shelf with every course that has recordings, from both department heads", { timeout: 120_000 }, async () => {
    setTestModules([contentProgress, marketplace, payments], { only: true });
    const ctx = await quietSeed();
    const recorded = await systemDb()
      .select({ kind: mktListings.kind, title: mktListings.title, status: mktListings.status })
      .from(mktListings)
      .where(and(eq(mktListings.universityId, ctx.universityId), ne(mktListings.kind, "batch")));
    expect(recorded.map((l) => l.title).sort()).toEqual(
      [
        "Data Analytics + Machine Learning Foundations",
        "Data Analytics: the full recordings",
        // Digital Marketing is in Mehul's department, so he lists it.
        "Digital Marketing: search, social and email",
        "Machine Learning Foundations: recorded edition",
        "Python Basics for absolute beginners",
        "Python in an hour: the big picture",
      ].sort(),
    );
    expect(recorded.every((l) => l.status === "live")).toBe(true);

    // The learners who bought over three months became students with their first purchase, not today.
    const buyers = await systemDb()
      .select({ email: users.email, studentSince: students.createdAt, firstPaid: sql<string>`min(${orders.paidAt})` })
      .from(users)
      .innerJoin(students, and(eq(students.userId, users.id), eq(students.universityId, ctx.universityId)))
      .innerJoin(orders, and(eq(orders.userId, users.id), eq(orders.universityId, ctx.universityId), eq(orders.channel, "marketplace"), isNotNull(orders.paidAt)))
      .where(sql`${users.email} like '%@learner.demo'`)
      .groupBy(users.email, students.createdAt);
    expect(buyers.length).toBe(6);
    for (const b of buyers) expect(b.studentSince.getTime(), b.email).toBe(new Date(b.firstPaid).getTime());
    expect(buyers.some((b) => Date.now() - b.studentSince.getTime() > 30 * 86_400_000)).toBe(true);
  });

  it("on a fresh demo, one run gives Zinny a second seller and an application to review", { timeout: 180_000 }, async () => {
    // As after db:reset: neither institute is there yet, though the Zinny team panel's seed makes
    // Riverside and the onboarding seed makes Sunrise Academy only after this module's seed ran.
    // (The onboarding seed refuses an email that already has an account, so an earlier Sunrise
    // Academy's admin gives the address up.)
    await systemDb().delete(universities).where(inArray(universities.slug, ["riverside", "sunrise-academy"]));
    await systemDb()
      .update(users)
      .set({ email: sql`'earlier.' || ${users.id} || '@sunrise.test'` })
      .where(eq(users.email, "anita@sunrise-academy.in"));
    setTestModules([contentProgress, marketplace, onboarding, payments, zinnyTeamPanel], { only: true });
    await quietSeed();

    const bySlug = async (slug: string) => (await systemDb().select().from(universities).where(eq(universities.slug, slug)))[0];
    const [riverside, sunrise] = [await bySlug("riverside"), await bySlug("sunrise-academy")];
    expect(riverside).toBeTruthy();
    expect(sunrise).toBeTruthy();

    expect(await marketplaceAccessOf(riverside.id)).toMatchObject({ state: "approved", liveAllowed: true });
    const listed = await systemDb().select({ kind: mktListings.kind, status: mktListings.status }).from(mktListings).where(eq(mktListings.universityId, riverside.id));
    expect(listed).toEqual([
      { kind: "batch", status: "live" },
      { kind: "batch", status: "live" },
    ]);

    expect(await marketplaceAccessOf(sunrise.id)).toMatchObject({ state: "applied" });
    const applied = await systemDb().select().from(mktSellerApplications).where(eq(mktSellerApplications.universityId, sunrise.id));
    expect(applied).toEqual([expect.objectContaining({ status: "submitted", storefrontName: "Sunrise Academy, Pune" })]);
  });
});
