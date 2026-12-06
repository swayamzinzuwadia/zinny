// @vitest-environment jsdom
/**
 * Sheet (admin redesign 6.8): a sheet lives in the address. It opens from `?sheet=`, a
 * refresh keeps it, Back closes it; focus moves in and stays in, Escape closes it (asking
 * first if a field changed), and focus goes back to the button that opened it. Its form runs
 * a server action: on success it closes and the message shows as a toast; an error stays at
 * the top.
 */
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FormAction } from "@/components/forms";
import { Select } from "@/components/select";
import { Sheet, SheetForm, SheetLink, closedHref, noteSheetOpened, sheetHref } from "@/components/sheet";
import { ToastProvider, resetToasts, toast } from "@/components/toast";
import { $, $$, at, byRole, cleanup, click, navigations, press, render, router, settle } from "./harness";

vi.mock("next/navigation", async () => (await import("./harness")).navigation);
vi.mock("next/link", async () => (await import("./harness")).link);

let saved: FormAction = async () => ({ ok: "Weekday morning is added.", at: Date.now() });

function Page() {
  return (
    <>
      <ToastProvider />
      <button type="button">Something else</button>
      <SheetLink sheet="new-batch" className="open">
        New batch
      </SheetLink>
      <Sheet id="new-batch" title="New batch" description="A batch is a group of students.">
        <SheetForm action={(prev, data) => saved(prev, data)} submitLabel="Add batch">
          <label>
            Batch name <input name="name" />
          </label>
          <label>
            Seats <input name="seats" defaultValue="15" />
          </label>
          <Select name="course" aria-label="Course" defaultValue="Data Analytics">
            <option>Data Analytics</option>
            <option>Web Development</option>
          </Select>
        </SheetForm>
      </Sheet>
    </>
  );
}

const sheet = () => byRole("dialog", "New batch") ?? document.querySelector<HTMLElement>('[data-sheet="new-batch"]');
/** Long enough for the sheet's leaving animation (no view transitions in jsdom). */
const LEAVE = 260;

beforeEach(() => {
  at("/batches");
  // No sheet opened by a button from an earlier test.
  noteSheetOpened("/", null);
});
afterEach(() => {
  cleanup();
  resetToasts();
  vi.clearAllMocks();
  saved = async () => ({ ok: "Weekday morning is added.", at: Date.now() });
});

describe("the address", () => {
  it("builds a sheet's address from the page's, and takes it off again with its parameters", () => {
    const here = new URLSearchParams("q=ria&page=2");
    expect(sheetHref("/batches", here, { sheet: "edit-batch", params: { batch: "b1" } })).toBe("/batches?q=ria&page=2&sheet=edit-batch&batch=b1");
    expect(closedHref("/batches", new URLSearchParams("q=ria&sheet=edit-batch&batch=b1"), ["batch"])).toBe("/batches?q=ria");
    expect(closedHref("/batches", new URLSearchParams("sheet=x"), [])).toBe("/batches");
  });
});

describe("Sheet", () => {
  it("opens from ?sheet= in the address, with focus in its first field", async () => {
    at("/batches?q=ria&sheet=new-batch");
    render(<Page />);
    await settle();
    const s = sheet()!;
    expect(s).not.toBeNull();
    expect(s.getAttribute("aria-modal")).toBe("true");
    expect(s.textContent).toContain("A batch is a group of students.");
    expect(document.activeElement?.getAttribute("name")).toBe("name");
    // Cancel, then the primary button on the right.
    const footer = [...s.querySelectorAll("button")].map((b) => b.textContent?.trim()).slice(-2);
    expect(footer).toEqual(["Cancel", "Add batch"]);
  });

  it("stays open after a refresh", async () => {
    at("/batches?sheet=new-batch");
    render(<Page />);
    await settle();
    expect(sheet()).not.toBeNull();
    cleanup();
    // A refresh: the same address, a fresh page.
    render(<Page />);
    await settle();
    expect(sheet()).not.toBeNull();
  });

  it("is closed without ?sheet=, and its link opens it by pushing its address", async () => {
    render(<Page />);
    expect(sheet()).toBeNull();
    const link = document.querySelector<HTMLAnchorElement>("a.open")!;
    expect(link.getAttribute("href")).toBe("/batches?sheet=new-batch");
    expect(link.getAttribute("aria-haspopup")).toBe("dialog");
    click(link);
    expect(router.push).toHaveBeenCalledWith("/batches?sheet=new-batch", { scroll: false, transitionTypes: ["sheet-open"] });
    await settle();
    expect(sheet()).not.toBeNull();
  });

  it("closes on Back", async () => {
    render(<Page />);
    click(document.querySelector("a.open"));
    await settle();
    expect(sheet()).not.toBeNull();
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(window.location.search).toBe("");
    expect(sheet()).toBeNull();
  });

  it("steps back through history when its own button opened it", async () => {
    render(<Page />);
    click(document.querySelector("a.open"));
    await settle();
    click(byRole("button", "Close"));
    await settle(LEAVE);
    expect(navigations.map((n) => n.kind)).toEqual(["push", "back"]);
    await settle(30);
    expect(sheet()).toBeNull();
  });

  it("opened straight from an address, closes by taking itself off the address (no history step)", async () => {
    at("/batches?q=ria&sheet=new-batch");
    render(<Page />);
    await settle();
    press("Escape");
    await settle(LEAVE);
    expect(window.location.pathname + window.location.search).toBe("/batches?q=ria");
    expect(navigations.some((n) => n.kind === "back")).toBe(false);
    expect(sheet()).toBeNull();
  });

  it("keeps Tab inside", async () => {
    at("/batches?sheet=new-batch");
    render(<Page />);
    await settle();
    const s = sheet()!;
    const stops = [...s.querySelectorAll<HTMLElement>("button, input")].filter((el) => el.tabIndex >= 0);
    stops[stops.length - 1].focus();
    press("Tab");
    expect(document.activeElement).toBe(stops[0]);
    press("Tab", { shift: true });
    expect(document.activeElement).toBe(stops[stops.length - 1]);
    // The page behind can't be reached.
    expect(byRole("button", "Something else")!.closest("[inert]")).not.toBeNull();
  });

  it("asks before Escape throws away a change", async () => {
    at("/batches?sheet=new-batch");
    render(<Page />);
    await settle();
    const input = $<HTMLInputElement>('input[name="name"]')!;
    act(() => {
      input.value = "Weekend";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    press("Escape");
    await settle();
    const ask = byRole("alertdialog", "Discard your changes?")!;
    expect(ask).not.toBeNull();
    // Escape now belongs to the question, not the sheet.
    click(byRole("button", "Keep editing"));
    await settle(LEAVE);
    expect(sheet()).not.toBeNull();
    expect(input.value).toBe("Weekend");
    press("Escape", { target: input });
    await settle();
    click(byRole("button", "Discard changes"));
    await settle(LEAVE);
    expect(sheet()).toBeNull();
  });

  it("gives focus back to the button that opened it", async () => {
    render(<Page />);
    const link = document.querySelector<HTMLAnchorElement>("a.open")!;
    link.focus();
    click(link);
    await settle();
    expect(sheet()!.contains(document.activeElement)).toBe(true);
    press("Escape");
    await settle(LEAVE);
    await settle(30);
    expect(sheet()).toBeNull();
    expect(document.activeElement?.textContent).toBe("New batch");
  });

  it("closes on a click on the scrim, which the open sheet keeps live", async () => {
    at("/batches?sheet=new-batch");
    render(<Page />);
    await settle();
    const scrim = $("[data-sheet-scrim]")!;
    // The page behind goes inert; the scrim, drawn beside the panel on the page body, is the
    // sheet's own, so it must not.
    expect(byRole("button", "Something else")!.closest("[inert]")).not.toBeNull();
    expect(scrim.parentElement).toBe(document.body);
    expect(scrim.closest("[inert]")).toBeNull();
    click(scrim);
    await settle(LEAVE);
    expect(sheet()).toBeNull();
    expect(window.location.search).toBe("");
  });

  it("asks first when a click on the scrim would throw away a change", async () => {
    at("/batches?sheet=new-batch");
    render(<Page />);
    await settle();
    const input = $<HTMLInputElement>('input[name="name"]')!;
    act(() => {
      input.value = "Weekend";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    click($("[data-sheet-scrim]"));
    await settle();
    expect(byRole("alertdialog", "Discard your changes?")).not.toBeNull();
    click(byRole("button", "Keep editing"));
    await settle(LEAVE);
    expect(sheet()).not.toBeNull();
  });

  it("keeps the toasts live while it is open, so a toast raised then is read out and can be pressed", async () => {
    at("/batches?sheet=new-batch");
    render(<Page />);
    await settle();
    act(() => void toast("Weekday morning is archived.", { undo: () => {} }));
    const region = byRole("status", "Notifications")!;
    expect(region.textContent).toContain("Weekday morning is archived.");
    expect(region.closest("[inert]")).toBeNull();
    expect(region.parentElement).toBe(document.body);
  });

  it("opens a dropdown in the sheet above the sheet, and Escape there closes only the dropdown", async () => {
    at("/batches?sheet=new-batch");
    render(<Page />);
    await settle();
    const course = byRole("combobox", "Course")!;
    click(course);
    const list = $$("[data-popup]").at(-1)!;
    expect(byRole("listbox", "Course")).not.toBeNull();
    // Drawn on the page body like every popup, one layer above the sheet (not under it).
    expect(list.style.zIndex).toBe("calc(var(--z-sheet) + 1)");
    expect(list.closest("[inert]")).toBeNull();
    expect(list.contains(document.activeElement)).toBe(true);
    press("Escape");
    await settle();
    expect(byRole("listbox", "Course")).toBeNull();
    expect(sheet()).not.toBeNull();
    expect(document.activeElement).toBe(course);
  });

  it("leaves keys alone that a popup opened from it, or something inside it, has handled", async () => {
    at("/batches?sheet=new-batch");
    render(<Page />);
    await settle();
    // In Next, React's own listener is on the document, beside the sheet's: a picker can't stop
    // an Escape from reaching the sheet, it can only mark it as handled.
    const handled = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    handled.preventDefault();
    act(() => void document.dispatchEvent(handled));
    await settle(LEAVE);
    expect(sheet()).not.toBeNull();
    // While focus is in a popup opened from the sheet, the popup's keys are its own.
    click(byRole("combobox", "Course"));
    act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    await settle(LEAVE);
    expect(sheet()).not.toBeNull();
    act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })));
    expect($$("[data-popup]").at(-1)!.contains(document.activeElement)).toBe(true);
  });

  it("closes after its form succeeds, and shows the message as a toast", async () => {
    at("/batches?sheet=new-batch");
    render(<Page />);
    await settle();
    await act(async () => {
      byRole("button", "Add batch")!.click();
      await new Promise((r) => setTimeout(r, 20));
    });
    await settle(LEAVE);
    expect(sheet()).toBeNull();
    expect(byRole("status", "Notifications")!.textContent).toContain("Weekday morning is added.");
  });

  it("keeps an error at the top, and what was typed", async () => {
    saved = async () => ({ error: "Give the batch a name, like Weekday morning.", at: Date.now() });
    at("/batches?sheet=new-batch");
    render(<Page />);
    await settle();
    const seats = $<HTMLInputElement>('input[name="seats"]')!;
    act(() => {
      seats.value = "40";
      seats.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      byRole("button", "Add batch")!.click();
      await new Promise((r) => setTimeout(r, 20));
    });
    await settle(LEAVE);
    const s = sheet()!;
    expect(s).not.toBeNull();
    expect(s.querySelector('[role="alert"]')!.textContent).toContain("Give the batch a name");
    expect($<HTMLInputElement>('input[name="seats"]')!.value).toBe("40");
  });
});
