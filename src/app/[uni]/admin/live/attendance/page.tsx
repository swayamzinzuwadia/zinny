import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar, type FilterDef } from "@/components/filter-bar";
import { formatDate, formatRange } from "@/components/format";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Pagination, pageSizeFrom } from "@/components/pagination";
import { Section } from "@/components/section";
import { StatStrip } from "@/components/stat-strip";
import { statusTone } from "@/components/status";
import { ActionAnchor, Badge, Empty, PageHeader } from "@/components/ui";
import { reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { AppError } from "@/server/errors";
import { hrefs } from "@/server/site/context";
import { sendAlertsNowAction } from "@/modules/live-classes/actions";
import { registerHref, workspaceHref } from "@/modules/live-classes/links";
import { instituteAttendance, type InstituteAttendance, type LowStudent, type RankedBatch } from "@/modules/live-classes/overview";
import { attendanceReport } from "@/modules/live-classes/reports";
import { canSetThreshold } from "@/modules/live-classes/staff";
import { reportParams } from "./report-params";

export const metadata = { title: "Attendance" };
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const PAGE_SIZE = 50;

type Recent = InstituteAttendance["recent"][number];
type ReportRow = Record<string, unknown> & { _key: string };

/**
 * Live classes › Attendance (admin redesign 4.4, part 8): across every running batch in the
 * person's attendance reach (faculty their own batches): the overall figure, classes recorded
 * and not, students below the threshold, registers left unlocked; the latest registers; the
 * students below the threshold (the list the weekly alert builds); batches ranked; the
 * attendance report with its filters and CSV; and this week's alerts. Send alerts now is for the
 * Institute Admin.
 */
export default async function AttendancePage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const at = (await hrefs(uni)).app("/admin");
  const r = reach(actor, "attendance.view", university.id);
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0)
    return (
      <>
        <PageHeader title="Attendance" />
        <Empty title="No attendance for you here">Attendance is for people who teach or look after batches. Ask your Institute Admin if you need it.</Empty>
      </>
    );
  const query = reportParams(sp);
  const [data, report] = await Promise.all([
    instituteAttendance(actor),
    attendanceReport(actor, query).catch((e) => {
      if (e instanceof AppError) return { error: e.message };
      throw e;
    }),
  ]);
  const canSend = canSetThreshold(actor);

  const recentColumns: Column<Recent>[] = [
    { key: "class", header: "Class", priority: 1, width: "minmax(180px, 2fr)", render: (c) => <RowTitle title={c.label} meta={`${formatDate(c.date)}, ${formatRange(c.startTime, c.endTime)}`} /> },
    { key: "attendance", header: "Present", align: "right", priority: 2, width: 96, render: (c) => (c.percent === null ? <span className="text-muted">–</span> : <span className="tabular-nums">{c.percent}%</span>) },
    {
      key: "register",
      header: "Register",
      priority: 1,
      width: 112,
      stack: "status",
      render: (c) => {
        const s = statusTone("register", c.register);
        return <Badge tone={s.tone}>{s.word}</Badge>;
      },
    },
  ];
  const lowColumns: Column<LowStudent>[] = [
    { key: "student", header: "Student", priority: 1, width: "minmax(160px, 1.4fr)", render: (l) => <RowTitle title={l.name} meta={l.label} /> },
    { key: "percent", header: "Attendance", align: "right", priority: 1, width: 104, stack: "value", render: (l) => <span className="font-medium text-warn tabular-nums">{l.percent}%</span> },
    { key: "held", header: "Attended", align: "right", priority: 2, width: 104, render: (l) => <span className="tabular-nums">{`${l.attended} of ${l.held}`}</span> },
  ];
  const batchColumns: Column<RankedBatch>[] = [
    { key: "batch", header: "Batch", priority: 1, width: "minmax(180px, 2fr)", render: (b) => <RowTitle title={b.label} meta={`${b.students} ${b.students === 1 ? "student" : "students"}`} /> },
    { key: "overall", header: "Attendance", align: "right", priority: 1, width: 104, stack: "value", render: (b) => (b.overall === null ? <span className="text-muted">None yet</span> : <span className="tabular-nums">{b.overall}%</span>) },
    { key: "below", header: `Below ${data.threshold}%`, align: "right", priority: 2, width: 104, render: (b) => <span className={b.below ? "font-medium text-warn tabular-nums" : "tabular-nums"}>{b.below}</span> },
    { key: "recorded", header: "Classes", align: "right", priority: 3, width: 88, render: (b) => <span className="tabular-nums">{b.recorded}</span> },
  ];

  // The report: every student's attendance in each batch, with the filters in the address.
  const filters: FilterDef[] = [
    { kind: "dates", label: "Classes between", fromKey: "from", toKey: "to" },
    { key: "batch", label: "Batch", anyLabel: "Every batch", options: data.batches.map((b) => ({ value: b.batchId, label: b.label })) },
  ];
  const rows: ReportRow[] = "rows" in report ? report.rows.map((x, i) => ({ ...x, _key: `${i}` })) : [];
  const size = pageSizeFrom(one(sp.size), PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(Math.max(1, Number(one(sp.page)) || 1), pages);
  const shown = rows.slice((page - 1) * size, page * size);
  const reportColumns: Column<ReportRow>[] = [
    { key: "student", header: "Student", priority: 1, width: "minmax(160px, 1.6fr)", render: (x) => <RowTitle title={String(x.student)} meta={`${x.course}, ${x.batch}`} /> },
    { key: "classes", header: "Classes", align: "right", priority: 2, width: 80, render: (x) => <span className="tabular-nums">{String(x.classes)}</span> },
    { key: "present", header: "Present", align: "right", priority: 3, width: 80, render: (x) => <span className="tabular-nums">{String(x.present)}</span> },
    { key: "late", header: "Late", align: "right", priority: 3, width: 64, render: (x) => <span className="tabular-nums">{String(x.late)}</span> },
    { key: "absent", header: "Absent", align: "right", priority: 3, width: 72, render: (x) => <span className="tabular-nums">{String(x.absent)}</span> },
    {
      key: "attendance",
      header: "Attendance",
      align: "right",
      priority: 1,
      width: 104,
      stack: "value",
      render: (x) => (x.attendance === null ? <span className="text-muted">–</span> : <span className={x.belowThreshold === "Yes" ? "font-medium text-warn tabular-nums" : "tabular-nums"}>{String(x.attendance)}%</span>),
    },
  ];
  const csv = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => !!e[1]).map(([k, v]) => [k === "departmentId" ? "dept" : k === "courseId" ? "course" : k === "batchId" ? "batch" : k, v])).toString();

  return (
    <div className="max-w-wide">
      <PageHeader
        title="Attendance"
        facts={[`Across ${data.batches.length} running ${data.batches.length === 1 ? "batch" : "batches"}`, `Threshold ${data.threshold}%`]}
        actions={
          canSend ? (
            <ActionForm action={sendAlertsNowAction} confirm="Send this week's low-attendance alerts now? Each student below the threshold, and their HOD, is told at most once this week.">
              <input type="hidden" name="uni" value={uni} />
              <SubmitButton variant="secondary" icon="send" pendingText="Sending…">
                Send alerts now
              </SubmitButton>
            </ActionForm>
          ) : null
        }
      />
      <div className="space-y-8">
        <StatStrip
          label="Attendance across batches"
          items={[
            { label: "Attendance", value: data.overall === null ? "None yet" : `${data.overall}%`, definition: "Present and late, over every class recorded in Zinny, in batches running now." },
            { label: "Classes recorded", value: data.recorded, definition: `${data.notRecorded} ended without being recorded in Zinny (nobody started, joined or marked them).` },
            { label: `Below ${data.threshold}%`, value: data.below.length, definition: "Students under the threshold after 3 counted classes, as the weekly alert counts them." },
            { label: "Registers not locked", value: data.unlocked, definition: "Registers taken in the last 30 days that nobody has locked yet." },
          ]}
        />

        <Section title="Latest registers" description="Classes that ended in the last 14 days, newest first.">
          <DataTable
            label="Latest registers"
            columns={recentColumns}
            rows={data.recent}
            rowKey={(c) => c.key}
            rowHref={(c) => registerHref(at, c.batchId, c.date, c.startTime)}
            rowLabel={(c) => `${c.label}, ${formatDate(c.date)}`}
            empty={<Empty title="No classes ended in the last 14 days" />}
          />
        </Section>

        <div className="grid grid-cols-1 gap-8 xl:grid-cols-2">
          <Section title={`Below ${data.threshold}%`} description="Each gets a reminder on Mondays, with a summary for their HOD.">
            <DataTable
              label={`Students below ${data.threshold}%`}
              columns={lowColumns}
              rows={data.below}
              rowKey={(l) => `${l.userId}-${l.batchId}`}
              rowHref={(l) => workspaceHref(at, l.batchId, "attendance")}
              rowLabel={(l) => `${l.name}, ${l.label}`}
              empty={<Empty title="Nobody is below the threshold">Students show here after 3 counted classes below it.</Empty>}
            />
          </Section>
          <Section title="Batches" description="Lowest attendance first.">
            <DataTable
              label="Batches by attendance"
              columns={batchColumns}
              rows={data.batches}
              rowKey={(b) => b.batchId}
              rowHref={(b) => workspaceHref(at, b.batchId, "attendance")}
              rowLabel={(b) => b.label}
              empty={<Empty title="No running batches" />}
            />
          </Section>
        </div>

        <Section
          title="Attendance report"
          description="Each student in each batch, for the classes between the dates picked (the last 30 days unless you pick)."
          action={
            <ActionAnchor href={`${at}/live/attendance/attendance.csv${csv ? `?${csv}` : ""}`} icon="download">
              Download CSV
            </ActionAnchor>
          }
        >
          <FilterBar filters={filters} count={rows.length} noun={["row", "rows"]} />
          {"error" in report ? (
            <Empty title="This report couldn't run">{report.error}</Empty>
          ) : (
            <>
              <DataTable label="Attendance report" columns={reportColumns} rows={shown} rowKey={(x) => x._key} empty={<Empty title="No attendance in this range">Pick other dates, or another batch.</Empty>} />
              <Pagination page={page} pageSize={size} total={rows.length} defaultSize={PAGE_SIZE} noun={["row", "rows"]} />
            </>
          )}
        </Section>

        <Section title="Alerts this week" description={`Week of ${formatDate(data.week)}. Sent by the weekly job on Mondays, or with Send alerts now.`}>
          {data.alerts.length === 0 ? (
            <p className="text-body text-muted">No alerts sent this week.</p>
          ) : (
            <ul className="divide-y divide-line rounded-card border border-line bg-surface">
              {data.alerts.map((a) => (
                <li key={`${a.kind}-${a.userId}-${a.scope}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-body">
                  <span className="min-w-0">
                    <span className="font-medium">{a.name}</span>
                    <span className="block text-meta text-muted">{a.kind === "student" ? `Student, ${a.scopeLabel}` : `HOD summary, ${a.scopeLabel}`}</span>
                  </span>
                  <span className="text-meta text-muted">{formatDate(a.sentAt, { year: "auto", timeZone: university.timezone })}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}
