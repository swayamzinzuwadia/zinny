import { NextResponse, type NextRequest } from "next/server";
import { hrefs } from "@/server/site/context";

export const dynamic = "force-dynamic";

/** Reports moved to Insights (admin redesign 4.15): an old download link goes to the new one, with its choices. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const to = new URL(`${(await hrefs(uni)).app("/admin/insights/reports/download")}${req.nextUrl.search}`, req.nextUrl.origin);
  return NextResponse.redirect(to, 308);
}
