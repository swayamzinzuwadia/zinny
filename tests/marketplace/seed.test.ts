import { afterAll, describe, expect, it } from "vitest";
import { and, eq, ne } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { setTestModules } from "@/server/registry";
import { seedDemo } from "@/db/seed";
import contentProgress from "@/modules/content-progress";
import marketplace from "@/modules/marketplace";
import payments from "@/modules/payments";
import { mktListings } from "@/modules/marketplace/schema";

afterAll(async () => {
  setTestModules([]);
  await closeDb();
});

describe("marketplace seed", () => {
  it("stocks the recorded shelf with every course that has recordings, from both department heads", async () => {
    setTestModules([contentProgress, marketplace, payments], { only: true });
    const quiet = console.log;
    console.log = () => {};
    let ctx;
    try {
      ctx = await seedDemo();
    } finally {
      console.log = quiet;
    }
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
  });
});
