/** Test data for white label: a Zinny team member, and white-label institutes with their fallback address. */
import { randomUUID } from "node:crypto";
import { systemDb } from "@/db/client";
import { universities } from "@/db/schema";
import { loadActor } from "@/server/actor";
import type { Actor } from "@/server/authz/engine";
import { ensureFallbackAddressTx, setUniversityModeTx } from "@/server/core";
import { grant, makeUser } from "../fixtures";

/** A Zinny team member with the given platform role (Super Admin by default). */
export async function zinnyTeam(role: "super_admin" | "account_manager" | "support_agent" = "super_admin"): Promise<Actor> {
  const u = await makeUser(`Team ${role}`);
  await grant(u.id, role);
  return loadActor(u.id, null);
}

/** A white-label institute made the way the Zinny team makes one: mode and fallback address in the creating transaction. */
export async function makeWhiteLabel(team: Actor, name = "Sunrise Academy") {
  const slug = `wl-${randomUUID().replace(/-/g, "").slice(0, 10)}`;
  return systemDb().transaction(async (tx) => {
    const [uni] = await tx.insert(universities).values({ name, slug, invoicePrefix: "SUN", legalName: `${name} Trust` }).returning();
    await setUniversityModeTx(tx, team, uni.id, "white_label");
    const address = await ensureFallbackAddressTx(tx, team, uni.id);
    return { uni: { ...uni, mode: "white_label" as const }, address };
  });
}
