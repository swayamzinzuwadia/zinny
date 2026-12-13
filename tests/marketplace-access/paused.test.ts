/**
 * While Zinny has paused a seller (admin redesign, part 1, spec 3.4): buyers keep what they
 * bought and checkouts already started complete; the seller can't put anything new on sale,
 * but may still edit listings and codes, pause and remove. A seller that isn't approved can't
 * list at all, and a live batch also needs Zinny to allow live seats.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { orders } from "@/db/schema";
import { confirmPayment, setMarketplaceAccess } from "@/server/core";
import { createBatch } from "@/server/services/batches";
import { createCourse } from "@/server/services/courses";
import {
  createBatchListing,
  createCode,
  createCombo,
  createListing,
  getListing,
  removeBatchListing,
  setCodeStatus,
  setListingStatus,
  updateListing,
} from "@/modules/marketplace/listings";
import { hasLiveSeat, myLibrary, startPurchase } from "@/modules/marketplace/service";
import { person, slots, uniqueCode, WEEKDAYS } from "../fixtures";
import { addVideo, learner, setSeller, shop } from "./helpers";

afterAll(closeDb);

type Shop = Awaited<ReturnType<typeof shop>>;
let s: Shop;
let zara: Awaited<ReturnType<Awaited<ReturnType<typeof person>>["actor"]>>;

beforeAll(async () => {
  s = await shop("Paused College");
  zara = await (await person("Zara Zinny", "super_admin", {})).actor();
});

let unlisted: { id: string } | null = null;

/** A second course with a ready video lesson and no listing yet: its whole recordings could be sold. */
async function wholeCourse() {
  if (!unlisted) {
    unlisted = await createCourse(s.hod, { departmentId: s.dept.id, title: `Statistics ${uniqueCode()}`, pricePaise: 0 });
    await addVideo(s.uni.id, unlisted.id, "Averages");
  }
  return unlisted;
}

async function pay(orderId: string) {
  const [order] = await systemDb().select().from(orders).where(eq(orders.id, orderId));
  await confirmPayment(order.universityId, { orderId, gatewayPaymentId: `pay_${orderId.slice(0, 8)}` });
}

describe("buyers while the seller is paused", () => {
  it("keep their library, and a checkout started before the pause completes", async () => {
    await setSeller(s.uni.id, "approved");
    // One learner bought the recordings while the institute was selling.
    const owner = await learner("owner");
    await pay((await startPurchase(owner, s.recorded.id)).orderId);
    // Another started paying for a live seat; then Zinny paused the institute.
    const payer = await learner("payer");
    const started = await startPurchase(payer, s.live.id);
    await setMarketplaceAccess(zara, s.uni.id, { from: "approved", to: "paused", note: "Buyers report missing lessons." });

    expect((await myLibrary(owner)).map((i) => i.listingId)).toEqual([s.recorded.id]);
    await pay(started.orderId);
    const [order] = await systemDb().select().from(orders).where(eq(orders.id, started.orderId));
    expect(order.status).toBe("paid");
    expect((await myLibrary(payer)).map((i) => i.listingId)).toEqual([s.live.id]);
    expect(await hasLiveSeat(payer, s.uni.id)).toBe(true);
    // But nobody can start a new checkout.
    await expect(startPurchase(await learner("late"), s.recorded.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe("the seller while paused", () => {
  beforeAll(async () => {
    await setSeller(s.uni.id, "paused", { note: "Buyers report missing lessons." });
  });

  it("can't put anything new on sale: a listing, a live batch, a combo, or one put back on sale", async () => {
    const other = await addVideo(s.uni.id, s.course.id, "Lecture two");
    await expect(createListing(s.hod, { kind: "lecture", sourceId: other.id, title: "Lecture two", description: "", pricePaise: 20_000 })).rejects.toMatchObject({
      status: 409,
      code: "selling_paused",
    });
    const batch = await createBatch(s.hod, {
      courseId: s.course.id,
      name: `Evening ${uniqueCode()}`,
      startDate: "2030-11-04",
      endDate: "2031-01-31",
      seatLimit: 20,
      slots: slots(WEEKDAYS, "18:00", "20:00"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    });
    await expect(createBatchListing(s.hod, { batchId: batch.id, description: "", pricePaise: 300_000 })).rejects.toMatchObject({ status: 409, code: "selling_paused" });
    const second = await createCourse(s.hod, { departmentId: s.dept.id, title: `SQL ${uniqueCode()}`, pricePaise: 0 });
    await addVideo(s.uni.id, second.id, "Joins");
    await expect(createCombo(s.hod, { courseIds: [s.course.id, second.id], title: "Data and SQL", description: "", pricePaise: 100_000 })).rejects.toMatchObject({
      status: 409,
      code: "selling_paused",
    });

    await setListingStatus(s.hod, s.recorded.id, "paused");
    await expect(setListingStatus(s.hod, s.recorded.id, "live")).rejects.toMatchObject({ status: 409, code: "selling_paused" });
  });

  it("can't put a whole course's recordings on sale either (the course's Publish on the marketplace)", async () => {
    const course = await wholeCourse();
    await expect(createListing(s.hod, { kind: "course", sourceId: course.id, title: "Statistics, recorded", description: "", pricePaise: 50_000 })).rejects.toMatchObject({
      status: 409,
      code: "selling_paused",
    });
  });

  it("can still edit listings and codes, pause, and remove a live batch", async () => {
    await expect(updateListing(s.hod, s.recorded.id, { title: "Data Analytics, every lesson", description: "Fixed.", pricePaise: 120_000 })).resolves.toBeUndefined();
    const code = await createCode(s.hod, { code: `FIX${uniqueCode("")}`, kind: "amount", value: 10_000, listingId: s.recorded.id });
    await expect(setCodeStatus(s.hod, code.id, "paused")).resolves.toBeUndefined();
    await expect(setCodeStatus(s.hod, code.id, "active")).resolves.toBeUndefined();
    await expect(setListingStatus(s.hod, s.recorded.id, "paused")).resolves.toBeUndefined();
    await expect(removeBatchListing(s.hod, s.live.id)).resolves.toBeUndefined();
  });
});

describe("the seller in other states", () => {
  it("can't list at all unless approved, whatever its role allows", async () => {
    const course = await wholeCourse();
    for (const state of ["off", "applied", "declined"] as const) {
      await setSeller(s.uni.id, state);
      const lesson = await addVideo(s.uni.id, s.course.id, `Lecture ${state}`);
      await expect(createListing(s.admin, { kind: "lecture", sourceId: lesson.id, title: `Lecture ${state}`, description: "", pricePaise: 20_000 }), state).rejects.toMatchObject({
        status: 409,
        code: "not_selling",
      });
      // A whole course's recordings too.
      await expect(createListing(s.admin, { kind: "course", sourceId: course.id, title: "Statistics, recorded", description: "", pricePaise: 50_000 }), state).rejects.toMatchObject({
        status: 409,
        code: "not_selling",
      });
    }
    await setSeller(s.uni.id, "approved");
    await expect(createListing(s.admin, { kind: "course", sourceId: course.id, title: "Statistics, recorded", description: "", pricePaise: 50_000 })).resolves.toMatchObject({ kind: "course" });
  });

  it("can't put a live batch back on sale while live seats aren't allowed, and can once they are", async () => {
    await setSeller(s.uni.id, "approved");
    const batch = await createBatch(s.hod, {
      courseId: s.course.id,
      name: `Saturday afternoon ${uniqueCode()}`,
      startDate: "2030-11-09",
      endDate: "2031-01-31",
      seatLimit: 20,
      slots: slots([6], "15:00", "17:00"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    });
    const listing = await createBatchListing(s.hod, { batchId: batch.id, description: "", pricePaise: 300_000 });
    await setListingStatus(s.hod, listing.id, "paused");
    await setSeller(s.uni.id, "approved", { liveAllowed: false });
    await expect(setListingStatus(s.hod, listing.id, "live")).rejects.toMatchObject({ status: 409, code: "live_not_allowed" });
    expect((await getListing(s.hod, listing.id)).status).toBe("paused");
    await setSeller(s.uni.id, "approved", { liveAllowed: true });
    await expect(setListingStatus(s.hod, listing.id, "live")).resolves.toBeUndefined();
    expect((await getListing(s.hod, listing.id)).status).toBe("live");
  });

  it("needs live seats allowed for a live batch, but not for recordings", async () => {
    await setSeller(s.uni.id, "approved", { liveAllowed: false });
    const batch = await createBatch(s.hod, {
      courseId: s.course.id,
      name: `Weekend ${uniqueCode()}`,
      startDate: "2030-11-09",
      endDate: "2031-01-31",
      seatLimit: 20,
      slots: slots([6], "10:00", "13:00"),
      faculty: [{ userId: s.facultyUserId, role: "permanent_faculty" }],
    });
    await expect(createBatchListing(s.hod, { batchId: batch.id, description: "", pricePaise: 300_000 })).rejects.toMatchObject({ status: 409, code: "live_not_allowed" });
    const lesson = await addVideo(s.uni.id, s.course.id, "Lecture live off");
    await expect(createListing(s.hod, { kind: "lecture", sourceId: lesson.id, title: "Lecture live off", description: "", pricePaise: 20_000 })).resolves.toMatchObject({ kind: "lecture" });
    await setSeller(s.uni.id, "approved");
    await expect(createBatchListing(s.hod, { batchId: batch.id, description: "", pricePaise: 300_000 })).resolves.toMatchObject({ kind: "batch" });
  });

  it("checks the permission before the seller state: a faculty member is refused either way", async () => {
    await setSeller(s.uni.id, "off");
    const faculty = await (await person("Faculty Farah", "permanent_faculty", { universityId: s.uni.id, departmentId: s.dept.id })).actor();
    const lesson = await addVideo(s.uni.id, s.course.id, "Lecture by faculty");
    await expect(createListing(faculty, { kind: "lecture", sourceId: lesson.id, title: "Lecture", description: "", pricePaise: 20_000 })).rejects.toMatchObject({ status: 403 });
    await setSeller(s.uni.id, "approved");
  });
});
