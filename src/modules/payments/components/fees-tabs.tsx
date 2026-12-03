import { Tabs } from "@/components/ui";

/** Finance, Fees: the plans, and the rules they follow. */
export function FeesTabs({ uni, active }: { uni: string; active: "plans" | "rules" }) {
  const base = `/${uni}/admin/finance/fees`;
  return (
    <Tabs
      active={active}
      tabs={[
        { key: "plans", label: "Plans", href: base },
        { key: "rules", label: "Rules", href: `${base}/rules` },
      ]}
    />
  );
}
