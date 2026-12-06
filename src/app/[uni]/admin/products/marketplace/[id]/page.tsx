import { permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

/** The marketplace moved from Products to an area of its own (admin redesign 4.15). */
export default async function OldListing({ params }: { params: Promise<{ uni: string; id: string }> }) {
  const { uni, id } = await params;
  return permanentRedirect((await hrefs(uni)).app(`/admin/marketplace/listings/${encodeURIComponent(id)}`));
}
