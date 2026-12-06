/**
 * Old addresses (admin redesign 4.15, part 12 a-c): every page that moved lands on its new home,
 * for good (308), on Zinny's address and on an institute's own address with its short paths.
 */
import { describe, expect, it, vi } from "vitest";

// Which address the request came to: Zinny's own, or an institute's own (short paths).
const site = vi.hoisted(() => ({ current: { kind: "platform" } as { kind: "platform" } | { kind: "institute"; universityId: string; host: string; purpose: "app" | "site" | "both" } }));
vi.mock("@/server/site/context", async (original) => {
  const o = await original<typeof import("@/server/site/context")>();
  return { ...o, hrefs: async (slug: string) => o.hrefsFor(site.current, slug) };
});

const { default: OldArrivals } = await import("@/app/[uni]/admin/arrivals/page");
const { default: OldJoinRequests } = await import("@/app/[uni]/admin/users/requests/page");
const { default: OldPeopleList } = await import("@/app/[uni]/admin/users/[group]/page");
const { default: OldEnquiries } = await import("@/app/[uni]/admin/website/sections/enquiries/page");
const { default: OldReports } = await import("@/app/[uni]/admin/finance/reports/page");
const { GET: oldReportDownload } = await import("@/app/[uni]/admin/finance/reports/download/route");
const { default: OldInvoiceSettings } = await import("@/app/[uni]/admin/finance/sales/settings/page");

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

const uni = "old-links-u";
const p = <T extends object>(extra: T = {} as T) => ({ params: Promise.resolve({ uni, ...extra }) });
const sp = (q: Record<string, string>) => ({ searchParams: Promise.resolve(q) });

async function all(prefix: string) {
  expect(await redirected(() => OldArrivals(p()))).toEqual({ url: `${prefix}/admin/users/admissions?queue=paid`, status: "308" });
  expect(await redirected(() => OldJoinRequests(p()))).toEqual({ url: `${prefix}/admin/users/admissions?queue=join`, status: "308" });
  expect(await redirected(() => OldPeopleList(p({ group: "administration" })))).toEqual({ url: `${prefix}/admin/users/staff?group=admin`, status: "308" });
  expect(await redirected(() => OldPeopleList(p({ group: "teaching" })))).toEqual({ url: `${prefix}/admin/users/staff?group=teaching`, status: "308" });
  expect(await redirected(() => OldEnquiries({ ...p(), ...sp({ show: "contacted", who: "me" }) }))).toEqual({ url: `${prefix}/admin/users/admissions?queue=enquiries&show=contacted&who=me`, status: "308" });
  expect(await redirected(() => OldReports({ ...p(), ...sp({ report: "fees", range: "month" }) }))).toEqual({ url: `${prefix}/admin/insights/reports?report=fees&range=month`, status: "308" });
  expect(await redirected(() => OldInvoiceSettings(p()))).toEqual({ url: `${prefix}/admin/settings/invoices`, status: "308" });
  const res = await oldReportDownload(new (await import("next/server")).NextRequest(`https://zinny.test/${uni}/admin/finance/reports/download?report=fees&format=csv`), p());
  expect(res.status).toBe(308);
  expect(new URL(res.headers.get("location")!).pathname + new URL(res.headers.get("location")!).search).toBe(`${prefix}/admin/insights/reports/download?report=fees&format=csv`);
}

describe("old People, Finance and Settings addresses", () => {
  it("redirect for good to their new homes on Zinny's address", async () => {
    await all(`/${uni}`);
  });

  it("and on the institute's own address, to its short paths", async () => {
    site.current = { kind: "institute", universityId: "00000000-0000-4000-8000-000000000000", host: "learn.old-links.edu", purpose: "both" };
    try {
      await all("");
    } finally {
      site.current = { kind: "platform" };
    }
  });

  it("send an unknown people list to not found, not to Staff", async () => {
    expect(await redirected(() => OldPeopleList(p({ group: "nobody" })))).toMatchObject({ url: undefined });
  });
});
