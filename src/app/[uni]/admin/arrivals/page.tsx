import { permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

/** Arrivals is People › Admissions › Paid, no seat yet now (admin redesign 4.15). Kept for at least two releases. */
export default async function OldArrivals({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  permanentRedirect((await hrefs(uni)).app("/admin/users/admissions?queue=paid"));
}
