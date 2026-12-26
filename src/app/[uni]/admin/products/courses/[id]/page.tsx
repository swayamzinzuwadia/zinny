import Link from "next/link";
import { notFound } from "next/navigation";
import { formatCount, formatDate, formatMoney } from "@/components/format";
import { ActionForm, SubmitButton } from "@/components/forms";
import { SwitchRequests } from "@/components/switch-requests";
import { EnrolmentRequests } from "@/components/enrolment-requests";
import { KeyValue } from "@/components/key-value";
import { Menu, type MenuEntry } from "@/components/menu";
import { Meter } from "@/components/meter";
import { Morph, morphName } from "@/components/motion";
import { Section } from "@/components/section";
import { Sheet, SheetBody, SheetClose, SheetFooter, SheetForm } from "@/components/sheet";
import { StatStrip } from "@/components/stat-strip";
import { statusTone } from "@/components/status";
import { iconFor } from "@/components/action-icons";
import { ActionLink, Badge, ButtonLink, Card, CardTitle, Empty, Field, Input, Notice, PageHeader, Select, Tabs, actionClass, ButtonLabel } from "@/components/ui";
import { SlotOutlet } from "@/components/slots";
import type { CourseSummaryLine, CourseSummaryProps } from "@/contracts/module";
import { can } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { NotFoundError } from "@/server/errors";
import { hrefs } from "@/server/site/context";
import { adminCourseSummary, visibleSlots } from "@/server/registry";
import { listBatches } from "@/server/services/batches";
import { courseFacts, getCourse } from "@/server/services/courses";
import { listDepartments } from "@/server/services/departments";
import { listEnrolmentRequests, listSwitchRequests } from "@/server/services/enrolment";
import { courseNextSteps } from "@/server/services/setup";
import { canAdmit } from "@/modules/identity/joining";
import { changeCourseDepartmentAction, decideEnrolmentAction, deleteCourseAction, duplicateCourseAction, setCourseStatusAction, updateCourseAction } from "../../../actions";

type Search = Record<string, string | string[] | undefined>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHANGE_DEPARTMENT = "change-department";
const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;

/**
 * A course's page (admin redesign 4.6, part 12d). The header names the course with its state,
 * and its facts: department, price, batches and students. Edit course, and Publish course (the
 * one primary, while a draft). More: Duplicate, Change department, Sell on the marketplace,
 * Archive or Restore, and Delete for a course nobody ever enrolled in or ordered.
 *
 * Tabs: Overview (the default: its figures, and one line from each module through the
 * `adminCourseSummary` slot), Batches, the modules' tabs, and Settings.
 */
export default async function CoursePage({ params, searchParams }: { params: Promise<{ uni: string; id: string }>; searchParams: Promise<Search> }) {
  const { uni, id } = await params;
  const search = await searchParams;
  if (!UUID.test(id)) notFound();
  const { actor, university } = await spaceContext(uni);
  const here = await hrefs(uni);
  const { course, department, target } = await getCourse(actor, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const facts = await courseFacts(actor, id);
  const canEdit = can(actor, "course.update", target);
  const inDepartment = { universityId: university.id, departmentIds: [course.departmentId] };
  const canDuplicate = can(actor, "course.create", inDepartment);
  const canDelete = can(actor, "course.delete", target);
  const archived = course.status === "archived";

  // Core keeps Overview, Batches and Settings; modules add their tabs through the adminCourseTabs slot.
  const moduleTabs = visibleSlots("adminCourseTabs", actor, target);
  const tabs = [
    { key: "overview", label: "Overview", order: 0 },
    { key: "batches", label: "Batches", order: 150 },
    ...moduleTabs.map((t) => ({ key: t.key, label: t.label, order: t.order })),
    // Only people who can change the course get its Settings tab; there's nothing to do there otherwise.
    ...(canEdit ? [{ key: "settings", label: "Settings", order: 10_000 }] : []),
  ].sort((a, b) => a.order - b.order);
  const requested = typeof search.tab === "string" ? search.tab : "overview";
  const tab = tabs.some((t) => t.key === requested) ? requested : "overview";
  const moduleTab = moduleTabs.find((t) => t.key === tab);
  const canAddBatch = can(actor, "batch.create", inDepartment);
  const base = here.app(`/admin/products/courses/${id}`);
  const sheet = typeof search.sheet === "string" ? search.sheet : "";

  const slotProps: CourseSummaryProps = {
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
  };
  // One line from each module the viewer may see for this course. A module that fails leaves
  // its line out; the rest of the page still shows.
  const summary: CourseSummaryLine[] = (
    await Promise.all(
      adminCourseSummary(actor, target).map((entry) =>
        entry.lines(slotProps).catch((e) => {
          console.error(`adminCourseSummary.${entry.key} failed`, e);
          return [] as CourseSummaryLine[];
        }),
      ),
    )
  ).flat();
  // The marketplace's line says how to sell this course; the same way in sits under More.
  const sell = summary.find((l) => l.href && l.link === "Sell on the marketplace");

  const batches = tab === "batches" || tab === "overview" ? await listBatches(actor, id) : [];
  const enrolRequests = tab === "batches" ? await listEnrolmentRequests(actor, { courseId: id }) : [];
  const requests = tab === "batches" && canAddBatch ? (await listSwitchRequests(actor)).filter((r) => r.courseId === id) : [];
  // Just made on the New course page: say so, and what to do next.
  const created = search.created === "1";
  const nextSteps = created && canEdit ? await courseNextSteps(actor, uni, id, { canInvite: canAdmit(actor) }) : [];

  // Change department: for someone who may change courses here and make them somewhere else.
  const moveTo = canEdit && can(actor, "course.update", inDepartment) ? (await listDepartments(actor)).filter((d) => d.id !== course.departmentId && can(actor, "course.create", { universityId: university.id, departmentIds: [d.id] })) : [];
  // Why it can't move, as the service would say on saving (changeCourseDepartment).
  const staysBecause =
    facts.batches > 0
      ? `${facts.batches === 1 ? "This course has a batch" : `This course has ${formatCount(facts.batches)} batches`}. Their teachers teach in ${department.name}, and their students and records are kept under it, so the course stays there.`
      : facts.allBatches > 0
        ? `This course's recordings are set up for marketplace buyers under ${department.name}, so the course stays there.`
        : facts.orders > 0
          ? `${facts.orders === 1 ? "An order has" : `${formatCount(facts.orders)} orders have`} been placed for this course, and invoices and reports name ${department.name}, so the course stays there.`
          : null;
  const neverUsed = facts.enrolments === 0 && facts.orders === 0;

  const price = course.pricePaise ? (university.gstEnabled ? `${formatMoney(course.pricePaise)} + ${course.gstRateBp / 100}% GST` : formatMoney(course.pricePaise)) : "Free";
  const st = statusTone("course", course.status);
  const more: MenuEntry[] = [
    ...(canDuplicate ? [{ label: "Duplicate course", action: duplicateCourseAction, fields: { uni, courseId: id } }] : []),
    ...(moveTo.length > 0 ? [{ label: "Change department", icon: "move" as const, sheet: { sheet: CHANGE_DEPARTMENT } }] : []),
    ...(sell?.href && !archived ? [{ label: "Sell on the marketplace", icon: "money" as const, href: sell.href }] : []),
    ...(canEdit && !archived
      ? [
          {
            label: "Archive course",
            action: setCourseStatusAction,
            fields: { uni, courseId: id, status: "archived" },
            confirm: {
              title: `Archive ${course.title}?`,
              body: "It leaves the Courses list and the catalogue, so nobody new can enrol. Students in its batches keep their seats, and its records stay in reports. You can restore it later.",
              confirmLabel: "Archive course",
            },
          },
        ]
      : []),
    ...(canEdit && archived ? [{ label: "Restore course", action: setCourseStatusAction, fields: { uni, courseId: id, status: "draft", from: "archived" } }] : []),
    ...(canDelete && neverUsed
      ? [
          {
            label: "Delete course",
            action: deleteCourseAction,
            fields: { uni, courseId: id },
            confirm: {
              title: `Delete ${course.title}?`,
              body: `Nobody has enrolled in it or ordered it. ${facts.batches > 0 ? `Its ${facts.batches === 1 ? "batch" : "batches"}, lessons` : "Its lessons"}, tests and everything else set up for it go with it. This can't be undone.`,
              confirmLabel: "Delete course",
              destructive: true,
            },
          },
        ]
      : []),
  ];

  return (
    <>
      <Morph name={morphName("course", course.id)}>
        <PageHeader
          crumbs={[{ label: "Courses", href: here.app("/admin/products/courses") }]}
          title={course.title}
          wrapFacts
          status={<Badge tone={st.tone}>{st.word}</Badge>}
          facts={[department.name, price, plural(facts.batches, "batch", "batches"), plural(facts.students, "student", "students")]}
          actions={
            <>
              {canEdit && tab !== "settings" && (
                <ButtonLink href={`${base}?tab=settings`} variant="secondary" icon="edit">
                  Edit course
                </ButtonLink>
              )}
              {canEdit && course.status === "draft" && (
                <ActionForm action={setCourseStatusAction} resetOnSuccess={false}>
                  <input type="hidden" name="uni" value={uni} />
                  <input type="hidden" name="courseId" value={id} />
                  <input type="hidden" name="status" value="published" />
                  <SubmitButton>Publish course</SubmitButton>
                </ActionForm>
              )}
              {more.length > 0 && <Menu label={`More actions for ${course.title}`} items={more} align="end" size="md" />}
            </>
          }
          tabs={<Tabs label="Course" active={tab} tabs={tabs.map(({ key, label }) => ({ key, label, href: `${base}?tab=${key}`, count: key === "batches" ? facts.batches : undefined }))} />}
        />
      </Morph>
      {search.copied === "1" && course.status === "draft" && (
        <div className="mb-6">
          <Notice tone="brand">This is a draft copy. It has the course&apos;s description, price and settings; batches, students, lessons and tests were not copied. Rename it, then add a batch and publish it.</Notice>
        </div>
      )}
      {archived && (
        <div className="mb-6">
          <Notice tone="neutral">
            This course is archived. It isn&apos;t in the Courses list or the catalogue. Students in its batches keep their seats, and its records stay in reports.{canEdit ? " Restore it from More." : ""}
          </Notice>
        </div>
      )}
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

      {tab === "overview" && (
        <div className="grid grid-cols-1 items-start gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-8">
            <StatStrip
              label={`${course.title} at a glance`}
              items={[
                { label: "Batches", value: formatCount(facts.batches), definition: "Batches of this course, whatever their state. The recordings marketplace buyers hold are not counted.", href: `${base}?tab=batches` },
                { label: "Open for enrolment", value: formatCount(facts.openBatches), definition: "Batches students can ask for a seat in now.", href: `${base}?tab=batches` },
                { label: "Students", value: formatCount(facts.students), definition: "Students with a seat in one of its batches now." },
              ]}
            />
            <Section title="Across this course" description={summary.length ? "One line from each part of Zinny that this course uses." : undefined}>
              {summary.length === 0 ? (
                <Empty title="Nothing to sum up yet">Live classes, progress, fees and marketplace sales show here once this course has them.</Empty>
              ) : (
                <ul className="divide-y divide-line rounded-card border border-line bg-surface shadow-card">
                  {summary.map((l, i) => (
                    <li key={`${l.key}-${i}`} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3.5">
                      <span className="w-36 shrink-0 text-meta text-muted">{l.label}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-body font-medium text-ink">{l.value}</span>
                        {l.hint && <span className="block text-meta text-muted">{l.hint}</span>}
                      </span>
                      {l.href && l.link && (
                        <ActionLink href={l.href} icon={iconFor(l.link) ?? "forward"}>
                          {l.link}
                        </ActionLink>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            <Section
              title="Batches"
              description={batches.length ? undefined : canAddBatch ? "Students enrol in a batch, so the course can be published once it has one." : "Batches you teach show here."}
              action={
                batches.length
                  ? { href: `${base}?tab=batches`, label: "See all batches", icon: "view" }
                  : canAddBatch && !archived
                    ? { href: here.app(`/admin/live/batches?sheet=new-batch&course=${id}`), label: "New batch", icon: "add" }
                    : undefined
              }
            >
              {batches.length > 0 && (
                <ul className="divide-y divide-line rounded-card border border-line bg-surface shadow-card">
                  {batches.slice(0, 4).map((b) => (
                    <li key={b.batchId}>
                      <Morph name={morphName("batch", b.batchId)}>
                        <Link href={here.app(`/admin/live/batches/${b.batchId}`)} className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3 hover:bg-canvas">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-body font-medium text-ink">{b.batchName}</span>
                            <span className="block truncate text-meta text-muted">{b.timings || "No timings"}</span>
                          </span>
                          {b.status !== "open" && <BatchBadge status={b.status} />}
                          <span className="w-32 shrink-0">
                            <Meter value={b.seatsTaken} max={b.seatLimit} label={`Seats taken in ${b.batchName}`} showLabel={false} unit="seats" />
                          </span>
                        </Link>
                      </Morph>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
          <aside className="space-y-6">
            <Card>
              <CardTitle>Facts</CardTitle>
              <KeyValue
                items={[
                  { label: "Department", value: department.name },
                  { label: "Price", value: price, hint: "Shown on your website. Your own students join for free." },
                  { label: "Certificate", value: course.certificateEnabled ? "Issued on completion" : "Not issued" },
                  { label: "Created", value: formatDate(course.createdAt, { timeZone: university.timezone }) },
                ]}
              />
            </Card>
            <Card>
              <CardTitle>About this course</CardTitle>
              <p className="text-body whitespace-pre-line text-muted">{course.description || "No description yet."}</p>
            </Card>
          </aside>
        </div>
      )}

      {tab === "batches" && (
        <div className="space-y-6">
          {/* A short list: each batch's workspace lives in Live classes (admin redesign 4.4, part 8). */}
          <Section
            title="Batches"
            description={batches.length ? "Each opens its workspace in Live classes: classes, students, plan, attendance and settings." : undefined}
            action={
              canAddBatch ? (
                <Link href={here.app(`/admin/live/batches?sheet=new-batch&course=${id}`)} className={actionClass("New batch")}>
                  <ButtonLabel icon="add">New batch</ButtonLabel>
                </Link>
              ) : undefined
            }
          >
            {batches.length === 0 ? (
              <Empty title="No batches yet">
                {canAddBatch
                  ? "Add a batch for each schedule students can pick: weekday morning, evening, weekend. Students enrol in a batch, so the course can be published once it has one."
                  : "Batches you teach show here. A head of department or institute admin adds batches."}
              </Empty>
            ) : (
              <ul className="divide-y divide-line rounded-card border border-line bg-surface">
                {batches.map((b) => (
                  <li key={b.batchId}>
                    <Morph name={morphName("batch", b.batchId)}>
                      <Link href={here.app(`/admin/live/batches/${b.batchId}`)} className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 hover:bg-canvas">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-body font-medium text-ink">{b.batchName}</span>
                          <span className="block truncate text-meta text-muted">{b.timings || "No timings"} · Starts {formatDate(b.startDate, { year: "auto", timeZone: university.timezone })}</span>
                        </span>
                        {b.status !== "open" && <BatchBadge status={b.status} />}
                        <span className="w-32 shrink-0">
                          <Meter value={b.seatsTaken} max={b.seatLimit} label={`Seats taken in ${b.batchName}`} />
                        </span>
                      </Link>
                    </Morph>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          {typeof search.done === "string" && <Notice tone="brand">{search.done.slice(0, 300)}</Notice>}
          {enrolRequests.length > 0 && (
            <Card>
              <CardTitle>Asked for a seat</CardTitle>
              <EnrolmentRequests requests={enrolRequests} uni={uni} action={decideEnrolmentAction} back={`${base}?tab=batches`} showCourse={false} />
            </Card>
          )}
          {canAddBatch && requests.length > 0 && <SwitchRequests uni={uni} requests={requests} />}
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

      {moduleTab && <SlotOutlet slot="adminCourseTabs" entry={moduleTab} props={{ ...slotProps, searchParams: search }} />}

      {moveTo.length > 0 && sheet === CHANGE_DEPARTMENT && (
        <Sheet
          id={CHANGE_DEPARTMENT}
          title="Change department"
          size="simple"
          description={`${course.title} is in ${department.name}. The new department's Head and staff take it over, and ${department.name}'s lose it.`}
        >
          {staysBecause ? (
            <>
              <SheetBody className="space-y-4">
                <Notice tone="warn">{staysBecause}</Notice>
                <p className="text-body text-muted">To run it in another department, duplicate the course and move the copy: a copy has no batches, students or orders.</p>
                {canDuplicate && (
                  <ActionForm action={duplicateCourseAction}>
                    <input type="hidden" name="uni" value={uni} />
                    <input type="hidden" name="courseId" value={id} />
                    <SubmitButton variant="secondary" pendingText="Duplicating…">
                      Duplicate course
                    </SubmitButton>
                  </ActionForm>
                )}
              </SheetBody>
              <SheetFooter>
                <SheetClose>Close</SheetClose>
              </SheetFooter>
            </>
          ) : (
            <SheetForm action={changeCourseDepartmentAction} submitLabel="Change department" pendingText="Changing…">
              <input type="hidden" name="uni" value={uni} />
              <input type="hidden" name="courseId" value={id} />
              <Field label="Move to" hint={course.programId ? "A programme belongs to one department, so the course leaves its programme." : "Students see only their own departments' courses, so who can find this course changes with it."}>
                <Select name="departmentId" defaultValue="">
                  <option value="" disabled>
                    Pick a department
                  </option>
                  {moveTo.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </SheetForm>
          )}
        </Sheet>
      )}
    </>
  );
}

/** A batch that isn't open, in the batch kind's word and tone ("Enrolment closed", "Archived"). */
function BatchBadge({ status }: { status: string }) {
  const t = statusTone("batch", status);
  return <Badge tone={t.tone}>{t.word}</Badge>;
}
