import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar, type FilterDef } from "@/components/filter-bar";
import { formatDate, formatRange } from "@/components/format";
import { Pagination, pageSizeFrom } from "@/components/pagination";
import { Segmented } from "@/components/segmented";
import { statusTone } from "@/components/status";
import { classHref } from "@/components/today-board";
import { ActionAnchor, ActionLink, Badge, ButtonLink, Empty, PageHeader } from "@/components/ui";
import { reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { instituteBatches, instituteTimetable } from "@/server/core";
import { minutesNowIn } from "@/server/lib/dates";
import { hrefs } from "@/server/site/context";
import { StateBadge } from "@/modules/live-classes/components/bits";
import { PrintButton } from "@/modules/live-classes/components/client";
import { ExtraClassSheet } from "@/modules/live-classes/components/extra-class-sheet";
import { MonthGrid, WeekGrid } from "@/modules/live-classes/components/timetable-views";
import { EXTRA_CLASS, NEW_BATCH } from "@/modules/live-classes/links";
import { quickChoices } from "@/server/services/daily";
import { extraClassAction } from "../../daily-actions";
import { classFacts } from "@/modules/live-classes/overview";
import { LINK_WORD, classRows, missingOnly, monthGrid, readTimetableAddress, shiftMonth, timetableReach, type ClassRow } from "@/modules/live-classes/timetable";
import { addDays, weekStart } from "@/modules/live-classes/time";
import { monthTitle } from "@/components/month-view";

export const metadata = { title: "Timetable" };

type Search = Record<string, string | string[] | undefined>;

const PAGE_SIZE = 50;

/**
 * Live classes › Timetable (admin redesign 4.4): every class in reach, as a week's hour grid (the
 * default), a month, or the List (the class table, with its "missing" filters). Filters by
 * department, course, batch and teacher, and "Only my classes", on by default for faculty. It
 * replaces Products › My timetable, which redirects here. Print, or download the range shown.
 */
export default async function Timetable({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const here = await hrefs(uni);
  const base = here.app("/admin");
  const page = `${base}/live/timetable`;
  const who = timetableReach(actor, university.id);
  if (!who.sees)
    return (
      <>
        <PageHeader title="Timetable" />
        <Empty title="No classes for you here">The timetable is for people who teach or look after batches. Ask your Institute Admin if you need it.</Empty>
      </>
    );

  const { teaches, mineByDefault: facultyOnly } = who;
  const all = await instituteBatches(actor);
  const a = readTimetableAddress(sp, all.today, facultyOnly);
  const [t, facts] = await Promise.all([instituteTimetable(actor, { from: a.from, to: a.to }, a.filters), classFacts(actor, a.from, a.to)]);
  const rows = classRows(t, facts);
  const shownRows = a.view === "list" ? missingOnly(rows, a.missing) : rows;
  // In the month view, the month's own classes (the grid also shows the weeks' days either side).
  const held = rows.filter((r) => r.kind !== "cancelled" && r.kind !== "moved" && (a.view !== "month" || r.date.slice(0, 7) === a.month)).length;
  const nowMin = minutesNowIn(university.timezone);
  const changes = reach(actor, "batch.update", university.id);
  const canChange = changes.all || changes.departmentIds.size > 0 || changes.batchIds.size > 0;
  // Add an extra class opens here, in a sheet, so people stay in Live classes.
  const extra = sp.sheet === EXTRA_CLASS && canChange ? (await quickChoices(actor)).schedule : null;
  const creates = reach(actor, "batch.create", university.id);

  /** This page's address with some parameters changed; the page number starts again. */
  const href = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && v && k !== "page" && k !== "sheet") p.set(k, v);
    for (const [k, v] of Object.entries(over)) {
      if (v === null || v === "") p.delete(k);
      else p.set(k, v);
    }
    const s = p.toString();
    return `${page}${s ? `?${s}` : ""}`;
  };
  const csvHref = (() => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && v && !["page", "size", "sheet"].includes(k)) p.set(k, v);
    const s = p.toString();
    return `${page}/timetable.csv${s ? `?${s}` : ""}`;
  })();
  // A class opens its register (its class page until part 8) when the person follows attendance there; otherwise its batch.
  const hrefFor = (r: ClassRow) => (r.kind === "cancelled" || r.kind === "moved" ? null : r.facts ? classHref(base, r) : `${base}/live/batches/${r.batchId}`);

  // A week's month: today's while today is in it, else the month most of its days are in (its Thursday's).
  const monthOfWeek = (w: string) => (all.today >= w && all.today <= addDays(w, 6) ? all.today : addDays(w, 3)).slice(0, 7);
  const month = a.month ?? monthOfWeek(a.week);
  // Back to Week from a month: the week it was opened from (or this week) while that week is in
  // the month shown, else the month's first week.
  const weekFromMonth = !a.month || a.week.slice(0, 7) === a.month || addDays(a.week, 6).slice(0, 7) === a.month ? a.week : weekStart(`${a.month}-01`);
  const thisWeek = weekStart(all.today);
  const nav =
    a.view === "month" || (a.view === "list" && a.month)
      ? { prev: href({ month: shiftMonth(month, -1), week: null }), now: href({ month: all.today.slice(0, 7), week: null }), next: href({ month: shiftMonth(month, 1), week: null }), nowLabel: "This month" }
      : { prev: href({ week: addDays(a.week, -7), month: null }), now: href({ week: thisWeek, month: null }), next: href({ week: addDays(a.week, 7), month: null }), nowLabel: "This week" };
  const rangeText = a.view === "month" || a.month ? monthTitle(month) : `Week of ${formatDate(a.week)}`;

  // Filter choices from every batch in reach.
  const uniq = <T,>(list: T[], key: (x: T) => string) => [...new Map(list.map((x) => [key(x), x])).values()];
  const departments = uniq(all.batches, (b) => b.departmentId).map((b) => ({ value: b.departmentId, label: b.departmentName }));
  const courses = uniq(all.batches, (b) => b.courseId).map((b) => ({ value: b.courseId, label: b.courseTitle }));
  const teachers = uniq(
    all.batches.flatMap((b) => b.teachers),
    (x) => x.userId,
  )
    .map((x) => ({ value: x.userId, label: x.name }))
    .sort((x, y) => x.label.localeCompare(y.label));
  const filters: FilterDef[] = [
    ...(departments.length > 1 ? [{ key: "dept", label: "Department", anyLabel: "Every department", options: departments }] : []),
    { key: "course", label: "Course", anyLabel: "Every course", options: courses },
    { key: "batch", label: "Batch", anyLabel: "Every batch", options: all.batches.map((b) => ({ value: b.batchId, label: `${b.courseTitle}, ${b.name}` })), more: true },
    ...(teachers.length > 1 ? [{ key: "teacher", label: "Teacher", anyLabel: "Any teacher", options: teachers, more: true }] : []),
    ...(teaches
      ? [
          facultyOnly
            ? { key: "mine", label: "Classes", anyLabel: "Only my classes", options: [{ value: "all", label: "Every class of my batches" }] }
            : { key: "mine", label: "Classes", anyLabel: "Every class", options: [{ value: "1", label: "Only my classes" }] },
        ]
      : []),
    ...(a.view === "list"
      ? [
          {
            key: "missing",
            label: "Missing",
            anyLabel: "Nothing in particular",
            options: [
              { value: "link", label: "Missing link" },
              { value: "recording", label: "Missing recording" },
              { value: "unlocked", label: "Register not locked" },
            ],
          },
        ]
      : []),
  ];

  const columns: Column<ClassRow>[] = [
    {
      key: "class",
      header: "Class",
      priority: 1,
      width: "minmax(200px, 2fr)",
      render: (r) => (
        <RowTitle
          title={
            <span className={r.kind === "cancelled" || r.kind === "moved" ? "text-muted line-through" : undefined}>
              {r.courseTitle} · {r.batchName}
            </span>
          }
          meta={[`${formatDate(r.date, { year: "auto", timeZone: university.timezone })}, ${formatRange(r.startTime, r.endTime)}`, r.dayNumber ? `Day ${r.dayNumber}` : null].filter(Boolean).join(" · ")}
        />
      ),
    },
    { key: "teacher", header: "Teacher", priority: 3, width: "minmax(0, 1.2fr)", render: (r) => r.teachers.join(", ") || <span className="text-muted">Not set</span> },
    { key: "topic", header: "Topic", priority: 3, width: "minmax(0, 1.2fr)", render: (r) => r.topic ?? r.section ?? <span className="text-muted">None</span> },
    {
      key: "state",
      header: "State",
      priority: 1,
      width: 108,
      stack: "status",
      render: (r) => {
        if (r.kind === "cancelled" || r.kind === "moved") {
          const s = statusTone("class", r.kind === "cancelled" ? "cancelled" : "moved");
          return <Badge tone={s.tone}>{s.word}</Badge>;
        }
        if (r.facts) return <StateBadge state={r.facts.state} />;
        const s = statusTone("class", r.kind === "extra" ? "extra" : "upcoming");
        return <Badge tone={s.tone}>{s.word}</Badge>;
      },
    },
    {
      key: "register",
      header: "Register",
      priority: 2,
      width: 100,
      stack: "value",
      render: (r) => {
        if (!r.facts?.register) return <span className="text-muted">None yet</span>;
        const s = statusTone("register", r.facts.register);
        return <Badge tone={s.tone}>{s.word}</Badge>;
      },
    },
    {
      key: "present",
      header: "Present",
      align: "right",
      priority: 2,
      width: 76,
      stack: "value",
      render: (r) => (r.facts?.percent === null || r.facts?.percent === undefined ? <span className="text-muted">None</span> : <span className="tabular-nums">{r.facts.percent}%</span>),
    },
    { key: "link", header: "Link", priority: 3, width: 60, render: (r) => (r.facts ? <span className={r.facts.link === "none" ? "font-medium text-warn" : undefined}>{LINK_WORD[r.facts.link]}</span> : "") },
    {
      key: "recording",
      header: "Recording",
      priority: 3,
      width: 88,
      render: (r) =>
        r.facts?.recording ? (
          <a href={r.facts.recording} target="_blank" rel="noreferrer" className="relative z-1 truncate text-brand hover:underline">
            Recording
          </a>
        ) : (
          <span className="text-muted">None</span>
        ),
    },
  ];

  const size = pageSizeFrom(typeof sp.size === "string" ? sp.size : undefined, PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(shownRows.length / size));
  const pageNo = Math.min(Math.max(1, Number(sp.page) || 1), pages);
  const listRows = shownRows.slice((pageNo - 1) * size, pageNo * size);
  const filtered = !!(a.filters.departmentId || a.filters.courseId || a.filters.batchId || a.filters.teacherId || a.missing);

  return (
    <div className="max-w-wide">
      <PageHeader
        title="Timetable"
        facts={[rangeText, `${held} ${held === 1 ? "class" : "classes"}`, a.filters.mine ? "Only my classes" : null]}
        actions={
          <>
            <PrintButton />
            <ActionAnchor href={csvHref} size="md" download>
              Download CSV
            </ActionAnchor>
            {canChange && (
              <ButtonLink href={href({ sheet: EXTRA_CLASS })} icon="add">
                Add an extra class
              </ButtonLink>
            )}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Segmented
          label="Show the timetable as"
          value={a.view}
          items={[
            { value: "week", label: "Week", href: href({ view: null, month: null, week: weekFromMonth }) },
            // The month keeps the week it was opened from, so Week goes back to it.
            { value: "month", label: "Month", href: href({ view: "month", month: a.month ?? monthOfWeek(a.week), week: a.month ? (sp.week ? a.week : null) : a.week }) },
            { value: "list", label: "List", href: href({ view: "list" }) },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <ActionLink href={nav.prev} icon="back" aria-label={a.view === "month" || a.month ? "Previous month" : "Previous week"}>
            Previous
          </ActionLink>
          <ActionLink href={nav.now} icon={false}>
            {nav.nowLabel}
          </ActionLink>
          <ActionLink href={nav.next} icon="forward" aria-label={a.view === "month" || a.month ? "Next month" : "Next week"}>
            Next
          </ActionLink>
        </div>
      </div>

      <div className="print:hidden">
        <FilterBar filters={filters} count={a.view === "list" ? shownRows.length : held} noun={["class", "classes"]} />
      </div>

      {a.view === "week" && <WeekGrid from={a.week} rows={rows} today={t.today} nowMin={nowMin} hrefFor={hrefFor} />}
      {a.view === "month" && <MonthGrid month={month} days={monthGrid(month).days} rows={rows} today={t.today} weekHref={(w) => href({ view: null, month: null, week: w })} hrefFor={hrefFor} />}
      {a.view === "list" && (
        <>
          <DataTable
            label="Classes"
            columns={columns}
            rows={listRows}
            rowKey={(r) => r.key}
            rowHref={(r) => hrefFor(r)}
            rowLabel={(r) => `${r.courseTitle} · ${r.batchName}, ${formatDate(r.date)}`}
            empty={
              <Empty title={filtered ? "No classes match these filters" : "No classes in these days"}>
                {filtered ? "Try another week, or clear the filters." : "Classes show here on the days your batches meet."}
              </Empty>
            }
          />
          <Pagination page={pageNo} pageSize={size} total={shownRows.length} defaultSize={PAGE_SIZE} noun={["class", "classes"]} />
        </>
      )}
      {extra && (
        <ExtraClassSheet
          uni={uni}
          batches={extra}
          today={t.today}
          tomorrow={addDays(t.today, 1)}
          batch={a.filters.batchId}
          action={extraClassAction}
          newBatchHref={creates.all || creates.departmentIds.size > 0 ? `${base}/live/batches?sheet=${NEW_BATCH}` : null}
        />
      )}
      {a.view !== "list" && rows.length === 0 && (
        <p className="mt-4 text-body text-muted">{filtered || a.filters.mine ? "No classes match these filters in these days." : "No classes in these days."}</p>
      )}
    </div>
  );
}
