/**
 * The privacy screens show dates in the institute's own time zone: a request sent late on
 * 31 Dec in New York is "31 Dec", not the next day as it would be in India. Zinny's own
 * pages, which pass no time zone, keep Indian time.
 */
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { FormAction } from "@/components/forms";
import { MyPrivacy, type MyPrivacyProps } from "@/modules/privacy/components/my-privacy";
import { RequestQueue } from "@/modules/privacy/components/request-queue";
import type { HandledRequest } from "@/modules/privacy/services/requests";

vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {}, refresh: () => {}, back: () => {}, forward: () => {} }),
}));

const html = (node: ReactElement) => renderToStaticMarkup(node);
const noop: FormAction = async () => null;

// 8 pm UTC on 31 Dec 2026: 3 pm that day in New York, 1:30 am on 1 Jan 2027 in India.
const LATE = new Date("2026-12-31T20:00:00Z");

const request = (over: Partial<HandledRequest> = {}): HandledRequest => ({
  id: "0b8f3c8e-6f0a-4c56-9a53-1f1d5f0a7b11",
  universityId: "5d0f0a6e-2a4e-4f57-8d2b-2f6f3b1c9a22",
  userId: "7c1a9d2e-3b5f-4e68-9c3d-3a7a4c2d8b33",
  kind: "correction",
  status: "completed",
  details: "My surname is spelt wrong.",
  data: {},
  dueOn: "2027-03-31",
  response: "Corrected.",
  handledBy: null,
  closedAt: LATE,
  createdAt: LATE,
  person: { name: "Nina Learner", email: "nina@example.edu" },
  institute: null,
  ...over,
});

describe("the request queue", () => {
  const queue = (timeZone?: string) =>
    html(<RequestQueue rows={[request()]} today="2027-01-02" decide={noop} canDecide={() => true} {...(timeZone ? { timeZone } : {})} />);

  it("shows when a request was sent and closed in the institute's time zone", () => {
    const page = queue("America/New_York");
    expect(page).toContain("sent 31 Dec 2026");
    expect(page).toContain("Closed 31 Dec 2026");
    expect(page).not.toContain("1 Jan 2027");
  });

  it("keeps Indian time on Zinny's own page, which names no institute", () => {
    const page = queue();
    expect(page).toContain("sent 1 Jan 2027");
    expect(page).toContain("Closed 1 Jan 2027");
  });

  it("shows a due date as the day it is, whatever the time zone", () => {
    const open = request({ status: "open", closedAt: null, dueOn: "2027-03-31" });
    for (const timeZone of ["America/New_York", "Pacific/Auckland", "Asia/Kolkata"]) {
      expect(html(<RequestQueue rows={[open]} today="2027-01-02" decide={noop} canDecide={() => true} timeZone={timeZone} />)).toContain("Due 31 Mar 2027");
    }
  });
});

describe("a person's privacy page", () => {
  const props = (over: Partial<MyPrivacyProps> = {}): MyPrivacyProps => ({
    scope: "institute",
    fiduciaryName: "Hudson Institute",
    consents: [],
    requests: [request({ status: "completed" })],
    minor: { minor: false },
    today: "2027-01-02",
    exportHref: "/hudson/profile/privacy/export",
    profileHref: "/hudson/profile",
    grievance: { name: "Grievance Officer", email: "privacy@example.edu", days: 7 },
    actions: { grant: noop, withdraw: noop, request: noop, age: noop, resend: noop },
    ...over,
  });

  it("shows their requests' dates in the institute's time zone", () => {
    const page = html(<MyPrivacy {...props({ timeZone: "America/New_York" })} />);
    expect(page).toContain("Sent 31 Dec 2026");
    expect(page).toContain("closed 31 Dec 2026");
    expect(page).not.toContain("1 Jan 2027");
  });

  it("keeps Indian time on Zinny's own privacy page", () => {
    const page = html(<MyPrivacy {...props({ scope: "zinny", fiduciaryName: "Zinny" })} />);
    expect(page).toContain("Sent 1 Jan 2027");
  });
});
