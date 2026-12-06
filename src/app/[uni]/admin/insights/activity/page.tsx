import { DataTable, type Column } from "@/components/data-table";
import { FilterBar, type FilterDef } from "@/components/filter-bar";
import { formatDate, formatMoney, formatTime } from "@/components/format";
import { Pagination } from "@/components/pagination";
import { ActionLink, Badge, Empty, PageHeader, Tabs } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { ACTIVITY_KINDS, canSeeActivity, instituteActivity, type ActivityEntry, type ActivityKind } from "@/modules/reports-board/activity";

export const metadata = { title: "Activity log" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** "1 h 20 min", "45 min". */
function lasted(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

/** The record's kind in words: "student", "role assignment". */
const recordWords = (entity: string) => entity.replace(/_/g, " ");

/** A short line of what changed, from the entry's own details: before and after where it kept them. */
function detailLine(e: ActivityEntry): string {
  const d = e.data;
  if (Array.isArray(d.fields)) return `Changed ${(d.fields as string[]).map((f) => f.replace(/([A-Z])/g, " $1").toLowerCase()).join(", ")}`;
  const parts: string[] = [];
  for (const k of ["title", "name", "role", "institute", "amountPaise", "students"]) {
    const v = d[k];
    if (v === undefined || v === null || typeof v === "object") continue;
    parts.push(k === "amountPaise" ? formatMoney(Number(v)) : k === "students" ? `${v} students` : String(v));
  }
  return parts.join(" · ");
}

/**
 * Insights › Activity log (admin redesign 4.10, part 12c): the institute's own audit log, newest
 * first, for whoever holds `audit.view` (Institute Admin by default). Filters: person, kind of
 * change, record and dates. Zinny's visits (support mode, look inside, signed in as, viewing as,
 * and Zinny's own changes here) carry a "Zinny" badge with their reason and how long they lasted.
 */
export default async function ActivityPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor } = await spaceContext(uni);
  const base = (await hrefs(uni)).app("/admin/insights/activity");
  if (!canSeeActivity(actor)) {
    return (
      <>
        <PageHeader title="Activity log" />
        <Empty title="You don't have access to the activity log">Institute Admins see who changed what. Ask your Institute Admin to give your role “View the activity log” if you need it.</Empty>
      </>
    );
  }
  const kind = (one(sp.kind) in ACTIVITY_KINDS ? one(sp.kind) : undefined) as ActivityKind | undefined;
  const filters = {
    person: one(sp.person) || undefined,
    kind,
    entity: one(sp.record) || undefined,
    entityId: one(sp.id) || undefined,
    from: one(sp.from) || undefined,
    to: one(sp.to) || undefined,
    before: one(sp.before) || undefined,
  };
  const page = await instituteActivity(actor, filters);
  const tz = page.timezone;
  const zinnyOnly = kind === "zinny";
  const tabHref = (k: string) => {
    const q = new URLSearchParams();
    for (const key of ["person", "record", "from", "to"]) if (one(sp[key])) q.set(key, one(sp[key]));
    if (k) q.set("kind", k);
    const s = q.toString();
    return `${base}${s ? `?${s}` : ""}`;
  };

  const filterDefs: FilterDef[] = [
    { key: "person", label: "Person", anyLabel: "Anyone", options: page.people.map((p) => ({ value: p.id, label: p.name })) },
    { key: "kind", label: "Kind of change", anyLabel: "Every kind", options: (Object.keys(ACTIVITY_KINDS) as ActivityKind[]).map((k) => ({ value: k, label: ACTIVITY_KINDS[k].label })) },
    {
      key: "record",
      label: "Record",
      anyLabel: "Any record",
      more: true,
      options: ["student", "user", "role_assignment", "batch", "course", "enrolment", "order", "university", "support_session"].map((e) => ({ value: e, label: recordWords(e).replace(/^./, (c) => c.toUpperCase()) })),
    },
    { kind: "dates", label: "Dates", fromKey: "from", toKey: "to" },
  ];

  const columns: Column<ActivityEntry>[] = [
    {
      key: "when",
      header: "When",
      priority: 1,
      width: 132,
      render: (e) => (
        <span className="tabular-nums text-muted" title={`${formatDate(e.at, { timeZone: tz })}, ${formatTime(e.at, { timeZone: tz })}`}>
          {formatDate(e.at, { timeZone: tz, year: "auto" })}, {formatTime(e.at, { timeZone: tz })}
        </span>
      ),
    },
    {
      key: "who",
      header: "Who",
      priority: 1,
      width: "minmax(140px, 1fr)",
      render: (e) => (
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{e.who ?? (e.zinny ? "Zinny team" : "System")}</span>
          {e.zinny && <Badge tone="info">Zinny</Badge>}
        </span>
      ),
    },
    {
      key: "what",
      header: "What happened",
      priority: 1,
      width: "minmax(180px, 1.8fr)",
      render: (e) => {
        const visit = e.zinny ? [e.zinny.how, e.zinny.reason ? `“${e.zinny.reason}”` : null, e.zinny.minutes ? `lasted ${lasted(e.zinny.minutes)}` : e.zinny.open ? "still open" : null].filter(Boolean).join(" · ") : null;
        const detail = visit ?? detailLine(e);
        return (
          <span className="min-w-0">
            <span className="block truncate" title={e.label}>
              {e.label}
            </span>
            {detail && (
              <span className="block truncate text-meta text-muted" title={detail}>
                {detail}
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: "record",
      header: "Record",
      priority: 3,
      width: 160,
      render: (e) => (
        <a href={`${base}?record=${e.entity}${e.entityId ? `&id=${encodeURIComponent(e.entityId)}` : ""}`} className="relative z-1 truncate text-muted hover:text-ink" title="Everything about this record">
          {recordWords(e.entity)}
        </a>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Activity log"
        facts={[`Times in ${tz}`, "Every change made here, by anyone, Zinny included"]}
        tabs={
          <Tabs
            label="Show"
            active={zinnyOnly ? "zinny" : "all"}
            tabs={[
              { key: "all", label: "Everything", href: tabHref("") },
              { key: "zinny", label: "Zinny's visits", href: tabHref("zinny") },
            ]}
          />
        }
      />
      <FilterBar filters={filterDefs} pageKey="before" />
      {filters.entityId && (
        <p className="mb-3 text-meta text-muted">
          Showing one record only. <ActionLink href={tabHref(kind ?? "")}>Show every record</ActionLink>
        </p>
      )}
      <DataTable
        label="Activity log"
        density="compact"
        columns={columns}
        rows={page.entries}
        rowKey={(e) => e.id}
        rowLabel={(e) => e.label}
        empty={
          zinnyOnly ? (
            <Empty title="Zinny hasn't visited">When the Zinny team enters support mode, looks inside or signs in as someone here, it shows in this log.</Empty>
          ) : (
            <Empty title="Nothing matches">Change or clear the filters to see more.</Empty>
          )
        }
      />
      <Pagination cursor={{ older: page.next, newer: null }} shown={page.entries.length} />
      {filters.before && (
        <div className="mt-2">
          <ActionLink href={tabHref(kind ?? "")} icon="back">
            Back to the newest
          </ActionLink>
        </div>
      )}
    </>
  );
}
