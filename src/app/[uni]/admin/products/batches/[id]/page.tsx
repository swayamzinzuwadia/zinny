import { permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

/** The old batch page's tabs, by their new names in the workspace. */
const TABS: Record<string, string> = { plan: "plan", timetable: "schedule", overview: "overview" };

/**
 * A batch's page moved into Live classes (admin redesign 4.15, part 8): its workspace at
 * /admin/live/batches/[id]. Old links (and bookmarks) land on the same tab, with the week or
 * month and the timetable's filters kept, on Zinny's address or the institute's own.
 */
export default async function OldBatchPage({ params, searchParams }: { params: Promise<{ uni: string; id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { uni, id } = await params;
  const sp = await searchParams;
  const q = new URLSearchParams();
  // A week or a month is the calendar's, which lives on Schedule: an old link with one and no tab (the old page's default) opens there.
  const tab = typeof sp.tab === "string" ? TABS[sp.tab] : typeof sp.week === "string" || typeof sp.month === "string" ? "schedule" : undefined;
  if (tab && tab !== "overview") q.set("tab", tab);
  for (const k of ["week", "month", "section", "faculty", "done", "changed"]) if (typeof sp[k] === "string") q.set(k, sp[k] as string);
  const query = q.toString();
  permanentRedirect((await hrefs(uni)).app(`/admin/live/batches/${encodeURIComponent(id)}${query ? `?${query}` : ""}`));
}
