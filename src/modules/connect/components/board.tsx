import type { ReactNode } from "react";

/**
 * The green board that opens each of the connection's pages: one sentence a person could say
 * out loud, with whatever acts on it underneath and a few facts beside it.
 */
export function Board({ eyebrow, title, children, aside }: { eyebrow?: ReactNode; title: string; children?: ReactNode; aside?: ReactNode }) {
  return (
    <section className="relative overflow-hidden rounded-board bg-brand-deep px-6 py-7 text-canvas sm:px-8 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
        <div className="min-w-0">
          {eyebrow && <p className="mb-1.5 text-body text-canvas/70">{eyebrow}</p>}
          <h1 className="text-title font-semibold leading-tight sm:text-display">{title}</h1>
          {children && <div className="mt-5">{children}</div>}
        </div>
        {aside}
      </div>
    </section>
  );
}

/** A short list of facts on the board. A warn dot marks the ones that need a person. */
export function BoardFacts({ facts }: { facts: { text: string; attention?: boolean }[] }) {
  if (facts.length === 0) return null;
  return (
    <ul className="space-y-2 text-body text-canvas/90">
      {facts.map((f) => (
        <li key={f.text} className="flex items-center gap-2.5">
          <span aria-hidden className={f.attention ? "size-1.5 rounded-full bg-warn-soft" : "size-1.5 rounded-full bg-canvas/40"} />
          {f.text}
        </li>
      ))}
    </ul>
  );
}
