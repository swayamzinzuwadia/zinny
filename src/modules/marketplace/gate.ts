import "server-only";
/**
 * What one of the institute's marketplace pages may show (admin redesign, part 1). Hiding is
 * only for convenience: the services refuse anything new while the institute isn't Selling
 * (listings.ts, assertSelling) and the buyer side never shows it (service.ts).
 */
import { marketplaceAccessOf, reach, type Actor, type MarketplaceAccess } from "@/server/core";
import { canApplyToSell } from "./seller";

export type SellerGate = {
  access: MarketplaceAccess;
  /** Not selling, Applied or Not approved: the page is visible but locked, saying why. */
  locked: "off" | "applied" | "declined" | null;
  /** Paused by Zinny: read only for anything new; edits, codes, orders and refunds still work. */
  paused: boolean;
  /** May list, price, pause and make codes somewhere; false for people who only see sales. */
  canSell: boolean;
  canApply: boolean;
};

export async function sellerGate(actor: Actor, universityId: string): Promise<SellerGate> {
  const access = await marketplaceAccessOf(universityId);
  const sells = reach(actor, "marketplace.manage", universityId);
  const s = access.state;
  return {
    access,
    locked: s === "off" || s === "applied" || s === "declined" ? s : null,
    paused: s === "paused",
    canSell: sells.all || sells.departmentIds.size > 0,
    canApply: canApplyToSell(actor),
  };
}
