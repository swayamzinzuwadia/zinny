/**
 * The Marketplace area (admin redesign, part 7): its pages, the strip that links them at the
 * top of each one, and the parts every page shares (status badges, the locked state).
 *
 * Until the shell's AREAS list (part 5) holds the area, its pages are linked from this strip.
 * The list below is the one the lead adds to AREAS: every page needs marketplace.view or
 * marketplace.manage, so anyone who sees the area sees all eight.
 */
import type { ReactNode } from "react";
import { statusTone } from "@/components/status";
import { Badge, PageHeader, Tabs } from "@/components/ui";
import type { Action } from "@/server/core";
import { hrefs } from "@/server/site/context";
import type { SellerGate } from "../gate";
import type { Stand } from "../area";
import { SellingLocked } from "./seller";

export type AreaPageKey = "overview" | "listings" | "codes" | "orders" | "buyers" | "analytics" | "storefront" | "seller";

/** The area's pages, in order: label, address under /admin, and the action that opens it (either of the two). */
export const AREA_PAGES: { key: AreaPageKey; label: string; path: string; actions: Action[] }[] = [
  { key: "overview", label: "Overview", path: "/admin/marketplace", actions: ["marketplace.view", "marketplace.manage"] },
  { key: "listings", label: "Listings", path: "/admin/marketplace/listings", actions: ["marketplace.view", "marketplace.manage"] },
  { key: "codes", label: "Discount codes", path: "/admin/marketplace/codes", actions: ["marketplace.view", "marketplace.manage"] },
  { key: "orders", label: "Orders", path: "/admin/marketplace/orders", actions: ["marketplace.view", "marketplace.manage"] },
  { key: "buyers", label: "Buyers", path: "/admin/marketplace/buyers", actions: ["marketplace.view", "marketplace.manage"] },
  { key: "analytics", label: "Analytics", path: "/admin/marketplace/analytics", actions: ["marketplace.view", "marketplace.manage"] },
  { key: "storefront", label: "Storefront", path: "/admin/marketplace/storefront", actions: ["marketplace.view", "marketplace.manage"] },
  { key: "seller", label: "Seller status", path: "/admin/marketplace/seller", actions: ["marketplace.view", "marketplace.manage"] },
];

/** The strip of the area's pages at the top of each one, with this page underlined. */
export async function MarketplaceAreaNav({ uni, active }: { uni: string; active: AreaPageKey }) {
  const here = await hrefs(uni);
  return <Tabs label="Marketplace pages" active={active} tabs={AREA_PAGES.map((p) => ({ key: p.key, label: p.label, href: here.app(p.path) }))} />;
}

/**
 * An area page while the institute isn't Selling: the strip, the page's header, and why it is
 * locked with the way forward (Seller status), as section 5.5 says.
 */
export async function LockedAreaPage({ uni, active, title, subtitle, gate }: { uni: string; active: AreaPageKey; title: string; subtitle?: ReactNode; gate: SellerGate }) {
  const here = await hrefs(uni);
  return (
    <>
      <MarketplaceAreaNav uni={uni} active={active} />
      <PageHeader title={title} subtitle={subtitle} />
      <SellingLocked sellerHref={here.app("/admin/marketplace/seller")} state={gate.locked!} note={gate.access.note} ended={gate.access.ended} canApply={gate.canApply} />
    </>
  );
}

/** A listing's status in its one word and tone: "On sale", "Paused", "Off sale: the batch has ended", "Removed". */
export function ListingStatusBadge({ stand }: { stand: Pick<Stand, "key" | "reason"> }) {
  const s = statusTone("listing", stand.key, { detail: stand.reason ?? undefined });
  return (
    <span title={s.label} className="inline-flex max-w-full min-w-0">
      <Badge tone={s.tone}>
        <span className="min-w-0 truncate">{s.label}</span>
      </Badge>
    </span>
  );
}

/** An order's status in its word and tone (6.3): Paid, Part refunded, Refund due… */
export function OrderStatusBadge({ state }: { state: string }) {
  const s = statusTone("order", state);
  return <Badge tone={s.tone}>{s.word}</Badge>;
}
