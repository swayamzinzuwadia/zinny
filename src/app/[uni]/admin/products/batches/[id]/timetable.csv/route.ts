import { NextResponse, type NextRequest } from "next/server";
import { hrefs } from "@/server/site/context";

export const dynamic = "force-dynamic";

/** The batch's timetable CSV moved with its workspace (admin redesign 4.15): a 308 to the new address, keeping the filters. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ uni: string; id: string }> }) {
  const { uni, id } = await params;
  const to = new URL((await hrefs(uni)).app(`/admin/live/batches/${encodeURIComponent(id)}/timetable.csv`), req.nextUrl.origin);
  to.search = req.nextUrl.search;
  return NextResponse.redirect(to, 308);
}
