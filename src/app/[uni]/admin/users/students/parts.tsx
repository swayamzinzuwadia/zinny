import { formatMoney } from "@/components/format";
import { cx } from "@/components/ui";
import type { ClassDot } from "@/modules/live-classes/students";
import type { StudentFeeState } from "@/modules/payments/fees";
import { formatDate } from "@/server/lib/dates";

/** How a student came in, in the words staff use. */
export const SOURCE_LABEL = { website: "Website", staff: "Added by staff", import: "Added by staff", joining_code: "Joining code", marketplace: "Marketplace" } as const;
/** The same, as it reads on the student's own page. */
export const SOURCE_LINE = { website: "From your website", staff: "Added by staff", import: "Added from a list", joining_code: "Joined with your code", marketplace: "From the marketplace" } as const;

/**
 * Money on the students list and a student's page, in whole rupees ("₹3,541" for 3,540.50):
 * paise belong only on invoices, receipts, order sheets and payment forms (section 6.11).
 */
export const rupees = (paise: number) => formatMoney(paise);

/** A mobile as people read it: "+919820041127" is "98200 41127". Anything else is shown as it is. */
export function showPhone(phone: string) {
  const m = /^\+91(\d{5})(\d{5})$/.exec(phone.replace(/[\s-]/g, ""));
  return m ? `${m[1]} ${m[2]}` : phone;
}

/**
 * A small pill. Warn only where a person is needed soon (money due, a seat to find). `gold` is
 * the old name for warn, still accepted so nothing outside breaks; it is never gold.
 */
export function Pill({ tone = "plain", title, children }: { tone?: "plain" | "brand" | "warn" | "gold" | "muted"; title?: string; children: React.ReactNode }) {
  const tones = { plain: "bg-canvas text-ink ring-1 ring-line", brand: "bg-brand-soft text-brand-strong", warn: "bg-warn-soft text-warn", gold: "bg-warn-soft text-warn", muted: "bg-canvas text-muted ring-1 ring-line" };
  return <span title={title} className={cx("inline-flex max-w-full items-center truncate rounded-full px-2.5 py-0.5 text-meta font-medium", tones[tone])}>{children}</span>;
}

/** "Paid", or what is due and by when, or instalments still to come, or "No fees yet" for someone who has neither paid nor owes. */
export function FeePill({ fee }: { fee: StudentFeeState | undefined }) {
  if (!fee) return <span className="text-meta text-muted">No fees yet</span>;
  if (fee.duePaise > 0) return <Pill tone="warn">{`${rupees(fee.duePaise)} due${fee.dueDate ? ` ${formatDate(fee.dueDate, { year: false })}` : ""}`}</Pill>;
  // Instalments still to come: nothing owed today, but not paid in full either.
  // Short enough for the list's fees column; the whole sentence is in the tooltip.
  if (fee.upcomingPaise > 0) {
    const next = fee.nextDueDate ? formatDate(fee.nextDueDate, { year: false }) : null;
    const full = `${rupees(fee.upcomingPaise)} to come${next ? `, next due ${next}` : ""}`;
    return <Pill title={full}>{next ? `Next due ${next}` : `${rupees(fee.upcomingPaise)} to come`}</Pill>;
  }
  return <Pill tone="brand">Paid</Pill>;
}

const DOT = { present: "bg-brand", late: "bg-warn", absent: "border border-danger bg-transparent" } as const;
const WORD = { present: "present", late: "late", absent: "absent" } as const;

/** Classes as dots, oldest first: green present, orange late, an empty red ring absent. */
export function ClassDots({ dots, size = "sm" }: { dots: ClassDot[]; size?: "sm" | "md" }) {
  if (dots.length === 0) return null;
  const count = (s: ClassDot["status"]) => dots.filter((d) => d.status === s).length;
  return (
    <span className={cx("flex flex-wrap", size === "md" ? "gap-2" : "gap-[5px]")} role="img" aria-label={`Last ${dots.length} classes: ${count("present")} present, ${count("late")} late, ${count("absent")} absent`}>
      {dots.map((d, i) => (
        <span key={i} title={`${formatDate(d.date, { year: false })}: ${WORD[d.status]}`} className={cx(size === "md" ? "size-[18px] rounded-md" : "size-[11px] rounded-sm", DOT[d.status])} />
      ))}
    </span>
  );
}
