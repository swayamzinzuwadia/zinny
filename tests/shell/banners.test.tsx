/**
 * The adminBanners slot in the shell (admin redesign 4.2, part 5): the licence banner shows in
 * full on Home and Settings › Plan and usage only; in the licence's last 7 days a bar shows on
 * every other page; otherwise nothing there. The layout draws each banner once, with both its
 * forms; the browser picks the one for the page on screen (tests/shell/banner-place.test.tsx).
 * A bar hidden for a day is left out by the server, so it never flashes on a page load.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { isValidElement, type ReactElement } from "react";
import { closeDb, systemDb } from "@/db/client";
import type { AdminBannerProps } from "@/contracts/module";
import { PlacedBanner } from "@/components/app-shell/banners";
import { DismissibleBar } from "@/components/app-shell/bars";
import { barCookie, onPages, PLAN_PAGES } from "@/components/app-shell/placement";
import { adminBanners } from "@/server/registry";
import { todayIn } from "@/server/lib/dates";
import { addDays } from "@/modules/live-classes/time";
import { LicenceBannerSlot } from "@/modules/zinny-team-panel/components/licence-banner";
import { platLicences } from "@/modules/zinny-team-panel/schema";
import { adminRel } from "@/app/[uni]/admin/banners";
import { makeUniversity, person } from "../fixtures";

/** The cookies the request carries: a bar hidden for a day sets its cookie. */
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }) }));

afterAll(() => closeDb());

describe("which page a banner is on", () => {
  it("reads the page below /admin from the path asked for, on either address", () => {
    expect(adminRel("/demo/admin", "demo")).toBe("");
    expect(adminRel("/demo/admin/users/students?view=website", "demo")).toBe("/users/students");
    expect(adminRel("/admin/settings/seats", "demo")).toBe("/settings/seats");
    expect(adminRel("/demo/learn", "demo")).toBeNull();
    expect(adminRel(null, "demo")).toBeNull();
  });

  it("shows the full banners on Home and Plan and usage only", () => {
    expect(onPages("", PLAN_PAGES)).toBe(true);
    expect(onPages("/settings/seats", PLAN_PAGES)).toBe(true);
    expect(onPages("/settings/seats/history", PLAN_PAGES)).toBe(true);
    expect(onPages("/settings", PLAN_PAGES)).toBe(false);
    expect(onPages("/settings/seatsx", PLAN_PAGES)).toBe(false);
    expect(onPages("/users/students", PLAN_PAGES)).toBe(false);
  });

  it("are placed everywhere, so each decides from the page; the layout draws every one in reach", () => {
    const keys = (area?: Parameters<typeof adminBanners>[2]) => adminBanners(admin, uni.id, area).map((b) => b.key);
    expect(keys("people")).toEqual(["licence", "trial"]);
    expect(keys("home")).toEqual(["licence", "trial"]);
    expect(keys()).toEqual(["licence", "trial"]);
  });
});

let uni: Awaited<ReturnType<typeof makeUniversity>>;
let admin: Awaited<ReturnType<Awaited<ReturnType<typeof person>>["actor"]>>;

beforeAll(async () => {
  uni = await makeUniversity("Banner Institute");
  admin = await (await person("Banner Admin", "institute_admin", { universityId: uni.id })).actor();
});

async function licenceEndsIn(days: number) {
  const today = todayIn(uni.timezone);
  await systemDb().delete(platLicences).where(eq(platLicences.universityId, uni.id));
  await systemDb()
    .insert(platLicences)
    .values({ universityId: uni.id, plan: "standard", studentCap: 100, staffCap: 10, startDate: addDays(today, -300), endDate: addDays(today, days) });
}

const props = (area: AdminBannerProps["area"], path: string): AdminBannerProps => ({
  uni: uni.slug,
  href: (p) => `/${uni.slug}${p}`,
  actor: admin,
  university: { ...uni, branding: {} },
  area,
  path,
  today: todayIn(uni.timezone),
});
const kind = (node: unknown) => (!isValidElement(node) ? null : (node as ReactElement).type === DismissibleBar ? "bar" : (node as ReactElement<{ className?: string }>).props.className === "shell-banner" ? "banner" : "other");
/** The two forms a banner sends down: its full banner (Home, Plan and usage) and its bar (every other page). */
async function forms(area: AdminBannerProps["area"], path: string) {
  const node = await LicenceBannerSlot(props(area, path));
  if (node === null) return null;
  expect(isValidElement(node) && node.type === PlacedBanner).toBe(true);
  const p = (node as ReactElement<{ full: unknown; bar: unknown; fullOn: readonly string[] }>).props;
  expect(p.fullOn).toEqual(PLAN_PAGES);
  return { full: kind(p.full), bar: kind(p.bar) };
}

describe("the licence banner", () => {
  it("in its last 7 days: in full on Home and Plan and usage, as a bar everywhere else, whatever page drew it", async () => {
    await licenceEndsIn(5);
    expect(await forms("home", "/admin")).toEqual({ full: "banner", bar: "bar" });
    expect(await forms("people", "/admin/users/students")).toEqual({ full: "banner", bar: "bar" });
  });

  it("earlier in its last 30 days: on Home and Plan and usage only", async () => {
    await licenceEndsIn(20);
    expect(await forms("home", "/admin")).toEqual({ full: "banner", bar: null });
  });

  it("after it ends: still a bar on every other page", async () => {
    await licenceEndsIn(-2);
    expect(await forms("courses", "/admin/products/courses")).toEqual({ full: "banner", bar: "bar" });
  });

  it("nothing while the licence has long to run", async () => {
    await licenceEndsIn(200);
    expect(await LicenceBannerSlot(props("home", "/admin"))).toBeNull();
  });

  it("a bar hidden for a day is never drawn by the server (no flash on a page load); the full banner stays", async () => {
    await licenceEndsIn(5);
    jar.set(barCookie(`zinny-licence-bar-${uni.id}`), "1");
    try {
      expect(await forms("people", "/admin/users/students")).toEqual({ full: "banner", bar: null });
    } finally {
      jar.clear();
    }
    expect(await forms("people", "/admin/users/students")).toEqual({ full: "banner", bar: "bar" });
  });
});
