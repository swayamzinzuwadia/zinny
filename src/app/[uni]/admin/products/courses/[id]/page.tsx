import Link from "next/link";
import { DayTimePicker } from "@/components/day-picker";
import { formatDate } from "@/components/format";
import { ActionForm, SubmitButton } from "@/components/forms";
import { SwitchRequests } from "@/components/switch-requests";
import { EnrolmentRequests, SeatLimitForm } from "@/components/enrolment-requests";
import { Badge, Card, CardTitle, DateField, Empty, Field, Input, Notice, PageHeader, SeatMap, Select, Tabs, actionClass, ButtonLabel } from "@/components/ui";
import { SlotOutlet } from "@/components/slots";
import { can } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { visibleSlots } from "@/server/registry";
import { listBatches } from "@/server/services/batches";
import { getCourse } from "@/server/services/courses";
import { listEnrolmentRequests, listSwitchRequests } from "@/server/services/enrolment";
import { formatINR } from "@/server/services/finance";
import { canAddTeachers, teachersForDepartment } from "@/server/services/users";
import { courseNextSteps } from "@/server/services/setup";
import { batchDateDefaults } from "@/server/services/quick-course";
import { todayIn } from "@/server/lib/dates";
import { canAdmit } from "@/modules/identity/joining";
import { ROLE_LABELS } from "@/server/authz/roles";
import { createBatchAction, decideEnrolmentAction, seatLimitAction, setCourseStatusAction, updateCourseAction } from "../../../actions";

type Search = Record<string, string | string[] | undefined>;

const STATUS_LABEL: Record<string, string> = { published: "Published", draft: "Draft", archived: "Archived", open: "Open", closed: "Closed" };

export default async function CoursePage({ params, searchParams }: { params: Promise<{ uni: string; id: string }>; searchParams: Promise<Search> }) {
  const { uni, id } = await params;
  const search = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const here = await hrefs(uni);
  const { course, department, target } = await getCourse(actor, id);
  const canEdit = can(actor, "course.update", target);

  // Core keeps Batches and Settings; modules add their tabs through the adminCourseTabs slot.
  const moduleTabs = visibleSlots("adminCourseTabs", actor, target);
  const tabs = [
    { key: "batches", label: "Batches", order: 150 },
    ...moduleTabs.map((t) => ({ key: t.key, label: t.label, order: t.order })),
    // Only people who can change the course get its Settings tab; there's nothing to do there otherwise.
    ...(canEdit ? [{ key: "settings", label: "Settings", order: 10_000 }] : []),
  ].sort((a, b) => a.order - b.order);
  const requested = typeof search.tab === "string" ? search.tab : "batches";
  const tab = tabs.some((t) => t.key === requested) ? requested : "batches";
  const moduleTab = moduleTabs.find((t) => t.key === tab);
  const canAddBatch = can(actor, "batch.create", { universityId: university.id, departmentIds: [course.departmentId] });
  const base = `/${uni}/admin/products/courses/${id}`;

  const batches = tab === "batches" ? await listBatches(actor, id) : [];
  const enrolRequests = tab === "batches" ? await listEnrolmentRequests(actor, { courseId: id }) : [];
  const canEditBatches = can(actor, "batch.update", { universityId: university.id, departmentIds: [course.departmentId] });
  const requests = tab === "batches" && canAddBatch ? (await listSwitchRequests(actor)).filter((r) => r.courseId === id) : [];
  const teachers = tab === "batches" && canAddBatch ? await teachersForDepartment(actor, course.departmentId) : [];
  // The batch form can add a new teacher, or the person themselves, to the department's staff.
  const canAddStaff = canAddBatch && canAddTeachers(actor, course.departmentId);
  const iTeachHere = teachers.some((t) => t.id === actor.userId);
  const dateDefaults = batchDateDefaults(todayIn(university.timezone));
  // Just made on the New course page: say so, and what to do next.
  const created = search.created === "1";
  const nextSteps = created && canEdit ? await courseNextSteps(actor, uni, id, { canInvite: canAdmit(actor) }) : [];

  return (
    <>
      <PageHeader
        title={course.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={course.status === "published" ? "brand" : "neutral"}>{STATUS_LABEL[course.status] ?? course.status}</Badge>
            <span>{course.pricePaise ? (university.gstEnabled ? `${formatINR(course.pricePaise)} + ${course.gstRateBp / 100}% GST` : formatINR(course.pricePaise)) : "Free"}</span>
            <span>· {department.name}</span>
          </span>
        }
        actions={
          canEdit && course.status !== "published" ? (
            <ActionForm action={setCourseStatusAction} resetOnSuccess={false}>
              <input type="hidden" name="uni" value={uni} />
              <input type="hidden" name="courseId" value={id} />
              <input type="hidden" name="status" value="published" />
              <SubmitButton>Publish</SubmitButton>
            </ActionForm>
          ) : null
        }
      />
      {created && (
        <Card className="mb-6 border-brand/30">
          <p className="text-body font-medium text-brand-strong">
            {course.status === "published" ? "Course created and published. Students can enrol now." : "Course created as a draft. Publish it when it's ready."}
          </p>
          {nextSteps.length > 0 && (
            <>
              <h2 className="mt-4 text-body font-medium">What&apos;s next</h2>
              <ul className="mt-2 grid gap-2 md:grid-cols-2">
                {nextSteps.map((s, i) => (
                  <li key={s.key}>
                    <Link
                      href={s.href}
                      className={`block h-full rounded-2xl px-4 py-3 text-body hover:border-brand/40 ${i === 0 ? "border border-brand/30 bg-brand-tint" : "border border-line bg-surface"}`}
                    >
                      <span className="font-medium text-ink">{s.label}</span>
                      <span className="block text-meta text-muted">{s.hint}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}
      <Tabs active={tab} tabs={tabs.map(({ key, label }) => ({ key, label, href: `${base}?tab=${key}`, count: key === "batches" && tab === "batches" ? batches.length : undefined }))} />

      {tab === "batches" && (
        <div className="grid gap-6 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-6">
            {batches.length === 0 ? (
              <Empty title="No batches yet">
                {canAddBatch
                  ? "Add a batch for each schedule students can pick: weekday morning, evening, weekend. Students enrol in a batch, so the course can be published once it has one."
                  : "Batches you teach show here. A head of department or institute admin adds batches."}
              </Empty>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {batches.map((b) => (
                  <Card key={b.batchId} className="h-full hover:border-brand/40">
                    <Link href={`/${uni}/admin/products/batches/${b.batchId}`} className="block">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold">{b.batchName}</div>
                        {b.status !== "open" && <Badge>{STATUS_LABEL[b.status] ?? b.status}</Badge>}
                      </div>
                      <div className="mt-1 text-body text-muted">{b.timings}</div>
                      <div className="text-body text-muted">Starts {formatDate(b.startDate, { year: "auto", timeZone: university.timezone })}</div>
                      <div className="mt-3 flex items-center justify-between text-body">
                        <span className={b.seatsLeft === 0 ? "font-medium text-ink" : "font-medium text-brand"}>
                          {b.seatsLeft === 0 ? "Full" : `${b.seatsLeft} ${b.seatsLeft === 1 ? "seat" : "seats"} left`}
                        </span>
                        <span className="tabular text-muted">
                          {b.seatsTaken}/{b.seatLimit}
                        </span>
                      </div>
                      <div className="mt-2">
                        <SeatMap limit={b.seatLimit} taken={b.seatsTaken} />
                      </div>
                      <div className="mt-2 truncate text-caption text-muted">{b.faculty?.join(", ") || "No faculty"}</div>
                      <div className="truncate text-caption text-muted">{b.incharge ? `Incharge: ${b.incharge}` : "No incharge yet"}</div>
                    </Link>
                    {canEditBatches && (
                      <div className="mt-3 border-t border-line pt-3">
                        <SeatLimitForm uni={uni} batchId={b.batchId} seatLimit={b.seatLimit} taken={b.seatsTaken} action={seatLimitAction} />
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            )}
            {typeof search.done === "string" && <p className="rounded-2xl bg-brand-soft px-4 py-3 text-body text-brand-strong">{search.done}</p>}
            {enrolRequests.length > 0 && (
              <Card>
                <CardTitle>Waiting for a seat</CardTitle>
                <EnrolmentRequests requests={enrolRequests} uni={uni} action={decideEnrolmentAction} back={`${base}?tab=batches`} showCourse={false} />
              </Card>
            )}
            {canAddBatch && <SwitchRequests uni={uni} requests={requests} />}
          </div>

          {canAddBatch && (
            <Card className="h-fit">
              <CardTitle>Add a batch</CardTitle>
              {teachers.length === 0 && !canAddStaff ? (
                <Notice tone="warn">
                  Nobody teaches in {department.name} yet, and every batch needs a teacher. Ask an institute admin to add teaching staff to {department.name}.
                </Notice>
              ) : (
                <ActionForm action={createBatchAction} className="space-y-4">
                  <input type="hidden" name="uni" value={uni} />
                  <input type="hidden" name="courseId" value={id} />
                  <Field label="Batch name">
                    <Input name="name" placeholder="Weekday morning" required />
                  </Field>
                  <DayTimePicker />
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Start date">
                      <DateField name="startDate" defaultValue={dateDefaults.startDate} required />
                    </Field>
                    <Field label="End date">
                      <DateField name="endDate" defaultValue={dateDefaults.endDate} required />
                    </Field>
                  </div>
                  <Field label="Seat limit">
                    <Input type="number" name="seatLimit" min={1} defaultValue={30} required />
                  </Field>
                  <div>
                    <span className="mb-1.5 block text-meta font-medium">Faculty</span>
                    <div className="space-y-1.5">
                      {teachers.map((t) => (
                        <label key={t.id} className="flex items-center gap-2 text-body">
                          <input type="checkbox" name="faculty" value={t.id} defaultChecked={teachers.length === 1} className="accent-brand" />
                          {t.id === actor.userId ? `${t.name} (you)` : t.name} <span className="text-muted">{ROLE_LABELS[t.role]}</span>
                        </label>
                      ))}
                      {canAddStaff && !iTeachHere && (
                        <label className="flex items-start gap-2 text-body">
                          <input type="checkbox" name="teachMyself" defaultChecked={teachers.length === 0} className="mt-0.5 accent-brand" />
                          <span>
                            <span className="font-medium">I&apos;ll teach it myself</span>
                            <span className="block text-muted">You join {department.name}&apos;s teaching staff and this batch.</span>
                          </span>
                        </label>
                      )}
                    </div>
                    {canAddStaff && (
                      <details className="mt-2 rounded-xl border border-line px-3 py-2">
                        <summary className={`${actionClass("Add")} cursor-pointer list-none`}>
                          <ButtonLabel>Add a new teacher</ButtonLabel>
                        </summary>
                        <div className="mt-3 space-y-3 pb-1">
                          <Field label="Name">
                            <Input name="newTeacherName" placeholder="Priya Nair" />
                          </Field>
                          <Field label="Email" hint={`They join ${department.name}'s teaching staff and get an email invitation.`}>
                            <Input name="newTeacherEmail" type="email" placeholder="priya@example.com" />
                          </Field>
                        </div>
                      </details>
                    )}
                  </div>
                  <Field label="Live class link" hint="Optional. Shown as the Join button on the timetable.">
                    <Input name="meetingUrl" type="url" placeholder="https://meet.google.com/…" />
                  </Field>
                  <label className="flex items-start gap-2.5 text-body">
                    <input type="checkbox" name="approvalRequired" defaultChecked className="mt-0.5 accent-brand" />
                    <span>
                      <span className="font-medium">Faculty approve each enrolment</span>
                      <span className="block text-muted">Students ask for a seat, and the batch&apos;s faculty accept or decline. Untick for open enrolment.</span>
                    </span>
                  </label>
                  <SubmitButton>Add batch</SubmitButton>
                </ActionForm>
              )}
            </Card>
          )}
        </div>
      )}

      {tab === "settings" && canEdit && (
        <Card className="max-w-xl">
          <CardTitle>Course settings</CardTitle>
          <ActionForm action={updateCourseAction} className="space-y-4" resetOnSuccess={false}>
            <input type="hidden" name="uni" value={uni} />
            <input type="hidden" name="courseId" value={id} />
            <Field label="Title">
              <Input name="title" defaultValue={course.title} />
            </Field>
            <Field label="Description">
              <Input name="description" defaultValue={course.description} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Price (₹)" hint="Shown on your website. Your own students join for free.">
                <Input name="price" defaultValue={course.pricePaise / 100} />
              </Field>
              {university.gstEnabled ? (
                <Field label="GST">
                  <Select name="gst" defaultValue={course.gstRateBp / 100}>
                    {[0, 5, 12, 18, 28].map((g) => (
                      <option key={g} value={g}>
                        {g}%
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <Field label="GST" hint="GST is turned off for this institute, so the price is the total. Finance, Sales, Invoice settings turns it back on.">
                  {/* The saved rate is kept for when GST is turned back on. */}
                  <input type="hidden" name="gst" value={course.gstRateBp / 100} />
                  <Input value="Not charged" disabled readOnly aria-label="GST" />
                </Field>
              )}
            </div>
            <label className="flex items-center gap-2 text-body">
              <input type="checkbox" name="certificate" defaultChecked={course.certificateEnabled} className="accent-brand" />
              Issue a certificate on completion
            </label>
            <SubmitButton>Save course settings</SubmitButton>
          </ActionForm>
          {course.status === "published" && (
            <ActionForm action={setCourseStatusAction} className="mt-6 border-t border-line pt-4" resetOnSuccess={false}>
              <input type="hidden" name="uni" value={uni} />
              <input type="hidden" name="courseId" value={id} />
              <input type="hidden" name="status" value="draft" />
              <SubmitButton variant="secondary">Unpublish course</SubmitButton>
            </ActionForm>
          )}
        </Card>
      )}

      {moduleTab && (
        <SlotOutlet
          slot="adminCourseTabs"
          entry={moduleTab}
          props={{
            uni,
            href: here.app,
            actor,
            university,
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
            searchParams: search,
          }}
        />
      )}
    </>
  );
}
