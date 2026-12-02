/**
 * Input validation for keyed API routes, with zod:
 *
 *   const input = parse(z.object({ email: z.email(), name: z.string().min(2) }), ctx.body);
 *
 * A body that doesn't fit answers 422 with one entry per wrong field, so whoever is
 * building the website's side can fix them all in one go.
 */
import type { z } from "zod";
import { ApiError } from "./errors";

export type FieldProblem = { field: string; message: string };

export function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value ?? {});
  if (r.success) return r.data;
  const details: FieldProblem[] = r.error.issues.map((i) => ({ field: i.path.map(String).join(".") || "(body)", message: i.message }));
  throw new ApiError(422, "invalid", "Some fields are missing or wrong. See details.", details);
}
