import { Tabs } from "@/components/ui";

/** Finance › Invoices' two tabs (admin redesign 4.7): the invoices, and the categories they are raised under. */
export function InvoiceTabs({ base, active }: { base: string; active: "invoices" | "categories" }) {
  return (
    <Tabs
      active={active}
      tabs={[
        { key: "invoices", label: "Invoices", href: base },
        { key: "categories", label: "Categories", href: `${base}/categories` },
      ]}
    />
  );
}
