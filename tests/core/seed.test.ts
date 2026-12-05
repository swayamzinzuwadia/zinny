import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { tenantDomains, universities, users } from "@/db/schema";
import type { SeedContext, ZinnyModule } from "@/contracts/module";
import { setTestModules } from "@/server/registry";
import { WHITE_LABEL_SLUG, seedDemo } from "@/db/seed";

afterAll(async () => {
  setTestModules([]);
  await closeDb();
});

describe("contracts section 6: seeds", () => {
  it("runs the core seed, then each module's seed in alphabetical order (gamification last) with the core seed's ids, then the late seeds", async () => {
    const calls: { id: string; ctx: SeedContext }[] = [];
    const mod = (id: ZinnyModule["id"]): ZinnyModule => ({ id, seed: async (ctx) => void calls.push({ id, ctx }) });
    // Like zinny-team-panel's seed: a team member created after the core seed set passwords.
    const teamSeed: ZinnyModule = {
      id: "zinny-team-panel",
      seed: async () => {
        await systemDb().insert(users).values({ email: "late.member@zinny.demo", name: "Late Member" }).onConflictDoUpdate({ target: users.id, set: { name: "Late Member" } });
      },
    };
    // Like the marketplace's: demo data at institutes other modules' seeds make, so it waits for
    // every module's seed and for the white-label institute, made again on each run.
    let whiteLabelSeenLate: string | null = null;
    const withLateSeed: ZinnyModule = {
      ...mod("marketplace"),
      lateSeed: async (ctx) => {
        const [wl] = await systemDb().select({ id: universities.id }).from(universities).where(eq(universities.slug, WHITE_LABEL_SLUG));
        whiteLabelSeenLate = wl?.id ?? null;
        calls.push({ id: "marketplace, late", ctx });
      },
    };
    setTestModules([mod("website-builder"), mod("assessments"), withLateSeed, mod("gamification"), mod("live-classes"), teamSeed], { only: true });
    const quiet = console.log;
    console.log = () => {};
    try {
      await seedDemo();
    } finally {
      console.log = quiet;
    }
    // Gamification's demo fills in only event types no other seed produced, so it goes last
    // (wave 1 integration: live-classes' real attendance used to land on top of its own).
    expect(calls.map((c) => c.id)).toEqual(["assessments", "live-classes", "marketplace", "website-builder", "gamification", "marketplace, late"]);
    const { ctx } = calls[0];
    expect(calls.at(-1)?.ctx).toBe(ctx);
    expect(ctx.universitySlug).toBe("demo");
    expect(ctx.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(ctx.systemActor.universityId).toBe(ctx.universityId);
    expect(Object.keys(ctx.ids.departments).sort()).toEqual(["CS", "MKT"]);
    expect(Object.keys(ctx.ids.courses).sort()).toEqual(["Data Analytics", "Digital Marketing", "Machine Learning Foundations", "Python Basics"]);
    expect(ctx.ids.batches["Data Analytics / Weekday morning"]).toBeTruthy();
    expect(ctx.ids.users["riya@demo.edu"]).toBeTruthy();
    expect(ctx.ids.users["zara@zinny.demo"]).toBeTruthy();
    expect(ctx.ids.enrolments["riya@demo.edu / Python Basics"]).toBeTruthy();
    const hema = await ctx.actorFor("hema@demo.edu");
    expect(hema.universityId).toBe(ctx.universityId);
    expect(hema.assignments.some((a) => a.role === "hod")).toBe(true);
    const [late] = await systemDb().select().from(users).where(eq(users.email, "late.member@zinny.demo"));
    expect(late.passwordHash).toBeTruthy();
    await systemDb().delete(users).where(eq(users.email, "late.member@zinny.demo"));

    // A white-label institute beside it, at its own fallback address (white label, part 1).
    const [wl] = await systemDb().select().from(universities).where(eq(universities.slug, WHITE_LABEL_SLUG));
    expect(wl.mode).toBe("white_label");
    // The late seeds came after it.
    expect(whiteLabelSeenLate).toBe(wl.id);
    const addresses = await systemDb().select().from(tenantDomains).where(eq(tenantDomains.universityId, wl.id));
    expect(addresses.map((a) => [a.hostname, a.kind, a.purpose, a.status, a.isPrimary])).toEqual([[`${WHITE_LABEL_SLUG}.localhost`, "fallback", "both", "active", true]]);
    // The demo institute stays shared, with no address of its own.
    const [demo] = await systemDb().select().from(universities).where(eq(universities.slug, "demo"));
    expect(demo.mode).toBe("shared");
  });
});
