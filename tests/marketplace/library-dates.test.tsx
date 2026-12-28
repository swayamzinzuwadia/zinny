/**
 * My library says the day a course was bought in the time zone of the institute that sold
 * it, the same day its invoice carries: bought at 3 pm on 31 Dec in New York is "31 Dec",
 * not 1 Jan as it would be in India.
 */
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LibraryCard, LiveLibraryCard } from "@/modules/marketplace/components/library";
import type { LibraryItem } from "@/modules/marketplace/service";

vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {}, refresh: () => {}, back: () => {}, forward: () => {} }),
}));

const html = (node: ReactElement) => renderToStaticMarkup(node);

// 8 pm UTC on 31 Dec 2026: 3 pm that day in New York, 1:30 am on 1 Jan 2027 in India.
const LATE = new Date("2026-12-31T20:00:00Z");

const item = (over: Partial<LibraryItem> = {}): LibraryItem => ({
  orderId: "0b8f3c8e-6f0a-4c56-9a53-1f1d5f0a7b11",
  listingId: "5d0f0a6e-2a4e-4f57-8d2b-2f6f3b1c9a22",
  lessons: 12,
  kind: "course",
  title: "Data Analytics, recorded",
  institute: "Hudson Institute",
  instituteSlug: "hudson",
  enrolmentId: "7c1a9d2e-3b5f-4e68-9c3d-3a7a4c2d8b33",
  completed: false,
  percent: 40,
  boughtAt: LATE,
  timezone: "America/New_York",
  invoiceId: null,
  live: null,
  ...over,
});

const seat: NonNullable<LibraryItem["live"]> = {
  batchId: "9e2b0c3f-4d6a-4f79-8e4f-4b8b5d3e9c44",
  batchName: "Evening batch",
  startDate: "2027-01-04",
  endDate: "2027-03-26",
  today: "2026-12-31",
  timezone: "America/New_York",
  slots: [{ weekday: 1, startTime: "18:00", endTime: "19:30" }],
  timings: "Mon, 6 pm to 7:30 pm",
  classes: 12,
  classesLeft: 12,
  nextClass: { date: "2027-01-04", startTime: "18:00", endTime: "19:30" },
  faculty: ["Asha Rao"],
  seatLimit: 30,
  seatsLeft: 12,
  joinOpen: false,
};

describe("the day a course was bought", () => {
  it("is read in the selling institute's time zone on a recorded course", () => {
    const card = html(<LibraryCard item={item()} />);
    expect(card).toContain("Bought 31 Dec 2026");
    expect(card).not.toContain("1 Jan 2027");
  });

  it("is read in the selling institute's time zone on a seat in a live batch", () => {
    const card = html(<LiveLibraryCard item={{ ...item({ kind: "batch" }), live: seat }} />);
    expect(card).toContain("Bought 31 Dec 2026");
  });

  it("stays the Indian day for an institute in India", () => {
    expect(html(<LibraryCard item={item({ timezone: "Asia/Kolkata" })} />)).toContain("Bought 1 Jan 2027");
  });
});
