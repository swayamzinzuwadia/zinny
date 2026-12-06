// @vitest-environment jsdom
/**
 * Banners in the browser (admin redesign 4.2): the layout sends each banner down once with both
 * its forms, and the shell picks the full banner (Home, Plan and usage) or the bar (every other
 * page) from the page on screen, with no trip to the server. A click alone changes nothing:
 * the banner changes with the page, not before it. "Hide for a day" sets a cookie the server
 * reads, and the bar stays hidden on every later page.
 */
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoleName } from "@/db/schema";
import { BannerIn, PlacedBanner } from "@/components/app-shell/banners";
import { DismissibleBar } from "@/components/app-shell/bars";
import { InstituteMark } from "@/components/app-shell/marks";
import { barCookie, PLAN_PAGES } from "@/components/app-shell/placement";
import { AppShell, type AppShellProps } from "@/components/app-shell/shell";
import { NavigationProgress } from "@/components/nav-progress";
import type { Actor } from "@/server/authz/engine";
import { areasFor } from "@/server/authz/menu";
import { $, at, byRole, cleanup, click, render, settle } from "../components/harness";

vi.mock("next/navigation", async () => ({ ...(await import("../components/harness")).navigation, useParams: () => ({ uni: "demo" }) }));
vi.mock("next/link", async () => (await import("../components/harness")).link);

const U = "uni-1";
const admin: Actor = {
  userId: "me",
  name: "Asha Rao",
  email: "asha@demo.edu",
  universityId: U,
  supportSessionId: null,
  assignments: [{ role: "institute_admin" as RoleName, scopeType: "university", universityId: U, departmentId: null, batchId: null, startsAt: new Date(0), endsAt: null }],
};
const BASE = "/demo/admin";
const areas = areasFor(admin, U);
const KEY = "zinny-licence-bar-test";

const banners = (
  <>
    <PlacedBanner
      fullOn={PLAN_PAGES}
      full={<div className="shell-banner">Your licence ends on 11 Dec 2026, 5 days left.</div>}
      bar={
        <DismissibleBar storageKey={KEY} tone="warn">
          Your licence ends on 11 Dec 2026, 5 days left.
        </DismissibleBar>
      }
    />
    <BannerIn areas={["finance"]}>
      <div data-finance-only>Finance only</div>
    </BannerIn>
  </>
);

function shell(over: Partial<AppShellProps> = {}) {
  const props: AppShellProps = {
    panel: "admin",
    base: BASE,
    areas,
    columnHidden: false,
    columnCookie: "zinny-sb-admin",
    logo: <InstituteMark name="Sunrise Academy" />,
    homeLabel: "Sunrise Academy home",
    orgName: "Sunrise Academy",
    create: [],
    help: { lines: ["Help"] },
    account: { name: admin.name, email: admin.email, roles: "Institute Admin", links: [], signOut: async () => {} },
    commands: [],
    recentKey: "test.palette",
    banners,
    children: <p>Page</p>,
    ...over,
  };
  return render(
    <>
      <NavigationProgress />
      <AppShell {...props} />
    </>,
  );
}

const form = () => ($(".shell-banner") ? "banner" : $('[data-bar="warn"]') ? "bar" : null);
const go = async (href: string) => {
  act(() => window.history.pushState({}, "", href));
  await settle();
};

afterEach(() => {
  cleanup();
  document.cookie = `${barCookie(KEY)}=; path=/; max-age=0`;
});

describe("banners in the shell", () => {
  it("show in full on Home and Plan and usage and as a bar elsewhere, as the browser moves, with no server trip", async () => {
    at(BASE);
    shell();
    expect(form()).toBe("banner");
    await go(`${BASE}/users/students`);
    expect(form()).toBe("bar");
    await go(`${BASE}/settings/seats`);
    expect(form()).toBe("banner");
    await go(`${BASE}/settings`);
    expect(form()).toBe("bar");
  });

  it("don't change on a click, only when the page arrives", async () => {
    at(BASE);
    shell();
    // A link Next handles (the click is cancelled; the page is on its way): the menus answer, the banner waits.
    const link = document.createElement("a");
    link.href = `${BASE}/users/students`;
    link.addEventListener("click", (e) => e.preventDefault());
    document.body.appendChild(link);
    click(link);
    await settle();
    expect($('.shell-rail-item[aria-current="page"]')?.textContent).toBe("People");
    expect(form()).toBe("banner");
    await go(`${BASE}/users/students`);
    expect(form()).toBe("bar");
  });

  it("an entry placed in some areas shows only there", async () => {
    at(BASE);
    shell();
    expect($("[data-finance-only]")).toBeNull();
    await go(`${BASE}/finance/invoices`);
    expect($("[data-finance-only]")).not.toBeNull();
  });

  it("Hide for a day keeps the bar hidden on later pages, in a cookie the server reads", async () => {
    at(`${BASE}/users/students`);
    shell();
    click(byRole("button", "Hide for a day"));
    await settle();
    expect(form()).toBeNull();
    expect(document.cookie).toContain(`${barCookie(KEY)}=1`);
    // Home (full banner), then another page: the bar is drawn again, and stays hidden.
    await go(BASE);
    expect(form()).toBe("banner");
    await go(`${BASE}/finance/sales`);
    expect(form()).toBeNull();
  });
});
