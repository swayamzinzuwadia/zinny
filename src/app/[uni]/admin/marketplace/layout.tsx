import { marketplaceAccessOf } from "@/server/core";
import { spaceContext } from "@/server/context";
import { PausedBanner, dayText } from "@/modules/marketplace/components/seller";
import { contactZinnyHref } from "@/modules/marketplace/config";

/** Every marketplace page says so while Zinny has paused the institute's selling (admin redesign, part 1). */
export default async function MarketplaceLayout({ children, params }: { children: React.ReactNode; params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { university } = await spaceContext(uni);
  const access = await marketplaceAccessOf(university.id);
  return (
    <>
      {access.state === "paused" && (
        <PausedBanner since={dayText(access.changedAt ?? new Date(), university.timezone)} note={access.note} contactHref={contactZinnyHref(university.name)} />
      )}
      {children}
    </>
  );
}
