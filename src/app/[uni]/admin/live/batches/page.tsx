import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar, type FilterDef } from "@/components/filter-bar";
import { formatDate } from "@/components/format";
import { Meter } from "@/components/meter";
import { morphName } from "@/components/motion";
import { Pagination, pageSizeFrom } from "@/components/pagination";
import { statusTone } from "@/components/status";
import { ActionLink, Badge, ButtonLink, Empty, PageHeader } from "@/components/ui";
import { reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { instituteBatches, newBatchOptions, type BatchPhase, type InstituteBatch } from "@/server/core";
import { hrefs } from "@/server/site/context";
import { NewBatchSheet } from "@/modules/live-classes/components/new-batch-sheet";
import { BATCH_LINK, NEW_BATCH, attendanceHref, workspaceHref } from "@/modules/live-classes/links";
import { batchRates } from "@/modules/live-classes/overview";
import { slotsLine } from "@/modules/live-classes/timetable";
import { newBatchAction } from "../actions";

export const metadata = { title: "Batches" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: string) => (UUID.test(v) ? v : undefined);

const PHASES: { value: BatchPhase; label: string }[] = [
  { value: "running", label: "Running" },
  { value: "upcoming", label: "Upcoming" },
  { value: "ended", label: "Ended" },
];
const SORTS = { course: "Course", starts: "Start date", seats: "Seats taken" } as const;
type Sort = keyof typeof SORTS;
const PAGE_SIZE = 50;

/** A batch's status word: Upcoming, Running or Ended by its dates; Enrolment closed or Full while running. */
function statusOf(b: InstituteBatch) {
  if (b.phase !== "running") return statusTone("batch", b.phase);
  if (b.taken + b.held >= b.seatLimit) return statusTone("batch", "full");
  if (b.status === "closed") return statusTone("batch", "closed");
  return statusTone("batch", "running");
}

/**
 * Live classes › Batches (admin redesign 4.4): every batch across all courses in reach, with its
 * days and times, dates, teachers, seats, link and attendance. Filters by status, department,
 * course and teacher, and a search. New batch is a sheet in the address (also in Create). A row
 * opens the batch's workspace (part 8), growing into its page; its quick action changes the batch's link.
 */
export default async function Batches({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const base = (await hrefs(uni)).app("/admin");
  const page = `${base}/live/batches`;
  const sees = reach(actor, "batch.view", university.id);
  if (!sees.all && sees.departmentIds.size === 0 && sees.batchIds.size === 0)
    return (
      <>
        <PageHeader title="Batches" />
        <Empty title="No batches for you here">Batches are for people who teach or look after them. Ask your Institute Admin if you need them.</Empty>
      </>
    );
  const creates = reach(actor, "batch.create", university.id);
  const canCreate = creates.all || creates.departmentIds.size > 0;

  const q = one(sp.q).trim().slice(0, 80);
  const phase = PHASES.find((p) => p.value === one(sp.status))?.value;
  const filters = { q: q || undefined, phase, departmentId: id(one(sp.dept)), courseId: id(one(sp.course)), teacherId: id(one(sp.teacher)) };
  const filtered = Object.values(filters).some(Boolean);
  const sheetOpen = one(sp.sheet) === NEW_BATCH && canCreate;
  const [everything, list, rates, options] = await Promise.all([
    instituteBatches(actor),
    filtered ? instituteBatches(actor, filters) : null,
    batchRates(actor),
    sheetOpen ? newBatchOptions(actor) : null,
  ]);
  const rows = list?.batches ?? everything.batches;
  const sort: Sort = (Object.keys(SORTS) as Sort[]).includes(one(sp.sort) as Sort) ? (one(sp.sort) as Sort) : "course";
  const dir = one(sp.dir) === "desc" ? "desc" : one(sp.dir) === "asc" ? "asc" : sort === "seats" ? "desc" : "asc";
  const sign = dir === "asc" ? 1 : -1;
  const sorted = [...rows].sort((a, b) => {
    if (sort === "starts") return sign * a.startDate.localeCompare(b.startDate) || a.courseTitle.localeCompare(b.courseTitle);
    if (sort === "seats") return sign * ((a.taken + a.held) / a.seatLimit - (b.taken + b.held) / b.seatLimit) || a.courseTitle.localeCompare(b.courseTitle);
    return sign * (a.courseTitle.localeCompare(b.courseTitle) || a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name));
  });
  const size = pageSizeFrom(one(sp.size), PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const pageNo = Math.min(Math.max(1, Number(one(sp.page)) || 1), pages);
  const shown = sorted.slice((pageNo - 1) * size, pageNo * size);

  // Filter choices from every batch in reach.
  const uniq = <T,>(items: T[], key: (x: T) => string) => [...new Map(items.map((x) => [key(x), x])).values()];
  const departments = uniq(everything.batches, (b) => b.departmentId).map((b) => ({ value: b.departmentId, label: b.departmentName }));
  const courses = uniq(everything.batches, (b) => b.courseId).map((b) => ({ value: b.courseId, label: b.courseTitle }));
  const teachers = uniq(
    everything.batches.flatMap((b) => b.teachers),
    (t) => t.userId,
  )
    .map((t) => ({ value: t.userId, label: t.name }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const filterDefs: FilterDef[] = [
    { key: "status", label: "Status", anyLabel: "Any status", options: PHASES },
    ...(departments.length > 1 ? [{ key: "dept", label: "Department", anyLabel: "Every department", options: departments }] : []),
    { key: "course", label: "Course", anyLabel: "Every course", options: courses },
    ...(teachers.length > 1 ? [{ key: "teacher", label: "Teacher", anyLabel: "Any teacher", options: teachers, more: true }] : []),
  ];

  const attends = reach(actor, "attendance.view", university.id);
  const updates = reach(actor, "batch.update", university.id);
  const changes = (b: InstituteBatch) => updates.all || updates.departmentIds.has(b.departmentId) || updates.batchIds.has(b.batchId);
  const followsAttendance = (b: InstituteBatch) => attends.all || attends.departmentIds.has(b.departmentId) || attends.batchIds.has(b.batchId);
  const running = everything.batches.filter((b) => b.phase === "running").length;
  const upcoming = everything.batches.filter((b) => b.phase === "upcoming").length;

  // Priority 1 and 2 fit 640 px; with the page column at 1280 (880 px) every column shows, Days and times whole.
  const columns: Column<InstituteBatch>[] = [
    {
      key: "course",
      header: "Batch",
      priority: 1,
      sortable: true,
      width: "minmax(148px, 1.6fr)",
      render: (b) => {
        const course = departments.length > 1 ? `${b.courseTitle} · ${b.departmentName}` : b.courseTitle;
        const days = slotsLine(b.slots);
        return (
          <RowTitle
            title={b.name}
            meta={
              <>
                {course}
                {/* Phones stack the row into a block without the Days and times column: it shows here instead. */}
                {days && <span className="block truncate md:hidden">{days}</span>}
              </>
            }
          />
        );
      },
    },
    {
      key: "timings",
      header: "Days and times",
      priority: 2,
      width: "minmax(180px, 1.4fr)",
      render: (b) => {
        const days = slotsLine(b.slots);
        return days ? (
          <span className="truncate tabular-nums" title={days}>
            {days}
          </span>
        ) : (
          <span className="text-muted">No timings</span>
        );
      },
    },
    {
      // The dates as the batch's state (Upcoming, Running, Ended); the dates themselves in its tooltip.
      key: "starts",
      header: "Dates",
      priority: 1,
      sortable: true,
      width: 104,
      stack: "status",
      render: (b) => {
        const st = statusOf(b);
        return (
          <span className="inline-flex min-w-0" title={`${formatDate(b.startDate)} to ${formatDate(b.endDate)}`}>
            <Badge tone={st.tone}>{st.word}</Badge>
          </span>
        );
      },
    },
    {
      key: "teachers",
      header: "Teachers",
      priority: 3,
      width: "minmax(88px, 1fr)",
      render: (b) =>
        b.teachers.length ? (
          <span className="truncate" title={b.teachers.map((t) => (t.role === "visiting_faculty" && t.endsAt ? `${t.name} (visiting, until ${formatDate(t.endsAt, { timeZone: university.timezone })})` : t.name)).join(", ")}>
            {b.teachers.map((t) => t.name).join(", ")}
          </span>
        ) : (
          <span className="font-medium text-warn">No teacher</span>
        ),
    },
    {
      key: "seats",
      header: "Seats",
      priority: 1,
      sortable: true,
      width: 96,
      stack: "value",
      render: (b) => <Meter value={b.taken + b.held} max={b.seatLimit} label={`Seats taken in ${b.courseTitle}, ${b.name}`} showLabel={false} />,
    },
    { key: "link", header: "Link", priority: 3, width: 56, render: (b) => (b.hasLink ? "Set" : <span className="font-medium text-warn">None</span>) },
    {
      key: "attendance",
      header: "Attendance",
      align: "right",
      priority: 2,
      width: 112,
      stack: "value",
      render: (b) => {
        const r = rates.rates.get(b.batchId);
        if (!r || r.overall === null) return <span className="text-muted">None yet</span>;
        return (
          <span className="truncate tabular-nums" title={r.below ? `${r.below} below ${rates.threshold}%` : `Nobody below ${rates.threshold}%`}>
            {r.overall}%{r.below > 0 && <span className="text-meta font-medium text-warn"> · {r.below} below</span>}
          </span>
        );
      },
    },
  ];

  return (
    <div className="max-w-wide">
      <PageHeader
        title="Batches"
        facts={[`${everything.batches.length} ${everything.batches.length === 1 ? "batch" : "batches"}`, `${running} running`, upcoming ? `${upcoming} upcoming` : null]}
        actions={
          canCreate && (
            <ButtonLink href={`${page}?sheet=${NEW_BATCH}`} icon="add">
              New batch
            </ButtonLink>
          )
        }
      />
      <FilterBar
        search={{ label: "Search batches", placeholder: "Course or batch name" }}
        filters={filterDefs}
        sort={{ options: (Object.keys(SORTS) as Sort[]).map((k) => ({ value: k, label: SORTS[k] })), defaultKey: "course" }}
        count={rows.length}
        noun={["batch", "batches"]}
      />
      <DataTable
        label="Batches"
        columns={columns}
        rows={shown}
        rowKey={(b) => b.batchId}
        rowHref={(b) => workspaceHref(base, b.batchId)}
        rowMorph={(b) => morphName("batch", b.batchId)}
        rowLabel={(b) => `${b.courseTitle}, ${b.name}`}
        sort={{ key: sort, dir }}
        defaultSort={{ key: "course", dir: "asc" }}
        actions={(b) => ({
          // The batch's link, one click from the list (admin redesign, part 8: "change a batch's link" in 3 clicks).
          primary: changes(b) ? { label: b.hasLink ? "Change link" : "Set link", icon: "edit", href: workspaceHref(base, b.batchId, null, { sheet: BATCH_LINK }) } : null,
          more: [
            { label: "See classes this week", icon: "view", href: `${base}/live/timetable?batch=${b.batchId}` },
            ...(followsAttendance(b) ? [{ label: "See attendance", href: attendanceHref(base, b.batchId) }] : []),
            { label: "Open its schedule", icon: "forward" as const, href: workspaceHref(base, b.batchId, "schedule") },
          ],
        })}
        empty={
          filtered ? (
            <Empty title={q ? `No batches match “${q}”` : "No batches match these filters"}>
              Search by course or batch name, or clear the filters.
              <div className="mt-4">
                <ActionLink href={page}>Clear filters</ActionLink>
              </div>
            </Empty>
          ) : (
            <Empty title="No batches yet">A batch is a group of students with class days and times. {canCreate ? "Add the first one with New batch." : "Batches you teach or look after show here."}</Empty>
          )
        }
      />
      <Pagination page={pageNo} pageSize={size} total={sorted.length} defaultSize={PAGE_SIZE} noun={["batch", "batches"]} />
      {options && <NewBatchSheet uni={uni} me={actor.userId} options={options} action={newBatchAction} course={id(one(sp.course))} />}
    </div>
  );
}
