"use client";

import { useState } from "react";

/**
 * Rows of a form that leave with a short shrink and fade (`fee-row-leave`) before they are
 * taken out. `leaving` holds their keys meanwhile, so totals and posted values skip them.
 */
export function useLeaving(onGone: (key: number) => void, ms = 180) {
  const [leaving, setLeaving] = useState<number[]>([]);
  function leave(key: number) {
    setLeaving((l) => (l.includes(key) ? l : [...l, key]));
    const quick = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => {
      onGone(key);
      setLeaving((l) => l.filter((k) => k !== key));
    }, quick ? 0 : ms);
  }
  return { leaving, leave };
}
