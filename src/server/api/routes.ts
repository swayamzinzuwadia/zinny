/**
 * Core's own keyed API routes. Modules add theirs through the `apiRoutes` slot
 * (src/contracts/module.ts); the registry puts the two together.
 */
import type { ApiRoute } from "@/contracts/module";

export const CORE_API_ROUTES: ApiRoute[] = [
  {
    // Proves a key works: which institute it belongs to, and whether it is live or test.
    method: "GET",
    path: "ping",
    handle: async (ctx) => ({ institute: ctx.university.name, mode: ctx.key.mode }),
  },
];
