// @vitest-environment jsdom
/**
 * Dialog (admin redesign 6.8): confirmations only, 440 px. A destructive one names the thing
 * and its effect and confirms in solid red; the most severe need the web address, or
 * "delete" and the name, typed before the button wakes up, and the server gets what was
 * typed. Escape closes it and focus goes back to the button.
 */
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmButton, typedMatches } from "@/components/dialog";
import type { FormAction } from "@/components/forms";
import { ToastProvider, resetToasts } from "@/components/toast";
import { confirmTextMatches } from "@/components/typed-confirm";
import { $, at, byRole, cleanup, click, press, render, settle, type } from "./harness";

vi.mock("next/navigation", async () => (await import("./harness")).navigation);
vi.mock("next/link", async () => (await import("./harness")).link);

beforeEach(() => at("/platform/institutes"));
afterEach(() => {
  cleanup();
  resetToasts();
  vi.clearAllMocks();
});

describe("typed confirmation", () => {
  it("matches the same words, whatever the case or spacing, and never an empty answer", () => {
    expect(typedMatches("riverside.zinny.in", "riverside.zinny.in")).toBe(true);
    expect(typedMatches("  Delete   Riverside College ", "delete Riverside College")).toBe(true);
    expect(typedMatches("riverside.zinny", "riverside.zinny.in")).toBe(false);
    expect(typedMatches("", "")).toBe(false);
  });

  it("gives the server the same check, on what the form posted", () => {
    const form = (typed?: string) => {
      const data = new FormData();
      data.set("universityId", "u1");
      if (typed !== undefined) data.set("confirmText", typed);
      return data;
    };
    expect(confirmTextMatches(form("Riverside.Zinny.in "), "riverside.zinny.in")).toBe(true);
    expect(confirmTextMatches(form("riverside"), "riverside.zinny.in")).toBe(false);
    // Nothing typed, or a posted form without the box at all, never passes.
    expect(confirmTextMatches(form(""), "riverside.zinny.in")).toBe(false);
    expect(confirmTextMatches(form(), "riverside.zinny.in")).toBe(false);
  });
});

describe("ConfirmButton", () => {
  function suspend(action: FormAction) {
    return (
      <>
        <ToastProvider />
        <ConfirmButton
          title="Suspend Riverside College?"
          body="Its 412 students and staff can't sign in until you restore it."
          confirmLabel="Suspend institute"
          destructive
          typed="riverside.zinny.in"
          action={action}
          fields={{ universityId: "u1" }}
        >
          Suspend institute
        </ConfirmButton>
      </>
    );
  }

  it("names the thing and its effect, and confirms in solid red", () => {
    render(suspend(async () => null));
    click(byRole("button", "Suspend institute"));
    const dialog = byRole("alertdialog", "Suspend Riverside College?")!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.textContent).toContain("Its 412 students and staff can't sign in");
    expect(dialog.className).toContain("max-w-110");
    const confirm = [...dialog.querySelectorAll("button")].find((b) => b.textContent?.includes("Suspend institute"))!;
    expect(confirm.className).toContain("bg-danger");
  });

  it("wakes the button only when the web address is typed, and sends what was typed", async () => {
    const action = vi.fn<FormAction>(async () => ({ ok: "Riverside College is suspended.", at: 1 }));
    render(suspend(action));
    click(byRole("button", "Suspend institute"));
    const dialog = byRole("alertdialog")!;
    const confirm = () => [...dialog.querySelectorAll("button")].find((b) => b.textContent?.includes("Suspend institute"))!;
    const box = $<HTMLInputElement>('input[name="confirmText"]', dialog)!;
    expect(dialog.textContent).toContain("Type “riverside.zinny.in” to confirm");
    expect(confirm().disabled).toBe(true);
    type(box, "riverside.zinny");
    expect(confirm().disabled).toBe(true);
    expect(box.getAttribute("aria-invalid")).toBe("true");
    type(box, "riverside.zinny.in");
    expect(confirm().disabled).toBe(false);
    await act(async () => {
      confirm().click();
      await new Promise((r) => setTimeout(r, 20));
    });
    const data = action.mock.calls[0][1];
    expect(data.get("universityId")).toBe("u1");
    expect(data.get("confirmText")).toBe("riverside.zinny.in");
    await settle(200);
    expect(byRole("alertdialog")).toBeNull();
    expect(byRole("status", "Notifications")!.textContent).toContain("Riverside College is suspended.");
  });

  it("can't be sent with Enter before the text matches", async () => {
    const action = vi.fn<FormAction>(async () => ({ ok: "Riverside College is suspended.", at: 1 }));
    render(suspend(action));
    click(byRole("button", "Suspend institute"));
    const dialog = byRole("alertdialog")!;
    const box = $<HTMLInputElement>('input[name="confirmText"]', dialog)!;
    const form = box.form!;
    const confirm = () => [...dialog.querySelectorAll("button")].find((b) => b.textContent?.includes("Suspend institute"))!;
    type(box, "riverside");
    // The waiting button is still the form's default button, disabled: the browser won't send
    // a form with Enter when its default button is disabled (with no submit button at all and
    // one text field, it would).
    expect(confirm().type).toBe("submit");
    expect(confirm().disabled).toBe(true);
    expect(form.querySelector('button[type="submit"]')).toBe(confirm());
    // And should the form be sent anyway (Enter in an older browser, a script), nothing runs.
    await act(async () => {
      form.requestSubmit();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(action).not.toHaveBeenCalled();
    await settle(200);
    expect(byRole("alertdialog")).not.toBeNull();
    expect(byRole("status", "Notifications")!.textContent).not.toContain("suspended");
    // Once it matches, Enter sends it.
    type(box, "riverside.zinny.in");
    await act(async () => {
      form.requestSubmit();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(action).toHaveBeenCalledTimes(1);
    expect(action.mock.calls[0][1].get("confirmText")).toBe("riverside.zinny.in");
  });

  it("keeps an error in the dialog", async () => {
    render(suspend(async () => ({ error: "Type the institute's web address exactly, riverside.zinny.in.", at: 1 })));
    click(byRole("button", "Suspend institute"));
    type($<HTMLInputElement>('input[name="confirmText"]')!, "riverside.zinny.in");
    await act(async () => {
      [...byRole("alertdialog")!.querySelectorAll("button")].find((b) => b.textContent?.includes("Suspend institute"))!.click();
      await new Promise((r) => setTimeout(r, 20));
    });
    await settle(200);
    expect(byRole("alertdialog")!.querySelector('[role="alert"]')!.textContent).toContain("exactly, riverside.zinny.in");
  });

  it("closes on Escape and gives focus back to its button", async () => {
    render(
      <ConfirmButton title="Archive Weekday morning?" confirmLabel="Archive batch" onConfirm={() => {}}>
        Archive batch
      </ConfirmButton>,
    );
    const button = byRole("button", "Archive batch")!;
    button.focus();
    click(button);
    const dialog = byRole("dialog", "Archive Weekday morning?")!;
    expect(dialog.contains(document.activeElement)).toBe(true);
    // Not destructive: a plain dialog with the primary button.
    expect(dialog.getAttribute("role")).toBe("dialog");
    press("Escape");
    await settle(200);
    expect(byRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("runs onConfirm when there is no server action", async () => {
    const confirmed = vi.fn();
    render(
      <ConfirmButton title="Remove Riya Sharma?" confirmLabel="Remove student" destructive onConfirm={confirmed}>
        Remove student
      </ConfirmButton>,
    );
    click(byRole("button", "Remove student"));
    click([...byRole("alertdialog")!.querySelectorAll("button")].find((b) => b.textContent?.includes("Remove student")));
    expect(confirmed).toHaveBeenCalledTimes(1);
    await settle(200);
    expect(byRole("alertdialog")).toBeNull();
  });
});
