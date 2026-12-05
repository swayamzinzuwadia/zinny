import { spaceContext } from "@/server/context";
import { PausedBanner, dayText } from "@/modules/marketplace/components/seller";
import { contactZinnyHref } from "@/modules/marketplace/config";
import { sellerBanner } from "@/modules/marketplace/gate";

/**
 * Every marketplace page says so while Zinny has paused the institute's selling (admin redesign,
 * part 1). Only for people who see the marketplace area here: sellerBanner checks that, and each
 * page checks again for itself (sellerGate), since a layout is not a security boundary.
 */
export default async function MarketplaceLayout({ children, params }: { children: React.ReactNode; params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  const banner = await sellerBanner(actor);
  return (
    <>
      {banner && <PausedBanner since={dayText(banner.since ?? new Date(), university.timezone)} note={banner.note} contactHref={contactZinnyHref(university.name)} />}
      {children}
    </>
  );
}
