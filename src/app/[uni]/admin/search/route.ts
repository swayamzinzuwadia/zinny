import { NextResponse } from "next/server";
import { spaceContext } from "@/server/context";
import { adminSearch } from "@/server/services/search";
import { hrefs } from "@/server/site/context";

/**
 * The admin panel's record search, for the command palette: GET …/admin/search?q=riya.
 * Pages and actions are filtered in the browser; this returns students, staff, courses,
 * batches, invoices, orders and modules' results, each as a link for the address asked.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ uni: string }> }) {
  const { uni } = await ctx.params;
  const { actor, isAdminUser } = await spaceContext(uni);
  if (!isAdminUser) return NextResponse.json({ error: "Your role here doesn't include the admin panel." }, { status: 403 });
  const here = await hrefs(uni);
  const q = new URL(req.url).searchParams.get("q") ?? "";
  const groups = (await adminSearch(actor, q)).map((g) => ({ ...g, hits: g.hits.map((h) => ({ ...h, href: here.app(h.path) })) }));
  return NextResponse.json({ groups }, { headers: { "Cache-Control": "private, no-store" } });
}
