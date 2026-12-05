/** Small building blocks shared by the /platform pages. Server components. */
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge, Empty, cx, ActionLink } from "@/components/ui";
import { formatCount } from "../lib/format";

/** Shown instead of a section the person's platform roles don't open. */
/** `who` is only for sections no role can be given: anything else depends on how roles are set up. */
export function NoAccess({ section, who }: { section: string; who?: string }) {
  return (
    <div className="mx-auto max-w-xl pt-10">
      <Empty title={`You don't have access to ${section}`}>
        {who ? `${who} can open this section.` : "Your role doesn't include this section."} Ask a Super Admin if you need it for your work.
        <div className="mt-4">
          <ActionLink href="/platform" icon="back">
            Back to the platform home
          </ActionLink>
        </div>
      </Empty>
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return status === "active" ? <Badge tone="brand">Active</Badge> : status === "suspended" ? <Badge tone="danger">Suspended</Badge> : <Badge>{status}</Badge>;
}

/** Seller states on the marketplace (core seller_access), in the status words; "To review" is gold for the Zinny team. */
export const SELLER_LABEL = { applied: "To review", approved: "Selling", paused: "Paused by Zinny", declined: "Not approved", off: "Not selling" } as const;

/** An institute's seller state: brand while it sells, red when Zinny stopped it, gold when Zinny must decide. */
export function SellerStateBadge({ state }: { state: keyof typeof SELLER_LABEL }) {
  const tone = state === "approved" ? "brand" : state === "applied" ? "gold" : state === "paused" || state === "declined" ? "danger" : "neutral";
  return <Badge tone={tone}>{SELLER_LABEL[state]}</Badge>;
}

/** A licence's plan by name (plans are data: see services/plans.ts). No name means no licence. */
export function PlanBadge({ name }: { name: string | null }) {
  if (!name) return <Badge tone="warn">No licence</Badge>;
  return <Badge>{name}</Badge>;
}

/**
 * Usage against a cap. Green while there is room, gold from 90% (needs attention),
 * red when over the cap.
 */
export function UsageMeter({ label, used, cap, compact }: { label?: string; used: number; cap: number | null; compact?: boolean }) {
  if (!cap) {
    return <span className="tabular text-[14px]">{formatCount(used)}</span>;
  }
  const ratio = used / cap;
  const tone = ratio > 1 ? "bg-danger" : ratio >= 0.9 ? "bg-gold" : "bg-brand";
  const pct = Math.min(100, ratio * 100);
  return (
    <div className={cx(compact ? "min-w-[120px]" : "w-full")}>
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        {label && <span className="text-muted">{label}</span>}
        <span className="tabular">
          <span className={cx("font-medium", ratio > 1 ? "text-danger" : ratio >= 0.9 ? "text-gold-strong" : "text-ink")}>{formatCount(used)}</span>
          <span className="text-muted"> of {formatCount(cap)}</span>
        </span>
      </div>
      <div
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-line"
        role="meter"
        aria-label={label ?? "Usage"}
        aria-valuemin={0}
        aria-valuemax={cap}
        aria-valuenow={used}
      >
        <div className={cx("h-full rounded-full", tone)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** "Ends in 22 days" / "Ended 3 days ago" for a licence end date. */
export function RenewalText({ daysLeft }: { daysLeft: number | null }) {
  if (daysLeft === null) return null;
  if (daysLeft < 0) return <span className="text-danger">Ended {Math.abs(daysLeft)} day{daysLeft === -1 ? "" : "s"} ago</span>;
  if (daysLeft === 0) return <span className="text-gold-strong">Ends today</span>;
  if (daysLeft <= 30) return <span className="text-gold-strong">In {daysLeft} day{daysLeft === 1 ? "" : "s"}</span>;
  return <span className="text-muted">In {daysLeft} days</span>;
}

/** A labelled value in a definition grid. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[12.5px] text-muted">{label}</dt>
      <dd className="mt-0.5 text-[14px]">{children || <span className="text-faint">Not set</span>}</dd>
    </div>
  );
}

/** Hides a table column below 1280 px, so a tablet keeps the columns that matter. Put it on the column's cells too. */
export const WIDE_ONLY = "hidden xl:table-cell";

export type Column = string | { label: ReactNode; className?: string };

/**
 * The panel's tables: like `Table` from `@/components/ui`, but a column can carry a class
 * (usually {@link WIDE_ONLY}) so tablets see the key columns without scrolling sideways.
 */
export function PanelTable({ head, children }: { head: Column[]; children: ReactNode }) {
  // The same head as the kit's Table: the sunken band, 40 px, and the cells' own 16 px padding,
  // so every heading sits on its column.
  return (
    <div className="relative overflow-x-auto rounded-card border border-line bg-surface shadow-card">
      <table className="w-full min-w-140 text-left text-body">
        <thead className="bg-sunken text-meta text-muted">
          <tr>
            {head.map((h, i) => {
              const col = typeof h === "string" ? { label: h } : h;
              return (
                <th key={i} scope="col" className={cx("h-10 border-b border-line-strong px-4 py-2 align-middle font-medium whitespace-nowrap", col.className)}>
                  {col.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

/** A plain link styled as a back link above a page header. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="mb-3 inline-block text-[13px] text-muted hover:text-brand">
      {children}
    </Link>
  );
}

/** Notice for filters that were ignored because they were malformed. */
export function FilterProblems({ problems }: { problems: string[] }) {
  if (!problems.length) return null;
  return (
    <p className="mb-4 rounded-xl bg-warn-soft px-3 py-2 text-[13px] text-warn">
      Ignored the {problems.join(", ")} filter{problems.length === 1 ? "" : "s"}: the value wasn&apos;t valid. Pick it again from the list.
    </p>
  );
}
