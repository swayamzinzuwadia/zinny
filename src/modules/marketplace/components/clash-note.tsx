import type { Clash } from "@/server/core";
import { clashSentence } from "@/server/lib/clashes";
import { cx } from "@/components/ui";

/**
 * A timetable clash on the marketplace: names the other batch and when the two meet together.
 * Gold, because it needs attention.
 *
 * A seat in a batch whose weekly classes overlap one the buyer is already in can't be bought:
 * nobody can be in two classes at once (`blocked` says what that means here). When only a
 * moved or extra classes overlap, the seat can still be bought; `still` names what the buyer
 * can still do ("buy it", "check out").
 */
export function ClashNote({
  clashes,
  subject = "This batch",
  className,
  still = "buy it",
  blocked,
}: {
  clashes: Clash[] | undefined;
  subject?: string;
  className?: string;
  still?: string;
  blocked?: string;
}) {
  if (!clashes || clashes.length === 0) return null;
  const weekly = clashes.filter((c) => !c.date);
  return (
    <p role="status" className={cx("rounded-2xl bg-gold-soft px-4 py-3 text-[14px] leading-relaxed text-brand-deep", className)}>
      <span className="font-semibold">Timetable clash. </span>
      {weekly.length > 0
        ? `${clashSentence(weekly, subject)} ${blocked ?? "You can't be in two classes at once, so this seat can't be bought."}`
        : `${clashSentence(clashes, subject)} ${clashes.length === 1 ? "It is one class" : "They are single classes"}, so you can still ${still}.`}
    </p>
  );
}
