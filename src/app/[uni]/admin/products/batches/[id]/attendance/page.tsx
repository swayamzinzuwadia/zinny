import { permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

/** A batch's attendance moved to its workspace's Attendance tab (admin redesign 4.15, part 8). */
export default async function OldAttendancePage({ params }: { params: Promise<{ uni: string; id: string }> }) {
  const { uni, id } = await params;
  permanentRedirect((await hrefs(uni)).app(`/admin/live/batches/${encodeURIComponent(id)}?tab=attendance`));
}
