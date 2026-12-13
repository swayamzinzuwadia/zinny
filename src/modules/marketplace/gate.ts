import "server-only";
/**
 * What one of the institute's marketplace pages may show (admin redesign, part 1). Hiding is
 * only for convenience: the services refuse anything new while the institute isn't Selling
 * (listings.ts, assertSelling) and the buyer side never shows it (service.ts).
 *
 * Both reads here check first that the person may see the institute's marketplace area at all
 * (marketplace.view or marketplace.manage there), because they carry Zinny's reason for a
 * pause, a decline or an end, which is for the institute's own marketplace people only. Pages
 * call them themselves: a layout is not a security boundary.
 */
import { marketplaceAccessOf, reach, type Actor, type MarketplaceAccess } from "@/server/core";
import { ForbiddenError } from "@/server/errors";
import { canApplyToSell, seesMarketplace } from "./seller";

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

const NO_ACCESS = "Only people who sell or see sales on the marketplace can open it. Ask your Institute Admin.";

/** The institute's seller state as one of its marketplace pages shows it. Refused (403) for anyone who can't see the area there. */
export async function sellerGate(actor: Actor): Promise<SellerGate> {
  const universityId = actor.universityId;
  if (!universityId || !seesMarketplace(actor, universityId)) throw new ForbiddenError(NO_ACCESS);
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

/** For a page's `.catch`: a refusal becomes null, so the page can say there's no access; anything else still fails. */
export function nullIfForbidden(e: unknown): null {
  if (e instanceof ForbiddenError) return null;
  throw e;
}

/**
 * The banner over every marketplace page while Zinny has paused the institute: since when, and
 * Zinny's reason. Null when it isn't paused, and for anyone who can't see the marketplace area
 * there (another institute's people, learners, staff without marketplace access).
 */
export async function sellerBanner(actor: Actor): Promise<{ since: Date | null; note: string | null } | null> {
  const universityId = actor.universityId;
  if (!universityId || !seesMarketplace(actor, universityId)) return null;
  const access = await marketplaceAccessOf(universityId);
  return access.state === "paused" ? { since: access.changedAt, note: access.note } : null;
}
