import { NextResponse, type NextRequest } from "next/server";
import { hrefs } from "@/server/site/context";

export const dynamic = "force-dynamic";

/**
 * "Start class" moved to the class page (admin redesign 4.15, part 8). A form still posting here
 * (a page open since before, a bookmark) gets a 308, which keeps the POST and its form, so the
 * browser posts the same start to /admin/live/classes/[batchId]/[date]/start. That handler
 * checks the origin, the person and the class as before.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ uni: string; id: string; date: string }> }) {
  const { uni, id, date } = await params;
  const to = new URL((await hrefs(uni)).app(`/admin/live/classes/${encodeURIComponent(id)}/${encodeURIComponent(date)}/start`), req.nextUrl.origin);
  return NextResponse.redirect(to, 308);
}
