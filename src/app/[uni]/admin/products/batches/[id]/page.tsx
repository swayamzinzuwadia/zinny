import Link from "next/link";
import { DayTimePicker } from "@/components/day-picker";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Morph, morphName } from "@/components/motion";
import { statusTone } from "@/components/status";
import { Avatar, Badge, Card, CardTitle, DateField, Empty, Field, Input, Notice, PageHeader, Select, Table, Tabs, Td } from "@/components/ui";
import { clashLines } from "@/server/lib/clashes";
import { SlotList } from "@/components/slots";
import { EnrolmentRequests, SeatLimitForm } from "@/components/enrolment-requests";
import { can } from "@/server/authz/engine";
import { ROLE_LABELS } from "@/server/authz/roles";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { visibleSlots } from "@/server/registry";
import { formatDate, formatTime, todayIn } from "@/server/lib/dates";
import { getBatchPlan, inchargeChoices, plansToCopy } from "@/server/services/batch-plan";
import { batchRoster, getBatchDetail, listSessionChanges, studentsInTwoClasses, type SessionChange } from "@/server/services/batches";
import { listEnrolmentRequests, studentsToAdd } from "@/server/services/enrolment";
import { describeSlots } from "@/server/services/schedule";
import { teachersForDepartment } from "@/server/services/users";
import { RECORDED_BATCH_LABEL } from "@/server/lib/recorded-batch";
import { addFacultyAction, cancelMovedAction, decideEnrolmentAction, overrideAction, removeFacultyAction, removeOverrideAction, seatLimitAction, updateBatchAction } from "../../../actions";
import { ChangeRow } from "./change-row";
import { AddStudentForm } from "./add-student-form";
import { BatchCalendar, calendarView } from "./batch-calendar";
import { setInchargeAction } from "./plan-actions";
import { PlanTab } from "./plan-tab";
import { TimetableTab } from "./timetable-tab";

/** A student's place in the batch, in words; only the in-between states (paying, accepted) need attention. */
const ROSTER_STATUS: Record<string, { label: string; tone: "brand" | "neutral" | "warn" }> = {
  active: { label: "Active", tone: "brand" },
  completed: { label: "Completed", tone: "neutral" },
  held: { label: "Paying now", tone: "warn" },
  approved: { label: "Accepted, not paid yet", tone: "warn" },
};

export default async function BatchPage({ params, searchParams }: { params: Promise<{ uni: string; id: string }>; searchParams: Promise<{ done?: string; changed?: string; tab?: string; section?: string; faculty?: string; week?: string; month?: string }> }) {
  const { uni, id } = await params;
  const { done, changed, tab: requestedTab, section: sectionFilter, faculty: facultyFilter, week, month } = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const here = await hrefs(uni);
  const { batch, course, schedule, faculty, seatsTaken, target, incharge } = await getBatchDetail(actor, id);
  const canEdit = can(actor, "batch.update", target);
  const canStaff = can(actor, "batch.assign_faculty", target);
  const canRoster = can(actor, "enrolment.view", target);
  const [roster, teachers, enrolRequests, addable, doubleBooked, changes] = await Promise.all([
    canRoster ? batchRoster(actor, id) : Promise.resolve([]),
    canStaff ? teachersForDepartment(actor, batch.departmentId) : Promise.resolve([]),
    listEnrolmentRequests(actor, { batchId: id }),
    canEdit && !batch.recorded ? studentsToAdd(actor, id) : Promise.resolve([]),
    // Students who were already in two batches at the same time when clashes became a firm rule.
    canEdit && !batch.recorded ? studentsInTwoClasses(actor, id) : Promise.resolve([]),
    // The changes to classes that stand, so they can be taken back.
    canEdit && !batch.recorded ? listSessionChanges(actor, id) : Promise.resolve([] as SessionChange[]),
  ]);
  // Sections, the day-number plan and the dated timetable. A recorded batch has no classes to plan.
  const tab = !batch.recorded && (requestedTab === "plan" || requestedTab === "timetable") ? requestedTab : "overview";
  const base = `/${uni}/admin/products/batches/${id}`;
  const [plan, incharges, copyChoices] = batch.recorded
    ? [null, [], []]
    : await Promise.all([
        getBatchPlan(actor, id),
        canEdit ? inchargeChoices(actor, id) : Promise.resolve([]),
        canEdit && tab === "plan" ? plansToCopy(actor, id) : Promise.resolve([]),
      ]);
  const attention = plan && plan.sections.length > 0 ? plan.timetable.problems.length : 0;

  const today = todayIn(university.timezone);
  const view = calendarView({ week, month }, batch, today);
  const uniform = schedule.slots.every((s) => s.startTime === schedule.slots[0]?.startTime && s.endTime === schedule.slots[0]?.endTime);
  const day = (d: Date) => formatDate(todayIn(university.timezone, d));
  const seatsLeft = batch.seatLimit - seatsTaken;
  const rosterCount = (status: string) => roster.filter((r) => r.status === status).length;
  const rosterSummary = [
    `${rosterCount("active")} active`,
    rosterCount("completed") ? `${rosterCount("completed")} completed` : "",
    rosterCount("held") + rosterCount("approved") ? `${rosterCount("held") + rosterCount("approved")} not paid yet` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      {/* Its row in Live classes › Batches grows into this header, and Back shrinks it into the row again. */}
      <Morph name={morphName("batch", batch.id)}>
        <PageHeader
          crumbs={
            batch.recorded
              ? [
                  { label: "Courses", href: here.app("/admin/products/courses") },
                  { label: course.title, href: here.app(`/admin/products/courses/${course.id}`) },
                ]
              : // Batches live in Live classes (admin redesign, part 6); the course names the record above.
                [
                  { label: "Live classes", href: here.app("/admin/live") },
                  { label: "Batches", href: here.app("/admin/live/batches") },
                  { label: course.title, href: here.app(`/admin/products/courses/${course.id}`) },
                ]
          }
          title={batch.recorded ? RECORDED_BATCH_LABEL : batch.name}
          subtitle={
            <>
              <Link href={`/${uni}/admin/products/courses/${course.id}?tab=batches`} className="text-brand hover:underline">
                {course.title}
              </Link>
              {batch.recorded ? " · marketplace buyers, at their own pace" : ` · ${describeSlots(schedule.slots)} · ${formatDate(batch.startDate)} to ${formatDate(batch.endDate)}`}
            </>
          }
          actions={
            batch.recorded ? undefined : (
              <Badge tone={seatsLeft <= 0 ? statusTone("batch", "full").tone : "brand"}>
                {seatsLeft <= 0 ? "Full" : `${seatsLeft} ${seatsLeft === 1 ? "seat" : "seats"} left`} · {seatsTaken}/{batch.seatLimit} taken
              </Badge>
            )
          }
        />
      </Morph>

      {plan && (
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-card border border-line bg-surface px-5 py-4">
            <div className="flex items-center gap-3">
              {incharge ? <Avatar name={incharge.name} size={40} /> : <span className="h-10 w-10 rounded-full border border-dashed border-line" aria-hidden />}
              <div>
                <div className="text-meta text-muted">Batch incharge</div>
                <div className="text-body font-medium">{incharge?.name ?? "No incharge yet"}</div>
              </div>
            </div>
            {canEdit && (
              <ActionForm action={setInchargeAction} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="batchId" value={id} />
                <Select name="userId" defaultValue={incharge?.userId ?? ""} className="w-64" aria-label="Batch incharge">
                  <option value="">No incharge</option>
                  {incharges.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {ROLE_LABELS[c.role as keyof typeof ROLE_LABELS]}
                    </option>
                  ))}
                </Select>
                <SubmitButton size="sm" variant="secondary">
                  {incharge ? "Change incharge" : "Set incharge"}
                </SubmitButton>
              </ActionForm>
            )}
          </div>
          <Tabs
            active={tab}
            tabs={[
              { key: "overview", label: "Overview", href: base },
              { key: "plan", label: "Subjects and plan", href: `${base}?tab=plan`, count: plan.sections.length || undefined },
              { key: "timetable", label: "Timetable", href: `${base}?tab=timetable`, count: attention || undefined },
            ]}
          />
        </>
      )}

      {plan && tab === "plan" && (
        <PlanTab
          uni={uni}
          plan={plan}
          canEdit={canEdit}
          choices={{ onBatch: faculty.map((f) => ({ userId: f.userId, name: f.name })), department: teachers.map((t) => ({ id: t.id, name: t.name })) }}
          copyChoices={copyChoices}
        />
      )}

      {plan && tab === "timetable" && (
        <TimetableTab
          uni={uni}
          plan={plan}
          canEdit={canEdit}
          viewerUserId={actor.userId}
          filter={{ section: sectionFilter, faculty: facultyFilter }}
          heading={{
            title: `${course.title}: ${batch.name}`,
            detail: `${describeSlots(schedule.slots)} · ${formatDate(batch.startDate)} to ${formatDate(batch.endDate)}${incharge ? ` · Incharge: ${incharge.name}` : ""}`,
          }}
        />
      )}

      {/* Answers that come back in the address (a change taken back, a request answered), where a redirect lands. */}
      {tab === "overview" && done && <p className="mb-6 rounded-2xl bg-brand-soft px-4 py-3 text-body text-brand-strong">{done.slice(0, 300)}</p>}
      {tab === "overview" && changed && (
        <div className="mb-6">
          <Notice tone="warn">The change you pressed was taken back or replaced in the meantime, so nothing was done. This page now shows the classes as they stand.</Notice>
        </div>
      )}
      {tab === "overview" && (
      <div className="grid gap-6 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          {plan && (
            <Card id="calendar">
              <BatchCalendar
                base={base}
                view={view}
                timetable={plan.timetable}
                sections={plan.sections}
                today={today}
                batch={batch}
                fallbackFaculty={faculty.map((f) => f.name)}
              />
            </Card>
          )}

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

          {doubleBooked.length > 0 && (
            <Notice tone="warn">
              <p className="font-medium">
                {new Set(doubleBooked.map((d) => d.userId)).size === 1 ? "1 student is" : `${new Set(doubleBooked.map((d) => d.userId)).size} students are`} in two classes at once
              </p>
              <p className="mt-1">
                They were in both batches before this stopped being allowed. Nobody has been removed. Ask each to switch to a batch at another time, in this course or the other one.
              </p>
              <ul className="mt-2 space-y-1">
                {doubleBooked.map((d) => (
                  <li key={`${d.userId}-${d.otherBatchId}`}>
                    {d.name}: also in{" "}
                    <Link href={`/${uni}/admin/products/batches/${d.otherBatchId}`} className="underline">
                      {d.otherCourseTitle}, {d.otherBatchName}
                    </Link>{" "}
                    ({clashLines(d.clashes).map((l) => l.replace(`${d.otherCourseTitle} (${d.otherBatchName}), `, "")).join("; ")})
                  </li>
                ))}
              </ul>
            </Notice>
          )}
          {enrolRequests.length > 0 && (
            <Card>
              <CardTitle>Waiting for a seat</CardTitle>
              <EnrolmentRequests requests={enrolRequests} uni={uni} action={decideEnrolmentAction} back={`/${uni}/admin/products/batches/${id}`} showCourse={false} />
            </Card>
          )}

          {canRoster && (
            <div>
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lead font-semibold">Students</h2>
                {roster.length > 0 && <span className="text-meta text-muted">{rosterSummary}</span>}
              </div>
              {roster.length === 0 ? (
                <Empty title="No students yet" />
              ) : (
                <Table head={["Name", "Email", "Status", "Enrolled"]}>
                  {roster.map((r) => (
                    <tr key={r.userId}>
                      <Td className="font-medium">{r.name}</Td>
                      <Td className="text-muted">{r.email}</Td>
                      <Td>
                        <Badge tone={ROSTER_STATUS[r.status]?.tone ?? "neutral"}>{ROSTER_STATUS[r.status]?.label ?? r.status}</Badge>
                      </Td>
                      <Td className="whitespace-nowrap text-muted">{r.enrolledAt ? day(r.enrolledAt) : "—"}</Td>
                    </tr>
                  ))}
                </Table>
              )}
            </div>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardTitle>Faculty</CardTitle>
            <ul className="mb-4 divide-y divide-line">
              {faculty.map((f) => (
                <li key={f.userId} className="flex items-center justify-between py-2 text-body">
                  <span>
                    <span className="font-medium">{f.name}</span>{" "}
                    <span className="text-muted">
                      {ROLE_LABELS[f.role]}
                      {f.endsAt && ` · until ${day(f.endsAt)}`}
                    </span>
                  </span>
                  {canStaff && faculty.length > 1 && (
                    <ActionForm action={removeFacultyAction}>
                      <input type="hidden" name="uni" value={uni} />
                      <input type="hidden" name="batchId" value={id} />
                      <input type="hidden" name="userId" value={f.userId} />
                      <SubmitButton size="sm" variant="ghost">
                        Remove
                      </SubmitButton>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
            {canStaff && (
              <ActionForm action={addFacultyAction} className="flex gap-2">
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="batchId" value={id} />
                <Select name="userId" className="min-w-0 flex-1">
                  <option value="">Add faculty…</option>
                  {teachers
                    .filter((t) => !faculty.some((f) => f.userId === t.id))
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                </Select>
                <input type="hidden" name="role" value="permanent_faculty" />
                <SubmitButton size="sm" variant="secondary">
                  Add faculty
                </SubmitButton>
              </ActionForm>
            )}
          </Card>

          {canEdit && !batch.recorded && (
            <Card>
              <CardTitle hint={`${seatsTaken}/${batch.seatLimit} seats taken`}>Add a student</CardTitle>
              <AddStudentForm uni={uni} batchId={id} students={addable.map((s) => ({ name: s.name, email: s.email }))} full={seatsLeft <= 0} />
            </Card>
          )}

          {canEdit && (
            <Card>
              <CardTitle>Cancel or move a class</CardTitle>
              <p className="mb-3 text-meta text-muted">A cancel or move takes all of that date&apos;s usual classes and replaces any earlier change to them. Extra classes are added alongside. To change a moved class, use its original date.</p>
              <ActionForm action={overrideAction} className="space-y-3">
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="batchId" value={id} />
                <div className="grid grid-cols-2 gap-3">
                  <Field label="What">
                    <Select name="kind">
                      <option value="cancelled">Cancel class</option>
                      <option value="rescheduled">Move class</option>
                      <option value="extra">Extra class</option>
                    </Select>
                  </Field>
                  <Field label="Date">
                    <DateField name="date" required />
                  </Field>
                </div>
                <Field label="Moved to" hint="For a moved class.">
                  <DateField name="newDate" />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="From">
                    <Input type="time" name="startTime" />
                  </Field>
                  <Field label="To">
                    <Input type="time" name="endTime" />
                  </Field>
                </div>
                <Field label="Note for students">
                  <Input name="note" placeholder="Diwali holiday" />
                </Field>
                <SubmitButton variant="secondary">Save and notify students</SubmitButton>
              </ActionForm>
              <ChangesMade uni={uni} batchId={id} changes={changes} today={todayIn(university.timezone)} />
            </Card>
          )}

          {canEdit && !batch.recorded && (
            <Card>
              <CardTitle>Seats</CardTitle>
              <p className="mb-3 text-body text-muted">
                {seatsTaken} of {batch.seatLimit} taken. Change it any time; it can&apos;t go below the seats already taken.
              </p>
              <SeatLimitForm uni={uni} batchId={id} seatLimit={batch.seatLimit} taken={seatsTaken} action={seatLimitAction} />
            </Card>
          )}

          {canEdit && (
            <Card>
              <CardTitle>Batch details</CardTitle>
              <ActionForm action={updateBatchAction} className="space-y-4" resetOnSuccess={false}>
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="batchId" value={id} />
                <Field label="Name">
                  <Input name="name" defaultValue={batch.name} />
                </Field>
                {uniform ? (
                  <DayTimePicker
                    days={schedule.slots.map((s) => s.weekday)}
                    start={schedule.slots[0]?.startTime.slice(0, 5)}
                    end={schedule.slots[0]?.endTime.slice(0, 5)}
                  />
                ) : (
                  <p className="text-body text-muted">
                    Timings differ by day ({schedule.slots.map((s) => formatTime(s.startTime)).join(", ")}). Pick days and one time below to replace them all.
                  </p>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Start date">
                    <DateField name="startDate" defaultValue={batch.startDate} />
                  </Field>
                  <Field label="End date">
                    <DateField name="endDate" defaultValue={batch.endDate} />
                  </Field>
                </div>
                {/* Seats are changed in the Seats card above, so this form can't overwrite them. */}
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Enrolment">
                    <Select name="status" defaultValue={batch.status === "closed" ? "closed" : "open"}>
                      <option value="open">Open</option>
                      <option value="closed">Closed</option>
                    </Select>
                  </Field>
                </div>
                <Field label="Live class link">
                  <Input name="meetingUrl" type="url" defaultValue={batch.meetingUrl ?? ""} />
                </Field>
                <label className="flex items-start gap-2.5 text-body">
                  <input type="checkbox" name="approvalRequired" defaultChecked={batch.approvalRequired} className="mt-0.5 accent-brand" />
                  <span>
                    <span className="font-medium">Faculty approve each enrolment</span>
                    <span className="block text-muted">Students ask for a seat, and you accept or decline.</span>
                  </span>
                </label>
                <SubmitButton>Save batch details</SubmitButton>
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
      )}
    </>
  );
}

/** The changes to classes that stand, from today on: each can be taken back until its classes have ended. */
function ChangesMade({ uni, batchId, changes, today }: { uni: string; batchId: string; changes: SessionChange[]; today: string }) {
  const ahead = changes.filter((c) => c.takeBack || c.cancelMoved || c.date >= today || (c.newDate !== null && c.newDate >= today));
  if (ahead.length === 0) return null;
  const span = (s: { startTime: string | null; endTime: string | null }) => (s.startTime && s.endTime ? `${formatTime(s.startTime)}–${formatTime(s.endTime)}` : "");
  const on = (c: SessionChange) =>
    [formatDate(c.date, { weekday: true }), c.usual.length ? c.usual.map(span).join(" and ") : ""].filter(Boolean).join(", ");
  const said = (c: SessionChange) =>
    c.kind === "cancelled"
      ? `${on(c)}: cancelled`
      : c.kind === "rescheduled"
        ? `${on(c)}: moved to ${formatDate(c.newDate!, { weekday: true })}, ${span(c)}`
        : `${formatDate(c.date, { weekday: true })}: extra class, ${span(c)}`;
  const hidden = (c: SessionChange) => (
    <>
      <input type="hidden" name="uni" value={uni} />
      <input type="hidden" name="batchId" value={batchId} />
      <input type="hidden" name="changeId" value={c.id} />
    </>
  );
  return (
    <div className="mt-5 border-t border-line pt-4">
      <h3 className="mb-2 text-body font-medium">Changes made</h3>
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
                  <ActionForm
                    className="max-w-full"
                    action={removeOverrideAction}
                    confirm={
                      c.kind === "extra"
                        ? "Take this extra class off? Students in the batch are told."
                        : c.usual.length > 1
                          ? `Put ${c.usual.length === 2 ? "both" : "all"} classes on ${formatDate(c.date, { weekday: true })} back as usual? Students in the batch are told.`
                          : "Put the class back as usual? Students in the batch are told."
                    }
                  >
                    {hidden(c)}
                    <SubmitButton variant="quiet" size="sm" icon="restore" pendingText="Taking back…">
                      Take back
                    </SubmitButton>
                  </ActionForm>
                )}
                {c.cancelMoved && (
                  <ActionForm className="max-w-full" action={cancelMovedAction} confirm={`Cancel the class moved to ${formatDate(c.newDate!, { weekday: true })}? Students in the batch are told.`}>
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
    </div>
  );
}
