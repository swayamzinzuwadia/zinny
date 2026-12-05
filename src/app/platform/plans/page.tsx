import { DataTable, RowTitle } from "@/components/data-table";
import { ToastProvider } from "@/components/toast";
import { Badge, ButtonLink, Empty, Notice, PageHeader } from "@/components/ui";
import { canPlatform } from "@/server/core";
import { platformContext } from "@/server/context";
import { archivePlanAction, deletePlanAction, restorePlanAction } from "@/modules/zinny-team-panel/actions";
import { NoAccess } from "@/modules/zinny-team-panel/components/bits";
import { isSuperAdmin } from "@/modules/zinny-team-panel/lib/access";
import { MODULE_LABEL } from "@/modules/zinny-team-panel/lib/constants";
import { formatCount, formatINR, plural } from "@/modules/zinny-team-panel/lib/format";
import { listPlans } from "@/modules/zinny-team-panel/services/plans";

export const metadata = { title: "Plans and prices" };

/** "₹7,20,000 for 12 months". */
const priceFor = (paise: number, months: number) => (paise === 0 ? `Free for ${plural(months, "month")}` : `${formatINR(paise)} for ${plural(months, "month")}`);

export default async function PlansPage({ searchParams }: { searchParams: Promise<{ created?: string; deleted?: string }> }) {
  const actor = await platformContext();
  if (!canPlatform(actor, "platform.licences")) return <NoAccess section="Plans and prices" />;
  const { created, deleted } = await searchParams;
  const plans = await listPlans(actor);
  const canEdit = isSuperAdmin(actor);
  const moduleCount = Object.keys(MODULE_LABEL).length;

  return (
    <>
      {/* Archive, Restore and Delete say they're done in a toast. */}
      <ToastProvider />
      <PageHeader
        title="Plans and prices"
        subtitle="What Zinny sells and at what price. A new licence takes its plan's price and the institute is invoiced for it automatically. A price change applies to new licences and to renewals."
        actions={canEdit ? <ButtonLink href="/platform/plans/new">Add a plan</ButtonLink> : undefined}
      />

      {created && (
        <div className="mb-6">
          <Notice>The plan is created. It can be chosen for licences now.</Notice>
        </div>
      )}
      {deleted && (
        <div className="mb-6">
          <Notice>The plan is deleted.</Notice>
        </div>
      )}

      <DataTable
        label="Plans"
        rows={plans}
        rowKey={(p) => p.id}
        rowHref={canEdit ? (p) => `/platform/plans/${p.id}` : undefined}
        rowLabel={(p) => p.name}
        columns={[
          {
            key: "plan",
            header: "Plan",
            priority: 1,
            width: "minmax(180px, 2fr)",
            render: (p) => (
              <RowTitle
                title={
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate">{p.name}</span>
                    {p.archivedAt && <Badge>Archived</Badge>}
                  </span>
                }
                meta={p.description || undefined}
              />
            ),
          },
          {
            key: "price",
            header: "Price before GST",
            priority: 1,
            width: "minmax(0, 1.4fr)",
            render: (p) => <span className="truncate font-medium text-ink tabular-nums">{priceFor(p.pricePaise, p.billingMonths)}</span>,
          },
          { key: "gst", header: "GST", priority: 3, width: 72, align: "right", render: (p) => `${p.gstRateBp / 100}%` },
          {
            key: "caps",
            header: "Caps",
            priority: 2,
            width: "minmax(0, 1.2fr)",
            render: (p) => `${formatCount(p.studentCap)} students · ${formatCount(p.staffCap)} staff`,
          },
          {
            key: "modules",
            header: "Modules",
            priority: 3,
            width: 96,
            align: "right",
            render: (p) => (
              <span className="text-muted tabular-nums" title={p.modules.map((m) => MODULE_LABEL[m] ?? m).join(", ")}>
                {p.modules.length} of {moduleCount}
              </span>
            ),
          },
          { key: "licences", header: "Licences", priority: 1, width: 88, align: "right", render: (p) => formatCount(p.institutes) },
        ]}
        actions={
          canEdit
            ? (p) => ({
                primary: { label: "Edit", href: `/platform/plans/${p.id}` },
                more: [
                  p.archivedAt
                    ? { label: "Restore", action: restorePlanAction, fields: { planId: p.id } }
                    : {
                        label: "Archive",
                        action: archivePlanAction,
                        fields: { planId: p.id },
                        confirm: {
                          title: `Archive ${p.name}?`,
                          body: `It can't be chosen for new licences, and licences on it don't renew automatically.${p.institutes ? ` The ${plural(p.institutes, "institute")} on it keep${p.institutes === 1 ? "s" : ""} it.` : ""}`,
                          confirmLabel: "Archive plan",
                        },
                      },
                  ...(p.institutes === 0
                    ? [{ label: "Delete", action: deletePlanAction, fields: { planId: p.id }, confirm: { title: `Delete ${p.name}?`, body: "The plan goes for good. This can't be undone.", confirmLabel: "Delete plan", destructive: true } }]
                    : []),
                ],
              })
            : undefined
        }
        empty={<Empty title="No plans yet">A plan is what Zinny sells: its price, caps and modules. {canEdit ? "Add the first one." : ""}</Empty>}
      />

      <p className="mt-4 text-meta text-muted">
        {canEdit
          ? "Existing licences keep their price until they renew; renewals use the plan's price on the day they renew. A discount is given on the licence, not the plan."
          : "Only a Super Admin can add, change or archive plans."}
      </p>
    </>
  );
}
