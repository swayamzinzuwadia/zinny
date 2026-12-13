/**
 * How many of an area's pages fit as top-bar tabs (6.6), with the rest under More. Pure, so
 * the overflow test can hold it to the measured widths.
 *
 * Tabs keep their order. The page you are on always shows: when it would fall under More, the
 * last tabs before it give way. Returns the indexes shown, in order; the rest go under More.
 */
export function fitTabs(widths: readonly number[], available: number, active: number, moreWidth: number): number[] {
  const all = widths.map((_, i) => i);
  const total = widths.reduce((s, w) => s + w, 0);
  if (total <= available) return all;
  const budget = available - moreWidth;
  const shown: number[] = [];
  let used = 0;
  for (const i of all) {
    if (used + widths[i] > budget) break;
    shown.push(i);
    used += widths[i];
  }
  if (active >= 0 && active < widths.length && !shown.includes(active)) {
    // Make room for the current page by dropping tabs from the end.
    while (shown.length > 0 && used + widths[active] > budget) used -= widths[shown.pop()!];
    if (used + widths[active] <= budget) shown.push(active);
  }
  return shown.sort((a, b) => a - b);
}

/** Total width the shown tabs and the More button take. */
export function fittedWidth(widths: readonly number[], shown: readonly number[], moreWidth: number): number {
  const tabs = shown.reduce((s, i) => s + widths[i], 0);
  return shown.length === widths.length ? tabs : tabs + moreWidth;
}
