/**
 * Names and types for motion (section 6.12 of docs/v2/admin-redesign.md). Plain functions with
 * no React, so server pages, client components and tests share them.
 */

/** A short, CSS-safe id for any text (ids and keys can hold any character). */
function hashId(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const SAFE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The one view-transition name for a record, used on both sides of a morph: the row or card
 * that opens it and the header of its page. `morphName("batch", id)`.
 */
export function morphName(kind: string, id: string | number): string {
  const k = SAFE.test(kind) ? kind : hashId(kind);
  const raw = String(id);
  return `morph-${k}-${SAFE.test(raw) ? raw : hashId(raw)}`;
}

/** Transition types a navigation carries, so CSS knows what kind of move it is. */
export const MOTION = {
  /** A row or card opens its page. */
  open: "morph-open",
  /** The way back: the page shrinks into the row it came from. */
  close: "morph-close",
  /** A list was filtered, sorted or paged: rows move, the page stays. */
  filter: "list-filter",
  /** A sheet opens from the button that opened it. */
  sheet: "sheet-open",
} as const;

/** What opens a sheet: its `?sheet=` value and the other address parameters that belong to it. */
export type SheetTarget = { sheet: string; params?: Record<string, string> };

/** A sheet's identity, from its id and its parameters' values: "edit-person:1a2b". */
export function sheetKey(sheet: string, params?: Record<string, string | null | undefined>): string {
  const values = Object.keys(params ?? {})
    .sort()
    .map((k) => params?.[k] ?? "");
  return [sheet, ...values].join(":");
}

/**
 * The view-transition name a sheet and the button that opened it share. `opener` is that
 * button's own key (its `data-sheet-return`), so two buttons that open one sheet (New batch in
 * the header and in the empty state, Edit on two rows of one person) never share a name.
 */
export const sheetMorphName = (key: string, opener?: string | null) => morphName("sheet", opener ? `${key}@${opener}` : key);
