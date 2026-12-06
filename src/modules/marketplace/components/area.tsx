/**
 * The Marketplace area (admin redesign, part 7): the parts every page shares (status badges,
 * the locked state). The area's pages are in the shell's AREAS (src/server/authz/menu.ts):
 * every one needs marketplace.view or marketplace.manage, so anyone who sees the area sees all
 * eight, in the page column or the top bar's tabs.
 */
import type { ReactNode } from "react";
import { statusTone } from "@/components/status";
import { Badge, PageHeader } from "@/components/ui";
import { hrefs } from "@/server/site/context";
import type { SellerGate } from "../gate";
import type { Stand } from "../area";
import { SellingLocked } from "./seller";

/**
 * An area page while the institute isn't Selling: the page's header, and why it is locked with
 * the way forward (Seller status), as section 5.5 says.
 */
export async function LockedAreaPage({ uni, title, subtitle, gate }: { uni: string; title: string; subtitle?: ReactNode; gate: SellerGate }) {
  const here = await hrefs(uni);
  return (
    <>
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
