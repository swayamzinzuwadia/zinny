import { permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

/** Join requests are People › Admissions › Asked to join now (admin redesign 4.15). Kept for at least two releases. */
export default async function OldJoinRequests({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  permanentRedirect((await hrefs(uni)).app("/admin/users/admissions?queue=join"));
}
