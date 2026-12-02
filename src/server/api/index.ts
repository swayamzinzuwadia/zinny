/**
 * The keyed API kit, for modules that add routes under /api/v1 (contracts.md section 11).
 *
 *   // src/modules/<module>/api.ts
 *   import { z } from "zod";
 *   import { ApiError, parse } from "@/server/api";
 *   import type { ApiRoute } from "@/contracts/module";
 *
 *   export const apiRoutes: ApiRoute[] = [{
 *     method: "POST",
 *     path: "students",
 *     async handle(ctx) {
 *       const input = parse(z.object({ name: z.string().min(2), email: z.email() }), ctx.body);
 *       return myService(ctx.actor, input);        // the return value becomes { data, mode }
 *     },
 *   }];
 *
 * `ctx.actor` is the institute's system actor, named for the key. For a test key it is a dry
 * run: do every write through `withTenant(ctx.actor, …)` and it is rolled back by itself.
 * Don't send email or SMS, call a payment gateway or write a file directly from a handler:
 * those can't be rolled back. Emit an event and do it in the handler of that event.
 */
export { ApiError } from "./errors";
export type { ApiErrorBody } from "./errors";
export { parse } from "./validate";
export type { FieldProblem } from "./validate";
export type { ApiContext, ApiMethod, ApiRoute } from "@/contracts/module";
