import { permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

/** A class's register moved to its class page in Live classes (admin redesign 4.15, part 8), keeping `?start=`. */
export default async function OldRegisterPage({ params, searchParams }: { params: Promise<{ uni: string; id: string; date: string }>; searchParams: Promise<{ start?: string | string[]; notice?: string | string[] }> }) {
  const { uni, id, date } = await params;
  const sp = await searchParams;
  // Both are checked to their exact shape, so they go into the address as they are ("09:00").
  const q: string[] = [];
  if (typeof sp.start === "string" && /^\d{2}:\d{2}$/.test(sp.start)) q.push(`start=${sp.start}`);
  if (typeof sp.notice === "string" && /^[a-z_]{1,20}$/.test(sp.notice)) q.push(`notice=${sp.notice}`);
  const query = q.join("&");
  permanentRedirect((await hrefs(uni)).app(`/admin/live/classes/${encodeURIComponent(id)}/${encodeURIComponent(date)}${query ? `?${query}` : ""}`));
}
