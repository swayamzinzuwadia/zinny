import type { ReactNode } from "react";

/**
 * What a demo site (ZINNY_DEMO=1, no email or SMS provider) shows in place of an email or a
 * text message. Callers render it only when demoCodesShown() is true.
 */
export function DemoNote({ children }: { children: ReactNode }) {
  return (
    <div role="note" data-demo-note className="rounded-2xl border border-dashed border-gold bg-gold-soft px-4 py-3 text-[14px] leading-relaxed text-gold-strong">
      <p className="font-semibold">Demo mode</p>
      <div className="mt-0.5">{children}</div>
    </div>
  );
}
