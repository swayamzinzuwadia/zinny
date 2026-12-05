import Link from "next/link";
import { DataTable, RowTitle } from "@/components/data-table";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Meter } from "@/components/meter";
import { Badge, Empty, PageHeader, Stat } from "@/components/ui";
import { canPlatform } from "@/server/core";
import { platformContext } from "@/server/context";
import { checkLicencesAction } from "@/modules/zinny-team-panel/actions";
import { NoAccess, PlanBadge, RenewalText } from "@/modules/zinny-team-panel/components/bits";
import { MODULE_LABEL } from "@/modules/zinny-team-panel/lib/constants";
import { formatCount, formatDate } from "@/modules/zinny-team-panel/lib/format";
import { listAlerts, listLicences } from "@/modules/zinny-team-panel/services/licences";

export const metadata = { title: "Licences" };

export default async function LicencesPage() {
  const actor = await platformContext();
  if (!canPlatform(actor, "platform.licences")) return <NoAccess section="Licences" />;
  const [rows, alerts] = await Promise.all([listLicences(actor), listAlerts(actor)]);
  const licensed = rows.filter((r) => r.licence);
  const renewing = licensed.filter((r) => r.daysLeft !== null && r.daysLeft >= 0 && r.daysLeft <= 30).length;
  const ended = licensed.filter((r) => r.daysLeft !== null && r.daysLeft < 0).length;
  // How many institutes are on each plan, by the plan's name, biggest first.
  const byPlan = new Map<string, number>();
  for (const r of licensed) byPlan.set(r.planName ?? "", (byPlan.get(r.planName ?? "") ?? 0) + 1);
  const planHint = [...byPlan].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${n} ${name}`).join(" · ") || "No licences yet";
  const nearCap = licensed.filter((r) => (r.studentPct ?? 0) >= 90 || (r.staffPct ?? 0) >= 90).length;

  return (
    <>
      <PageHeader
        title="Licences"
        subtitle="Plan, price, caps, modules and term for each institute, with usage against the caps. Setting up or renewing a licence invoices the institute for its plan. Warnings appear on the home page at 90% of a cap and 30 days before a licence ends."
        actions={
          <div className="flex flex-wrap items-start justify-end gap-2">
            <Link href="/platform/plans" className="inline-flex h-10 items-center whitespace-nowrap rounded-full border border-line bg-surface px-5 text-[14px] font-medium hover:border-brand/40">
              Plans and prices
            </Link>
          <ActionForm action={checkLicencesAction} className="flex flex-col items-end">
            <SubmitButton variant="secondary" pendingText="Checking…">
              Check all licences now
            </SubmitButton>
          </ActionForm>
          </div>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Licensed" value={`${formatCount(licensed.length)} of ${formatCount(rows.length)}`} hint={planHint} />
        <Stat label="Renewing in 30 days" value={formatCount(renewing)} hint={ended ? `${ended} already ended` : "None ended"} />
        <Stat label="At 90% of a cap" value={formatCount(nearCap)} hint="Students or staff" />
        <Stat label="Open warnings" value={formatCount(alerts.length)} hint={`${alerts.filter((a) => a.acknowledgedAt).length} marked as handled`} />
      </div>

      {rows.length === 0 ? (
        <Empty title="No institutes yet">Create an institute first, then set up its licence.</Empty>
      ) : (
        <DataTable
          label="Licences"
          rows={rows}
          rowKey={(r) => r.universityId}
          rowHref={(r) => `/platform/licences/${r.universityId}`}
          rowLabel={(r) => r.universityName}
          columns={[
            {
              key: "institute",
              header: "Institute",
              priority: 1,
              width: "minmax(180px, 1.6fr)",
              render: (r) => <RowTitle title={r.universityName} meta={[r.planName ?? "No licence", r.status !== "active" ? (r.status === "suspended" ? "Suspended" : r.status) : null].filter(Boolean).join(" · ")} />,
            },
            { key: "plan", header: "Plan", priority: 3, width: 120, render: (r) => <PlanBadge name={r.planName} /> },
            { key: "students", header: "Students", priority: 1, width: "minmax(120px, 1.1fr)", render: (r) => <Meter label="Students" showLabel={false} value={r.usage.students} max={r.licence?.studentCap ?? null} /> },
            { key: "staff", header: "Staff", priority: 3, width: "minmax(112px, 1fr)", render: (r) => <Meter label="Staff" showLabel={false} value={r.usage.staff} max={r.licence?.staffCap ?? null} /> },
            {
              key: "modules",
              header: "Modules",
              priority: 3,
              width: 96,
              align: "right",
              render: (r) =>
                r.licence ? (
                  <span className="text-muted tabular-nums" title={r.licence.modules.map((m) => MODULE_LABEL[m] ?? m).join(", ")}>
                    {r.licence.modules.length} of {Object.keys(MODULE_LABEL).length}
                  </span>
                ) : (
                  ""
                ),
            },
            {
              key: "term",
              header: "Term",
              priority: 2,
              width: "minmax(0, 1.5fr)",
              stack: "value",
              render: (r) =>
                r.licence ? (
                  <span
                    className="truncate"
                    title={`${formatDate(r.licence.startDate)} to ${formatDate(r.licence.endDate)}, ${r.licence.autoRenew ? "renews automatically" : "auto-renew off"}`}
                  >
                    <RenewalText daysLeft={r.daysLeft} />
                    <span className="text-muted"> · {r.licence.autoRenew ? "renews" : "auto-renew off"}</span>
                  </span>
                ) : (
                  <span className="text-muted">Not set</span>
                ),
            },
            {
              key: "warnings",
              header: "Warnings",
              priority: 2,
              width: "auto",
              stack: "status",
              render: (r) =>
                r.openAlerts > 0 ? (
                  <Badge tone="warn">
                    {r.openAlerts} warning{r.openAlerts === 1 ? "" : "s"}
                  </Badge>
                ) : (
                  <span className="text-muted">None</span>
                ),
            },
          ]}
          actions={(r) => ({ primary: { label: r.licence ? "Edit" : "Set up", icon: "edit", href: `/platform/licences/${r.universityId}` } })}
        />
      )}
    </>
  );
}
