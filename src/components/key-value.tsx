import type { ReactNode } from "react";
import { cx } from "./ui";

/*
 * KeyValue (section 6.8): facts for side panels and read views. "stacked" puts the label
 * (meta, muted) above the value; "inline" puts it beside the value, one fact a line, divided by
 * hairlines, as in a record's "Facts and actions" panel. A missing value reads "Not set".
 */

export type KeyValueItem = {
  label: string;
  value: ReactNode;
  /** A line under the value, muted. */
  hint?: ReactNode;
};

const COLUMNS = { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-2 lg:grid-cols-3" } as const;

const empty = (v: ReactNode) => v === null || v === undefined || v === false || v === "";

export function KeyValue({ items, layout = "stacked", columns = 1 }: { items: KeyValueItem[]; layout?: "stacked" | "inline"; columns?: 1 | 2 | 3 }) {
  if (layout === "inline")
    return (
      <dl className="divide-y divide-line">
        {items.map((it) => (
          <div key={it.label} className="flex min-w-0 items-baseline gap-4 py-2.5 first:pt-0 last:pb-0">
            <dt className="w-36 shrink-0 text-meta text-muted">{it.label}</dt>
            <dd className="min-w-0 flex-1 text-body text-ink">
              {empty(it.value) ? <span className="text-muted">Not set</span> : it.value}
              {it.hint && <div className="mt-0.5 text-meta text-muted">{it.hint}</div>}
            </dd>
          </div>
        ))}
      </dl>
    );
  return (
    <dl className={cx("grid gap-x-6 gap-y-4", COLUMNS[columns])}>
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <dt className="text-meta text-muted">{it.label}</dt>
          <dd className="mt-0.5 text-body text-ink">
            {empty(it.value) ? <span className="text-muted">Not set</span> : it.value}
            {it.hint && <div className="mt-0.5 text-meta text-muted">{it.hint}</div>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
