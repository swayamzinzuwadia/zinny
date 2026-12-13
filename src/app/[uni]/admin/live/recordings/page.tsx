import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar, type FilterDef } from "@/components/filter-bar";
import { formatDate, formatRange } from "@/components/format";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Pagination, pageSizeFrom } from "@/components/pagination";
import { Empty, Input, PageHeader } from "@/components/ui";
import { reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { saveLinksAction } from "@/modules/live-classes/actions";
import { LinkText } from "@/modules/live-classes/components/bits";
import { registerHref } from "@/modules/live-classes/links";
import { classRecordings, type RecordingRow } from "@/modules/live-classes/overview";

export const metadata = { title: "Class recordings" };
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 50;

/**
 * Live classes › Class recordings (admin redesign 4.4, part 8): classes that ended in the last
 * 30 days, newest first, each with its class recording link or none, in the person's attendance
 * reach. Filters: batch, teacher, Missing only. People who run a class (`live.manage`) add or
 * change its link in the row; students see it in their past classes.
 */
export default async function RecordingsPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const at = (await hrefs(uni)).app("/admin");
  const r = reach(actor, "attendance.view", university.id);
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0)
    return (
      <>
        <PageHeader title="Class recordings" />
        <Empty title="No classes for you here">Class recordings are for people who teach or look after batches. Ask your Institute Admin if you need them.</Empty>
      </>
    );
  const batchId = UUID.test(one(sp.batch)) ? one(sp.batch) : undefined;
  const teacher = one(sp.teacher).slice(0, 120) || undefined;
  const missingOnly = one(sp.missing) === "1";
  const data = await classRecordings(actor, { batchId, teacher, missingOnly });
  const all = missingOnly || batchId || teacher ? await classRecordings(actor) : data;
  const missing = all.rows.filter((x) => !x.recordingUrl).length;

  const filters: FilterDef[] = [
    { key: "batch", label: "Batch", anyLabel: "Every batch", options: data.batches.map((b) => ({ value: b.id, label: b.label })) },
    ...(data.teachers.length > 1 ? [{ key: "teacher", label: "Teacher", anyLabel: "Any teacher", options: data.teachers.map((t) => ({ value: t, label: t })) }] : []),
    { key: "missing", label: "Show", anyLabel: "Every class", options: [{ value: "1", label: "Missing only" }] },
  ];
  const size = pageSizeFrom(one(sp.size), PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(data.rows.length / size));
  const page = Math.min(Math.max(1, Number(one(sp.page)) || 1), pages);
  const shown = data.rows.slice((page - 1) * size, page * size);

  const columns: Column<RecordingRow>[] = [
    {
      key: "class",
      header: "Class",
      priority: 1,
      width: "minmax(180px, 1.6fr)",
      render: (x) => <RowTitle title={x.label} meta={`${formatDate(x.date)}, ${formatRange(x.startTime, x.endTime)}${x.teachers.length ? ` · ${x.teachers.join(", ")}` : ""}`} />,
    },
    {
      key: "recording",
      header: "Class recording",
      priority: 1,
      width: "minmax(240px, 2fr)",
      render: (x) =>
        x.canEdit ? (
          <ActionForm action={saveLinksAction} resetOnSuccess={false} className="flex w-full min-w-0 items-center gap-2">
            <input type="hidden" name="uni" value={uni} />
            <input type="hidden" name="batchId" value={x.batchId} />
            <input type="hidden" name="date" value={x.date} />
            <input type="hidden" name="start" value={x.startTime} />
            <span className="min-w-0 flex-1">
              <Input name="recordingUrl" type="url" defaultValue={x.recordingUrl ?? ""} placeholder="https://drive.google.com/…" aria-label={`Class recording link for ${x.label}, ${formatDate(x.date)}`} />
            </span>
            <SubmitButton size="sm" variant="secondary" icon="check" pendingText="Saving…">
              Save
            </SubmitButton>
          </ActionForm>
        ) : x.recordingUrl ? (
          <a href={x.recordingUrl} target="_blank" rel="noreferrer" className="truncate text-brand hover:underline">
            <LinkText url={x.recordingUrl} />
          </a>
        ) : (
          <span className="font-medium text-warn">None yet</span>
        ),
    },
  ];

  return (
    <div className="max-w-wide">
      <PageHeader title="Class recordings" facts={[`${all.rows.length} ${all.rows.length === 1 ? "class" : "classes"} in the last 30 days`, missing ? `${missing} without a recording` : "Every class has one"]} />
      <FilterBar filters={filters} count={data.rows.length} noun={["class", "classes"]} />
      <DataTable
        label="Class recordings"
        columns={columns}
        rows={shown}
        rowKey={(x) => x.key}
        actions={(x) => ({ more: [{ label: "Open the class", icon: "forward", href: registerHref(at, x.batchId, x.date, x.startTime) }] })}
        empty={
          missingOnly ? (
            <Empty title="Every class has its recording">Nothing is missing in the last 30 days.</Empty>
          ) : (
            <Empty title="No classes ended in the last 30 days">Each class shows here once it ends, to add its recording.</Empty>
          )
        }
      />
      <Pagination page={page} pageSize={size} total={data.rows.length} defaultSize={PAGE_SIZE} noun={["class", "classes"]} />
    </div>
  );
}
