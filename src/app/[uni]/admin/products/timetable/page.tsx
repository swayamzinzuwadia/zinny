import { permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

export const metadata = { title: "Timetable" };

/**
 * Products › My timetable moved to Live classes › Timetable (admin redesign 4.15), with "Only
 * my classes" on, as this page always was. A week or month asked for comes along. Built with
 * hrefs(), so it works on an institute's own address with short paths too. Kept for at least
 * two releases.
 */
export default async function OldTimetable({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<{ week?: string | string[]; month?: string | string[] }> }) {
  const { uni } = await params;
  const { week, month } = await searchParams;
  const q = new URLSearchParams({ mine: "1" });
  if (typeof month === "string" && /^\d{4}-\d{2}$/.test(month)) {
    q.set("view", "month");
    q.set("month", month);
  } else if (typeof week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(week)) q.set("week", week);
  permanentRedirect((await hrefs(uni)).app(`/admin/live/timetable?${q}`));
}
