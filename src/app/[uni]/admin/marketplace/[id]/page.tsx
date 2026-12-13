import { permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

/** A listing's old address (admin redesign 4.15): listings live under Marketplace › Listings now. */
export default async function OldListing({ params }: { params: Promise<{ uni: string; id: string }> }) {
  const { uni, id } = await params;
  return permanentRedirect((await hrefs(uni)).app(`/admin/marketplace/listings/${encodeURIComponent(id)}`));
}
