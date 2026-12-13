// @vitest-environment jsdom
/**
 * Pagination (admin redesign 6.9): "1–25 of 312", Previous and Next as icon buttons that go
 * quiet at the edges, 25, 50 or 100 a page in the address, and cursor paging labelled Newer
 * and Older for logs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAGE_SIZES, Pagination, pageRange, pageSizeFrom } from "@/components/pagination";
import { $, at, byRole, cleanup, click, render, router } from "./harness";

vi.mock("next/navigation", async () => (await import("./harness")).navigation);
vi.mock("next/link", async () => (await import("./harness")).link);

beforeEach(() => at("/platform/people?q=ria"));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const range = () => byRole("navigation", "Pages")!.textContent;

describe("the page maths", () => {
  it("reads only the sizes it offers", () => {
    expect(PAGE_SIZES).toEqual([25, 50, 100]);
    expect(pageSizeFrom("100")).toBe(100);
    expect(pageSizeFrom("7")).toBe(50);
    expect(pageSizeFrom(null, 25)).toBe(25);
  });

  it("works out the rows of a page, and nothing past the end", () => {
    expect(pageRange(1, 25, 312)).toEqual({ from: 1, to: 25, last: 13 });
    expect(pageRange(13, 25, 312)).toEqual({ from: 301, to: 312, last: 13 });
    expect(pageRange(14, 25, 312)).toBeNull();
    expect(pageRange(1, 25, 0)).toBeNull();
  });
});

describe("Pagination", () => {
  it("reads 1–25 of 312, with Previous off on the first page", () => {
    render(<Pagination page={1} pageSize={25} total={312} />);
    expect(range()).toContain("1–25 of 312");
    const prev = byRole("button", "Previous page")!;
    expect(prev.hasAttribute("disabled")).toBe(true);
    expect(prev.getAttribute("title")).toBe("Previous page");
    const next = byRole("link", "Next page")!;
    expect(next.getAttribute("href")).toBe("/platform/people?q=ria&page=2");
    click(next);
    expect(router.replace).toHaveBeenCalledWith("/platform/people?q=ria&page=2", { scroll: true, transitionTypes: ["list-filter"] });
  });

  it("turns Next off on the last page, and Previous goes back, dropping page=1", () => {
    at("/platform/people?q=ria&page=2");
    render(<Pagination page={2} pageSize={25} total={50} />);
    expect(range()).toContain("26–50 of 50");
    expect(byRole("button", "Next page")!.hasAttribute("disabled")).toBe(true);
    expect(byRole("link", "Previous page")!.getAttribute("href")).toBe("/platform/people?q=ria");
  });

  it("says so past the last page, and Previous goes to the last one", () => {
    at("/platform/people?page=20");
    render(<Pagination page={20} pageSize={25} total={312} />);
    expect(range()).toContain("Past the last page of 312");
    expect(byRole("link", "Previous page")!.getAttribute("href")).toBe("/platform/people?page=13");
  });

  it("changes the page size in the address and starts again from the first page", () => {
    at("/platform/people?q=ria&page=3");
    render(<Pagination page={3} pageSize={25} total={312} defaultSize={50} noun={["user", "users"]} />);
    click(byRole("button", "25 per page"));
    click(byRole("menuitemradio", "100 users per page"));
    expect(router.replace).toHaveBeenLastCalledWith("/platform/people?q=ria&size=100", expect.objectContaining({ transitionTypes: ["list-filter"] }));
    click(byRole("button", "25 per page"));
    click(byRole("menuitemradio", "50 users per page"));
    // The default size leaves the address.
    expect(router.replace).toHaveBeenLastCalledWith("/platform/people?q=ria", expect.anything());
  });

  it("shows nothing for an empty list", () => {
    render(<Pagination page={1} pageSize={25} total={0} />);
    expect(byRole("navigation", "Pages")).toBeNull();
  });

  it("pages a log by cursor, labelled Newer and Older", () => {
    at("/platform/monitor/activity?person=p1&before=c9");
    render(<Pagination cursor={{ newer: "c1", older: "c2" }} shown={50} />);
    const newer = byRole("link", "Newer")!;
    const older = byRole("link", "Older")!;
    expect(newer.getAttribute("href")).toBe("/platform/monitor/activity?person=p1&after=c1");
    expect(older.getAttribute("href")).toBe("/platform/monitor/activity?person=p1&before=c2");
    expect(range()).toContain("Showing 50");
    cleanup();
    render(<Pagination cursor={{ newer: null, older: "c2" }} />);
    expect(byRole("button", "Newer")!.hasAttribute("disabled")).toBe(true);
    expect($("a", byRole("navigation", "Pages")!)!.textContent).toContain("Older");
  });
});
