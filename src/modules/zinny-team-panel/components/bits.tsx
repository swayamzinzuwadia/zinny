/** Small building blocks shared by the /platform pages. Server components. */
import Link from "next/link";
import type { ReactNode } from "react";
import { Meter } from "@/components/meter";
import { statusTone } from "@/components/status";
import { Badge, Empty, cx, ActionLink } from "@/components/ui";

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

/** An institute's status in its one word and tone (statusTone): Active, Frozen, Suspended… */
export function StatusBadge({ status }: { status: string }) {
  const s = statusTone("institute", status);
  return <Badge tone={s.tone}>{s.word}</Badge>;
}

/** Seller states on the marketplace (core seller_access), in the status words; "To review" is gold for the Zinny team. */
type SellerKey = "applied" | "approved" | "paused" | "declined" | "off";

/** An institute's seller state in Zinny's words, from statusTone()'s one seller table (the marketplace's SellerBadge reads it too). */
export const SELLER_LABEL = Object.fromEntries(
  (["applied", "approved", "paused", "declined", "off"] as const).map((k) => [k, statusTone("seller", k, { side: "zinny" }).word]),
) as Record<SellerKey, string>;

/** An institute's seller state, in the words and tones of statusTone() on Zinny's side: "Not approved" is warn. */
export function SellerStateBadge({ state }: { state: SellerKey }) {
  const s = statusTone("seller", state, { side: "zinny" });
  return <Badge tone={s.tone}>{s.word}</Badge>;
}

/** A licence's plan by name (plans are data: see services/plans.ts). No name means no licence. */
export function PlanBadge({ name }: { name: string | null }) {
  if (!name) return <Badge tone="warn">No licence</Badge>;
  return <Badge>{name}</Badge>;
}

/**
 * Usage against a cap: the kit's Meter (`@/components/meter`), brand while there is room,
 * warn from 90%, danger over the cap. With no cap, just the count.
 */
export function UsageMeter({ label, used, cap, compact }: { label?: string; used: number; cap: number | null; compact?: boolean }) {
  return <Meter label={label ?? "Usage"} showLabel={!!label} value={used} max={cap} className={cx(compact ? "min-w-30" : "w-full")} />;
}

/** "Ends in 22 days" / "Ended 3 days ago" for a licence end date. */
export function RenewalText({ daysLeft }: { daysLeft: number | null }) {
  if (daysLeft === null) return null;
  if (daysLeft < 0) return <span className="text-danger">Ended {Math.abs(daysLeft)} day{daysLeft === -1 ? "" : "s"} ago</span>;
  if (daysLeft === 0) return <span className="text-warn">Ends today</span>;
  if (daysLeft <= 30) return <span className="text-warn">In {daysLeft} day{daysLeft === 1 ? "" : "s"}</span>;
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

/**
 * Hides a table column below 1280 px. Kept for old tables; DataTable (`@/components/data-table`)
 * hides columns by their priority and the table's own width instead.
 */
export const WIDE_ONLY = "hidden xl:table-cell";

/** A column heading of the old panel tables. */
export type Column = string | { label: ReactNode; className?: string };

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
