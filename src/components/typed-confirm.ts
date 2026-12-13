/*
 * Typed confirmations (section 6.8): the most severe actions (Suspend, Archive, Pause selling,
 * End selling, deleting an institute) ask for the web address, or "delete" and the name, before
 * their button wakes up. The dialog posts what was typed as `confirmText`. The browser's check
 * is only a convenience: the server action checks it again with `confirmTextMatches` and refuses
 * otherwise. No "use client", so server actions can import it.
 */

/** Text typed to confirm matches when it is the same, ignoring case and extra spaces. */
export function typedMatches(typed: string, expected: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  return norm(expected) !== "" && norm(typed) === norm(expected);
}

/**
 * For the server action behind a typed confirmation: whether the form's `confirmText` is the
 * expected text. Refuse the action when it isn't:
 *
 *   if (!confirmTextMatches(data, institute.webAddress))
 *     return { error: `Type the web address exactly, ${institute.webAddress}.`, at: Date.now() };
 */
export function confirmTextMatches(data: FormData, expected: string): boolean {
  const typed = data.get("confirmText");
  return typeof typed === "string" && typedMatches(typed, expected);
}
