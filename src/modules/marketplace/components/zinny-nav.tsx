/**
 * Zinny's Marketplace pages (admin redesign 3.2). The shell's PLATFORM_AREAS
 * (src/modules/zinny-team-panel/lib/access.ts) links them, each by the action that opens it;
 * `ZINNY_MARKETPLACE_PAGES` says the same rules for this module's own pages and tests.
 */
import { Empty, PageHeader } from "@/components/ui";
import { canPlatform, type Actor } from "@/server/core";
import { overviewAction } from "../analytics";
import { ordersAction } from "../zinny";

export type ZinnyMarketplacePage = "overview" | "sellers" | "orders" | "buyers";

/** Label, address and who opens it. */
export const ZINNY_MARKETPLACE_PAGES: { key: ZinnyMarketplacePage; label: string; href: string; opens: string; allowed: (a: Actor) => boolean }[] = [
  { key: "overview", label: "Overview", href: "/platform/marketplace", opens: "platform.marketplace or platform.view_analytics", allowed: (a) => !!overviewAction(a) },
  { key: "sellers", label: "Sellers", href: "/platform/marketplace/sellers", opens: "platform.marketplace", allowed: (a) => canPlatform(a, "platform.marketplace") },
  { key: "orders", label: "Orders", href: "/platform/marketplace/orders", opens: "platform.marketplace or platform.finance", allowed: (a) => !!ordersAction(a) },
  { key: "buyers", label: "Buyers", href: "/platform/marketplace/buyers", opens: "platform.marketplace", allowed: (a) => canPlatform(a, "platform.marketplace") },
];

export function ZinnyNoAccess({ title, who }: { title: string; who: string }) {
  return (
    <>
      <PageHeader title={title} />
      <Empty title={`Only ${who} can open this`}>Ask a Super Admin to give your team role what it needs.</Empty>
    </>
  );
}
