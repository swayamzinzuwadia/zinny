import Link from "next/link";
import { formatDate } from "@/components/format";
import { ActionForm, SubmitButton } from "@/components/forms";
import { SwitchRequests } from "@/components/switch-requests";
import { EnrolmentRequests } from "@/components/enrolment-requests";
import { Meter } from "@/components/meter";
import { Morph, morphName } from "@/components/motion";
import { Section } from "@/components/section";
import { statusTone } from "@/components/status";
import { Badge, Card, CardTitle, Empty, Field, Input, Notice, PageHeader, Select, Tabs, actionClass, ButtonLabel } from "@/components/ui";
import { SlotOutlet } from "@/components/slots";
import { can } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { visibleSlots } from "@/server/registry";
import { listBatches } from "@/server/services/batches";
import { getCourse } from "@/server/services/courses";
import { listEnrolmentRequests, listSwitchRequests } from "@/server/services/enrolment";
import { formatINR } from "@/server/services/finance";
import { courseNextSteps } from "@/server/services/setup";
import { canAdmit } from "@/modules/identity/joining";
import { decideEnrolmentAction, setCourseStatusAction, updateCourseAction } from "../../../actions";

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
  const requests = tab === "batches" && canAddBatch ? (await listSwitchRequests(actor)).filter((r) => r.courseId === id) : [];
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

/** A batch that isn't open, in the batch kind's word and tone ("Enrolment closed", "Archived"). */
function BatchBadge({ status }: { status: string }) {
  const t = statusTone("batch", status);
  return <Badge tone={t.tone}>{t.word}</Badge>;
}
