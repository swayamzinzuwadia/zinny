/**
 * Numbers, money, dates and times read the same on every screen (section 6.11 of
 * docs/v2/admin-redesign.md), with the exact strings section 6.13 names.
 */
import { describe, expect, it } from "vitest";
import {
  EN_DASH,
  MINUS,
  formatCount,
  formatDate,
  formatDateTime,
  formatMoney,
  formatPercent,
  formatRange,
  formatRelative,
  formatTime,
  todayIn,
} from "@/components/format";

describe("the strings the redesign names", () => {
  it("writes them exactly", () => {
    expect(formatMoney(1_234_567_00)).toBe("₹12,34,567");
    expect(formatMoney(48_621_64, { paise: true })).toBe("₹48,621.64");
    expect(formatDate("2026-12-07")).toBe("7 Dec 2026");
    expect(formatTime("09:30")).toBe("9:30 am");
    expect(formatRange("09:00", "11:00")).toBe("9–11 am");
    expect(formatMoney(-1_200_00)).toBe("−₹1,200");
  });

  it("uses a real minus sign and an en dash", () => {
    expect(formatMoney(-1_200_00).startsWith(MINUS)).toBe(true);
    expect(MINUS).toBe("−");
    expect(formatRange("09:00", "11:00")).toContain(EN_DASH);
    expect(EN_DASH).toBe("–");
  });
});

describe("formatMoney", () => {
  it("groups in lakhs and crores", () => {
    expect(formatMoney(0)).toBe("₹0");
    expect(formatMoney(99_00)).toBe("₹99");
    expect(formatMoney(1_000_00)).toBe("₹1,000");
    expect(formatMoney(1_00_000_00)).toBe("₹1,00,000");
    expect(formatMoney(12_34_56_789_00)).toBe("₹12,34,56,789");
  });

  it("rounds to whole rupees, half away from zero", () => {
    expect(formatMoney(48_621_64)).toBe("₹48,622");
    expect(formatMoney(1_49)).toBe("₹1");
    expect(formatMoney(1_50)).toBe("₹2");
    expect(formatMoney(-1_50)).toBe("−₹2");
  });

  it("never shows minus zero", () => {
    expect(formatMoney(-40)).toBe("₹0");
    expect(formatMoney(-0)).toBe("₹0");
    expect(formatMoney(-0, { paise: true })).toBe("₹0.00");
  });

  it("keeps the paise when asked, always two places", () => {
    expect(formatMoney(12_000_00, { paise: true })).toBe("₹12,000.00");
    expect(formatMoney(5, { paise: true })).toBe("₹0.05");
    expect(formatMoney(-48_621_64, { paise: true })).toBe("−₹48,621.64");
    expect(formatMoney(1_23_45_678_90, { paise: true })).toBe("₹1,23,45,678.90");
  });

  it("shows a dash for something that isn't a number", () => {
    expect(formatMoney(Number.NaN)).toBe("—");
    expect(formatMoney(Number.POSITIVE_INFINITY)).toBe("—");
  });
});

describe("formatCount and formatPercent", () => {
  it("counts with Indian grouping", () => {
    expect(formatCount(0)).toBe("0");
    expect(formatCount(1_234)).toBe("1,234");
    expect(formatCount(1_234_567)).toBe("12,34,567");
    expect(formatCount(-12)).toBe("−12");
    expect(formatCount(2.6)).toBe("3");
    expect(formatCount(Number.NaN)).toBe("—");
  });

  it("writes whole percentages, with one decimal below 10%", () => {
    expect(formatPercent(0.82)).toBe("82%");
    expect(formatPercent(0.825)).toBe("83%");
    expect(formatPercent(0.082)).toBe("8.2%");
    expect(formatPercent(0.05)).toBe("5%");
    expect(formatPercent(0.0999)).toBe("10%");
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(1)).toBe("100%");
    expect(formatPercent(-0.25)).toBe("−25%");
    expect(formatPercent(3, { of: 13 })).toBe("23%");
    expect(formatPercent(1, { of: 0 })).toBe("—");
  });
});

describe("formatDate", () => {
  const now = new Date("2026-12-05T10:30:00+05:30");

  it("never writes a date in numbers only", () => {
    expect(formatDate("2026-01-01")).toBe("1 Jan 2026");
    expect(formatDate("2026-09-30")).toBe("30 Sep 2026");
    expect(formatDate("2027-02-28")).toBe("28 Feb 2027");
  });

  it("drops the year within the current year when asked", () => {
    expect(formatDate("2026-12-07", { year: "auto", now })).toBe("7 Dec");
    expect(formatDate("2027-01-04", { year: "auto", now })).toBe("4 Jan 2027");
    expect(formatDate("2025-12-07", { year: "auto", now })).toBe("7 Dec 2025");
    expect(formatDate("2026-12-07", { year: false })).toBe("7 Dec");
  });

  it("writes the long form for boards", () => {
    expect(formatDate("2026-12-05", { style: "long" })).toBe("Saturday, 5 December");
    expect(formatDate("2026-12-07", { style: "long" })).toBe("Monday, 7 December");
    expect(formatDate("2027-01-01", { style: "long", year: true })).toBe("Friday, 1 January 2027");
    expect(formatDate("2027-01-01", { style: "long", year: "auto", now })).toBe("Friday, 1 January 2027");
  });

  it("reads a moment on the institute's day", () => {
    // 8 pm in London on 4 December is 1:30 am on 5 December in India.
    const at = new Date("2026-12-04T20:00:00Z");
    expect(formatDate(at)).toBe("5 Dec 2026");
    expect(formatDate(at, { timeZone: "Asia/Kolkata" })).toBe("5 Dec 2026");
    expect(formatDate(at, { timeZone: "Europe/London" })).toBe("4 Dec 2026");
    expect(formatDate(at, { timeZone: "America/New_York" })).toBe("4 Dec 2026");
  });

  it("knows the year from the institute's clock, not the server's", () => {
    // 31 Dec 2026, 8 pm in London is already 2027 in India.
    const newYear = new Date("2026-12-31T20:00:00Z");
    expect(formatDate("2027-01-01", { year: "auto", now: newYear, timeZone: "Asia/Kolkata" })).toBe("1 Jan");
    expect(formatDate("2027-01-01", { year: "auto", now: newYear, timeZone: "Europe/London" })).toBe("1 Jan 2027");
  });

  it("is empty for nothing, and for a date that doesn't exist", () => {
    expect(formatDate("")).toBe("");
    expect(formatDate(null)).toBe("");
    expect(formatDate(undefined)).toBe("");
    expect(formatDate("2026-02-30")).toBe("");
    expect(formatDate("not a date")).toBe("");
    expect(formatDate(new Date("nonsense"))).toBe("");
  });

  it("reads the date part of a longer value", () => {
    expect(formatDate("2026-12-07T18:30")).toBe("7 Dec 2026");
  });
});

describe("formatTime and formatRange", () => {
  it.each([
    ["00:00", "12 am"],
    ["00:05", "12:05 am"],
    ["09:00", "9 am"],
    ["09:30", "9:30 am"],
    ["12:00", "12 pm"],
    ["12:30", "12:30 pm"],
    ["14:30", "2:30 pm"],
    ["23:55", "11:55 pm"],
    ["09:30:00", "9:30 am"],
    ["9:05", "9:05 am"],
  ])("writes %s as %s", (value, shown) => {
    expect(formatTime(value)).toBe(shown);
  });

  it("is empty for nothing or nonsense", () => {
    expect(formatTime("")).toBe("");
    expect(formatTime(null)).toBe("");
    expect(formatTime("25:00")).toBe("");
    expect(formatTime("9.30")).toBe("");
  });

  it("reads a moment in the institute's time zone", () => {
    const at = new Date("2026-12-05T04:00:00Z");
    expect(formatTime(at)).toBe("9:30 am");
    expect(formatTime(at, { timeZone: "Europe/London" })).toBe("4 am");
    expect(formatTime("2026-12-07T18:30")).toBe("6:30 pm");
  });

  it("names the period once when both ends share it", () => {
    expect(formatRange("09:00", "11:00")).toBe("9–11 am");
    expect(formatRange("09:30", "11:00")).toBe("9:30–11 am");
    expect(formatRange("19:00", "21:00")).toBe("7–9 pm");
    expect(formatRange("12:00", "13:30")).toBe("12–1:30 pm");
  });

  it("names both periods across noon", () => {
    expect(formatRange("11:00", "13:00")).toBe("11 am–1 pm");
    expect(formatRange("10:00", "13:00")).toBe("10 am–1 pm");
    expect(formatRange("11:30", "12:15")).toBe("11:30 am–12:15 pm");
  });

  it("shows the one end it has", () => {
    expect(formatRange("09:00", null)).toBe("9 am");
    expect(formatRange("", "17:00")).toBe("5 pm");
    expect(formatRange(null, undefined)).toBe("");
  });

  it("ranges moments in the institute's time zone", () => {
    expect(formatRange(new Date("2026-12-05T03:30:00Z"), new Date("2026-12-05T05:30:00Z"))).toBe("9–11 am");
  });
});

describe("formatRelative", () => {
  const now = new Date("2026-12-05T10:30:00+05:30");
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const MIN = 60_000;
  const HOUR = 60 * MIN;

  it("says how long ago within a day", () => {
    expect(formatRelative(ago(20_000), { now })).toBe("just now");
    expect(formatRelative(ago(5 * MIN), { now })).toBe("5 min ago");
    expect(formatRelative(ago(59 * MIN), { now })).toBe("59 min ago");
    expect(formatRelative(ago(2 * HOUR), { now })).toBe("2 h ago");
    expect(formatRelative(ago(2 * HOUR + 40 * MIN), { now })).toBe("2 h ago");
    expect(formatRelative(ago(24 * HOUR - MIN), { now })).toBe("23 h ago");
  });

  it("gives the date from a day back, without the year in the current year", () => {
    expect(formatRelative(ago(24 * HOUR), { now })).toBe("4 Dec");
    expect(formatRelative(ago(3 * 24 * HOUR), { now })).toBe("2 Dec");
    expect(formatRelative(new Date("2025-11-20T10:00:00+05:30"), { now })).toBe("20 Nov 2025");
  });

  it("counts forward for a moment later today", () => {
    expect(formatRelative(new Date(now.getTime() + 30_000), { now })).toBe("just now");
    expect(formatRelative(new Date(now.getTime() + 45 * MIN), { now })).toBe("in 45 min");
    expect(formatRelative(new Date(now.getTime() + 3 * HOUR), { now })).toBe("in 3 h");
    expect(formatRelative(new Date(now.getTime() + 2 * 24 * HOUR), { now })).toBe("7 Dec");
  });

  it("is empty without a moment", () => {
    expect(formatRelative(null, { now })).toBe("");
    expect(formatRelative(new Date("nonsense"), { now })).toBe("");
  });

  it("puts the full date and time in the tooltip text", () => {
    expect(formatDateTime(now)).toBe("5 Dec 2026, 10:30 am");
    expect(formatDateTime(now, { timeZone: "Europe/London" })).toBe("5 Dec 2026, 5 am");
    expect(formatDateTime(null)).toBe("");
  });
});

describe("todayIn", () => {
  it("is the institute's own today", () => {
    const at = new Date("2026-12-04T20:00:00Z");
    expect(todayIn("Asia/Kolkata", at)).toBe("2026-12-05");
    expect(todayIn("Europe/London", at)).toBe("2026-12-04");
  });

  it("reads a time zone it doesn't know as India time, rather than failing the page", () => {
    const at = new Date("2026-12-04T20:00:00Z");
    expect(todayIn("Not/AZone", at)).toBe("2026-12-05");
    expect(formatDate(at, { timeZone: "Not/AZone" })).toBe("5 Dec 2026");
    expect(formatTime(at, { timeZone: "" })).toBe("1:30 am");
  });
});
