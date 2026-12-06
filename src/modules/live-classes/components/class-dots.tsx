import { cx } from "@/components/ui";
import { formatDate } from "@/server/lib/dates";
import type { ClassDot } from "../students";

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
