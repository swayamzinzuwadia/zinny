import { permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

/**
 * Enquiries live in People › Admissions › Enquiries now (admin redesign 4.15); each enquiry's own
 * page stays below this address. The status and assignee asked for come along.
 */
export default async function OldEnquiries({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<{ show?: string | string[]; who?: string | string[] }> }) {
  const { uni } = await params;
  const { show, who } = await searchParams;
  const q = new URLSearchParams({ queue: "enquiries" });
  if (typeof show === "string" && /^(new|contacted|closed|all)$/.test(show)) q.set("show", show);
  if (typeof who === "string" && /^(me|unassigned)$/.test(who)) q.set("who", who);
  permanentRedirect((await hrefs(uni)).app(`/admin/users/admissions?${q.toString()}`));
}
