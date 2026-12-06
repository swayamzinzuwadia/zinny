// @vitest-environment jsdom
/**
 * Toast (admin redesign 6.8): a success at the bottom right for 5 s, paused while the pointer
 * or focus is on it, with Undo where the service can undo. Read out politely; one region per
 * page however many providers there are.
 */
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inertOthers } from "@/components/focus";
import { TOAST_DURATION, ToastProvider, dismissToast, resetToasts, toast } from "@/components/toast";
import { $$, byRole, cleanup, click, render } from "./harness";

const region = () => byRole("status", "Notifications");
const shown = () => $$("[data-toast]").map((t) => t.textContent);

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  act(() => resetToasts());
  vi.useRealTimers();
});

describe("Toast", () => {
  it("shows a success in a polite status region, and leaves after 5 seconds", () => {
    render(<ToastProvider />);
    act(() => void toast("Saved Weekday morning."));
    const r = region()!;
    expect(r.getAttribute("aria-live")).toBe("polite");
    expect(r.className).toContain("sm:w-90");
    expect(shown()).toEqual(["Saved Weekday morning."]);
    act(() => vi.advanceTimersByTime(TOAST_DURATION - 100));
    expect(shown()).toHaveLength(1);
    act(() => vi.advanceTimersByTime(100));
    // It fades for 150 ms, then goes.
    expect($$("[data-toast]")[0].className).toContain("kit-rise-leave");
    act(() => vi.advanceTimersByTime(200));
    expect(shown()).toEqual([]);
  });

  it("waits while the pointer is on it, and counts on from where it stopped", () => {
    render(<ToastProvider />);
    act(() => void toast("Weekday morning is archived."));
    act(() => vi.advanceTimersByTime(3000));
    act(() => {
      region()!.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    });
    act(() => vi.advanceTimersByTime(10_000));
    expect(shown()).toHaveLength(1);
    act(() => {
      region()!.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body }));
    });
    act(() => vi.advanceTimersByTime(1900));
    expect(shown()).toHaveLength(1);
    act(() => vi.advanceTimersByTime(300));
    expect(shown()).toEqual([]);
  });

  it("waits while focus is inside it", () => {
    render(<ToastProvider />);
    act(() => void toast("Saved."));
    const close = $$<HTMLButtonElement>("[data-toast] button")[0];
    act(() => close.focus());
    act(() => vi.advanceTimersByTime(8000));
    expect(shown()).toHaveLength(1);
  });

  it("offers Undo when given one", () => {
    const undo = vi.fn();
    render(<ToastProvider />);
    act(() => void toast("Weekday morning is archived.", { undo }));
    click(byRole("button", "Undo"));
    expect(undo).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(200));
    expect(shown()).toEqual([]);
  });

  it("shows three at most, the oldest leaving first, and can be closed early", () => {
    render(<ToastProvider />);
    act(() => {
      for (const n of ["One", "Two", "Three", "Four"]) toast(n);
    });
    act(() => vi.advanceTimersByTime(200));
    expect(shown()).toEqual(["Two", "Three", "Four"]);
    const id = act(() => toast("Five"));
    void id;
    act(() => vi.advanceTimersByTime(200));
    expect(shown()).toEqual(["Three", "Four", "Five"]);
    click($$("[data-toast]")[0].querySelector('button[aria-label="Close"]'));
    act(() => vi.advanceTimersByTime(200));
    expect(shown()).toEqual(["Four", "Five"]);
  });

  it("sits on the page body, so a sheet or dialog that makes the page inert leaves it live", () => {
    const { host } = render(
      <main>
        <ToastProvider />
      </main>,
    );
    act(() => void toast("Saved Aditi Rao's details.", { undo: () => {} }));
    const r = region()!;
    expect(r.parentElement).toBe(document.body);
    expect(host.contains(r)).toBe(false);
    // What a sheet does when it opens: everything on the body but itself goes inert.
    const sheet = document.createElement("div");
    document.body.appendChild(sheet);
    const undo = inertOthers(sheet);
    try {
      expect(host.hasAttribute("inert")).toBe(true);
      expect(r.closest("[inert]")).toBeNull();
      expect(r.textContent).toContain("Saved Aditi Rao's details.");
    } finally {
      undo();
    }
  });

  it("works from anywhere through toast(), with one region however many providers", () => {
    render(
      <>
        <ToastProvider />
        <ToastProvider />
      </>,
    );
    let id = "";
    act(() => {
      id = toast("Saved.");
    });
    expect($$('[aria-label="Notifications"]')).toHaveLength(1);
    act(() => dismissToast(id));
    act(() => vi.advanceTimersByTime(200));
    expect(shown()).toEqual([]);
  });
});
