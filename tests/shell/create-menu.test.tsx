// @vitest-environment jsdom
/**
 * The Create menu and the palette's actions (admin redesign 4.2) never open nothing: for a
 * fresh institute (no departments, courses, batches or students yet) every item opens a page
 * that exists, a quick form, or, when the form has nothing to work with, what to do first with
 * a button to it ("Add a student before recording a payment").
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoleName } from "@/db/schema";
import { QuickActionButtons, QuickActionPanel, QuickActions, type QuickActionsProps } from "@/components/quick-actions";
import type { Actor } from "@/server/authz/engine";
import { createMenuFor } from "@/server/authz/create-menu";
import { ExtraClassSheet } from "@/modules/live-classes/components/extra-class-sheet";
import { areaCtx } from "@/server/authz/menu";
import { $, $$, at, cleanup, click, render, settle } from "../components/harness";

vi.mock("next/navigation", async () => ({ ...(await import("../components/harness")).navigation, useParams: () => ({ uni: "demo" }) }));
vi.mock("next/link", async () => (await import("../components/harness")).link);

// The tests run from the repository root.
const ROOT = process.cwd();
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
const create = createMenuFor(areaCtx(admin, U));

/** A fresh institute: nothing to place, announce to, schedule or charge yet. */
const fresh: QuickActionsProps = {
  uni: "demo",
  today: "2026-12-07",
  tomorrow: "2026-12-08",
  place: [],
  departments: [],
  announce: [],
  schedule: [],
  fee: { gstEnabled: false, courses: [], students: [], modes: [{ value: "cash", label: "Cash" }] },
  actions: { addStudent: async () => null, recordFee: async () => null, announce: async () => null, extraClass: async () => null },
};
const home = (p: QuickActionsProps = fresh) =>
  render(
    <QuickActions {...p}>
      <QuickActionButtons />
      <QuickActionPanel />
    </QuickActions>,
  );

/** Whether `/admin<href>` is a page of the panel (a route with [params] matches any segment). */
function isPage(href: string): boolean {
  const dir = join(ROOT, "src/app/[uni]/admin", href.split("?")[0]);
  return existsSync(join(dir, "page.tsx"));
}

afterEach(() => cleanup());

describe("every Create item for a fresh institute", () => {
  it("is the full menu for its Institute Admin", () => {
    expect(create.map((c) => c.label)).toEqual(["Add a student", "Import students", "New course", "New batch", "Add an extra class", "Set a link for one class", "Add a holiday", "Record a payment", "Create an invoice", "Send an announcement", "Invite staff"]);
    // Live classes' own items open their sheets there, so people stay in Live classes.
    expect(create.find((c) => c.key === "batch")?.href).toBe("/live/batches?sheet=new-batch");
    expect(create.find((c) => c.key === "extra")?.href).toBe("/live?sheet=extra-class");
    expect(create.find((c) => c.key === "holiday")?.href).toBe("/live/changes?sheet=add-holiday");
    expect(create.find((c) => c.key === "class-link")?.href).toBe("/live?sheet=class-link");
  });

  it("Add an extra class's sheet says what to do first with no batch, and is the form once there is one", async () => {
    at(`${BASE}/live?sheet=extra-class`);
    const props = { uni: "demo", today: "2026-12-07", tomorrow: "2026-12-08", action: async () => null, newBatchHref: `${BASE}/live/batches?sheet=new-batch` };
    render(<ExtraClassSheet {...props} batches={[]} />);
    await settle();
    expect($("[data-extra-first]")?.textContent).toMatch(/^Add a running batch before adding an extra class/);
    expect($<HTMLAnchorElement>('[role="dialog"] a[href$="sheet=new-batch"]')).not.toBeNull();
    cleanup();
    at(`${BASE}/live?sheet=extra-class`);
    render(<ExtraClassSheet {...props} batches={[{ id: "b1", label: "Data Analytics, Weekday morning", startTime: "09:00", endTime: "11:00" }]} />);
    await settle();
    const form = $('[role="dialog"] form');
    expect(form).not.toBeNull();
    // The kit's DateField and TimeField (their native inputs only carry the value, hidden).
    expect(form!.querySelector('input[name="date"]')).not.toBeNull();
    expect(form!.querySelector('input[type="date"]:not([aria-hidden="true"]), input[type="time"]:not([aria-hidden="true"])')).toBeNull();
    expect(form!.textContent).toContain("Add extra class and tell students");
  });

  it.each(create.map((c) => [c.label, c.href] as const))("%s opens a page, a form, or what to do first", async (_label, href) => {
    if (!href.startsWith("?quick=")) {
      expect(isPage(href), href).toBe(true);
      return;
    }
    at(BASE + href);
    home();
    await settle();
    const panel = $("#quick-action-panel");
    expect(panel, href).not.toBeNull();
    const form = panel!.querySelector("form");
    const first = panel!.querySelector("[data-quick-first]");
    expect(!!form || !!first, href).toBe(true);
    if (first) {
      // A button to where the missing thing is made, on a real page of the panel.
      const to = panel!.querySelector<HTMLAnchorElement>("a[href]")!.getAttribute("href")!;
      expect(to.startsWith(BASE), to).toBe(true);
      const rest = to.slice(BASE.length);
      expect(rest === "" || rest.startsWith("?quick=") || isPage(rest), to).toBe(true);
    }
  });

  it("says to add a student before recording a payment, and the button opens Add a student", async () => {
    at(`${BASE}?quick=fee`);
    home({ ...fresh, departments: [{ id: "d1", name: "Science" }] });
    await settle();
    expect($("[data-quick-first]")?.textContent).toMatch(/^Add a student before recording a payment/);
    const button = $$<HTMLAnchorElement>("#quick-action-panel a[href]")[0];
    expect(button.getAttribute("href")).toBe(`${BASE}?quick=student`);
    click(button);
    await settle();
    expect($("#quick-action-panel h2")?.textContent).toBe("Add a student");
    expect($("#quick-action-panel form")).not.toBeNull();
  });

  it("opens the form itself once there is something to work with", async () => {
    const batch = { id: "b1", courseId: "c1", label: "Data Analytics, Weekday morning", pricePaise: 0, seatsLeft: 4, startTime: "09:00", endTime: "11:00" };
    at(`${BASE}?quick=announce`);
    home({ ...fresh, announce: [batch] });
    await settle();
    expect($("[data-quick-first]")).toBeNull();
    expect($("#quick-action-panel form")).not.toBeNull();
  });
});
