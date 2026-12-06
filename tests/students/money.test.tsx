/**
 * Money on the students list and a student's page is in whole rupees (section 6.11 of the admin
 * redesign): paise belong only on invoices, receipts, order sheets and payment forms. Part 3b
 * kept "₹3,540.50 due" on the list's fee pill.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FeePill, rupees } from "@/app/[uni]/admin/users/students/parts";
import type { StudentFeeState } from "@/modules/payments/fees";

const fee = (over: Partial<StudentFeeState>): StudentFeeState => ({
  userId: "u1",
  duePaise: 0,
  dueDate: null,
  paidPaise: 0,
  upcomingPaise: 0,
  nextDueDate: null,
  ...over,
});

describe("students' money", () => {
  it("is whole rupees with Indian grouping, never paise", () => {
    expect(rupees(354050)).toBe("₹3,541");
    expect(rupees(354000)).toBe("₹3,540");
    expect(rupees(12345678)).toBe("₹1,23,457");
    expect(rupees(0)).toBe("₹0");
  });

  it("reads so on the list's fee pill: what is due and by when, or what is still to come", () => {
    expect(renderToStaticMarkup(<FeePill fee={fee({ duePaise: 354050, dueDate: "2026-12-07" })} />)).toContain("₹3,541 due 7 Dec");
    const toCome = renderToStaticMarkup(<FeePill fee={fee({ upcomingPaise: 1200050, nextDueDate: null })} />);
    expect(toCome).toContain("₹12,001 to come");
    expect(toCome).not.toMatch(/₹[\d,]+\.\d{2}/);
  });
});
