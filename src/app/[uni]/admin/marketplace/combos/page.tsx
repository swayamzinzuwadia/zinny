import { permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

/** Combos are a kind of listing now, not a page of their own (admin redesign 4.15). */
export default async function OldCombos({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  return permanentRedirect((await hrefs(uni)).app("/admin/marketplace/listings?kind=combo"));
}
