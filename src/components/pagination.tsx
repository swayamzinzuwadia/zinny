/**
 * Pagination (section 6.9 of docs/v2/admin-redesign.md), one component everywhere:
 *
 *   <Pagination page={2} pageSize={25} total={312} />           "26–50 of 312", Previous and Next,
 *                                                                and 25, 50 or 100 a page (`?size=`)
 *   <Pagination cursor={{ newer: "…", older: "…" }} />          logs by time: Newer and Older
 *
 * Every change lives in the address and applies in place. `pageSizeFrom(sp.size)` reads the
 * size on the server. No "use client" here, so server pages can call the helpers.
 */
export { PAGE_SIZES, pageRange, pageSizeFrom } from "./paging";
export { Pagination, type CursorMode, type PageMode } from "./pagination-client";
