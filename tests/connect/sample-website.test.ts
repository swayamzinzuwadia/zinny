/**
 * The sample institute website (/sample-website): it calls the real keyed API exactly as an
 * outside website would, keeps the key on the server, and only lets a visitor ask for their
 * own sign-in link.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { renderToString } from "react-dom/server";
import { closeDb, systemDb } from "@/db/client";
import { enrolments, students } from "@/db/schema";
import { handleApi } from "@/server/api/handler";
import { createApiKey } from "@/server/core";
import { chooseForCourse, listSiteCourses } from "@/modules/connect/courses";
import {
  productIdFor,
  priceOf,
  sampleConfig,
  sampleCourses,
  sampleEnrol,
  sampleSignInLink,
  signVisitor,
  studentRefFor,
  visitorFrom,
  type Fetcher,
} from "@/modules/connect/sample-website";
import { setupCourse } from "../fixtures";

// The pages read the request through next/headers; here it is a plain request with no cookie.
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3100", "x-forwarded-proto": "http" }),
  cookies: async () => ({ get: () => undefined }),
}));

afterAll(() => closeDb());

const FEE = 1_800_000;
let s: Awaited<ReturnType<typeof setupCourse>>;
let live: string;
let test: string;

let ip = 0;
/** Sends the sample site's HTTP calls straight to the API handler, as the network would. */
const viaApi: Fetcher = async (url, init) => {
  const u = new URL(url);
  const path = u.pathname.replace(/^\/api\/v1\//, "");
  const headers = new Headers(init.headers);
  headers.set("x-forwarded-for", `10.77.0.${++ip % 250}`);
  return handleApi(new Request(url, { method: init.method, headers, body: init.body as string | undefined }), path.split("/").filter(Boolean));
};

const cfgFor = (key: string) => sampleConfig("http://localhost:3100", { SAMPLE_WEBSITE_API_KEY: key })!;

beforeAll(async () => {
  s = await setupCourse({ name: "Sample Site Institute", pricePaise: FEE });
  live = (await createApiKey(s.admin, { name: "Sample website", mode: "live" })).key;
  test = (await createApiKey(s.admin, { name: "Sample website test", mode: "test" })).key;
});

let n = 0;
const visitor = (name: string) => ({ name, email: `sample-${Date.now().toString(36)}-${++n}@example.test`, mobile: "98200 11001", city: "Pune" });

describe("sample website: configuration", () => {
  it("is not connected without a key, or with something that isn't a website key", () => {
    expect(sampleConfig("http://x", {})).toBeNull();
    expect(sampleConfig("http://x", { SAMPLE_WEBSITE_API_KEY: "  " })).toBeNull();
    expect(sampleConfig("http://x", { SAMPLE_WEBSITE_API_KEY: "not-a-key" })).toBeNull();
  });
  it("calls the API on APP_URL when set, else on the request's own origin, and knows a test key", () => {
    expect(sampleConfig("http://localhost:3100", { SAMPLE_WEBSITE_API_KEY: "zk_live_abc" })).toEqual({ key: "zk_live_abc", base: "http://localhost:3100/api/v1", mode: "live" });
    expect(sampleConfig("http://localhost:3100", { SAMPLE_WEBSITE_API_KEY: "zk_test_abc", APP_URL: "https://zinny.example/" })).toEqual({ key: "zk_test_abc", base: "https://zinny.example/api/v1", mode: "test" });
    // The key only ever goes to Zinny's own address. A request can claim any Host, so without
    // a configured address the request's own origin is used only on this machine.
    expect(sampleConfig("https://attacker.example", { SAMPLE_WEBSITE_API_KEY: "zk_live_abc" })).toBeNull();
    expect(sampleConfig("http://localhost.attacker.example", { SAMPLE_WEBSITE_API_KEY: "zk_live_abc" })).toBeNull();
    expect(sampleConfig("http://127.0.0.1:3100", { SAMPLE_WEBSITE_API_KEY: "zk_live_abc" })?.base).toBe("http://127.0.0.1:3100/api/v1");
    expect(sampleConfig("https://attacker.example", { SAMPLE_WEBSITE_API_KEY: "zk_live_abc", VERCEL_PROJECT_PRODUCTION_URL: "zinny.vercel.app" })?.base).toBe("https://zinny.vercel.app/api/v1");
  });
  it("charges the fee plus its tax, so the fee always matches", () => {
    expect(priceOf({ fee_paise: 800_000, tax_percent: 18 })).toEqual({ fee: 800_000, tax: 144_000, total: 944_000 });
    expect(priceOf({ fee_paise: 400_000, tax_percent: 0 })).toEqual({ fee: 400_000, tax: 0, total: 400_000 });
  });
});

describe("sample website: through the real API", () => {
  it("lists the institute's courses from GET /api/v1/courses", async () => {
    const list = await sampleCourses(cfgFor(live), viaApi);
    const c = list.find((x) => x.id === s.course.id)!;
    expect(c.fee_paise).toBe(FEE);
    expect(c.batches.map((b) => b.id)).toContain(s.batch.id);
  });

  it("with a test key answers as the API would and saves nothing", async () => {
    const v = visitor("Tara Test");
    const r = await sampleEnrol(cfgFor(test), { ...v, courseId: s.course.id, batchId: s.batch.id }, viaApi);
    expect(r.mode).toBe("test");
    expect(r.status).toBe("waiting");
    expect(r.waiting?.reason).toBe("not_matched");
    const saved = await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.sourceRef, studentRefFor(v.email))));
    expect(saved).toHaveLength(0);
    expect(JSON.stringify(r)).not.toContain(test);
  });

  it("with a live key sends the student and the paid order: waiting first, placed by rule once matched", async () => {
    const cfg = cfgFor(live);
    const first = await sampleEnrol(cfg, { ...visitor("Neha Kulkarni"), courseId: s.course.id, batchId: s.batch.id }, viaApi);
    expect(first).toMatchObject({ mode: "live", status: "waiting", waiting: { reason: "not_matched" } });
    expect(first.message).toContain("Neha Kulkarni is waiting in Arrivals");

    // The product appeared on the settings page by itself; staff match it to the batch once.
    const site = (await listSiteCourses(s.admin)).find((c) => c.externalId === productIdFor(s.batch.id))!;
    expect(site.choice).toBe("new");
    await chooseForCourse(s.admin, site.id, { batchId: s.batch.id });

    const v = visitor("Arjun Mehta");
    const second = await sampleEnrol(cfg, { ...v, courseId: s.course.id, batchId: s.batch.id }, viaApi);
    expect(second.status).toBe("placed");
    expect(second.batch).toEqual({ name: s.batch.name, course: s.course.title });
    const [st] = await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.sourceRef, studentRefFor(v.email))));
    const seats = await systemDb().select().from(enrolments).where(and(eq(enrolments.batchId, s.batch.id), eq(enrolments.userId, st.userId)));
    expect(seats).toHaveLength(1);

    // "Go to my classes": a one-time link for that student.
    const url = await sampleSignInLink(cfg, second.studentRef, viaApi);
    expect(url).toMatch(/\/enter\/[A-Za-z0-9_-]+$/);
  });

  it("refuses a batch that isn't on sale instead of sending anything", async () => {
    await expect(sampleEnrol(cfgFor(live), { ...visitor("Nobody"), courseId: s.course.id, batchId: "00000000-0000-4000-8000-000000000000" }, viaApi)).rejects.toMatchObject({ code: "not_on_sale" });
  });

  it("says plainly when Zinny refuses the key, and never repeats the key", async () => {
    const bad = cfgFor("zk_live_thisKeyDoesNotExist000000000000000");
    const e = await sampleCourses(bad, viaApi).catch((x) => x);
    expect(e.code).toBe("invalid_key");
    expect(String(e.message)).not.toContain("thisKeyDoesNotExist");
  });
});

describe("sample website: the visitor's own sign-in", () => {
  it("accepts only a cookie signed with the key", () => {
    const cfg = cfgFor(live);
    const ref = studentRefFor("someone@example.test");
    expect(visitorFrom(cfg, signVisitor(cfg, ref))).toBe(ref);
    const other = studentRefFor("victim@example.test");
    expect(visitorFrom(cfg, `${other}.${signVisitor(cfg, ref).split(".")[1]}`)).toBeNull();
    expect(visitorFrom(cfg, other)).toBeNull();
    expect(visitorFrom(cfgFor(test), signVisitor(cfg, ref))).toBeNull();
    expect(signVisitor(cfg, ref)).not.toContain(live);
  });
});

describe("sample website: pages", () => {
  it("shows the courses and never puts the key in the HTML", async () => {
    const before = process.env.SAMPLE_WEBSITE_API_KEY;
    process.env.SAMPLE_WEBSITE_API_KEY = live;
    vi.stubGlobal("fetch", viaApi);
    try {
      const { default: Page } = await import("@/app/sample-website/page");
      const html = renderToString(await Page({ searchParams: Promise.resolve({}) }));
      expect(html).toContain("Sample Site Institute");
      expect(html).toContain(s.course.title);
      expect(html).toContain(`/sample-website/enrol?course=${s.course.id}`);
      expect(html).not.toContain(live);
      expect(html).not.toContain(live.slice(0, 16));

      const { default: Enrol } = await import("@/app/sample-website/enrol/page");
      const form = renderToString(await Enrol({ searchParams: Promise.resolve({ course: s.course.id, batch: s.batch.id }) }));
      expect(form).toContain("Demo payment");
      expect(form).not.toContain(live.slice(0, 16));
    } finally {
      vi.unstubAllGlobals();
      if (before === undefined) delete process.env.SAMPLE_WEBSITE_API_KEY;
      else process.env.SAMPLE_WEBSITE_API_KEY = before;
    }
  });

  it("says the site isn't connected when there is no key", async () => {
    const before = process.env.SAMPLE_WEBSITE_API_KEY;
    delete process.env.SAMPLE_WEBSITE_API_KEY;
    try {
      const { default: Page } = await import("@/app/sample-website/page");
      const html = renderToString(await Page({ searchParams: Promise.resolve({}) }));
      expect(html).toContain("The sample website isn&#x27;t connected yet");
    } finally {
      if (before !== undefined) process.env.SAMPLE_WEBSITE_API_KEY = before;
    }
  });
});
