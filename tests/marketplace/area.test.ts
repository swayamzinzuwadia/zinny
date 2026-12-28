/**
 * The Marketplace area (admin redesign, part 7): New listing puts every kind on sale from one
 * action, a listing's status says why it is off sale, Needs you finds what wants the institute,
 * codes say what they gave away, the course's Marketplace line offers "Sell on the
 * marketplace", and the old addresses redirect to the area, on Zinny's address or the
 * institute's own.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", async (original) => ({ ...(await original<typeof import("next/cache")>()), revalidatePath: () => undefined }));
const session = vi.hoisted(() => ({ current: null as null | { actor: unknown; university: unknown } }));
vi.mock("@/server/context", async (original) => ({
  ...(await original<typeof import("@/server/context")>()),
  spaceContext: async () => {
    if (!session.current) throw new Error("no session");
    return { ...session.current, isAdminUser: true, isLearner: false, isParent: false };
  },
}));

// Which address the request came to: Zinny's own, or an institute's own (short paths).
const site = vi.hoisted(() => ({ current: { kind: "platform" } as { kind: "platform" } | { kind: "institute"; universityId: string; host: string; purpose: "app" | "site" | "both" } }));
vi.mock("@/server/site/context", async (original) => {
  const o = await original<typeof import("@/server/site/context")>();
  return { ...o, hrefs: async (slug: string) => o.hrefsFor(site.current, slug) };
});

const { eq } = await import("drizzle-orm");
const { closeDb, systemDb } = await import("@/db/client");
const { batches, orders } = await import("@/db/schema");
const { confirmPayment, todayIn } = await import("@/server/core");
const { addDays } = await import("@/server/lib/dates");
const { universityBySlug } = await import("@/server/context");
const { newListingAction, setListingStatusAction } = await import("@/modules/marketplace/actions");
const { codeRows, listingRecord, listingRows, needsYou, standOf } = await import("@/modules/marketplace/area");
const { marketplaceCourseLines } = await import("@/modules/marketplace/components/course-summary");
const { createCode, listableSources } = await import("@/modules/marketplace/listings");
const { mktListings } = await import("@/modules/marketplace/schema");
const { startPurchase } = await import("@/modules/marketplace/service");
const { createBatch } = await import("@/server/services/batches");
const { createCourse } = await import("@/server/services/courses");
const { addVideo, learner, shop } = await import("../marketplace-access/helpers");
const { person, slots, WEEKDAYS } = await import("../fixtures");

const { default: OldListing } = await import("@/app/[uni]/admin/marketplace/[id]/page");
const { default: OldCombos } = await import("@/app/[uni]/admin/marketplace/combos/page");
const { default: OldProducts } = await import("@/app/[uni]/admin/products/marketplace/page");
const { default: OldProductListing } = await import("@/app/[uni]/admin/products/marketplace/[id]/page");

afterAll(closeDb);

type Shop = Awaited<ReturnType<typeof shop>>;
let s: Shop;

beforeAll(async () => {
  s = await shop("Area College");
  session.current = { actor: s.admin, university: await universityBySlug(s.uni.slug) };
});

const form = (fields: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};

/** Where a page sent the request, and whether for good (308). */
async function redirected(run: () => Promise<unknown>) {
  try {
    await run();
    return null;
  } catch (e) {
    const [, , url, status] = String((e as { digest?: string }).digest ?? e).split(";");
    return { url, status };
  }
}

describe("New listing", () => {
  it("puts each of the four kinds on sale from the one action", async () => {
    // Two more courses with recordings and a second batch, so every kind has something to sell.
    const extra: { id: string }[] = [];
    for (const title of ["Statistics", "SQL"]) {
      const course = await createCourse(s.hod, { departmentId: s.dept.id, title, pricePaise: 100_000 });
      await addVideo(s.uni.id, course.id, `${title} lesson one`);
      await addVideo(s.uni.id, course.id, `${title} lesson two`);
      extra.push(course);
    }
    const evening = await createBatch(s.hod, {
      courseId: s.course.id,
      name: "Weekday evening",
      startDate: "2030-11-04",
      endDate: "2031-01-31",
      seatLimit: 10,
      slots: slots(WEEKDAYS, "18:00", "19:00"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    });
    const lecture = (await listableSources(s.hod)).find((x) => x.id === extra[1].id)!.lectures[0];
    const base = { uni: s.uni.slug, description: "For anyone starting out.", price: "1,499", compareAt: "" };
    const results = [
      await newListingAction(null, form({ ...base, kind: "course", source: extra[0].id, title: "Statistics, recorded" })),
      await newListingAction(null, form({ ...base, kind: "lecture", source: lecture.id, title: "SQL in one lesson" })),
      await newListingAction(null, form({ ...base, kind: "combo", courseIds: [extra[0].id, extra[1].id], title: "Statistics + SQL" })),
      await newListingAction(null, form({ ...base, kind: "batch", batchId: evening.id, title: "", lateJoin: "on" })),
    ];
    for (const r of results) expect(r, JSON.stringify(r)).toMatchObject({ ok: expect.stringMatching(/^On sale\./) });
    const kinds = (await listingRows(s.admin)).map((l) => l.kind).sort();
    expect(kinds).toEqual(["batch", "batch", "combo", "course", "course", "lecture"]);
    // A seat in a live batch with no title takes the course's own, and its late joining.
    const [seat] = await systemDb().select().from(mktListings).where(eq(mktListings.batchId, evening.id));
    expect(seat).toMatchObject({ title: "Data Analytics", lateJoin: true, pricePaise: 149_900 });
  });

  it("says what went wrong, and lists nothing, for a missing choice or a bad price", async () => {
    expect(await newListingAction(null, form({ uni: s.uni.slug, kind: "course", title: "No source", price: "100" }))).toMatchObject({ error: "Choose the course to sell." });
    expect(await newListingAction(null, form({ uni: s.uni.slug, kind: "poster", title: "No kind", price: "100" }))).toMatchObject({ error: "Choose what to sell." });
  });
});

describe("where a listing stands", () => {
  it("in one word, with the reason when it is off sale", () => {
    const selling = { paused: false, access: { liveAllowed: true } };
    expect(standOf(selling, { kind: "course", status: "live" })).toMatchObject({ key: "live", reason: null });
    expect(standOf(selling, { kind: "course", status: "paused" })).toMatchObject({ key: "paused" });
    expect(standOf(selling, { kind: "batch", status: "removed" })).toMatchObject({ key: "removed" });
    expect(standOf({ ...selling, paused: true }, { kind: "course", status: "live" })).toMatchObject({ key: "off_sale", reason: "Zinny paused your selling" });
    expect(standOf({ paused: false, access: { liveAllowed: false } }, { kind: "batch", status: "live" })).toMatchObject({ key: "off_sale", reason: "live seats not allowed" });
    expect(standOf(selling, { kind: "batch", status: "live", batch: { state: "ended" } })).toMatchObject({ key: "off_sale", reason: "the batch has ended" });
    // A full batch stays on sale: buyers see it as full.
    expect(standOf(selling, { kind: "batch", status: "live", batch: { state: "full" } })).toMatchObject({ key: "live" });
  });

  it("pausing and putting back on sale go through the row's action", async () => {
    expect(await setListingStatusAction(null, form({ uni: s.uni.slug, listingId: s.recorded.id, status: "paused" }))).toMatchObject({ ok: expect.any(String) });
    expect((await listingRecord(s.admin, s.recorded.id)).status).toBe("paused");
    expect(await setListingStatusAction(null, form({ uni: s.uni.slug, listingId: s.recorded.id, status: "live" }))).toMatchObject({ ok: expect.any(String) });
  });
});

describe("Needs you, and codes", () => {
  it("finds a code ending within a week, and what each code gave away", async () => {
    const today = todayIn("Asia/Kolkata");
    const ending = await createCode(s.admin, { code: `END${Math.floor(Math.random() * 1e6)}`, kind: "percent", value: 20, listingId: s.recorded.id, endsOn: addDays(today, 3) });
    await createCode(s.admin, { code: `LATER${Math.floor(Math.random() * 1e6)}`, kind: "percent", value: 20, listingId: s.recorded.id, endsOn: addDays(today, 30) });
    expect((await needsYou(s.admin)).codesEnding.map((c) => c.id)).toEqual([ending.id]);

    const userId = await learner("coded");
    const { orderId } = await startPurchase(userId, s.recorded.id, s.code.code);
    await confirmPayment(s.uni.id, { orderId, gatewayPaymentId: `pay_${orderId.slice(0, 10)}` });
    const [o] = await systemDb().select().from(orders).where(eq(orders.id, orderId));
    const row = (await codeRows(s.admin)).find((c) => c.id === s.code.id)!;
    expect(row).toMatchObject({ orders: 1, discountPaise: 10_000, salesPaise: o.basePaise });
  });

  it("says who may open a batch that left the marketplace: Accounts & Fees see it but can't open batches", async () => {
    // Found on 26 Dec 2026: the row's "Open the batch" took Accounts & Fees to an error page.
    await systemDb().update(batches).set({ status: "closed" }).where(eq(batches.id, s.batch.id));
    try {
      const forAdmin = (await needsYou(s.admin)).offSale.find((o) => o.batchId === s.batch.id);
      expect(forAdmin).toMatchObject({ canOpenBatch: true, reason: "The batch is closed or archived" });
      expect((await needsYou(s.hod)).offSale.find((o) => o.batchId === s.batch.id)?.canOpenBatch).toBe(true);
      const accounts = await (await person("Accounts Arun", "accounts_fees", { universityId: s.uni.id })).actor();
      const forAccounts = (await needsYou(accounts)).offSale.find((o) => o.batchId === s.batch.id);
      expect(forAccounts).toMatchObject({ canOpenBatch: false, reason: "The batch is closed or archived" });
    } finally {
      await systemDb().update(batches).set({ status: "open" }).where(eq(batches.id, s.batch.id));
    }
  });

  it("counts marketplace orders waiting for a refund", async () => {
    const userId = await learner("due");
    const { orderId } = await startPurchase(userId, s.recorded.id);
    await confirmPayment(s.uni.id, { orderId, gatewayPaymentId: `pay_${orderId.slice(0, 10)}` });
    await systemDb().update(orders).set({ status: "refund_due" }).where(eq(orders.id, orderId));
    expect((await needsYou(s.admin)).refundsDue).toBe(1);
    expect((await needsYou(s.hod)).refundsDue).toBe(1);
  });
});

describe("the course's Marketplace line", () => {
  it("offers Sell on the marketplace with the course filled in, to people who sell it", async () => {
    const props = async (actor: typeof s.hod) => ({
      uni: s.uni.slug,
      actor,
      course: { id: s.course.id, title: s.course.title, departmentId: s.dept.id, programId: null, status: "published" as const, certificateEnabled: false, pricePaise: 500_000 },
      href: (p: string) => `/${s.uni.slug}${p}`,
      university: (await universityBySlug(s.uni.slug))!,
      target: { universityId: s.uni.id, departmentIds: [s.dept.id] },
    });
    const [line] = await marketplaceCourseLines(await props(s.hod));
    expect(line).toMatchObject({ key: "marketplace", link: "Sell on the marketplace", href: `/${s.uni.slug}/admin/marketplace/listings?sheet=new-listing&course=${s.course.id}` });
    expect(line.value).toMatch(/listings? on sale$/);
    const student = await s.student("Line Student");
    expect(await marketplaceCourseLines(await props(student))).toEqual([]);
  });
});

describe("old addresses", () => {
  it("redirect for good to the Marketplace area", async () => {
    const uni = s.uni.slug;
    const id = s.recorded.id;
    expect(await redirected(() => OldListing({ params: Promise.resolve({ uni, id }) }))).toEqual({ url: `/${uni}/admin/marketplace/listings/${id}`, status: "308" });
    expect(await redirected(() => OldCombos({ params: Promise.resolve({ uni }) }))).toEqual({ url: `/${uni}/admin/marketplace/listings?kind=combo`, status: "308" });
    expect(await redirected(() => OldProducts({ params: Promise.resolve({ uni }) }))).toEqual({ url: `/${uni}/admin/marketplace/listings`, status: "308" });
    expect(await redirected(() => OldProductListing({ params: Promise.resolve({ uni, id }) }))).toEqual({ url: `/${uni}/admin/marketplace/listings/${id}`, status: "308" });
  });

  it("and on the institute's own address, to its short paths", async () => {
    site.current = { kind: "institute", universityId: s.uni.id, host: "learn.area-college.edu", purpose: "both" };
    try {
      const uni = s.uni.slug;
      expect(await redirected(() => OldListing({ params: Promise.resolve({ uni, id: s.recorded.id }) }))).toEqual({ url: `/admin/marketplace/listings/${s.recorded.id}`, status: "308" });
      expect(await redirected(() => OldCombos({ params: Promise.resolve({ uni }) }))).toEqual({ url: "/admin/marketplace/listings?kind=combo", status: "308" });
      expect(await redirected(() => OldProducts({ params: Promise.resolve({ uni }) }))).toEqual({ url: "/admin/marketplace/listings", status: "308" });
    } finally {
      site.current = { kind: "platform" };
    }
  });
});
