import Link from "next/link";
import { notFound } from "next/navigation";
import { BatchCalendar, calendarView } from "@/components/batch/batch-calendar";
import { setInchargeAction, addStudentAction } from "@/components/batch/plan-actions";
import { PlanTab } from "@/components/batch/plan-tab";
import { TimetableTab } from "@/components/batch/timetable-tab";
import { ChangeRow } from "@/components/batch/change-row";
import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { EnrolmentRequests, SeatLimitForm } from "@/components/enrolment-requests";
import { formatDate, formatRange } from "@/components/format";
import { ActionForm, SubmitButton } from "@/components/forms";
import { KeyValue } from "@/components/key-value";
import { Menu, type MenuEntry } from "@/components/menu";
import { Morph, morphName } from "@/components/motion";
import { Section } from "@/components/section";
import { SheetButton, SheetLink } from "@/components/sheet";
import { SlotList } from "@/components/slots";
import { StatStrip } from "@/components/stat-strip";
import { statusTone } from "@/components/status";
import { SwitchRequests } from "@/components/switch-requests";
import { Badge, ButtonLabel, ButtonLink, Card, Empty, Field, Input, Notice, PageHeader, Select, Tabs, actionClass } from "@/components/ui";
import { can } from "@/server/authz/engine";
import { ROLE_LABELS } from "@/server/authz/roles";
import { spaceContext } from "@/server/context";
import { instituteBatches } from "@/server/core";
import { NotFoundError } from "@/server/errors";
import { clashLines } from "@/server/lib/clashes";
import { formatTime } from "@/server/lib/dates";
import { visibleSlots } from "@/server/registry";
import { getBatchPlan, inchargeChoices, plansToCopy } from "@/server/services/batch-plan";
import { batchStudents, getBatchDetail, listSessionChanges, studentsInTwoClasses, teacherClashes, timingsChangeDay, type RosterStudent, type SessionChange } from "@/server/services/batches";
import { listEnrolmentRequests, listSwitchRequests, studentsToAdd } from "@/server/services/enrolment";
import { teachersForDepartment } from "@/server/services/users";
import { RECORDED_BATCH_LABEL } from "@/server/lib/recorded-batch";
import { hrefs } from "@/server/site/context";
import { BatchAttendanceBody } from "@/modules/live-classes/components/batch-attendance";
import { ChangeClassSheet, type SheetChange } from "@/modules/live-classes/components/change-class-sheet";
import { AddStudentsSheet, AddTeacherSheet, BatchLinkSheet, EditTimingsSheet, MoveStudentSheet, RemoveStudentSheet } from "@/modules/live-classes/components/workspace-sheets";
import {
  ADD_STUDENTS,
  ADD_TEACHER,
  BATCH_LINK,
  CHANGE_CLASS,
  EDIT_TIMINGS,
  MOVE_STUDENT,
  REMOVE_STUDENT,
  WORKSPACE_TABS,
  registerHref,
  workspaceHref,
  type WorkspaceTab,
} from "@/modules/live-classes/links";
import { batchAttendance } from "@/modules/live-classes/overview";
import { slotsLine } from "@/modules/live-classes/timetable";
import { dayLabel } from "@/modules/live-classes/day-label";
import { addFacultyAction, cancelMovedAction, decideEnrolmentAction, removeFacultyAction, removeOverrideAction, seatLimitAction, updateBatchAction } from "../../../actions";
import { batchStatusAction, changeClassAction, deleteBatchAction, moveStudentAction, removeStudentAction } from "../../actions";

export const metadata = { title: "Batch" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** How a student came to be the institute's student, as a badge on the roster. */
const SOURCE: Record<string, string> = { website: "Website", staff: "Added by staff", import: "Imported", joining_code: "Joining code", marketplace: "Marketplace" };

/**
 * A batch's workspace (admin redesign 4.4, part 8): everything about one batch in Live classes.
 * The header names the course and the batch with its state, the facts line its days, dates,
 * incharge and link; Change a class, Edit batch and Add students (the one primary), and More.
 * A stat strip, then the tabs: Overview (the next 7 days, today's class, notices, modules'
 * sections), Schedule (weekly timings, the month calendar, standing changes, the dated
 * timetable), Students (the roster, with Move to another batch and Remove from batch), Plan,
 * Attendance and Settings. Its forms open in sheets in the address. Its row in Live classes ›
 * Batches grows into this header, and Back shrinks it into the row again.
 */
export default async function BatchWorkspace({ params, searchParams }: { params: Promise<{ uni: string; id: string }>; searchParams: Promise<Search> }) {
  const { uni, id } = await params;
  const sp = await searchParams;
  if (!UUID.test(id)) notFound();
  const { actor, university } = await spaceContext(uni);
  const here = await hrefs(uni);
  const at = here.app("/admin");
  const detail = await getBatchDetail(actor, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const { batch, course, schedule, faculty, seatsTaken, target, incharge } = detail;
  const canEdit = can(actor, "batch.update", target);
  const canStaff = can(actor, "batch.assign_faculty", target);
  const canRoster = can(actor, "enrolment.view", target);
  const canDelete = can(actor, "batch.delete", target);
  const canAdmit = can(actor, "user.admit", target);
  const seesAttendance = can(actor, "attendance.view", target);
  const ws = (tab?: WorkspaceTab | null, extra?: Record<string, string>) => workspaceHref(at, id, tab, extra);

  const requested = one(sp.tab) as WorkspaceTab;
  const tabs: { key: WorkspaceTab; label: string; count?: number }[] = batch.recorded
    ? [{ key: "students", label: "Students" }]
    : [
        { key: "overview", label: "Overview" },
        { key: "schedule", label: "Schedule" },
        ...(canRoster ? [{ key: "students" as const, label: "Students" }] : []),
        { key: "plan", label: "Plan" },
        ...(seesAttendance ? [{ key: "attendance" as const, label: "Attendance" }] : []),
        ...(canEdit || canStaff ? [{ key: "settings" as const, label: "Settings" }] : []),
      ];
  const tab: WorkspaceTab = tabs.some((t) => t.key === requested) && WORKSPACE_TABS.includes(requested) ? requested : tabs[0].key;
  const sheet = one(sp.sheet);

  // Read only what the tab on screen (and the sheet open) needs, and the stat strip.
  const [plan, attendance, roster, changes, clashes] = await Promise.all([
    batch.recorded ? null : getBatchPlan(actor, id),
    // Every tab: the stat strip (seats, attendance, below the threshold, next class) never changes between tabs.
    seesAttendance && !batch.recorded ? batchAttendance(actor, id) : null,
    canRoster && (tab === "students" || sheet === MOVE_STUDENT || sheet === REMOVE_STUDENT) ? batchStudents(actor, id) : ([] as RosterStudent[]),
    canEdit && !batch.recorded ? listSessionChanges(actor, id) : ([] as SessionChange[]),
    !batch.recorded && tab === "overview" ? teacherClashes(actor, { batchId: id }) : [],
  ]);
  const today = plan?.today ?? "";
  const seatsLeft = batch.seatLimit - seatsTaken;
  const phase = batch.status === "archived" ? "archived" : today && today < batch.startDate ? "upcoming" : today && today > batch.endDate ? "ended" : seatsLeft <= 0 ? "full" : batch.status === "closed" ? "closed" : "running";
  const st = statusTone("batch", phase);
  const days = slotsLine(schedule.slots);
  const next = plan?.timetable.days.find((d) => d.date >= today);
  const below = attendance ? attendance.students.filter((s) => s.below && s.current).length : null;

  // The changes that stand, for the Change a class sheet and the Schedule tab.
  const sheetChanges: SheetChange[] = changes.map((c) => ({ id: c.id, date: c.date, kind: c.kind, newDate: c.newDate, startTime: c.startTime, endTime: c.endTime, note: c.note, takeBack: c.takeBack, cancelMoved: c.cancelMoved, whyItStays: c.whyItStays }));
  const sheetDate = DATE.test(one(sp.date)) ? one(sp.date) : (next?.date ?? today);

  const more: MenuEntry[] = canEdit
    ? [
        ...(!batch.recorded ? [{ label: "Copy a plan from another batch", icon: "copy" as const, href: `${ws("plan")}#copy` }] : []),
        ...(batch.status === "open"
          ? [{ label: "Close enrolment", icon: "lock" as const, action: batchStatusAction, fields: { uni, batchId: id, status: "closed" }, confirm: { title: `Close enrolment in ${batch.name}?`, body: "Nobody new can ask for a seat. Students in the batch keep theirs.", confirmLabel: "Close enrolment" } }]
          : batch.status === "closed"
            ? [{ label: "Open enrolment", icon: "unlock" as const, action: batchStatusAction, fields: { uni, batchId: id, status: "open" } }]
            : []),
        ...(batch.status !== "archived" && !batch.recorded
          ? [{ label: "Archive batch", action: batchStatusAction, fields: { uni, batchId: id, status: "archived" }, confirm: { title: `Archive ${batch.name}?`, body: "It leaves Live classes' lists and timetable. Its students, attendance and records stay.", confirmLabel: "Archive batch" } }]
          : []),
        ...(canDelete && !batch.recorded && seatsTaken === 0 && roster.length === 0
          ? [{ label: "Delete batch", action: deleteBatchAction, fields: { uni, batchId: id }, confirm: { title: `Delete ${batch.name}?`, body: "It has never had a student. Its timings, plan and changes go with it. This can't be undone.", confirmLabel: "Delete batch", destructive: true } }]
          : []),
      ]
    : [];

  return (
    <div className="max-w-wide">
      <Morph name={morphName("batch", batch.id)}>
        <PageHeader
          crumbs={
            batch.recorded
              ? [
                  { label: "Courses", href: here.app("/admin/products/courses") },
                  { label: course.title, href: here.app(`/admin/products/courses/${course.id}`) },
                ]
              : [
                  { label: "Live classes", href: here.app("/admin/live") },
                  { label: "Batches", href: here.app("/admin/live/batches") },
                  { label: course.title, href: here.app(`/admin/products/courses/${course.id}`) },
                ]
          }
          title={batch.recorded ? RECORDED_BATCH_LABEL : batch.name}
          wrapFacts
          status={batch.recorded ? undefined : <Badge tone={st.tone}>{st.word}</Badge>}
          facts={
            batch.recorded
              ? ["Marketplace buyers, at their own pace"]
              : [
                  days || "No timings",
                  `${formatDate(batch.startDate)} to ${formatDate(batch.endDate)}`,
                  incharge ? `Incharge: ${incharge.name}` : "No incharge",
                  batch.meetingUrl ? "Link set" : "No link",
                ]
          }
          actions={
            batch.recorded ? undefined : (
              <>
                {canEdit && (
                  <SheetButton sheet={CHANGE_CLASS} params={{ date: sheetDate }} variant="secondary" icon="edit">
                    Change a class
                  </SheetButton>
                )}
                {canEdit && (
                  <ButtonLink href={ws("settings")} variant="secondary" icon="edit">
                    Edit batch
                  </ButtonLink>
                )}
                {canEdit && (
                  <SheetButton sheet={ADD_STUDENTS} icon="add">
                    Add students
                  </SheetButton>
                )}
                {more.length > 0 && <Menu label={`More actions for ${batch.name}`} items={more} align="end" size="md" />}
              </>
            )
          }
          tabs={tabs.length > 1 ? <Tabs label="Batch" active={tab} tabs={tabs.map((t) => ({ key: t.key, label: t.label, count: t.count, href: ws(t.key) }))} /> : undefined}
        />
      </Morph>

      {typeof sp.done === "string" && (
        <div className="mb-6">
          <Notice tone="brand">{sp.done.slice(0, 300)}</Notice>
        </div>
      )}
      {sp.changed === "1" && (
        <div className="mb-6">
          <Notice tone="warn">The change you pressed was taken back or replaced in the meantime, so nothing was done. This page now shows the classes as they stand.</Notice>
        </div>
      )}

      {!batch.recorded && (
        <div className="mb-8">
          <StatStrip
            label={`${batch.name} at a glance`}
            items={[
              { label: "Seats", value: `${seatsTaken} of ${batch.seatLimit}`, definition: "Seats taken (paid, accepted, or held while paying) of the seat limit." },
              ...(attendance
                ? [
                    { label: "Attendance", value: attendance.overall === null ? "None yet" : `${attendance.overall}%`, definition: "Present and late, over every class recorded in Zinny.", href: ws("attendance") },
                    { label: `Below ${attendance.threshold}%`, value: below ?? 0, definition: "Current students under the attendance threshold.", href: ws("attendance") },
                  ]
                : []),
              {
                label: "Next class",
                // "7 Dec, 10 am" (no weekday: the tile is narrow), wrapping on a phone rather than cut; the whole day in the tooltip.
                value: next ? (
                  <span className="block whitespace-normal" title={`${dayLabel(next.date, university.timezone)}, ${formatTime(next.entries[0]?.startTime ?? "")}`}>
                    {next.date === today ? "Today" : formatDate(next.date, { year: "auto", timeZone: university.timezone })}, {formatTime(next.entries[0]?.startTime ?? "")}
                  </span>
                ) : (
                  "None"
                ),
                href: next ? registerHref(at, id, next.date, next.entries[0]?.startTime) : undefined,
              },
            ]}
          />
        </div>
      )}

      {tab === "overview" && plan && (
        <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-8">
            <Overview at={at} id={id} plan={plan} tz={university.timezone} />
            <SlotList
              slot="adminBatchSections"
              entries={visibleSlots("adminBatchSections", actor, target)}
              props={{
                uni,
                href: here.app,
                actor,
                university,
                batch: {
                  id: batch.id,
                  courseId: batch.courseId,
                  departmentId: batch.departmentId,
                  name: batch.name,
                  startDate: batch.startDate,
                  endDate: batch.endDate,
                  seatLimit: batch.seatLimit,
                  status: batch.status,
                  meetingUrl: batch.meetingUrl,
                  target,
                },
                course: {
                  id: course.id,
                  title: course.title,
                  departmentId: course.departmentId,
                  programId: course.programId,
                  status: course.status,
                  certificateEnabled: course.certificateEnabled,
                  pricePaise: course.pricePaise,
                },
                target,
              }}
            />
          </div>
          <aside className="space-y-6">
            <Notices at={at} uni={uni} id={id} canEdit={canEdit} canAdmit={canAdmit} canStaff={canStaff} clashes={clashes} />
            <Card>
              <h2 className="mb-3 text-lead font-medium">Teachers</h2>
              <ul className="space-y-2 text-body">
                {faculty.length === 0 ? (
                  <li className="font-medium text-warn">No teacher yet</li>
                ) : (
                  faculty.map((f) => (
                    <li key={f.userId} className="min-w-0">
                      <span className="font-medium">{f.name}</span>
                      <span className="block text-meta text-muted">
                        {ROLE_LABELS[f.role]}
                        {f.endsAt ? `, until ${formatDate(f.endsAt)}` : ""}
                      </span>
                    </li>
                  ))
                )}
              </ul>
            </Card>
          </aside>
        </div>
      )}

      {tab === "schedule" && plan && (
        <div className="space-y-8">
          <Section
            title="Weekly timings"
            description={`${formatDate(batch.startDate)} to ${formatDate(batch.endDate)}`}
            action={
              canEdit ? (
                <SheetLink sheet={EDIT_TIMINGS} className={actionClass("Change timings")}>
                  <ButtonLabel icon="edit">Change timings</ButtonLabel>
                </SheetLink>
              ) : undefined
            }
          >
            {schedule.slots.length === 0 ? (
              <p className="text-body text-muted">No timings yet.</p>
            ) : (
              <Card>
                <KeyValue layout="inline" items={schedule.slots.map((s) => ({ label: WEEKDAY[s.weekday - 1], value: formatRange(s.startTime, s.endTime) }))} />
              </Card>
            )}
          </Section>
          <Section title="Calendar" description={canEdit ? "Pick a day to cancel or move its classes, or to add an extra class." : undefined}>
            <Card>
              <BatchCalendar
                base={ws("schedule")}
                view={calendarView({ week: one(sp.week), month: one(sp.month) || (one(sp.week) ? undefined : (today >= batch.startDate && today <= batch.endDate ? today : batch.startDate).slice(0, 7)) }, batch, today)}
                timetable={plan.timetable}
                sections={plan.sections}
                today={today}
                batch={batch}
                fallbackFaculty={faculty.map((f) => f.name)}
                dayHref={canEdit ? (d) => ws("schedule", { sheet: CHANGE_CLASS, date: d }) : undefined}
              />
            </Card>
          </Section>
          {canEdit && (
            <Section title="Changes that stand" description="A change can be taken back until its classes have ended. Students are told.">
              <ChangesMade uni={uni} back={ws("schedule")} batchId={id} changes={changes} today={today} />
            </Section>
          )}
          <Section title="Dated timetable">
            <TimetableTab
              base={ws()}
              plan={plan}
              canEdit={canEdit}
              viewerUserId={actor.userId}
              filter={{ section: one(sp.section) || undefined, faculty: one(sp.faculty) || undefined }}
              heading={{ title: `${course.title}: ${batch.name}`, detail: `${days} · ${formatDate(batch.startDate)} to ${formatDate(batch.endDate)}${incharge ? ` · Incharge: ${incharge.name}` : ""}` }}
            />
          </Section>
        </div>
      )}

      {tab === "students" && canRoster && <Students uni={uni} at={at} id={id} batch={batch} roster={roster} attendance={attendance} canAdmit={canAdmit} canEdit={canEdit} />}

      {tab === "plan" && plan && <PlanBody uni={uni} id={id} plan={plan} canEdit={canEdit} canStaff={canStaff} faculty={faculty} departmentId={batch.departmentId} actor={actor} />}

      {tab === "attendance" && attendance && <BatchAttendanceBody at={at} data={attendance} settingsHref={can(actor, "live.manage", { universityId: university.id }) ? `${at}/live/settings` : null} />}

      {tab === "settings" && (canEdit || canStaff) && (
        <SettingsBody uni={uni} id={id} batch={batch} seatsTaken={seatsTaken} faculty={faculty} incharge={incharge} canEdit={canEdit} canStaff={canStaff} canDelete={canDelete && seatsTaken === 0} actor={actor} />
      )}

      <WorkspaceSheets
        uni={uni}
        at={at}
        sheet={sheet}
        sp={sp}
        actor={actor}
        batch={batch}
        courseId={course.id}
        canEdit={canEdit}
        canStaff={canStaff}
        canAdmit={canAdmit}
        seatsLeft={seatsLeft}
        faculty={faculty}
        roster={roster}
        schedule={schedule}
        changes={sheetChanges}
        sheetDate={sheetDate}
        today={today}
        label={`${course.title}, ${batch.name}`}
      />
    </div>
  );
}

/** Extra or Moved on a class, in the class kind's word and tone. */
function ClassBadge({ state }: { state: "extra" | "moved" }) {
  const t = statusTone("class", state);
  return <Badge tone={t.tone}>{t.word}</Badge>;
}

const WEEKDAY = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type Plan = Awaited<ReturnType<typeof getBatchPlan>>;
type Detail = Awaited<ReturnType<typeof getBatchDetail>>;
type Actor = Awaited<ReturnType<typeof spaceContext>>["actor"];

/** The next 7 days as an agenda, today's class on top; each class opens its page. */
function Overview({ at, id, plan, tz }: { at: string; id: string; plan: Plan; tz: string }) {
  const end = addDays(plan.today, 6);
  const week = plan.timetable.days.filter((d) => d.date >= plan.today && d.date <= end);
  const off = plan.timetable.offDays.filter((d) => d.date >= plan.today && d.date <= end);
  const todays = week.find((d) => d.date === plan.today);
  return (
    <>
      {todays && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface px-5 py-4">
          <div className="min-w-0 text-body">
            <span className="font-medium">Today, {todays.entries.map((e) => formatRange(e.startTime, e.endTime)).join(" and ")}</span>
            <span className="block truncate text-meta text-muted">
              Day {todays.dayNumber}
              {todays.entries[0]?.sections.length ? ` · ${todays.entries[0].sections.map((s) => s.title).join(" and ")}` : ""}
            </span>
          </div>
          <ButtonLink href={registerHref(at, id, todays.date, todays.entries[0]?.startTime)} variant="secondary" size="sm" icon="forward">
            Open today&apos;s class
          </ButtonLink>
        </div>
      )}
      <Section title="Next 7 days">
        {week.length === 0 && off.length === 0 ? (
          <p className="text-body text-muted">No classes in the next 7 days.</p>
        ) : (
          <ul className="divide-y divide-line rounded-card border border-line bg-surface">
            {[...week.flatMap((d) => d.entries.map((e, i) => ({ key: `${d.date}-${i}`, date: d.date, day: d, e, off: null as null | (typeof off)[number] }))), ...off.map((o) => ({ key: `off-${o.date}`, date: o.date, day: null, e: null, off: o }))]
              .sort((a, b) => a.date.localeCompare(b.date) || (a.e?.startTime ?? "").localeCompare(b.e?.startTime ?? ""))
              .map((x) =>
                x.e && x.day ? (
                  <li key={x.key}>
                    <Link href={registerHref(at, id, x.date, x.e.startTime)} className="flex min-w-0 items-baseline gap-4 px-4 py-3 hover:bg-canvas">
                      <span className="w-20 shrink-0 text-meta text-muted sm:w-28">{x.date === plan.today ? "Today" : dayLabel(x.date, tz)}</span>
                      <span className="w-24 shrink-0 tabular-nums text-body sm:w-32">{formatRange(x.e.startTime, x.e.endTime)}</span>
                      {/* The topic wraps on a phone rather than being cut. */}
                      <span className="min-w-0 flex-1 text-body break-words sm:truncate">
                        Day {x.day.dayNumber}
                        {x.e.sections.length ? ` · ${x.e.sections.map((s) => s.title).join(" and ")}` : ""}
                      </span>
                      {x.e.kind !== "regular" && <ClassBadge state={x.e.kind === "extra" ? "extra" : "moved"} />}
                    </Link>
                  </li>
                ) : x.off ? (
                  <li key={x.key} className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-0.5 px-4 py-3 text-muted">
                    <span className="w-20 shrink-0 text-meta sm:w-28">{dayLabel(x.date, tz)}</span>
                    <span className="min-w-0 flex-1 text-body line-through break-words sm:truncate">{x.off.kind === "moved" && x.off.movedTo ? `Moved to ${formatDate(x.off.movedTo)}` : "Cancelled"}</span>
                    {x.off.note && <span className="min-w-0 text-meta break-words sm:truncate">{x.off.note}</span>}
                  </li>
                ) : null,
              )}
          </ul>
        )}
      </Section>
    </>
  );
}

/** Notices beside the agenda: students in two classes at once, people waiting for a seat, teachers booked twice. */
async function Notices({
  at,
  uni,
  id,
  canEdit,
  canAdmit,
  canStaff,
  clashes,
}: {
  at: string;
  uni: string;
  id: string;
  canEdit: boolean;
  canAdmit: boolean;
  canStaff: boolean;
  clashes: Awaited<ReturnType<typeof teacherClashes>>;
}) {
  const { actor } = await spaceContext(uni);
  const [twice, requests] = await Promise.all([canEdit ? studentsInTwoClasses(actor, id) : Promise.resolve([]), listEnrolmentRequests(actor, { batchId: id })]);
  const people = new Set(twice.map((d) => d.userId)).size;
  if (twice.length === 0 && requests.length === 0 && clashes.length === 0) return null;
  return (
    <>
      {twice.length > 0 && (
        <Notice tone="warn">
          <p className="font-medium">{people === 1 ? "1 student is" : `${people} students are`} in two classes at once</p>
          <p className="mt-1">They were in both batches before this stopped being allowed. Ask each to switch to a batch at another time.</p>
          <ul className="mt-2 space-y-1">
            {twice.map((d) => (
              <li key={`${d.userId}-${d.otherBatchId}`}>
                {d.name}: also in{" "}
                <Link href={workspaceHref(at, d.otherBatchId)} className="underline">
                  {d.otherCourseTitle}, {d.otherBatchName}
                </Link>{" "}
                ({clashLines(d.clashes).map((l) => l.replace(`${d.otherCourseTitle} (${d.otherBatchName}), `, "")).join("; ")})
              </li>
            ))}
          </ul>
        </Notice>
      )}
      {clashes.map((c) => (
        <Notice key={`${c.userId}-${c.batches[0].batchId}-${c.batches[1].batchId}`} tone="warn">
          <p className="font-medium">{c.name} is booked in two classes at once</p>
          <p className="mt-1">
            Also teaches {c.batches.find((b) => b.batchId !== id)?.label}, which meets {c.clashes.slice(0, 2).map((x) => x.when).join(", ")}
            {c.clashes.length > 2 ? ` and ${c.clashes.length - 2} more times` : ""}, over this batch&apos;s classes.{" "}
            {canStaff ? (
              <>
                A warning only;{" "}
                <Link href={`${workspaceHref(at, id, "settings")}#teachers`} className="underline">
                  change a teacher
                </Link>{" "}
                if it is a mistake.
              </>
            ) : (
              "A warning only. Ask your HOD to change a teacher if it is a mistake."
            )}
          </p>
        </Notice>
      ))}
      {requests.length > 0 && (
        <Card>
          <h2 className="mb-3 text-lead font-medium">Asked for a seat</h2>
          {canAdmit || canEdit ? (
            <EnrolmentRequests requests={requests} uni={uni} action={decideEnrolmentAction} back={workspaceHref(at, id)} showCourse={false} />
          ) : (
            <p className="text-body text-muted">{requests.length} waiting.</p>
          )}
        </Card>
      )}
    </>
  );
}

/** The roster: seat requests and switch requests on top, then every student with Move and Remove. */
async function Students({
  uni,
  at,
  id,
  batch,
  roster,
  attendance,
  canAdmit,
  canEdit,
}: {
  uni: string;
  at: string;
  id: string;
  batch: Detail["batch"];
  roster: RosterStudent[];
  attendance: Awaited<ReturnType<typeof batchAttendance>> | null;
  canAdmit: boolean;
  canEdit: boolean;
}) {
  const { actor } = await spaceContext(uni);
  const [requests, switches] = await Promise.all([listEnrolmentRequests(actor, { batchId: id }), listSwitchRequests(actor)]);
  const mine = switches.filter((r) => r.fromBatchId === id || r.toBatchId === id);
  const pct = new Map((attendance?.students ?? []).map((s) => [s.userId, s]));
  const columns: Column<RosterStudent>[] = [
    { key: "name", header: "Student", priority: 1, width: "minmax(160px, 2fr)", render: (r) => <RowTitle title={r.name} meta={[r.studentNo, r.email].filter(Boolean).join(" · ")} /> },
    { key: "source", header: "Came from", priority: 3, width: 136, render: (r) => (r.source ? <Badge tone="neutral">{SOURCE[r.source] ?? r.source}</Badge> : <span className="text-muted">–</span>) },
    {
      key: "attendance",
      header: "Attendance",
      align: "right",
      priority: 2,
      width: 112,
      stack: "value",
      render: (r) => {
        const s = pct.get(r.userId);
        if (!s || s.percent === null) return <span className="text-muted">None yet</span>;
        return <span className={s.below ? "font-medium text-warn tabular-nums" : "tabular-nums"}>{s.percent}%</span>;
      },
    },
    {
      key: "seat",
      header: "Seat",
      priority: 1,
      width: 136,
      stack: "status",
      render: (r) => {
        const seat = statusTone("seat", r.status);
        return <Badge tone={seat.tone}>{seat.word}</Badge>;
      },
    },
    { key: "enrolled", header: "Since", priority: 3, width: 104, render: (r) => <span className="text-muted">{r.enrolledAt ? formatDate(r.enrolledAt) : "–"}</span> },
  ];
  const active = roster.filter((r) => r.status === "active").length;
  return (
    <div className="space-y-8">
      {requests.length > 0 && (
        <Section title="Asked for a seat">
          <Card>
            <EnrolmentRequests requests={requests} uni={uni} action={decideEnrolmentAction} back={workspaceHref(at, id, "students")} showCourse={false} />
          </Card>
        </Section>
      )}
      {mine.length > 0 && (
        <Section title="Asked to switch batch">
          <SwitchRequests uni={uni} requests={mine} />
        </Section>
      )}
      <Section
        title="Students"
        description={`${active} active${roster.length > active ? ` · ${roster.length - active} not active` : ""}`}
        action={
          canEdit && !batch.recorded ? (
            <SheetLink sheet={ADD_STUDENTS} className={actionClass("Add students")}>
              <ButtonLabel icon="add">Add students</ButtonLabel>
            </SheetLink>
          ) : undefined
        }
      >
        <DataTable
          label="Students in the batch"
          columns={columns}
          rows={roster}
          rowKey={(r) => r.enrolmentId}
          rowLabel={(r) => r.name}
          actions={(r) =>
            canAdmit && r.status === "active" && !batch.recorded
              ? {
                  more: [
                    { label: "Move to another batch", sheet: { sheet: MOVE_STUDENT, params: { tab: "students", enrolment: r.enrolmentId } } },
                    { label: "Remove from batch", sheet: { sheet: REMOVE_STUDENT, params: { tab: "students", enrolment: r.enrolmentId } } },
                  ],
                }
              : null
          }
          empty={<Empty title="No students yet">{canEdit && !batch.recorded ? "Add students, or accept people who ask for a seat." : "Students appear here once they have a seat."}</Empty>}
        />
      </Section>
    </div>
  );
}

/** Today's Subjects and plan, with the batch's teachers to choose from. */
async function PlanBody({ uni, id, plan, canEdit, canStaff, faculty, departmentId, actor }: { uni: string; id: string; plan: Plan; canEdit: boolean; canStaff: boolean; faculty: Detail["faculty"]; departmentId: string; actor: Actor }) {
  const [teachers, copyChoices] = await Promise.all([canStaff ? teachersForDepartment(actor, departmentId) : Promise.resolve([]), canEdit ? plansToCopy(actor, id) : Promise.resolve([])]);
  return (
    <div id="copy">
      <PlanTab
        uni={uni}
        plan={plan}
        canEdit={canEdit}
        choices={{ onBatch: faculty.map((f) => ({ userId: f.userId, name: f.name })), department: teachers.map((t) => ({ id: t.id, name: t.name })) }}
        copyChoices={copyChoices}
      />
    </div>
  );
}

/** Settings: name, enrolment, approval, the class link, seats, teachers and incharge, then Archive and Delete. */
async function SettingsBody({
  uni,
  id,
  batch,
  seatsTaken,
  faculty,
  incharge,
  canEdit,
  canStaff,
  canDelete,
  actor,
}: {
  uni: string;
  id: string;
  batch: Detail["batch"];
  seatsTaken: number;
  faculty: Detail["faculty"];
  incharge: Detail["incharge"];
  canEdit: boolean;
  canStaff: boolean;
  canDelete: boolean;
  actor: Actor;
}) {
  const incharges = canEdit ? await inchargeChoices(actor, id) : [];
  return (
    <div className="max-w-narrow space-y-8">
      {canEdit && (
        <Section title="Details">
          <Card>
            <ActionForm action={updateBatchAction} className="space-y-4" resetOnSuccess={false}>
              <input type="hidden" name="uni" value={uni} />
              <input type="hidden" name="batchId" value={id} />
              <input type="hidden" name="approvalShown" value="1" />
              <Field label="Name">
                <Input name="name" defaultValue={batch.name} required minLength={2} maxLength={80} />
              </Field>
              {batch.status !== "archived" && (
                <Field label="Enrolment">
                  <Select name="status" defaultValue={batch.status === "closed" ? "closed" : "open"}>
                    <option value="open">Open: students can ask for a seat</option>
                    <option value="closed">Closed: nobody new can join</option>
                  </Select>
                </Field>
              )}
              <div id="batch-link" className="scroll-mt-20">
                <Field label="Class link" hint="Students join every class here, unless a class has its own link on its page.">
                  <Input name="meetingUrl" type="url" defaultValue={batch.meetingUrl ?? ""} placeholder="https://meet.google.com/…" />
                </Field>
              </div>
              <label className="flex items-start gap-2.5 text-body">
                <input type="checkbox" name="approvalRequired" defaultChecked={batch.approvalRequired} className="mt-0.5 size-4 shrink-0 accent-brand" />
                <span>
                  Faculty approve each enrolment
                  <span className="block text-meta text-muted">Students ask for a seat, and you accept or decline.</span>
                </span>
              </label>
              <SubmitButton variant="secondary">Save details</SubmitButton>
            </ActionForm>
          </Card>
        </Section>
      )}
      {canEdit && (
        <Section title="Seats" description={`${seatsTaken} of ${batch.seatLimit} taken. The limit can't go below the seats already taken.`}>
          <Card>
            <SeatLimitForm uni={uni} batchId={id} seatLimit={batch.seatLimit} taken={seatsTaken} action={seatLimitAction} />
          </Card>
        </Section>
      )}
      <Section
        id="teachers"
        title="Teachers"
        description="A batch always keeps at least one teacher."
        action={
          canStaff ? (
            <SheetLink sheet={ADD_TEACHER} params={{ tab: "settings" }} className={actionClass("Add a teacher")}>
              <ButtonLabel icon="add">Add a teacher</ButtonLabel>
            </SheetLink>
          ) : undefined
        }
      >
        <Card>
          <ul className="divide-y divide-line">
            {faculty.map((f) => (
              <li key={f.userId} className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <span className="min-w-0 text-body">
                  <span className="font-medium">{f.name}</span>
                  <span className="block text-meta text-muted">
                    {ROLE_LABELS[f.role]}
                    {f.endsAt ? `, until ${formatDate(f.endsAt)}` : ""}
                  </span>
                </span>
                {canStaff && faculty.length > 1 && (
                  <ActionForm action={removeFacultyAction} confirm={`Take ${f.name} off ${batch.name}? Subjects they teach are left without a teacher.`}>
                    <input type="hidden" name="uni" value={uni} />
                    <input type="hidden" name="batchId" value={id} />
                    <input type="hidden" name="userId" value={f.userId} />
                    <SubmitButton size="sm" variant="quietDanger" icon="delete">
                      Remove
                    </SubmitButton>
                  </ActionForm>
                )}
              </li>
            ))}
            {faculty.length === 0 && <li className="text-body font-medium text-warn">No teacher yet. Add one: every batch needs a teacher.</li>}
          </ul>
        </Card>
      </Section>
      {canEdit && (
        <Section title="Incharge" description="The person who looks after the batch as a whole.">
          <Card>
            <ActionForm action={setInchargeAction} className="flex flex-wrap items-end gap-3" resetOnSuccess={false}>
              <input type="hidden" name="uni" value={uni} />
              <input type="hidden" name="batchId" value={id} />
              <div className="min-w-0 flex-1">
                <Field label="Incharge">
                  <Select name="userId" defaultValue={incharge?.userId ?? ""}>
                    <option value="">No incharge</option>
                    {incharges.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {ROLE_LABELS[c.role as keyof typeof ROLE_LABELS]}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <SubmitButton variant="secondary">Save incharge</SubmitButton>
            </ActionForm>
          </Card>
        </Section>
      )}
      {canEdit && batch.status !== "archived" && (
        <Section title="Archive or delete">
          <Card className="space-y-4">
            <ActionForm action={batchStatusAction} confirm={`Archive ${batch.name}? It leaves Live classes' lists and timetable. Its students, attendance and records stay.`}>
              <input type="hidden" name="uni" value={uni} />
              <input type="hidden" name="batchId" value={id} />
              <input type="hidden" name="status" value="archived" />
              <p className="mb-3 text-body text-muted">An archived batch leaves the lists and the timetable. Its students, attendance and records stay.</p>
              <SubmitButton variant="danger" icon="archive">
                Archive batch
              </SubmitButton>
            </ActionForm>
            {canDelete && (
              <ActionForm action={deleteBatchAction} confirm={`Delete ${batch.name}? It has never had a student. This can't be undone.`} className="border-t border-line pt-4">
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="batchId" value={id} />
                <p className="mb-3 text-body text-muted">Only a batch that has never had a student can be deleted.</p>
                <SubmitButton variant="danger">Delete batch</SubmitButton>
              </ActionForm>
            )}
          </Card>
        </Section>
      )}
    </div>
  );
}

/** The changes to classes that stand, each with Take back (or Cancel this class for a moved one) while it can be. */
function ChangesMade({ uni, back, batchId, changes, today }: { uni: string; back: string; batchId: string; changes: SessionChange[]; today: string }) {
  const ahead = changes.filter((c) => c.takeBack || c.cancelMoved || c.date >= today || (c.newDate !== null && c.newDate >= today));
  if (ahead.length === 0) return <p className="text-body text-muted">No changes to come. Pick a day in the calendar to change its classes.</p>;
  const span = (s: { startTime: string | null; endTime: string | null }) => (s.startTime && s.endTime ? formatRange(s.startTime, s.endTime) : "");
  const on = (c: SessionChange) => [formatDate(c.date), c.usual.length ? c.usual.map(span).join(" and ") : ""].filter(Boolean).join(", ");
  const said = (c: SessionChange) =>
    c.kind === "cancelled" ? `${on(c)}: cancelled` : c.kind === "rescheduled" ? `${on(c)}: moved to ${formatDate(c.newDate!)}, ${span(c)}` : `${formatDate(c.date)}: extra class, ${span(c)}`;
  const hidden = (c: SessionChange) => (
    <>
      <input type="hidden" name="uni" value={uni} />
      <input type="hidden" name="batchId" value={batchId} />
      <input type="hidden" name="changeId" value={c.id} />
      <input type="hidden" name="back" value={back} />
    </>
  );
  return (
    <Card>
      <ul className="divide-y divide-line">
        {ahead.map((c) => (
          <ChangeRow key={c.id} id={c.id}>
            <span className="min-w-0 text-body">
              <span className="block">{said(c)}</span>
              {c.note && <span className="block text-meta text-muted">{c.note}</span>}
            </span>
            {c.whyItStays && <span className="block w-full text-meta text-muted">{c.whyItStays}</span>}
            {(c.takeBack || c.cancelMoved) && (
              <span className="flex min-w-0 max-w-full flex-wrap justify-end gap-2">
                {c.takeBack && (
                  <ActionForm className="max-w-full" action={removeOverrideAction} confirm={c.kind === "extra" ? "Take this extra class off? Students in the batch are told." : "Put the day's classes back as usual? Students in the batch are told."}>
                    {hidden(c)}
                    <SubmitButton variant="quiet" size="sm" icon="restore" pendingText="Taking back…">
                      Take back
                    </SubmitButton>
                  </ActionForm>
                )}
                {c.cancelMoved && (
                  <ActionForm className="max-w-full" action={cancelMovedAction} confirm={`Cancel the class moved to ${formatDate(c.newDate!)}? Students in the batch are told.`}>
                    {hidden(c)}
                    <SubmitButton variant="quiet" size="sm" pendingText="Cancelling…">
                      Cancel this class
                    </SubmitButton>
                  </ActionForm>
                )}
              </span>
            )}
          </ChangeRow>
        ))}
      </ul>
    </Card>
  );
}

/** The sheet the address asks for, with only the data it needs. */
async function WorkspaceSheets(p: {
  uni: string;
  at: string;
  sheet: string;
  sp: Search;
  actor: Actor;
  batch: Detail["batch"];
  courseId: string;
  canEdit: boolean;
  canStaff: boolean;
  canAdmit: boolean;
  seatsLeft: number;
  faculty: Detail["faculty"];
  roster: RosterStudent[];
  schedule: Detail["schedule"];
  changes: SheetChange[];
  sheetDate: string;
  today: string;
  label: string;
}) {
  const { uni, sheet, batch, actor } = p;
  if (batch.recorded) return null;
  if (sheet === CHANGE_CLASS && p.canEdit)
    return (
      <ChangeClassSheet
        uni={uni}
        batch={{ id: batch.id, label: p.label, startDate: batch.startDate, endDate: batch.endDate, slots: p.schedule.slots, earlier: p.schedule.earlier, changes: p.changes }}
        date={p.sheetDate}
        today={p.today}
        action={changeClassAction}
      />
    );
  if (sheet === ADD_STUDENTS && p.canEdit) {
    const addable = await studentsToAdd(actor, batch.id);
    return <AddStudentsSheet uni={uni} batchId={batch.id} students={addable.map((s) => ({ name: s.name, email: s.email }))} seatsLeft={p.seatsLeft} action={addStudentAction} />;
  }
  if (sheet === EDIT_TIMINGS && p.canEdit)
    return (
      <EditTimingsSheet
        uni={uni}
        batchId={batch.id}
        slots={p.schedule.slots}
        startDate={batch.startDate}
        endDate={batch.endDate}
        changeFrom={await timingsChangeDay(actor, batch.id)}
        action={updateBatchAction}
      />
    );
  if (sheet === BATCH_LINK && p.canEdit) return <BatchLinkSheet uni={uni} batchId={batch.id} meetingUrl={batch.meetingUrl} action={updateBatchAction} />;
  if (sheet === ADD_TEACHER && p.canStaff) {
    const staff = await teachersForDepartment(actor, batch.departmentId);
    const choices = staff
      .filter((t) => !p.faculty.some((f) => f.userId === t.id))
      .map((t) => ({ id: t.id, name: t.name, visiting: t.role === "visiting_faculty", endsOn: t.endsAt ? t.endsAt.toISOString().slice(0, 10) : null }));
    // One row per person: a HOD who is also visiting elsewhere shows once, as their strongest role.
    const unique = [...new Map(choices.sort((a, b) => Number(a.visiting) - Number(b.visiting)).map((c) => [c.id, c])).values()].sort((a, b) => a.name.localeCompare(b.name));
    return <AddTeacherSheet uni={uni} batchId={batch.id} choices={unique} action={addFacultyAction} />;
  }
  if ((sheet === MOVE_STUDENT || sheet === REMOVE_STUDENT) && p.canAdmit) {
    const r = p.roster.find((x) => x.enrolmentId === one(p.sp.enrolment) && x.status === "active");
    if (!r) return null;
    if (sheet === REMOVE_STUDENT) return <RemoveStudentSheet uni={uni} enrolmentId={r.enrolmentId} student={r.name} from={p.label} action={removeStudentAction} />;
    const { batches } = await instituteBatches(actor, { courseId: p.courseId });
    const targets = batches
      .filter((b) => b.batchId !== batch.id && b.phase !== "ended" && b.status === "open")
      .map((b) => ({ id: b.batchId, label: `${b.name}${b.slots.length ? ` · ${slotsLine(b.slots)}` : ""}`, seatsLeft: Math.max(0, b.seatLimit - b.taken - b.held) }));
    return <MoveStudentSheet uni={uni} enrolmentId={r.enrolmentId} student={r.name} from={p.label} targets={targets} action={moveStudentAction} />;
  }
  return null;
}

function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

