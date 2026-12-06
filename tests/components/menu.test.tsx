// @vitest-environment jsdom
/**
 * Menu (admin redesign 6.8): destructive items last, after a divider; arrow keys, Home and
 * End, type-ahead, Escape and Tab; focus back on its button.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FormAction } from "@/components/forms";
import { Menu, orderEntries, type MenuEntry } from "@/components/menu";
import { $$, at, byRole, cleanup, click, press, render, settle, type } from "./harness";

vi.mock("next/navigation", async () => (await import("./harness")).navigation);
vi.mock("next/link", async () => (await import("./harness")).link);

const chosen: string[] = [];
const ITEMS: MenuEntry[] = [
  { label: "Delete batch", onSelect: () => chosen.push("delete") },
  { label: "Edit batch", onSelect: () => chosen.push("edit") },
  { label: "Duplicate", onSelect: () => chosen.push("duplicate") },
  { label: "Print timetable", disabled: true },
  { label: "Archive", onSelect: () => chosen.push("archive") },
];

const focused = () => document.activeElement?.textContent?.trim();
const open = () => {
  const trigger = byRole("button", "More actions for Weekday morning")!;
  trigger.focus();
  press("Enter");
  return trigger;
};

beforeEach(() => {
  at("/batches");
  chosen.length = 0;
});
afterEach(() => cleanup());

describe("Menu", () => {
  it("puts destructive items last, after a divider", () => {
    const order = orderEntries(ITEMS).map((e) => ("label" in e ? e.label : "divider" in e ? "—" : e.heading));
    expect(order).toEqual(["Edit batch", "Duplicate", "Print timetable", "Archive", "—", "Delete batch"]);
    render(<Menu label="More actions for Weekday morning" items={ITEMS} />);
    open();
    const red = $$('[role="menuitem"]').find((i) => i.textContent === "Delete batch")!;
    expect(red.className).toContain("text-danger");
    expect($$('[role="separator"]')).toHaveLength(1);
  });

  it("opens from the keyboard on its first item and moves with the arrows, skipping what's off", () => {
    render(<Menu label="More actions for Weekday morning" items={ITEMS} />);
    const trigger = open();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(focused()).toBe("Edit batch");
    press("ArrowDown");
    expect(focused()).toBe("Duplicate");
    press("ArrowDown");
    // "Print timetable" is disabled: skipped.
    expect(focused()).toBe("Archive");
    press("ArrowDown");
    expect(focused()).toBe("Delete batch");
    press("ArrowDown");
    expect(focused()).toBe("Edit batch");
    press("ArrowUp");
    expect(focused()).toBe("Delete batch");
    press("Home");
    expect(focused()).toBe("Edit batch");
    press("End");
    expect(focused()).toBe("Delete batch");
  });

  it("jumps to an item by its first letters; the same letter again moves on", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      render(<Menu label="More actions for Weekday morning" items={ITEMS} />);
      open();
      press("d");
      expect(focused()).toBe("Duplicate");
      press("d");
      expect(focused()).toBe("Delete batch");
      // A pause starts a new word.
      vi.setSystemTime(Date.now() + 700);
      press("a");
      expect(focused()).toBe("Archive");
      vi.setSystemTime(Date.now() + 700);
      press("e");
      press("d");
      expect(focused()).toBe("Edit batch");
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes on Escape and gives focus back to its button", async () => {
    render(<Menu label="More actions for Weekday morning" items={ITEMS} />);
    const trigger = open();
    press("Escape");
    await settle();
    expect(byRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("gives focus back to its button after an item's question closes, though the item has gone", async () => {
    const archive = vi.fn<FormAction>(async () => ({ ok: "Weekday morning is archived.", at: 1 }));
    const items: MenuEntry[] = [
      { label: "Edit batch", onSelect: () => chosen.push("edit") },
      { label: "Archive", action: archive, confirm: { title: "Archive Weekday morning?", confirmLabel: "Archive batch" } },
    ];
    render(<Menu label="More actions for Weekday morning" items={items} />);
    for (const how of ["Escape", "Cancel"] as const) {
      const trigger = open();
      press("ArrowDown");
      expect(focused()).toBe("Archive");
      press("Enter");
      await settle();
      const dialog = byRole("dialog", "Archive Weekday morning?")!;
      expect(dialog).not.toBeNull();
      expect(byRole("menu")).toBeNull();
      expect(dialog.contains(document.activeElement)).toBe(true);
      if (how === "Escape") press("Escape");
      else click(byRole("button", "Cancel"));
      await settle(200);
      expect(byRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(trigger);
    }
    expect(archive).not.toHaveBeenCalled();
  });

  it("closes on Tab, back on its button so Tab carries on from there", async () => {
    render(<Menu label="More actions for Weekday morning" items={ITEMS} />);
    const trigger = open();
    press("Tab");
    await settle();
    expect(byRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("runs an item with Enter and closes", async () => {
    render(<Menu label="More actions for Weekday morning" items={ITEMS} />);
    open();
    press("ArrowDown");
    press("Enter");
    await settle();
    expect(chosen).toEqual(["duplicate"]);
    expect(byRole("menu")).toBeNull();
  });

  it("opens on a click without choosing an item, and a click runs one", async () => {
    render(<Menu label="More actions for Weekday morning" items={ITEMS} />);
    click(byRole("button", "More actions for Weekday morning"));
    expect(byRole("menu")).not.toBeNull();
    click($$('[role="menuitem"]').find((i) => i.textContent === "Archive"));
    await settle();
    expect(chosen).toEqual(["archive"]);
  });

  it("filters a long picker as you type, and marks the chosen option", async () => {
    const teachers = ["Asha Admin", "Farah Faculty", "Hema Head", "Kabir Mehta", "Riya Sharma", "Vikram Visiting", "Neha Iyer", "Dev Patel", "Diya Kapoor", "Arjun Singh"];
    render(<Menu label="Teacher" trigger={{ label: "Teacher", caret: true }} items={teachers.map((t) => ({ label: t, icon: false, checked: t === "Hema Head", onSelect: () => chosen.push(t) }))} />);
    click(byRole("button", "Teacher"));
    const box = byRole("textbox", "Search teacher") as HTMLInputElement;
    expect(box).not.toBeNull();
    expect($$('[role="menuitemradio"][aria-checked="true"]').map((i) => i.textContent)).toEqual(["Hema Head"]);
    type(box, "iy");
    expect($$('[role="menuitemradio"]').map((i) => i.textContent)).toEqual(["Riya Sharma", "Neha Iyer", "Diya Kapoor"]);
    press("ArrowDown", { target: box });
    press("Enter", { target: box });
    await settle();
    expect(chosen).toEqual(["Neha Iyer"]);
  });
});
