// @vitest-environment jsdom
/**
 * FilterBar (admin redesign 6.9): every filter lives in the address. It reads the address
 * (Back and shared links show the same filters), and writes it at once through
 * router.replace in a transition: the search 250 ms after typing stops, a pill's choice
 * straight away, the page starting again. Clear takes off its own filters and nothing else.
 */
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FilterBar, SEARCH_DELAY, type FilterDef } from "@/components/filter-bar";
import { $, $$, at, byRole, cleanup, click, navigations, render, router, settle, type } from "./harness";

vi.mock("next/navigation", async () => (await import("./harness")).navigation);
vi.mock("next/link", async () => (await import("./harness")).link);

const FILTERS: FilterDef[] = [
  { key: "role", label: "Role", anyLabel: "Any role", options: [{ value: "student", label: "Student" }, { value: "parent", label: "Parent" }] },
  { key: "account", label: "Account", anyLabel: "Any account", options: [{ value: "active", label: "Active" }, { value: "invited", label: "Invited" }] },
  { key: "phone", label: "Mobile number", anyLabel: "Either", more: true, options: [{ value: "yes", label: "Has a mobile number" }] },
  { kind: "dates", label: "Joined", fromKey: "from", toKey: "to", more: true },
];

const bar = (count = 312) => (
  <FilterBar
    search={{ label: "Search users", placeholder: "Name, email, phone or role" }}
    filters={FILTERS}
    sort={{ defaultKey: "name", options: [{ value: "name", label: "Name" }, { value: "joined", label: "Joined" }] }}
    count={count}
    noun={["user", "users"]}
  />
);

const lastReplace = () => router.replace.mock.calls.at(-1)?.[0];

/** A press with a mouse or a finger: pointerdown first (popups close on it), then the click, as separate turns. */
function tap(el: Element | null | undefined) {
  if (!el) throw new Error("Nothing to tap");
  act(() => {
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
  });
  act(() => {
    (el as HTMLElement).click();
  });
}

/** The popup opened last (popups are drawn on the page body, newest last). */
const newestPopup = () => $$("[data-popup]").at(-1)!;

/**
 * Searches that land late, as they do over the network: router.replace only records the
 * address, and `land()` shows it, as Next does when the new rows arrive.
 */
function landLate() {
  const waiting: string[] = [];
  const original = router.replace.getMockImplementation()!;
  router.replace.mockImplementation((href: string, options?: unknown) => {
    navigations.push({ kind: "replace", href, options });
    waiting.push(href);
  });
  return {
    waiting,
    land: () => act(() => window.history.replaceState({}, "", waiting.shift()!)),
    restore: () => router.replace.mockImplementation(original),
  };
}

beforeEach(() => at("/platform/people"));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("FilterBar", () => {
  it("reads the address: the search, each pill's value, the sort and the count", () => {
    at("/platform/people?q=ria&role=student&sort=joined&dir=desc&group=staff");
    render(bar());
    expect($<HTMLInputElement>('input[type="search"]')!.value).toBe("ria");
    expect(byRole("button", "Role: Student")).not.toBeNull();
    expect(byRole("button", "Account")).not.toBeNull();
    expect(byRole("button", /Sort: Joined, descending/)).not.toBeNull();
    expect(byRole("search")!.textContent).toContain("312 users");
    expect(byRole("button", "Clear")).not.toBeNull();
  });

  it("shows no Clear when nothing is set", () => {
    render(bar(1));
    expect(byRole("button", "Clear")).toBeNull();
    expect(byRole("search")!.textContent).toContain("1 user");
  });

  it("applies the search 250 ms after typing stops, in place and from the first page", () => {
    vi.useFakeTimers();
    at("/platform/people?page=4&group=staff");
    render(bar());
    const box = $<HTMLInputElement>('input[type="search"]')!;
    type(box, "de");
    act(() => vi.advanceTimersByTime(SEARCH_DELAY - 50));
    type(box, "dev");
    act(() => vi.advanceTimersByTime(SEARCH_DELAY - 10));
    expect(router.replace).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(20));
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith("/platform/people?group=staff&q=dev", { scroll: false, transitionTypes: ["list-filter"] });
  });

  it("applies a pill's choice at once, and its first option takes the filter off", async () => {
    at("/platform/people?page=2");
    render(bar());
    click(byRole("button", "Role"));
    const options = $$('[role="menuitemradio"]');
    expect(options.map((o) => o.textContent)).toEqual(["Any role", "Student", "Parent"]);
    expect(options[0].getAttribute("aria-checked")).toBe("true");
    click(options[1]);
    expect(lastReplace()).toBe("/platform/people?role=student");
    await settle();
    expect(byRole("button", "Role: Student")).not.toBeNull();
    click(byRole("button", "Role: Student"));
    click($$('[role="menuitemradio"]')[0]);
    expect(lastReplace()).toBe("/platform/people");
  });

  it("keeps the rarer filters under More filters; a pick in its dropdown with a mouse or a finger applies at once", async () => {
    render(bar());
    expect(byRole("button", /Mobile number/)).toBeNull();
    click(byRole("button", /More filters/));
    const panel = byRole("dialog", "More filters")!;
    expect(panel.textContent).toContain("Mobile number");
    expect(panel.textContent).toContain("Joined from");
    expect(panel.textContent).toContain("Joined to");
    // The dropdown's list is a popup of its own on the page body, outside the panel: a press
    // in it must not close the panel (and the list with it) before the click lands.
    click($('button[role="combobox"]', panel));
    const list = newestPopup();
    expect(panel.contains(list)).toBe(false);
    tap($$('[role="option"]', list).find((o) => o.textContent === "Has a mobile number"));
    expect(lastReplace()).toBe("/platform/people?phone=yes");
    await settle();
    expect(byRole("dialog", "More filters")).not.toBeNull();
    // The button counts what's set inside it.
    expect(byRole("button", /More filters/)!.textContent).toContain("1");
    // A press outside both still closes the panel.
    tap(document.body);
    expect(byRole("dialog", "More filters")).toBeNull();
  });

  it("takes a day picked with a mouse or a finger in More filters' calendar", async () => {
    render(bar());
    click(byRole("button", /More filters/));
    const panel = byRole("dialog", "More filters")!;
    // "Joined from" opens a calendar, another popup on the page body.
    click($$('button[aria-haspopup="dialog"]', panel)[0]);
    const day = $<HTMLButtonElement>("[data-day]:not([aria-disabled])", newestPopup())!;
    tap(day);
    expect(lastReplace()).toBe(`/platform/people?from=${day.dataset.day}`);
    await settle();
    expect(byRole("dialog", "More filters")).not.toBeNull();
  });

  it("takes a day picked with a pointer in a dates pill's calendar", async () => {
    render(<FilterBar filters={[{ kind: "dates", label: "Joined", fromKey: "from", toKey: "to" }]} />);
    click(byRole("button", "Joined"));
    const panel = newestPopup();
    click($$('button[aria-haspopup="dialog"]', panel)[1]);
    const day = $<HTMLButtonElement>("[data-day]:not([aria-disabled])", newestPopup())!;
    tap(day);
    expect(lastReplace()).toBe(`/platform/people?to=${day.dataset.day}`);
  });

  it("sorts from its menu, leaving the default sort out of the address", async () => {
    render(bar());
    click(byRole("button", /^Sort: Name/));
    click(byRole("menuitemradio", "Joined"));
    expect(lastReplace()).toBe("/platform/people?sort=joined");
    await settle();
    click(byRole("button", /^Sort: Joined/));
    click(byRole("menuitemradio", "Descending"));
    expect(lastReplace()).toBe("/platform/people?sort=joined&dir=desc");
  });

  it("clears its own filters and keeps the rest of the address", () => {
    at("/platform/people?q=ria&role=student&phone=no&from=2026-12-01&sort=joined&group=staff&page=3");
    render(bar());
    click(byRole("button", "Clear"));
    expect(lastReplace()).toBe("/platform/people?group=staff");
    expect($<HTMLInputElement>('input[type="search"]')!.value).toBe("");
  });

  it("keeps what was typed after a search it sent, when that search lands late", () => {
    vi.useFakeTimers();
    const late = landLate();
    try {
      render(bar());
      const box = $<HTMLInputElement>('input[type="search"]')!;
      type(box, "Riya");
      act(() => vi.advanceTimersByTime(SEARCH_DELAY));
      expect(late.waiting).toEqual(["/platform/people?q=Riya"]);
      // The list is still loading; typing goes on.
      type(box, "Riya Sha");
      late.land();
      expect(box.value).toBe("Riya Sha");
      act(() => vi.advanceTimersByTime(SEARCH_DELAY));
      expect(late.waiting).toEqual(["/platform/people?q=Riya+Sha"]);
      late.land();
      expect(box.value).toBe("Riya Sha");
    } finally {
      late.restore();
    }
  });

  it("keeps a trailing space while the search lands, so the next word doesn't run into the last", () => {
    vi.useFakeTimers();
    render(bar());
    const box = $<HTMLInputElement>('input[type="search"]')!;
    type(box, "Riya ");
    act(() => vi.advanceTimersByTime(SEARCH_DELAY));
    expect(lastReplace()).toBe("/platform/people?q=Riya");
    expect(box.value).toBe("Riya ");
    type(box, "Riya Sharma");
    act(() => vi.advanceTimersByTime(SEARCH_DELAY));
    expect(lastReplace()).toBe("/platform/people?q=Riya+Sharma");
    expect(box.value).toBe("Riya Sharma");
  });

  it("drops typing still waiting when the address changes from outside", () => {
    vi.useFakeTimers();
    render(bar());
    const box = $<HTMLInputElement>('input[type="search"]')!;
    type(box, "dev");
    // Back, before the pause is over: the address wins, and the typing isn't sent after it.
    act(() => window.history.pushState({}, "", "/platform/people?q=kabir"));
    expect(box.value).toBe("kabir");
    act(() => vi.advanceTimersByTime(SEARCH_DELAY * 2));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("follows the address when it changes from outside (Back, a link)", async () => {
    render(bar());
    act(() => window.history.pushState({}, "", "/platform/people?q=kabir"));
    await settle();
    expect($<HTMLInputElement>('input[type="search"]')!.value).toBe("kabir");
    expect(navigations.filter((n) => n.kind === "replace")).toEqual([]);
  });
});
