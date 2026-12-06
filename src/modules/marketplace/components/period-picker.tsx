/**
 * The period of the marketplace's analytics (5.8): 7, 30 or 90 days, this month, last month,
 * this financial year, or custom dates. The named periods are links; custom dates are a date
 * range in the filter bar, which applies as soon as both are picked. Everything is in the
 * address, so a period can be shared and Back returns to the last one.
 */
import { FilterBar } from "@/components/filter-bar";
import { Segmented } from "@/components/segmented";
import { PERIOD_KEYS, PERIOD_LABEL, type PeriodKey } from "../analytics";

const SHORT: Record<Exclude<PeriodKey, "custom">, string> = {
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
  month: "This month",
  last_month: "Last month",
  fy: "This year",
};

/** `period=custom` when the address has dates, else the named period (30 days by default). */
export function periodFromSearch(sp: Record<string, string | string[] | undefined>): { period: string; from?: string; to?: string } {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  if (one(sp.from) || one(sp.to)) return { period: "custom", from: one(sp.from) || undefined, to: one(sp.to) || undefined };
  return { period: one(sp.period) || "30d" };
}

export function PeriodPicker({ basePath, active }: { basePath: string; active: PeriodKey }) {
  const items = PERIOD_KEYS.filter((k): k is Exclude<PeriodKey, "custom"> => k !== "custom").map((k) => ({
    value: k,
    label: SHORT[k],
    href: k === "30d" ? basePath : `${basePath}?period=${k}`,
  }));
  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="max-w-full overflow-x-auto">
        <Segmented label="Period" items={items} value={active === "custom" ? "" : active} />
      </div>
      <div className="min-w-0 flex-1 [&>*]:mb-0">
        <FilterBar filters={[{ kind: "dates", label: active === "custom" ? PERIOD_LABEL.custom : "Custom dates", fromKey: "from", toKey: "to" }]} noun={["day", "days"]} pageKey="page" />
      </div>
    </div>
  );
}
