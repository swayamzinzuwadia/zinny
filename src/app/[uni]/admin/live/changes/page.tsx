import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { formatDate, formatRange } from "@/components/format";
import { Section } from "@/components/section";
import { SheetButton } from "@/components/sheet";
import { statusTone } from "@/components/status";
import { Badge, Empty, Notice, PageHeader } from "@/components/ui";
import { reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { previewHoliday } from "@/server/core";
import { AppError } from "@/server/errors";
import { holidayChoices, instituteChanges, type HolidayRow, type StandingChange } from "@/server/services/holidays";
import { hrefs } from "@/server/site/context";
import { HolidaySheet, type HolidayDraft } from "@/modules/live-classes/components/holiday-sheet";
import { ADD_HOLIDAY, workspaceHref } from "@/modules/live-classes/links";
import { addHolidayAction, changeClassAction, removeHolidayAction } from "../actions";

export const metadata = { title: "Changes and holidays" };
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const all = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Live classes › Changes and holidays (admin redesign 4.4, part 8): every change to classes that
 * stands, across the batches the person may change, upcoming first: date, batch, kind, note and
 * who made it, each with Take back while it can be. Holidays above them, each with Take back
 * holiday. Add a holiday is a sheet (also in Create): dates and a reason, which batches, a
 * preview, then Confirm. For people who change batches (`batch.update`): admins everywhere, a
 * HOD in their department; not faculty.
 */
export default async function ChangesPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const at = (await hrefs(uni)).app("/admin");
  const r = reach(actor, "batch.update", university.id);
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0)
    return (
      <>
        <PageHeader title="Changes and holidays" />
        <Empty title="Only people who manage batches change classes">A teacher changes one class from its page. Ask your HOD or Institute Admin to cancel or move classes for a whole batch.</Empty>
      </>
    );
  const data = await instituteChanges(actor);
  const sheetOpen = one(sp.sheet) === ADD_HOLIDAY;
  const which = one(sp.which);
  const draft: HolidayDraft = {
    from: DATE.test(one(sp.from)) ? one(sp.from) : "",
    to: DATE.test(one(sp.to)) ? one(sp.to) : "",
    reason: one(sp.reason).slice(0, 200),
    which: which === "departments" || which === "batches" ? which : "all",
    dept: all(sp.dept).filter((x) => UUID.test(x)),
    batch: all(sp.batch).filter((x) => UUID.test(x)),
  };
  let preview = null;
  let error: string | null = null;
  if (sheetOpen && one(sp.step) === "preview") {
    try {
      preview = await previewHoliday(actor, {
        startsOn: draft.from,
        endsOn: draft.to || draft.from,
        note: draft.reason,
        scope: draft.which === "departments" ? { kind: "departments", departmentIds: draft.dept } : draft.which === "batches" ? { kind: "batches", batchIds: draft.batch } : { kind: "all" },
      });
      if (preview.classes === 0) error = preview.sentence;
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      error = e.message;
    }
  }
  const choices = sheetOpen ? await holidayChoices(actor) : null;

  const ahead = data.changes.filter((c) => c.ahead);
  const past = data.changes.filter((c) => !c.ahead);
  const when = (c: StandingChange) => {
    const usual = c.usual.length ? c.usual.map((u) => formatRange(u.startTime, u.endTime)).join(" and ") : "";
    if (c.kind === "extra") return `${formatDate(c.date)}, ${formatRange(c.startTime ?? "", c.endTime ?? "")}`;
    if (c.kind === "rescheduled") return `${formatDate(c.date)}${usual ? `, ${usual}` : ""}, to ${formatDate(c.newDate!)} ${formatRange(c.startTime ?? "", c.endTime ?? "")}`;
    return `${formatDate(c.date)}${usual ? `, ${usual}` : ""}`;
  };
  const columns: Column<StandingChange>[] = [
    { key: "when", header: "Date", priority: 1, width: "minmax(170px, 1.4fr)", render: (c) => <RowTitle title={when(c)} meta={c.batchLabel} /> },
    {
      key: "kind",
      header: "Change",
      priority: 1,
      width: 112,
      stack: "status",
      render: (c) => {
        // A class change's word and tone from statusTone (Cancelled, Moved, Extra); a holiday's cancels say Holiday, in the same tone.
        const t = statusTone("class", c.kind === "rescheduled" ? "moved" : c.kind);
        return <Badge tone={t.tone}>{c.holidayId ? "Holiday" : t.word}</Badge>;
      },
    },
    { key: "note", header: "Note", priority: 3, width: "minmax(120px, 1fr)", render: (c) => (c.note ? <span className="truncate" title={c.note}>{c.note}</span> : <span className="text-muted">–</span>) },
    { key: "by", header: "Made by", priority: 3, width: 128, render: (c) => <span className="truncate text-muted">{c.madeBy ?? "Someone"}</span> },
  ];
  const actions = (c: StandingChange) => {
    const fields = { uni, batchId: c.batchId, changeId: c.id };
    const primary = c.takeBack
      ? { label: "Take back", icon: "restore" as const, action: changeClassAction, fields: { ...fields, kind: "takeback" }, confirm: { title: "Take this change back?", body: c.kind === "extra" ? "The extra class is off. Students in the batch are told." : "The day's usual classes are back on. Students in the batch are told.", confirmLabel: "Take back" } }
      : c.cancelMoved
        ? { label: "Cancel this class", action: changeClassAction, fields: { ...fields, kind: "cancelmoved" }, confirm: { title: "Cancel the moved class?", body: "Students in the batch are told.", confirmLabel: "Cancel this class" } }
        : null;
    return { primary, more: [{ label: "Open the batch's schedule", icon: "forward" as const, href: workspaceHref(at, c.batchId, "schedule") }] };
  };
  const holidayColumns: Column<HolidayRow>[] = [
    { key: "dates", header: "Holiday", priority: 1, width: "minmax(170px, 1.4fr)", render: (h) => <RowTitle title={h.startsOn === h.endsOn ? formatDate(h.startsOn) : `${formatDate(h.startsOn)} to ${formatDate(h.endsOn)}`} meta={h.note} /> },
    { key: "classes", header: "Classes off", align: "right", priority: 2, width: 152, render: (h) => <span className="tabular-nums">{h.cancels === 0 ? "All taken back" : `${h.cancels} in ${h.batches} ${h.batches === 1 ? "batch" : "batches"}`}</span> },
    { key: "by", header: "Added by", priority: 3, width: 128, render: (h) => <span className="truncate text-muted">{h.madeBy ?? "Someone"}</span> },
  ];

  return (
    <div className="max-w-wide">
      <PageHeader
        title="Changes and holidays"
        facts={[`${ahead.length} ${ahead.length === 1 ? "change" : "changes"} to come`, data.holidays.length ? `${data.holidays.length} ${data.holidays.length === 1 ? "holiday" : "holidays"}` : null]}
        actions={
          <SheetButton sheet={ADD_HOLIDAY} icon="add">
            Add a holiday
          </SheetButton>
        }
      />
      {typeof sp.done === "string" && (
        <div className="mb-6">
          <Notice tone="brand">{sp.done.slice(0, 300)}</Notice>
        </div>
      )}
      <div className="space-y-8">
        <Section title="Holidays" description="Each calls off every usual class on its days in the batches it covered. Take back one day from its batch, or the whole holiday here.">
          <DataTable
            label="Holidays"
            columns={holidayColumns}
            rows={data.holidays}
            rowKey={(h) => h.id}
            actions={(h) =>
              h.canTakeBack > 0 || h.cancels === 0
                ? {
                    primary: {
                      label: h.cancels === 0 ? "Remove holiday" : "Take back holiday",
                      icon: "restore",
                      action: removeHolidayAction,
                      fields: { uni, holidayId: h.id },
                      confirm: { title: `Take back ${h.note}?`, body: h.cancels === 0 ? "Its classes are already back on." : "Every class it called off that hasn't gone by is back on. Students are told once per batch.", confirmLabel: h.cancels === 0 ? "Remove holiday" : "Take back holiday" },
                    },
                  }
                : null
            }
            empty={<Empty title="No holidays yet">A holiday calls off every usual class on one day or a few, in all or some batches, in one go.</Empty>}
          />
        </Section>
        <Section title="To come" description="Changes to classes that stand, soonest first. Each can be taken back until its classes have ended.">
          <DataTable
            label="Changes to come"
            columns={columns}
            rows={ahead}
            rowKey={(c) => c.id}
            actions={actions}
            empty={<Empty title="No changes to come">Cancel, move or add a class from its page, or from a batch&apos;s Schedule. A holiday changes many batches at once.</Empty>}
          />
        </Section>
        {past.length > 0 && (
          <Section title="Gone by" description="Changes whose classes have ended. They stay as they are.">
            <DataTable label="Changes gone by" columns={columns} rows={past.slice(0, 100)} rowKey={(c) => c.id} actions={(c) => ({ more: actions(c).more })} />
          </Section>
        )}
      </div>
      {sheetOpen && choices && <HolidaySheet uni={uni} today={data.today} draft={draft} preview={preview} error={error} choices={choices} action={addHolidayAction} />}
    </div>
  );
}

