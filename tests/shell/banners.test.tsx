/**
 * The adminBanners slot in the shell (admin redesign 4.2, part 5): the licence banner shows in
 * full on Home and Settings › Plan and usage only; in the licence's last 7 days a bar shows on
 * every other page; otherwise nothing there. Each banner learns its page's area from the path.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { isValidElement, type ReactElement } from "react";
import { closeDb, systemDb } from "@/db/client";
import type { AdminBannerProps } from "@/contracts/module";
import { DismissibleBar } from "@/components/app-shell/bars";
import { adminBanners } from "@/server/registry";
import { todayIn } from "@/server/lib/dates";
import { addDays } from "@/modules/live-classes/time";
import { LicenceBannerSlot, onPlanPages } from "@/modules/zinny-team-panel/components/licence-banner";
import { platLicences } from "@/modules/zinny-team-panel/schema";
import { adminRel } from "@/app/[uni]/admin/banners";
import { makeUniversity, person } from "../fixtures";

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
    expect(onPlanPages("home", "/admin")).toBe(true);
    expect(onPlanPages("settings", "/admin/settings/seats")).toBe(true);
    expect(onPlanPages("settings", "/admin/settings")).toBe(false);
    expect(onPlanPages("people", "/admin/users/students")).toBe(false);
  });

  it("are placed everywhere, so each decides from the page", () => {
    const keys = (area: Parameters<typeof adminBanners>[2]) => adminBanners(admin, uni.id, area).map((b) => b.key);
    expect(keys("people")).toEqual(["licence", "trial"]);
    expect(keys("home")).toEqual(["licence", "trial"]);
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

describe("the licence banner", () => {
  it("in its last 7 days: in full on Home and Plan and usage, as a bar everywhere else", async () => {
    await licenceEndsIn(5);
    expect(kind(await LicenceBannerSlot(props("home", "/admin")))).toBe("banner");
    expect(kind(await LicenceBannerSlot(props("settings", "/admin/settings/seats")))).toBe("banner");
    expect(kind(await LicenceBannerSlot(props("people", "/admin/users/students")))).toBe("bar");
    expect(kind(await LicenceBannerSlot(props("settings", "/admin/settings")))).toBe("bar");
  });

  it("earlier in its last 30 days: on Home and Plan and usage only", async () => {
    await licenceEndsIn(20);
    expect(kind(await LicenceBannerSlot(props("home", "/admin")))).toBe("banner");
    expect(await LicenceBannerSlot(props("people", "/admin/users/students"))).toBeNull();
  });

  it("after it ends: still a bar on every other page", async () => {
    await licenceEndsIn(-2);
    expect(kind(await LicenceBannerSlot(props("courses", "/admin/products/courses")))).toBe("bar");
  });

  it("nothing while the licence has long to run", async () => {
    await licenceEndsIn(200);
    expect(await LicenceBannerSlot(props("home", "/admin"))).toBeNull();
  });
});
