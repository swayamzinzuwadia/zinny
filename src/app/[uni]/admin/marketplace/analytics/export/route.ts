import { unstable_rethrow } from "next/navigation";
import { spaceContext } from "@/server/context";
import { AppError } from "@/server/errors";
import { analyticsCsv } from "@/modules/marketplace/analytics";

/** Marketplace › Analytics as CSV, for the period on the page (marketplace.view or marketplace.manage, cut by reach). */
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  try {
    const { actor } = await spaceContext(uni);
    const q = new URL(req.url).searchParams;
    const { csv, filename } = await analyticsCsv(actor, { period: q.get("period") ?? undefined, from: q.get("from") ?? undefined, to: q.get("to") ?? undefined });
    return new Response(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof AppError) return new Response(e.message, { status: e.status, headers: { "content-type": "text/plain; charset=utf-8" } });
    console.error("[marketplace] analytics export failed:", e);
    return new Response("The download failed. Try again in a minute.", { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}
