"use client";

import { useSearchParams } from "next/navigation";
import { startTransition, useMemo, useState } from "react";
import { BarChart, LineChart, type ChartPoint } from "@/components/charts";
import { CommandPalette, openCommandPalette, type CommandGroup } from "@/components/command-palette";
import { DataTable, RowTitle, type BulkAction, type Column } from "@/components/data-table";
import { ConfirmButton } from "@/components/dialog";
import { FilterBar } from "@/components/filter-bar";
import type { FormAction } from "@/components/forms";
import { formatDate, formatMoney } from "@/components/format";
import { KeyValue } from "@/components/key-value";
import { Menu, type MenuEntry } from "@/components/menu";
import { Meter } from "@/components/meter";
import { MOTION, MoveList, addTransitionType, morphName } from "@/components/motion";
import { Pagination } from "@/components/pagination";
import { Segmented } from "@/components/segmented";
import { Sheet, SheetBody, SheetClose, SheetFooter, SheetForm, SheetLink } from "@/components/sheet";
import { statusTone } from "@/components/status";
import { Timeline } from "@/components/timeline";
import { toast } from "@/components/toast";
import { confirmTextMatches } from "@/components/typed-confirm";
import { Badge, ButtonLabel, DateField, Empty, Field, Input, Select, buttonClass } from "@/components/ui";
import { BATCHES, COURSES, HISTORY, NOW, TEACHERS, type Batch, type BatchState } from "./kit-data";

/*
 * The new kit's working parts on the kit page (admin redesign, part 4): a list with its
 * filters, sort, pages, ticks and row actions, the sheets (in the address), dialogs, menus,
 * toasts, the command palette, the charts and the moving list. Everything acts in the
 * browser; nothing reaches the server.
 */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const done =
  (message: string): FormAction =>
  async () => {
    await wait(700);
    return { ok: message, at: Date.now() };
  };
/** Behind a typed confirmation, as every such server action must: check what was typed again. */
const typedDone =
  (expected: string, message: string): FormAction =>
  async (_prev, data) => {
    await wait(700);
    if (!confirmTextMatches(data, expected)) return { error: `What you typed doesn't match. Type “${expected}” exactly.`, at: Date.now() };
    return { ok: message, at: Date.now() };
  };

/* ─────────────── The list: FilterBar, DataTable and Pagination ─────────────── */

const KEYS = { q: "kq", status: "kstatus", dept: "kdept", teacher: "kteacher", from: "kfrom", to: "kto", sort: "ksort", dir: "kdir", page: "kpage", size: "ksize" } as const;
const SORTS = { name: "Batch", students: "Students", fee: "Fee", starts: "Starts" } as const;

const columns: Column<Batch>[] = [
  { key: "name", header: "Batch", priority: 1, sortable: true, width: "minmax(200px, 2fr)", render: (b) => <RowTitle title={b.name} meta={b.course} /> },
  { key: "department", header: "Department", priority: 3, width: "minmax(0, 1.2fr)", render: (b) => b.department },
  { key: "teacher", header: "Teacher", priority: 2, width: "minmax(0, 1.2fr)", stack: "value", render: (b) => b.teacher },
  { key: "students", header: "Students", priority: 1, sortable: true, width: 128, stack: "value", render: (b) => <Meter label={`Seats in ${b.name}`} showLabel={false} value={b.students} max={b.seats} /> },
  { key: "fee", header: "Fee", priority: 2, sortable: true, width: 104, align: "right", render: (b) => (b.fee ? formatMoney(b.fee) : "Free") },
  { key: "starts", header: "Starts", priority: 3, sortable: true, width: 116, render: (b) => formatDate(b.starts, { year: "auto", now: new Date("2026-12-05T10:30:00+05:30") }) },
  {
    key: "status",
    header: "Status",
    priority: 1,
    width: 152,
    stack: "status",
    render: (b) => {
      const s = statusTone("batch", b.status);
      return <Badge tone={s.tone}>{s.word}</Badge>;
    },
  },
];

const bulk: BulkAction[] = [
  { label: "Export", action: done("3 batches exported. The file is in your downloads.") },
  { label: "Move to another course", icon: "move", action: done("Moved to Data Analytics.") },
  { label: "Archive", action: done("Archived. Their students keep their records."), confirm: { title: "Archive the ticked batches?", body: "They close to new students; classes already held stay on record.", confirmLabel: "Archive batches" } },
  { label: "Delete", action: done("Deleted."), confirm: { title: "Delete the ticked batches?", body: "Their timetables and attendance go for good. This can't be undone.", confirmLabel: "Delete batches", destructive: true } },
];

function rowMenu(b: Batch): MenuEntry[] {
  return [
    { label: "Duplicate", onSelect: () => toast(`${b.name} is duplicated as “${b.name} (copy)”.`) },
    { label: "See batch details", sheet: { sheet: "kit-batch-detail" } },
    { label: "Archive", action: done(`${b.name} is archived.`), confirm: { title: `Archive ${b.name}?`, body: "It closes to new students; classes already held stay on record.", confirmLabel: "Archive batch" } },
    {
      label: "Delete",
      action: typedDone(`delete ${b.name}`, `${b.name} is deleted.`),
      confirm: { title: `Delete ${b.name}?`, body: `Its timetable and the attendance of its ${b.students} students go for good.`, confirmLabel: "Delete batch", destructive: true, typed: `delete ${b.name}` },
    },
  ];
}

export function KitList() {
  const sp = useSearchParams();
  const get = (k: string) => sp?.get(k) ?? "";
  const q = get(KEYS.q).trim().toLowerCase();
  const status = get(KEYS.status);
  const dept = get(KEYS.dept);
  const teacher = get(KEYS.teacher);
  const from = get(KEYS.from);
  const to = get(KEYS.to);
  const sort = (get(KEYS.sort) || "name") as keyof typeof SORTS;
  const dir = get(KEYS.dir) === "desc" ? "desc" : "asc";
  const size = [25, 50, 100].includes(Number(get(KEYS.size))) ? Number(get(KEYS.size)) : 25;
  const page = Math.max(1, Number(get(KEYS.page)) || 1);

  const rows = useMemo(() => {
    const list = BATCHES.filter(
      (b) =>
        (!q || `${b.name} ${b.course} ${b.teacher}`.toLowerCase().includes(q)) &&
        (!status || b.status === status) &&
        (!dept || b.department === dept) &&
        (!teacher || b.teacher === teacher) &&
        (!from || b.starts >= from) &&
        (!to || b.starts <= to),
    );
    const by = (b: Batch) => (sort === "students" ? b.students : sort === "fee" ? b.fee : sort === "starts" ? b.starts : `${b.name} ${b.course}`.toLowerCase());
    list.sort((a, b) => (by(a) < by(b) ? -1 : by(a) > by(b) ? 1 : a.id < b.id ? -1 : 1) * (dir === "desc" ? -1 : 1));
    return list;
  }, [q, status, dept, teacher, from, to, sort, dir]);
  const shown = rows.slice((page - 1) * size, page * size);
  const filtered = !!(q || status || dept || teacher || from || to);

  return (
    <>
      <FilterBar
        search={{ key: KEYS.q, label: "Search batches", placeholder: "Batch, course or teacher" }}
        filters={[
          { key: KEYS.status, label: "Status", anyLabel: "Any status", options: (["upcoming", "running", "full", "closed", "ended"] as const).map((s) => ({ value: s, label: statusTone("batch", s).word, count: BATCHES.filter((b) => b.status === s).length })) },
          { key: KEYS.dept, label: "Department", anyLabel: "Every department", options: [...new Set(BATCHES.map((b) => b.department))].map((d) => ({ value: d, label: d })) },
          { key: KEYS.teacher, label: "Teacher", anyLabel: "Any teacher", more: true, options: TEACHERS.map((t) => ({ value: t, label: t })) },
          { kind: "dates", label: "Starts", fromKey: KEYS.from, toKey: KEYS.to, more: true },
        ]}
        sort={{ key: KEYS.sort, dirKey: KEYS.dir, defaultKey: "name", options: (Object.keys(SORTS) as (keyof typeof SORTS)[]).map((k) => ({ value: k, label: SORTS[k] })) }}
        count={rows.length}
        noun={["batch", "batches"]}
        pageKey={KEYS.page}
      />
      <DataTable
        label="Batches"
        columns={columns}
        rows={shown}
        rowKey={(b) => b.id}
        rowHref={(b) => `/dev/kit/record/${b.id}`}
        rowMorph={(b) => morphName("kit-batch", b.id)}
        rowLabel={(b) => `${b.name}, ${b.course}`}
        select={{ actions: bulk, noun: ["batch", "batches"] }}
        sort={{ key: sort, dir }}
        defaultSort={{ key: "name", dir: "asc" }}
        keys={{ sort: KEYS.sort, dir: KEYS.dir, page: KEYS.page }}
        actions={(b) => ({ primary: { label: "Edit", sheet: { sheet: "kit-edit-batch", params: { batch: b.id } } }, more: rowMenu(b) })}
        empty={
          filtered ? (
            <Empty title={q ? `No batches match “${get(KEYS.q).trim()}”` : "No batches match these filters"}>Search by batch, course or teacher, or clear the filters.</Empty>
          ) : (
            <Empty title="No batches yet">A batch is a group of students with class days and times.</Empty>
          )
        }
      />
      <Pagination page={page} pageSize={size} total={rows.length} defaultSize={25} pageKey={KEYS.page} sizeKey={KEYS.size} noun={["batch", "batches"]} />
    </>
  );
}

/** A small monitor table: compact rows, no links. */
export function KitCompactTable() {
  const jobs = [
    { id: "j1", job: "Fee reminders", last: "9:00 am", took: "4 s", state: "working" as const },
    { id: "j2", job: "Licence check", last: "6:00 am", took: "12 s", state: "late" as const },
    { id: "j3", job: "Class recordings", last: "8:45 am", took: "1 min", state: "failing" as const },
    { id: "j4", job: "Marketplace payouts", last: "Yesterday", took: "38 s", state: "queued" as const },
    { id: "j5", job: "Attendance summary", last: "Never", took: "—", state: "never_ran" as const },
  ];
  return (
    <DataTable
      label="Jobs"
      density="compact"
      rows={jobs}
      rowKey={(j) => j.id}
      rowLabel={(j) => j.job}
      columns={[
        { key: "job", header: "Job", priority: 1, width: "minmax(160px, 2fr)", render: (j) => j.job },
        { key: "last", header: "Last run", priority: 2, width: "minmax(0, 1fr)", render: (j) => j.last },
        { key: "took", header: "Took", priority: 3, width: 80, align: "right", render: (j) => j.took },
        {
          key: "state",
          header: "State",
          priority: 1,
          width: 140,
          stack: "status",
          render: (j) => {
            const s = statusTone("job", j.state);
            return <Badge tone={s.tone}>{s.word}</Badge>;
          },
        },
      ]}
      actions={(j) => ({ primary: { label: "Run now", onSelect: () => toast(`${j.job} is running.`) } })}
    />
  );
}

/** The loading and empty states of a table. */
export function KitTableStates() {
  const cols = columns.slice(0, 5);
  return (
    <div className="grid gap-6">
      <DataTable label="Batches, loading" columns={cols} rows={[]} rowKey={(b) => b.id} loading />
      <DataTable label="Batches, empty" columns={cols} rows={[]} rowKey={(b) => b.id} empty={<Empty title="No batches yet">A batch is a group of students with class days and times.</Empty>} />
    </div>
  );
}

/* ─────────────── Sheets ─────────────── */

const newBatch: FormAction = async (_prev, data) => {
  await wait(800);
  const name = String(data.get("name") ?? "").trim();
  if (!name) return { error: "Give the batch a name, like Weekday morning.", at: Date.now() };
  return { ok: `${name} is added. ${String(data.get("seats") || 15)} seats are open.`, at: Date.now() };
};

/** The sheets on the kit page. Each shows while the address asks for it. */
export function KitSheets() {
  const sp = useSearchParams();
  const batch = BATCHES.find((b) => b.id === sp?.get("batch"));
  return (
    <>
      <Sheet id="kit-new-batch" title="New batch" description="A batch is a group of students with class days and times. Leave the name empty and save to see an error.">
        <SheetForm action={newBatch} submitLabel="Add batch" pendingText="Adding…">
          <Field label="Batch name" hint="Students see it on their timetable.">
            <Input name="name" placeholder="Weekday morning" autoComplete="off" />
          </Field>
          <Field label="Course">
            <Select name="course" defaultValue="Data Analytics">
              {COURSES.map(([c]) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Starts on">
              <DateField name="starts" defaultValue="2026-12-07" />
            </Field>
            <Field label="Seats">
              <Input name="seats" inputMode="numeric" defaultValue="15" className="tabular-nums" />
            </Field>
          </div>
        </SheetForm>
      </Sheet>
      {batch && (
        <Sheet id="kit-edit-batch" params={["batch"]} size="simple" title={`Edit ${batch.name}`} description={batch.course}>
          <SheetForm action={done(`Saved ${batch.name}.`)} submitLabel="Save batch">
            <Field label="Batch name">
              <Input name="name" defaultValue={batch.name} autoComplete="off" />
            </Field>
            <Field label="Teacher">
              <Select name="teacher" defaultValue={batch.teacher}>
                {TEACHERS.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </Field>
            <Field label="Seats">
              <Input name="seats" inputMode="numeric" defaultValue={String(batch.seats)} className="tabular-nums" />
            </Field>
          </SheetForm>
        </Sheet>
      )}
      <Sheet id="kit-batch-detail" size="wide" title="Weekday morning" description="Data Analytics · Computer Science">
        <SheetBody>
          <KeyValue
            columns={3}
            items={[
              { label: "Teacher", value: "Farah Faculty" },
              { label: "Days", value: "Mon to Fri, 9–11 am" },
              { label: "Seats", value: <Meter label="Seats" showLabel={false} value={12} max={15} /> },
              { label: "Fee", value: formatMoney(12_000_00) },
              { label: "Starts", value: formatDate("2026-12-07") },
              { label: "Room", value: "" },
            ]}
          />
          <h3 className="mt-8 mb-4 text-lead font-medium">History</h3>
          <Timeline entries={HISTORY} now={NOW} />
        </SheetBody>
        <SheetFooter>
          <SheetClose>Close</SheetClose>
        </SheetFooter>
      </Sheet>
    </>
  );
}

/** The buttons that open the sheets, from the address. */
export function KitSheetButtons() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <SheetLink sheet="kit-new-batch" className={buttonClass("primary")}>
        <ButtonLabel icon="add">New batch</ButtonLabel>
      </SheetLink>
      <SheetLink sheet="kit-batch-detail" className={buttonClass("secondary")}>
        <ButtonLabel>See batch details</ButtonLabel>
      </SheetLink>
      <SheetLink sheet="kit-edit-batch" params={{ batch: "b01" }} className={buttonClass("secondary", "sm")}>
        <ButtonLabel>Edit Weekday morning</ButtonLabel>
      </SheetLink>
    </div>
  );
}

/* ─────────────── Dialogs, menus, toasts ─────────────── */

export function KitDialogs() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ConfirmButton title="Archive Weekday morning?" body="It closes to new students; classes already held stay on record." confirmLabel="Archive batch" onConfirm={() => toast("Weekday morning is archived.")}>
        Archive batch
      </ConfirmButton>
      <ConfirmButton
        variant="secondary"
        title="Remove Riya Sharma from Weekday morning?"
        body="Her seat opens for someone else. Her attendance stays on record."
        confirmLabel="Remove student"
        destructive
        onConfirm={() => toast("Riya Sharma is removed from Weekday morning.")}
      >
        Remove student
      </ConfirmButton>
      <ConfirmButton
        variant="secondary"
        icon="pause"
        title="Suspend Riverside College?"
        body="Its 412 students and staff can't sign in until you restore it. Classes, fees and the website stop."
        confirmLabel="Suspend institute"
        destructive
        typed="riverside.zinny.in"
        typedLabel="Type the web address, riverside.zinny.in, to confirm"
        action={typedDone("riverside.zinny.in", "Riverside College is suspended.")}
      >
        Suspend institute
      </ConfirmButton>
      <ConfirmButton
        variant="quietDanger"
        title="Delete Riverside College?"
        body="Every course, batch, student record, payment and file of Riverside College goes for good. This can't be undone."
        confirmLabel="Delete institute"
        destructive
        typed="delete Riverside College"
        action={typedDone("delete Riverside College", "Riverside College is deleted.")}
      >
        Delete institute
      </ConfirmButton>
    </div>
  );
}

export function KitMenus() {
  const [teacher, setTeacher] = useState("");
  const [format, setFormat] = useState("CSV");
  return (
    <div className="flex flex-wrap items-center gap-4">
      <span className="flex items-center gap-2 text-meta text-muted">
        More menu
        <Menu
          label="More actions for Weekday morning"
          items={[
            { label: "Open batch", icon: "forward", href: "/dev/kit/record/b01" },
            { label: "Edit batch", sheet: { sheet: "kit-edit-batch", params: { batch: "b01" } } },
            { label: "Duplicate", onSelect: () => toast("Weekday morning is duplicated.") },
            { label: "Print timetable", disabled: true, hint: "No classes yet" },
            { label: "Delete batch", action: done("Weekday morning is deleted."), confirm: { title: "Delete Weekday morning?", body: "Its timetable goes for good.", confirmLabel: "Delete batch", destructive: true } },
            { label: "Archive", action: done("Weekday morning is archived."), confirm: { title: "Archive Weekday morning?", confirmLabel: "Archive batch" } },
          ]}
        />
      </span>
      <Menu
        label="Download format"
        trigger={{ label: `Download ${format}`, icon: "download", variant: "secondary", size: "sm", caret: true }}
        items={["CSV", "PDF", "Excel"].map((f) => ({ label: f, icon: false, checked: f === format, onSelect: () => setFormat(f) }))}
      />
      <Menu
        label="Teacher"
        trigger={{ label: teacher ? `Teacher: ${teacher}` : "Teacher", icon: false, variant: "secondary", size: "sm", caret: true }}
        searchable
        items={[{ label: "Any teacher", icon: false, checked: !teacher, onSelect: () => setTeacher("") }, { divider: true }, ...[...TEACHERS, "Aditi Rao", "Arjun Singh", "Bharat Board", "Dev Patel", "Diya Kapoor"].map((t) => ({ label: t, icon: false as const, checked: t === teacher, onSelect: () => setTeacher(t) }))]}
      />
    </div>
  );
}

export function KitToasts() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={buttonClass("secondary")} onClick={() => toast("Saved Weekday morning.")}>
        <ButtonLabel icon="check">Show a toast</ButtonLabel>
      </button>
      <button type="button" className={buttonClass("secondary")} onClick={() => toast("Weekday morning is archived.", { undo: () => toast("Weekday morning is back.") })}>
        <ButtonLabel icon="archive">Show one with Undo</ButtonLabel>
      </button>
      <button
        type="button"
        className={buttonClass("quiet")}
        onClick={() => {
          toast("Riya Sharma is placed in Weekend.");
          toast("Kabir Mehta is placed in Weekend.");
          toast("Diya Kapoor is placed in Weekend.");
          toast("Dev Patel is placed in Weekend.");
        }}
      >
        <ButtonLabel icon="place">Place four students</ButtonLabel>
      </button>
    </div>
  );
}

/* ─────────────── The command palette ─────────────── */

const PALETTE: CommandGroup[] = [
  {
    id: "go",
    label: "Go to",
    commands: [
      { id: "go-overview", label: "Overview", detail: "Home", href: "/dev/kit#palette", icon: "forward" },
      { id: "go-institutes", label: "All institutes", detail: "Institutes", href: "/dev/kit#palette", keywords: ["universities", "colleges"] },
      { id: "go-accounts", label: "Accounts", detail: "People", href: "/dev/kit#palette", keywords: ["users", "people", "passwords"] },
      { id: "go-activity", label: "Activity", detail: "Monitor", href: "/dev/kit#palette", keywords: ["activity log", "audit"] },
      { id: "go-data", label: "Data console", detail: "System", href: "/dev/kit#palette", keywords: ["data", "tables"] },
      { id: "go-sellers", label: "Sellers", detail: "Marketplace", href: "/dev/kit#palette", keywords: ["selling requests"] },
    ],
  },
  {
    id: "actions",
    label: "Actions",
    commands: [
      { id: "new-batch", label: "New batch", detail: "Opens the same sheet as the button", href: "/dev/kit?sheet=kit-new-batch", icon: "add" },
      { id: "support", label: "Enter support mode at…", detail: "Pick an institute", href: "/dev/kit#palette", icon: "support" },
      { id: "toast", label: "Say hello", detail: "Runs in the browser", onSelect: () => toast("Hello from the palette."), icon: "send" },
    ],
  },
];

const PEOPLE = ["Asha Admin", "Farah Faculty", "Hema Head", "Kabir Mehta", "Riya Sharma", "Vikram Visiting"];
const INSTITUTES = ["Demo Institute", "Riverside College", "Sunrise Academy", "Lakeview Coaching"];

/** Records, looked up as you type (here, from a fixed list after a short wait). */
async function findRecords(q: string, signal: AbortSignal): Promise<CommandGroup[]> {
  await wait(250);
  if (signal.aborted) return [];
  const has = (s: string) => s.toLowerCase().includes(q.toLowerCase());
  return [
    { id: "institutes", label: "Institutes", commands: INSTITUTES.filter(has).map((n) => ({ id: `i-${n}`, label: n, detail: `${n.split(" ")[0].toLowerCase()}.zinny.in`, href: "/dev/kit#palette", icon: "inspect" as const })) },
    { id: "people", label: "People", commands: PEOPLE.filter(has).map((n) => ({ id: `p-${n}`, label: n, detail: "Demo Institute", href: "/dev/kit#palette", icon: "view" as const })) },
  ];
}

export function KitPalette() {
  return (
    <>
      <button type="button" className={buttonClass("secondary")} onClick={() => openCommandPalette()}>
        <ButtonLabel icon="inspect">Open the command palette</ButtonLabel>
        <kbd className="rounded-chip border border-line bg-canvas px-1.5 text-caption text-muted">Ctrl K</kbd>
      </button>
      <CommandPalette groups={PALETTE} search={findRecords} recentKey="zinny.kit.palette.recent" />
    </>
  );
}

/* ─────────────── Charts ─────────────── */

const WEEKS = ["14 Sept", "21 Sept", "28 Sept", "5 Oct", "12 Oct", "19 Oct", "26 Oct", "2 Nov", "9 Nov", "16 Nov", "23 Nov", "30 Nov"];
const enrolments: ChartPoint[] = WEEKS.map((w, i) => ({ key: `w${i}`, label: w, value: [8, 12, 9, 14, 18, 15, 21, 19, 24, 22, 27, 13][i], previous: [6, 9, 10, 9, 12, 14, 13, 16, 15, 18, 17, 20][i] }));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"];
const money: ChartPoint[] = MONTHS.map((m, i) => ({ key: `m${i}`, label: m, value: [3.1, 2.8, 4.2, 5.0, 4.6, 6.1, 7.4, 6.9, 8.2, 9.5, 11.2, 4.9][i] * 1_00_000_00, previous: [2.2, 2.4, 2.9, 3.6, 3.9, 4.4, 5.1, 5.5, 6.0, 7.2, 8.1, 8.8][i] * 1_00_000_00 }));
const share: ChartPoint[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => ({ key: d, label: d, value: [0.82, 0.78, 0.85, 0.74, 0.69, 0.91, 0.88][i] }));

export function KitCharts() {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <BarChart title="Enrolments per week" hint="All institutes, last 12 weeks" data={enrolments} currentKey="w11" valueLabel="Enrolments" previousLabel="Same week last year" />
      <LineChart title="Money through Zinny" hint="Collected each month, this year" data={money} currentKey="m11" unit="money" valueLabel="Collected" previousLabel="Last year" />
      <BarChart title="Attendance by day" hint="This week" data={share} currentKey="Sat" unit="percent" valueLabel="Attendance" size="small" />
      <LineChart title="New learners" hint="Last 12 weeks" data={enrolments.map((p) => ({ ...p, previous: undefined }))} currentKey="w11" valueLabel="New learners" size="small" />
      <BarChart title="Refunds per week" hint="Nothing refunded yet" data={WEEKS.map((w, i) => ({ key: `r${i}`, label: w, value: 0 }))} unit="money" valueLabel="Refunds" size="small" empty="No refunds in these weeks" />
    </div>
  );
}

/* ─────────────── Segmented and the moving list ─────────────── */

export function KitSegmented() {
  const [view, setView] = useState("week");
  const sp = useSearchParams();
  const link = sp?.get("kview") ?? "today";
  return (
    <div className="flex flex-wrap items-center gap-6">
      <Segmented
        label="Timetable view"
        value={view}
        onChange={setView}
        items={[
          { value: "week", label: "Week" },
          { value: "month", label: "Month" },
          { value: "list", label: "List" },
        ]}
      />
      <span className="text-meta text-muted">Showing the {view} view.</span>
      <Segmented
        label="Day"
        value={link}
        items={["today", "tomorrow", "this week"].map((d) => ({ value: d, label: d[0].toUpperCase() + d.slice(1), href: `/dev/kit?kview=${encodeURIComponent(d)}#segmented` }))}
      />
    </div>
  );
}

export function KitMoveList() {
  const [state, setState] = useState<"all" | BatchState>("all");
  const [order, setOrder] = useState(() => BATCHES.slice(0, 9).map((b) => b.id));
  const move = (fn: () => void) =>
    startTransition(() => {
      addTransitionType(MOTION.filter);
      fn();
    });
  const items = order.map((id) => BATCHES.find((b) => b.id === id)!).filter((b) => state === "all" || b.status === state);
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented
          label="Show"
          value={state}
          onChange={(v) => move(() => setState(v as typeof state))}
          items={[
            { value: "all", label: "All" },
            { value: "running", label: "Running" },
            { value: "upcoming", label: "Upcoming" },
          ]}
        />
        <button type="button" className={buttonClass("quiet", "sm")} onClick={() => move(() => setOrder((o) => [...o.slice(1), o[0]].reverse()))}>
          <ButtonLabel icon="move">Shuffle</ButtonLabel>
        </button>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <MoveList>
          {items.map((b) => {
            const s = statusTone("batch", b.status);
            return (
              <li key={b.id} className="flex items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3 shadow-card">
                <RowTitle title={b.name} meta={b.course} />
                <Badge tone={s.tone}>{s.word}</Badge>
              </li>
            );
          })}
        </MoveList>
      </ul>
    </div>
  );
}
