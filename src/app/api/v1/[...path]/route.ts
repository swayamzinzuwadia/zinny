import { handleApi } from "@/server/api/handler";

/**
 * The keyed API for an institute's own website: /api/v1/*. Every rule (bearer key only,
 * never a cookie; one error shape; rate limits; test keys save nothing) is in
 * src/server/api/handler.ts. Routes come from core and from each module's `apiRoutes`.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Context = { params: Promise<{ path: string[] }> };

async function handle(req: Request, ctx: Context) {
  return handleApi(req, (await ctx.params).path ?? []);
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
