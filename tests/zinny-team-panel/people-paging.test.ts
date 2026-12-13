/**
 * The Users list pages through every account in 25, 50 or 100 rows (admin redesign, part 4,
 * Pagination): it says how many rows match across every page, so the page can read
 * "26–50 of 312", and a page past the end comes back empty with the total still right.
 */
import { afterAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { PEOPLE_PAGE_SIZE, listPeople, peopleCounts } from "@/modules/zinny-team-panel/services/people";
import { makeUser, setupCourse } from "../fixtures";
import { team } from "./helpers";

afterAll(() => closeDb());

describe("paging the Users list", () => {
  it("counts every matching row across the pages and honours the page size", async () => {
    const boss = await team("Zara Super", "super_admin");
    await setupCourse({ name: "Paging Institute" });
    for (let i = 0; i < 30; i++) await makeUser(`Paging Person ${String(i).padStart(2, "0")}`);

    const counts = await peopleCounts(boss);
    const first = await listPeople(boss, { pageSize: 25 });
    expect(first.pageSize).toBe(25);
    expect(first.rows).toHaveLength(25);
    // The total is the list's own count: one row per person per institute, like the tabs.
    expect(first.total).toBe(counts.all);
    expect(first.hasMore).toBe(first.total > 25);

    const second = await listPeople(boss, { pageSize: 25, page: 2 });
    expect(second.total).toBe(first.total);
    const firstKeys = new Set(first.rows.map((r) => `${r.userId}-${r.universityId}`));
    expect(second.rows.some((r) => firstKeys.has(`${r.userId}-${r.universityId}`))).toBe(false);
    // Rows carry no paging bookkeeping.
    expect(Object.keys(first.rows[0])).not.toContain("total");
  });

  it("narrows the total with the filters", async () => {
    const boss = await team("Zara Super", "super_admin");
    for (let i = 0; i < 3; i++) await makeUser(`Quokka Tester ${i}`);
    const found = await listPeople(boss, { q: "Quokka Tester", pageSize: 25 });
    expect(found.total).toBe(3);
    expect(found.rows).toHaveLength(3);
    expect(found.hasMore).toBe(false);
  });

  it("gives an empty page past the end, still with the total", async () => {
    const boss = await team("Zara Super", "super_admin");
    for (let i = 0; i < 2; i++) await makeUser(`Wombat Tester ${i}`);
    const past = await listPeople(boss, { q: "Wombat Tester", pageSize: 25, page: 9 });
    expect(past.rows).toEqual([]);
    expect(past.total).toBe(2);
    expect(past.hasMore).toBe(false);
  });

  it("falls back to 50 rows for a size it doesn't offer", async () => {
    const boss = await team("Zara Super", "super_admin");
    expect((await listPeople(boss, { pageSize: 7 })).pageSize).toBe(PEOPLE_PAGE_SIZE);
    expect((await listPeople(boss, {})).pageSize).toBe(PEOPLE_PAGE_SIZE);
    expect((await listPeople(boss, { pageSize: 100 })).pageSize).toBe(100);
  });
});
