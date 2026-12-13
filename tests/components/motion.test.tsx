// @vitest-environment jsdom
/**
 * Motion (admin redesign 6.12): a sheet grows out of the button that opened it, and only that
 * one. Two buttons that open one sheet (New batch in the header and in the empty state, Edit
 * on two rows of one person, a row's More menu) never carry the same view-transition name,
 * since the browser drops a transition whose names repeat. With reduced motion nothing morphs.
 */
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Menu } from "@/components/menu";
import { Morph, morphName } from "@/components/motion";
import { Sheet, SheetBody, SheetLink, noteSheetOpened } from "@/components/sheet";
import { $, $$, at, byRole, cleanup, click, press, render, settle } from "./harness";

// Next ships React's <ViewTransition>; the React these tests run on has none. A probe stands in
// for it, showing the name each one was given.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  function ViewTransition({ name, children }: { name?: string; children?: ReactNode }) {
    return actual.createElement("vt-probe", { "data-name": name ?? "" }, children);
  }
  return { ...actual, ViewTransition, default: { ...actual, ViewTransition } };
});
vi.mock("next/navigation", async () => (await import("./harness")).navigation);
vi.mock("next/link", async () => (await import("./harness")).link);

function Page() {
  return (
    <>
      <SheetLink sheet="new-batch" className="header">
        New batch
      </SheetLink>
      <SheetLink sheet="new-batch" className="empty">
        New batch
      </SheetLink>
      <Menu label="More actions for the list" items={[{ label: "Add a batch", sheet: { sheet: "new-batch" } }]} />
      <Sheet id="new-batch" title="New batch">
        <SheetBody>A batch is a group of students.</SheetBody>
      </Sheet>
    </>
  );
}

/** The name the probe around an element was given ("" for none). */
const nameOf = (el: Element | null | undefined) => (el?.closest("vt-probe") as HTMLElement | null)?.dataset.name ?? "";
const names = () => $$<HTMLElement>("vt-probe").map((p) => p.dataset.name ?? "").filter(Boolean);
const link = (which: "header" | "empty") => $<HTMLAnchorElement>(`a.${which}`)!;
const panel = () => $('[data-sheet="new-batch"]');
const more = () => byRole("button", "More actions for the list")!;

let reduced = false;
const realMatchMedia = window.matchMedia;

beforeEach(() => {
  at("/batches");
  noteSheetOpened("/", null);
  reduced = false;
  window.matchMedia = (query: string) =>
    ({ matches: reduced && query.includes("prefers-reduced-motion: reduce"), media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }) as MediaQueryList;
  // A browser with view transitions: a sheet opened by a button grows out of it.
  (document as unknown as { startViewTransition?: unknown }).startViewTransition = () => ({});
});
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
});

describe("SheetMorph", () => {
  it("gives every button that opens one sheet a name of its own", () => {
    render(<Page />);
    const header = nameOf(link("header"));
    const empty = nameOf(link("empty"));
    expect(header).toMatch(/^morph-sheet-/);
    expect(empty).toMatch(/^morph-sheet-/);
    expect(header).not.toBe(empty);
    // A menu carries no name until one of its items has opened the sheet.
    expect(nameOf(more())).toBe("");
  });

  it("shares the name with the sheet only for the button that opened it", async () => {
    render(<Page />);
    const empty = nameOf(link("empty"));
    click(link("empty"));
    await settle();
    expect(panel()).not.toBeNull();
    expect(nameOf(panel())).toBe(empty);
    // While the sheet is open its name is the sheet's alone.
    expect(names()).toEqual([empty]);
    press("Escape");
    await settle(30);
    expect(panel()).toBeNull();
    // Closed again: the name is back on the button it folds into, and still unique.
    expect(nameOf(link("empty"))).toBe(empty);
    expect(new Set(names()).size).toBe(names().length);
  });

  it("names a menu after one of its items opened the sheet, without repeating a button's name", async () => {
    render(<Page />);
    click(more());
    click(byRole("menuitem", "Add a batch"));
    await settle();
    expect(panel()).not.toBeNull();
    const sheetName = nameOf(panel());
    expect(sheetName).toMatch(/^morph-sheet-/);
    expect(names()).toEqual([sheetName]);
    press("Escape");
    await settle(30);
    expect(panel()).toBeNull();
    // The menu's button carries the sheet's name now, the links their own: three, all different.
    expect(nameOf(more())).toBe(sheetName);
    expect(names()).toHaveLength(3);
    expect(new Set(names()).size).toBe(3);
  });

  it("names nothing with reduced motion: the sheet fades in on its own", async () => {
    reduced = true;
    render(
      <>
        <Page />
        <Morph name={morphName("batch", "b01")}>
          <h2>Weekday morning</h2>
        </Morph>
      </>,
    );
    expect(names()).toEqual([]);
    click(link("header"));
    await settle();
    expect(panel()).not.toBeNull();
    expect(nameOf(panel())).toBe("");
    expect(names()).toEqual([]);
  });

  it("names a row and its page alike, with motion", () => {
    render(
      <Morph name={morphName("batch", "b01")}>
        <h2>Weekday morning</h2>
      </Morph>,
    );
    expect(names()).toEqual(["morph-batch-b01"]);
  });
});
