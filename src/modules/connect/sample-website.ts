/**
 * The sample institute website (/sample-website): a small stand-in for an institute's own
 * site, so the direct channel can be watched working live. It talks to Zinny exactly as an
 * outside website would: over HTTP, through the keyed API in docs/v2/api.md, with a key from
 * the environment (`SAMPLE_WEBSITE_API_KEY`). It never calls a service directly.
 *
 * Everything here runs on the server. The key is never sent to the browser, and neither is
 * any answer that could carry it. The visitor's "account" on the sample site is a cookie
 * holding their website ID signed with an HMAC of the key, so nobody can ask for a sign-in
 * link for somebody else by editing the cookie.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const SAMPLE_COOKIE = "zinny_sample_site";

/** http://localhost (or a name under it) or http://127.0.0.1, with an optional port: this machine, nowhere else. */
const LOCAL_ORIGIN = /^http:\/\/(([a-z0-9-]+\.)*localhost|127\.0\.0\.1)(:\d+)?$/;

export type SampleConfig = { key: string; base: string; mode: "live" | "test" };

/** The key and the API's address, or null when the sample site isn't connected. */
export function sampleConfig(origin: string, env: Record<string, string | undefined> = process.env): SampleConfig | null {
  const key = env.SAMPLE_WEBSITE_API_KEY?.trim();
  if (!key || !/^zk_(live|test)_/.test(key)) return null;
  // The key goes only to Zinny's own address, taken from settings. The request's origin comes
  // from its Host header, which a caller can set to anything, so it is used only on this machine.
  const vercel = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const own = env.APP_URL?.trim() || (vercel ? `https://${vercel}` : LOCAL_ORIGIN.test(origin) ? origin : "");
  if (!own) return null;
  const root = own.replace(/\/+$/, "");
  return { key, base: `${root}/api/v1`, mode: key.startsWith("zk_test_") ? "test" : "live" };
}

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export type SampleBatch = { id: string; name: string; starts_on: string; ends_on: string; timings: string; seats: number; seats_left: number };
export type SampleCourse = { id: string; title: string; description: string | null; fee_paise: number; tax_percent: number; batches: SampleBatch[] };

/** A refusal from the API, with its code and its sentence. Never holds the key. */
export class SampleApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(cfg: SampleConfig, method: string, path: string, body?: unknown, fetcher: Fetcher = fetch, idempotencyKey?: string): Promise<{ data: T; mode: string }> {
  const headers: Record<string, string> = { authorization: `Bearer ${cfg.key}`, accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
  let res: Response;
  try {
    res = await fetcher(`${cfg.base}/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new SampleApiError("The sample website couldn't reach Zinny. Try again in a minute.", "unreachable", 0);
  }
  const json = (await res.json().catch(() => null)) as { data?: T; mode?: string; error?: { code?: string; message?: string } } | null;
  if (!res.ok || !json || json.data === undefined) {
    throw new SampleApiError(json?.error?.message ?? `Zinny answered with status ${res.status}.`, json?.error?.code ?? "unknown", res.status);
  }
  return { data: json.data, mode: json.mode ?? cfg.mode };
}

/** GET /api/v1/courses: the courses on sale, with the batches a student could join today. */
export async function sampleCourses(cfg: SampleConfig, fetcher?: Fetcher): Promise<SampleCourse[]> {
  return (await call<SampleCourse[]>(cfg, "GET", "courses", undefined, fetcher)).data;
}

/** The tax the sample site adds to a fee, and the total it charges. Money is paise. */
export function priceOf(course: Pick<SampleCourse, "fee_paise" | "tax_percent">) {
  const tax = Math.round((course.fee_paise * course.tax_percent) / 100);
  return { fee: course.fee_paise, tax, total: course.fee_paise + tax };
}

/** The sample site's own ID for a visitor: the same email is the same website account. */
export function studentRefFor(email: string) {
  return `sw-${createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 16)}`;
}

/** The website's own product ID for one batch of a course (it sells each batch as a product). */
export const productIdFor = (batchId: string) => `sw-${batchId}`;

export type EnrolInput = { name: string; email: string; mobile: string; city?: string; courseId: string; batchId: string };

export type EnrolResult = {
  mode: string;
  studentRef: string;
  studentId: string;
  orderRef: string;
  status: "placed" | "waiting";
  message: string;
  batch: { name: string; course: string } | null;
  waiting: { reason: string; message: string } | null;
  note: string | null;
  paidPaise: number;
  courseName: string;
};

type StudentAnswer = { ref: string; student_id: string; created: boolean; name: string; status: string };
type OrderAnswer = {
  ref: string;
  status: "placed" | "waiting";
  message: string;
  student: { ref: string; student_id: string };
  batch: { id: string; name: string; course: string } | null;
  waiting: { reason: string; message: string } | null;
  note?: string;
};

/**
 * Sign-up and payment, as a website's server does them: send the student, then the paid
 * order. The amount is the course's fee plus its tax, as the API's catalogue gives them.
 */
export async function sampleEnrol(cfg: SampleConfig, input: EnrolInput, fetcher?: Fetcher): Promise<EnrolResult> {
  const catalogue = await sampleCourses(cfg, fetcher);
  const course = catalogue.find((c) => c.id === input.courseId);
  const batch = course?.batches.find((b) => b.id === input.batchId);
  if (!course || !batch) throw new SampleApiError("That course or batch is no longer on sale. Pick another one.", "not_on_sale", 404);
  const studentRef = studentRefFor(input.email);
  const student = await call<StudentAnswer>(
    cfg,
    "PUT",
    `students/${encodeURIComponent(studentRef)}`,
    { name: input.name, email: input.email, mobile: input.mobile || undefined, city: input.city || undefined, extra: { signed_up_on: "Sample institute website" } },
    fetcher,
  );
  const price = priceOf(course);
  const orderRef = `SW-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString("hex").toUpperCase()}`;
  const courseName = `${course.title} (${batch.name})`;
  const order = await call<OrderAnswer>(
    cfg,
    "PUT",
    `orders/${encodeURIComponent(orderRef)}`,
    {
      student_ref: studentRef,
      course_id: productIdFor(batch.id),
      course_name: courseName,
      amount_paise: price.total,
      ...(price.tax ? { tax_paise: price.tax } : {}),
      payment_ref: `demo_${orderRef.toLowerCase().replace(/[^a-z0-9]/g, "")}`,
      paid_at: new Date().toISOString(),
    },
    fetcher,
    `${orderRef}-1`,
  );
  return {
    mode: order.mode,
    studentRef,
    studentId: student.data.student_id,
    orderRef,
    status: order.data.status,
    message: order.data.message,
    batch: order.data.batch ? { name: order.data.batch.name, course: order.data.batch.course } : null,
    waiting: order.data.waiting,
    note: order.data.note ?? null,
    paidPaise: price.total,
    courseName,
  };
}

/** POST /api/v1/students/{ref}/sign-in-link: a one-time link, asked for at the moment of the click. */
export async function sampleSignInLink(cfg: SampleConfig, studentRef: string, fetcher?: Fetcher): Promise<string> {
  return (await call<{ url: string }>(cfg, "POST", `students/${encodeURIComponent(studentRef)}/sign-in-link`, undefined, fetcher)).data.url;
}

/* ───────────── The sample site's own sign-in: a signed cookie ───────────── */

const mac = (cfg: SampleConfig, ref: string) => createHmac("sha256", `sample-website:${cfg.key}`).update(ref).digest("base64url");

/** The cookie value that says "this browser signed up as `ref`". */
export function signVisitor(cfg: SampleConfig, ref: string) {
  return `${ref}.${mac(cfg, ref)}`;
}

/** The website ID in a cookie, if it was signed with this key. */
export function visitorFrom(cfg: SampleConfig, value: string | undefined | null): string | null {
  if (!value) return null;
  const dot = value.lastIndexOf(".");
  if (dot < 1) return null;
  const ref = value.slice(0, dot);
  if (!/^sw-[0-9a-f]{16}$/.test(ref)) return null;
  const got = Buffer.from(value.slice(dot + 1));
  const want = Buffer.from(mac(cfg, ref));
  return got.length === want.length && timingSafeEqual(got, want) ? ref : null;
}
