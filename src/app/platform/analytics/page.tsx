import { BarChart } from "@/components/charts";
import { DataTable } from "@/components/data-table";
import { Section } from "@/components/section";
import { PageHeader, Select, Stat, buttonClass } from "@/components/ui";
import { canPlatform } from "@/server/core";
import { platformContext } from "@/server/context";
import { NoAccess, StatusBadge } from "@/modules/zinny-team-panel/components/bits";
import { formatCount, formatDate, formatINRShort, formatMonth, formatRupees } from "@/modules/zinny-team-panel/lib/format";
import { analytics } from "@/modules/zinny-team-panel/services/analytics";

export const metadata = { title: "Analytics" };

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ university?: string }> }) {
  const actor = await platformContext();
  if (!canPlatform(actor, "platform.view_analytics")) return <NoAccess section="Analytics" />;
  const { university } = await searchParams;
  const a = await analytics(actor, { universityId: university });
  const one = a.universityId ? a.perUniversity.find((u) => u.id === a.universityId) : undefined;
  const scopeName = one?.name ?? "All institutes";
  const lastWeek = a.weeks.length - 1;
  const lastMonth = a.months.length - 1;

  return (
    <>
      <PageHeader
        title="Analytics"
        subtitle={`${one ? `${one.name} only` : "Across every institute"}, in India time. Weeks start on Monday. Students hold a student role; active students also have an active enrolment. Student fees are what students paid their institute, before refunds.`}
        actions={
          <form className="flex gap-2">
            <Select name="university" defaultValue={a.universityId ?? ""} aria-label="Institute" className="w-60">
              <option value="">All institutes</option>
              {a.perUniversity.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
            <button className={buttonClass("secondary")}>Show</button>
          </form>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {one ? (
          <Stat label="Students" value={formatCount(a.students)} hint={one.status === "suspended" ? "This institute is suspended" : "With a student role at this institute"} />
        ) : (
          <Stat label="Institutes" value={formatCount(a.universities.active)} hint={a.universities.suspended ? `Active, and ${a.universities.suspended} suspended` : "All active"} />
        )}
        <Stat label="Active students" value={formatCount(a.activeStudents)} hint={`Of ${formatCount(a.students)} students`} />
        <Stat label="Enrolments this week" value={formatCount(a.weeks[lastWeek]?.enrolments ?? 0)} hint={`${formatCount(a.weeks.reduce((s, w) => s + w.enrolments, 0))} in 12 weeks`} />
        <Stat label="Student fees this month" value={formatINRShort(a.months[lastMonth]?.paise ?? 0)} hint={`${formatINRShort(a.months.reduce((s, m) => s + m.paise, 0))} in 12 months`} />
      </div>
      <div className="mb-8 grid items-start gap-6 xl:grid-cols-2">
        <BarChart
          title="Enrolments per week"
          hint={scopeName}
          valueLabel="Enrolments"
          empty="No enrolments in the last 12 weeks"
          currentKey={a.weeks[lastWeek]?.week}
          data={a.weeks.map((w) => ({ key: w.week, label: formatDate(w.week, { year: false }), value: w.enrolments }))}
        />
        <BarChart
          title="Student fees per month"
          hint={scopeName}
          valueLabel="Student fees"
          unit="money"
          empty="No payments in the last 12 months"
          currentKey={a.months[lastMonth]?.month}
          data={a.months.map((m) => ({ key: m.month, label: formatMonth(m.month, { year: false }), value: m.paise }))}
        />
      </div>
      <Section title="By institute" description={one ? `${one.name} is chosen; pick another, or all institutes, above.` : undefined}>
        <DataTable
          label="By institute"
          rows={a.perUniversity}
          rowKey={(u) => u.id}
          rowHref={(u) => `/platform/analytics?university=${u.id}`}
          rowLabel={(u) => u.name}
          columns={[
            { key: "institute", header: "Institute", priority: 1, width: "minmax(180px, 2fr)", render: (u) => <span className="truncate">{u.name}</span> },
            { key: "status", header: "Status", priority: 3, width: 112, stack: "status", render: (u) => <StatusBadge status={u.status} /> },
            { key: "students", header: "Students", priority: 1, width: 104, align: "right", render: (u) => formatCount(u.students) },
            { key: "active", header: "Active students", priority: 2, width: 136, align: "right", render: (u) => formatCount(u.activeStudents) },
            { key: "enrolments", header: "Enrolments, 12 weeks", priority: 2, width: 168, align: "right", render: (u) => formatCount(u.enrolments12w) },
            { key: "month", header: "Fees this month", priority: 1, width: 136, align: "right", render: (u) => formatRupees(u.collectedMonth) },
            { key: "year", header: "Fees, 12 months", priority: 3, width: 136, align: "right", render: (u) => formatRupees(u.collected12m) },
          ]}
        />
      </Section>
    </>
  );
}
