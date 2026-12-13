/** Page sizes and ranges, shared by Pagination and the pages that read the address. Plain functions. */

export const PAGE_SIZES = [25, 50, 100] as const;

/** The rows a page shows, from the address: one of `sizes`, or `fallback`. */
export function pageSizeFrom(value: string | null | undefined, fallback = 50, sizes: readonly number[] = PAGE_SIZES): number {
  const n = Number(value);
  return sizes.includes(n) ? n : fallback;
}

/** The rows a page holds ("1–25 of 312"), or null when the page is past the end. */
export function pageRange(page: number, pageSize: number, total: number): { from: number; to: number; last: number } | null {
  const last = Math.max(1, Math.ceil(total / pageSize));
  const from = (page - 1) * pageSize + 1;
  if (total === 0 || from > total) return null;
  return { from, to: Math.min(page * pageSize, total), last };
}
