import { permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

/** The marketplace moved from Products to an area of its own (admin redesign 4.15). */
export default async function OldMarketplace({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  return permanentRedirect((await hrefs(uni)).app("/admin/marketplace/listings"));
}
