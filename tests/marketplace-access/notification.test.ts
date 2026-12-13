/**
 * When Zinny decides on a seller, the institute's admins are told (admin redesign, part 1, spec
 * 3.3): the marketplace module handles "marketplace.access_changed" and sends the
 * notifications-delivery kind "marketplace.access_changed" to every Institute Admin, in plain words.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { notifications } from "@/db/schema";
import { kindDefinition } from "@/modules/notifications-delivery/kinds";
import { eventHandlers } from "@/server/registry";
import { requestMarketplaceAccess, setMarketplaceAccess } from "@/server/core";
import { systemActorFor } from "@/server/actor";
import { withTenant } from "@/server/tenant";
import { drainEvents, eventsOfType } from "../helpers/events";
import { person } from "../fixtures";
import { cast } from "./helpers";

afterAll(closeDb);

type Cast = Awaited<ReturnType<typeof cast>>;
let c: Cast;
let secondAdmin: string;

beforeAll(async () => {
  c = await cast("Told U");
  secondAdmin = (await person("Admin Two", "institute_admin", { universityId: c.uni.id })).user.id;
});

async function told() {
  return systemDb()
    .select({ userId: notifications.userId, title: notifications.title, body: notifications.body, data: notifications.data })
    .from(notifications)
    .where(and(eq(notifications.universityId, c.uni.id), eq(notifications.kind, "marketplace.access_changed")))
    .orderBy(notifications.createdAt);
}

describe("the institute's admins are told what Zinny decided", () => {
  it("is a staff notification kind that leads to Seller status", () => {
    const k = kindDefinition("marketplace.access_changed");
    expect(k).toMatchObject({ label: "Marketplace seller status", audience: "staff", roles: ["institute_admin"] });
    expect(k.defaults.email).toBe("on");
    expect(k.link("demo", {})).toBe("/demo/admin/marketplace/seller");
  });

  it("nobody is told about the institute's own application", async () => {
    await requestMarketplaceAccess(c.admin, { to: "applied" });
    await drainEvents({ universityId: c.uni.id });
    expect(await told()).toEqual([]);
  });

  it("every Institute Admin hears when Zinny approves, and nobody else", async () => {
    await setMarketplaceAccess(c.superAdmin, c.uni.id, { from: "applied", to: "approved", note: "Welcome to the marketplace." });
    await drainEvents({ universityId: c.uni.id });
    const rows = await told();
    expect(rows.map((r) => r.userId).sort()).toEqual([c.admin.userId, secondAdmin].sort());
    expect(rows[0]).toMatchObject({ title: "Zinny approved your institute to sell on the marketplace", body: "Welcome to the marketplace." });
    for (const other of [c.hod, c.board, c.accounts, c.student]) expect(rows.some((r) => r.userId === other.userId)).toBe(false);
  });

  it("a pause carries Zinny's reason and what it means for buyers", async () => {
    await setMarketplaceAccess(c.superAdmin, c.uni.id, { from: "approved", to: "paused", note: "Buyers report missing lessons." });
    await drainEvents({ universityId: c.uni.id });
    const last = (await told()).at(-1)!;
    expect(last.title).toBe("Zinny paused your selling on the marketplace");
    expect(last.body).toBe("Buyers report missing lessons. Your listings are off the marketplace, and buyers keep what they bought.");
    expect(last.data).toMatchObject({ from: "approved", to: "paused" });
  });

  it("says resume, end and turn on in their own words", async () => {
    await setMarketplaceAccess(c.superAdmin, c.uni.id, { from: "paused", to: "approved" });
    await setMarketplaceAccess(c.superAdmin, c.uni.id, { from: "approved", to: "declined", note: "Too many refund complaints this term." });
    await setMarketplaceAccess(c.superAdmin, c.uni.id, { from: "declined", to: "approved" });
    await drainEvents({ universityId: c.uni.id });
    const titles = (await told()).filter((r) => r.userId === c.admin.userId).map((r) => r.title);
    expect(titles.slice(-3)).toEqual([
      "Zinny resumed your selling on the marketplace",
      "Zinny ended your selling on the marketplace",
      "Zinny turned on selling for your institute",
    ]);
  });

  it("is told once, even if the event is delivered again", async () => {
    const before = (await told()).length;
    const [event] = await eventsOfType("marketplace.access_changed", c.uni.id);
    // From the registry, as the drain finds it.
    const handler = eventHandlers().find((h) => h.id === "marketplace.tell-admins-seller-access")!;
    const sys = systemActorFor(c.uni.id);
    await withTenant(sys, (tx) => handler.handle({ tx, actor: sys, event } as never));
    expect((await told()).length).toBe(before);
  });
});
