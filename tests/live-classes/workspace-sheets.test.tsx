// @vitest-environment jsdom
/**
 * Live classes' sheets with nothing to submit (admin redesign, part 8 fixes): Move to another
 * batch with no open batch, Add a teacher with nobody left to add, Add students to a full batch,
 * and Set a link for one class with no batch, say why and offer only Close, never a live button
 * that would only come back with an error. With something to pick, each is its form.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddStudentsSheet, AddTeacherSheet, MoveStudentSheet } from "@/modules/live-classes/components/workspace-sheets";
import { ClassLinkSheet } from "@/modules/live-classes/components/class-link-sheet";
import { SheetButton } from "@/components/sheet";
import { $, $$, at, cleanup, render, settle } from "../components/harness";

vi.mock("next/navigation", async () => (await import("../components/harness")).navigation);
vi.mock("next/link", async () => (await import("../components/harness")).link);

const action = async () => null;
const W = "/demo/admin/live/batches/b1";

afterEach(() => cleanup());

/** The open sheet's footer buttons, by their words. */
const footer = () => $$<HTMLButtonElement>('[role="dialog"] button').map((b) => b.textContent?.trim() ?? "").filter((t) => t && t !== "Close sheet");

describe("sheets with nothing to submit", () => {
  it("Move to another batch with no open batch: the reason and only Close", async () => {
    at(`${W}?tab=students&sheet=move-student&enrolment=e1`);
    render(<MoveStudentSheet uni="demo" enrolmentId="e1" student="Ravi" from="Data Analytics, Weekday morning" targets={[]} action={action} />);
    await settle();
    expect($('[role="dialog"]')?.textContent).toContain("There is no other open batch of this course to move to");
    expect($('[role="dialog"] form')).toBeNull();
    expect($('[role="dialog"] button[type="submit"]')).toBeNull();
    expect(footer()).toContain("Close");
    cleanup();
    at(`${W}?tab=students&sheet=move-student&enrolment=e1`);
    render(<MoveStudentSheet uni="demo" enrolmentId="e1" student="Ravi" from="Data Analytics, Weekday morning" targets={[{ id: "b2", label: "Evening", seatsLeft: 3 }]} action={action} />);
    await settle();
    expect($('[role="dialog"] button[type="submit"]')?.textContent).toContain("Move to this batch");
  });

  it("Add a teacher with nobody left, and Add students to a full batch: only Close", async () => {
    at(`${W}?tab=settings&sheet=add-teacher`);
    render(<AddTeacherSheet uni="demo" batchId="b1" choices={[]} action={action} />);
    await settle();
    expect($('[role="dialog"]')?.textContent).toContain("already teaches this batch");
    expect($('[role="dialog"] button[type="submit"]')).toBeNull();
    cleanup();
    at(`${W}?sheet=add-students`);
    render(<AddStudentsSheet uni="demo" batchId="b1" students={[]} seatsLeft={0} action={action} />);
    await settle();
    expect($('[role="dialog"]')?.textContent).toContain("The batch is full");
    expect($('[role="dialog"] button[type="submit"]')).toBeNull();
  });

  it("Set a link for one class: with no batch, only Close; with batches, the batch, the day (DateField) and the link", async () => {
    at("/demo/admin/live?sheet=class-link");
    render(<ClassLinkSheet uni="demo" batches={[]} today="2026-12-06" tomorrow="2026-12-07" action={action} />);
    await settle();
    expect($('[role="dialog"] button[type="submit"]')).toBeNull();
    cleanup();
    at("/demo/admin/live?sheet=class-link");
    render(<ClassLinkSheet uni="demo" batches={[{ id: "b1", label: "Data Analytics, Weekday morning" }]} today="2026-12-06" tomorrow="2026-12-07" action={action} />);
    await settle();
    const form = $('[role="dialog"] form')!;
    expect(form.querySelector('select[name="batchId"]')).not.toBeNull();
    expect(form.querySelector('input[name="date"]')).not.toBeNull();
    expect(form.querySelector('input[type="date"]:not([aria-hidden="true"])')).toBeNull();
    expect(form.querySelector('input[name="meetingUrl"]')).not.toBeNull();
    expect(form.querySelector('button[type="submit"]')?.textContent).toContain("Save link for this class");
  });
});

describe("header buttons open their sheets from the button (6.12)", () => {
  it("SheetButton is a sheet link that keeps the address and says it opens a dialog", async () => {
    at(`${W}?tab=schedule`);
    render(
      <SheetButton sheet="change-class" params={{ date: "2026-12-11" }} variant="secondary" icon="edit">
        Change a class
      </SheetButton>,
    );
    await settle();
    const a = $<HTMLAnchorElement>("a[aria-haspopup=dialog]")!;
    expect(a.textContent).toContain("Change a class");
    const href = new URL(a.getAttribute("href")!, "http://x");
    expect(href.pathname).toBe(W);
    expect(Object.fromEntries(href.searchParams)).toEqual({ tab: "schedule", sheet: "change-class", date: "2026-12-11" });
  });
});
