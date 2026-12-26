/**
 * What each kind of listing is called, in the words of admin redesign 4.14: one name per kind
 * on every screen, filter and export.
 */
import type { ListingKind } from "./schema";

export const SELL_LABEL: Record<ListingKind, string> = { course: "Recorded course", lecture: "Recorded lecture", combo: "Combo", batch: "Seat in a live batch" };

/**
 * One value of an address's query parameter. `?q=a&q=b` reaches a page as a list, whatever the
 * page's types say: the first value is used, so a doubled parameter never breaks the page.
 */
export function oneValue(v: string | string[] | undefined): string {
  return ((Array.isArray(v) ? v[0] : v) ?? "").trim();
}
