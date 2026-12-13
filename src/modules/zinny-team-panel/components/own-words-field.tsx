"use client";

import type { FormEvent, ReactNode } from "react";

/**
 * The "In my own words" box on the support start form. Focusing it or typing in it picks the
 * "In my own words" choice (`radioId`), so words typed without clicking the choice first are
 * the reason that is saved, never thrown away for the quick reason that was picked before.
 */
export function OwnWordsField({ radioId, className, children }: { radioId: string; className?: string; children: ReactNode }) {
  const pick = (e: FormEvent<HTMLElement>) => {
    const radio = e.currentTarget.ownerDocument.getElementById(radioId);
    if (radio instanceof HTMLInputElement && !radio.checked) radio.checked = true;
  };
  return (
    <label className={className} onFocus={pick} onInput={pick}>
      {children}
    </label>
  );
}
