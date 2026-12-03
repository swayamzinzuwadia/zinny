import { Tabs } from "@/components/ui";

/** Finance, Fees: who owes what, the plans, and the rules they follow. */
export function FeesTabs({ uni, active }: { uni: string; active: "dues" | "plans" | "rules" }) {
  const base = `/${uni}/admin/finance/fees`;
  return (
    <Tabs
      active={active}
      tabs={[
        { key: "plans", label: "Plans", href: base },
        { key: "dues", label: "Dues", href: `${base}/dues` },
        { key: "rules", label: "Rules", href: `${base}/rules` },
      ]}
    />
  );
}
