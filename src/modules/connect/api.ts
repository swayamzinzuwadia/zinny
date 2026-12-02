/**
 * The four calls an institute's website makes (v2 first release, step 2). Registered through
 * the `apiRoutes` slot; the kit (contracts.md section 11) has already checked the key, the
 * rate limit and the body's size by the time a handler runs.
 *
 *   PUT  /api/v1/students/:ref                 send a student
 *   PUT  /api/v1/orders/:ref                   send an order
 *   GET  /api/v1/courses                       list courses
 *   POST /api/v1/students/:ref/sign-in-link    get a sign-in link
 *
 * A key's actor passes every Institute Admin check, so each route is narrow: it validates
 * its input with a strict schema (an unknown field is an error, not ignored), does one thing,
 * and does it in one `withTenant`, which a test key rolls back whole.
 *
 * A refused write is kept as a sentence for the settings page (`logRefusal`), in a short
 * transaction of its own because the handler's is gone by then. That row never holds the
 * request's personal details.
 */
import { z } from "zod";
import type { ApiContext, ApiRoute } from "@/contracts/module";
import { ApiError, parse } from "@/server/api";
import { assertCan, createSignInLinkTx, withTenant } from "@/server/core";
import { AppError } from "@/server/errors";
import { listWebsiteCourses } from "./catalogue";
import { logEventTx, logRefusal } from "./events";
import { sendOrder } from "./orders";
import { cleanRef, sendStudent, studentByRefTx } from "./students";

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => text(max).nullish();

const studentBody = z.strictObject({
  name: text(200).min(2, "Send the student's full name."),
  email: z.email("Send a valid email address.").max(320),
  mobile: optionalText(30),
  guardian_name: optionalText(200),
  guardian_mobile: optionalText(30),
  school: optionalText(200),
  city: optionalText(120),
  extra: z.record(z.string().max(100), z.unknown()).optional(),
});

const paise = z.number("Send a whole number of paise.").int("Send a whole number of paise.").min(0).max(2_000_000_000);

const orderBody = z.strictObject({
  student_ref: text(100).min(1, "Send the website's ID of the student who paid."),
  course_id: z.union([text(100).min(1), z.number().int()]).transform(String),
  course_name: text(200).min(1, "Send the course's name as it appears on your website."),
  amount_paise: paise,
  tax_paise: paise.optional(),
  payment_ref: optionalText(200),
  paid_at: z.iso.datetime({ offset: true, message: "Send the paid time as ISO 8601 with a time zone, like 2026-12-02T10:15:00+05:30." }),
});

/** A refusal in a few plain words, for the sentence kept about it. Never the request's own text. */
function why(e: unknown) {
  if (e instanceof ApiError && e.code === "invalid") return "some fields were missing or wrong";
  if (e instanceof AppError) return e.code.replace(/_/g, " ");
  return "something went wrong on Zinny's side";
}

/** Runs a write, and keeps a sentence about it if it was refused. */
async function kept<T>(ctx: ApiContext, kind: "student" | "order", what: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    // The ID in the address is the caller's own text: kept only if it is a sane ID.
    const ref = /^[\w.:@/-]{1,100}$/.test(ctx.params.ref ?? "") ? ctx.params.ref : null;
    await logRefusal(ctx.actor, { kind, sentence: `${what}${ref ? ` ${ref}` : ""} was refused: ${why(e)}.`, payload: ref ? { ref } : {} });
    throw e;
  }
}

export const apiRoutes: ApiRoute[] = [
  {
    method: "PUT",
    path: "students/:ref",
    handle: (ctx) =>
      kept(ctx, "student", "A student", async () => {
        const input = parse(studentBody, ctx.body);
        const r = await sendStudent(ctx.actor, ctx.params.ref, {
          name: input.name,
          email: input.email,
          mobile: input.mobile,
          guardianName: input.guardian_name,
          guardianMobile: input.guardian_mobile,
          school: input.school,
          city: input.city,
          extra: input.extra,
        });
        return { ref: r.ref, student_id: r.studentId, created: r.created, name: r.name, status: r.status };
      }),
  },
  {
    method: "PUT",
    path: "orders/:ref",
    handle: (ctx) =>
      kept(ctx, "order", "An order", async () => {
        const input = parse(orderBody, ctx.body);
        const r = await sendOrder(ctx.actor, ctx.params.ref, {
          studentRef: input.student_ref,
          courseId: input.course_id,
          courseName: input.course_name,
          amountPaise: input.amount_paise,
          taxPaise: input.tax_paise,
          paymentRef: input.payment_ref,
          paidAt: new Date(input.paid_at),
        });
        return {
          ref: r.ref,
          created: r.created,
          status: r.status,
          message: r.message,
          student: { ref: r.student.ref, student_id: r.student.studentId },
          batch: r.batch,
          waiting: r.waiting,
          ...(r.note ? { note: r.note } : {}),
        };
      }),
  },
  {
    method: "GET",
    path: "courses",
    async handle(ctx) {
      const list = await listWebsiteCourses(ctx.actor);
      return list.map((c) => ({
        id: c.id,
        title: c.title,
        description: c.description,
        fee_paise: c.feePaise,
        tax_percent: c.taxPercent,
        batches: c.batches.map((b) => ({ id: b.id, name: b.name, starts_on: b.startsOn, ends_on: b.endsOn, timings: b.timings, slots: b.slots, seats: b.seats, seats_left: b.seatsLeft })),
      }));
    },
  },
  {
    method: "POST",
    path: "students/:ref/sign-in-link",
    // The answer is a way in, so it is never kept for retries.
    neverStoreAnswer: true,
    rateLimit: { limit: 120, windowMs: 60_000 },
    async handle(ctx) {
      if (ctx.body !== undefined && (typeof ctx.body !== "object" || ctx.body === null || Object.keys(ctx.body).length > 0)) {
        throw new ApiError(422, "invalid", "This call takes no body. The student is named in the address.");
      }
      const universityId = ctx.university.id;
      assertCan(ctx.actor, "connection.manage", { universityId });
      const ref = cleanRef(ctx.params.ref, "student");
      return withTenant(ctx.actor, async (tx) => {
        const student = await studentByRefTx(tx, universityId, ref);
        if (!student) throw new AppError(`There is no student ${ref} yet. Send the student first (PUT /api/v1/students/${ref}).`, "student_not_found", 404);
        const link = await createSignInLinkTx(tx, ctx.actor, student.id);
        await logEventTx(tx, ctx.actor, { kind: "link", ok: true, sentence: "{student} opened their classes from your website.", studentId: student.id, payload: { ref } });
        return { url: link.url, expires_at: link.expiresAt.toISOString() };
      });
    },
  },
];
