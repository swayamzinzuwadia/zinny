/**
 * What each kind of listing is called, in the words of admin redesign 4.14: one name per kind
 * on every screen, filter and export.
 */
import type { ListingKind } from "./schema";

export const SELL_LABEL: Record<ListingKind, string> = { course: "Recorded course", lecture: "Recorded lecture", combo: "Combo", batch: "Seat in a live batch" };
