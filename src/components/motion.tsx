/**
 * Motion for the whole kit (section 6.12 of docs/v2/admin-redesign.md):
 *
 *   Morph        one half of a row-to-page morph; the same `morphName(kind, id)` on both sides
 *   MorphLink    a link that warms its page on intent and carries the open or close type
 *   MoveList     a list whose items glide to new places when filtered or sorted (MoveItem: one item)
 *   SheetMorph   the button a sheet grows from and folds back into (`opener`: the button's key)
 *   morphName    the one name for a record's morph: morphName("batch", id)
 *   useReducedMotion  whether the person asked for less motion (then nothing morphs)
 *
 * This file has no "use client", so server pages can call `morphName`; the components come
 * from ./motion-client.
 */
export { MOTION, morphName, sheetKey, sheetMorphName, type SheetTarget } from "./motion-names";
export { Morph, MorphLink, MoveItem, MoveList, SheetMorph, ViewTransition, addTransitionType, prefersReducedMotion, sheetIsOpen, useReducedMotion } from "./motion-client";
