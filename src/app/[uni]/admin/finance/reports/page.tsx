import { permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

type Search = Record<string, string | string[] | undefined>;

/** Reports moved to Insights › Reports (admin redesign 4.15); the report and range asked for come along. Kept for at least two releases. */
export default async function OldReports({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const q = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v] as [string, string]] : [])));
  const s = q.toString();
  permanentRedirect((await hrefs(uni)).app(`/admin/insights/reports${s ? `?${s}` : ""}`));
}
