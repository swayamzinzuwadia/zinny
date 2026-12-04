import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Card, Empty, Tabs, buttonClass } from "@/components/ui";
import { SlotOutlet } from "@/components/slots";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { NotFoundError } from "@/server/errors";
import { formatDate, formatTime, todayIn } from "@/server/lib/dates";
import { visibleSlots } from "@/server/registry";
import { myBatchTimetable } from "@/server/services/batch-plan";
import { myEnrolment } from "@/server/services/enrolment";
import { SwitchBatch } from "../switch-batch";
import { learnView, marketplaceFor, sendParentsHome } from "../../view";

export const metadata = { title: "Course" };

type Search = Record<string, string | string[] | undefined>;

/**
 * The learner's course hub: course, batch, timings and faculty, the switch-batch action,
 * then the tabs modules register through learnerCourseTabs (lessons, live classes,
 * assignments, tests, certificate, leaderboard).
 */
export default async function CourseHub({ params, searchParams }: { params: Promise<{ uni: string; enrolmentId: string }>; searchParams: Promise<Search> }) {
  const { uni, enrolmentId } = await params;
  const search = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const here = await hrefs(uni);
  await sendParentsHome(actor, uni);
  const e = await myEnrolment(actor, enrolmentId).catch((err) => {
    if (err instanceof NotFoundError) notFound();
    throw err;
  });
  const b = e.batchRecord;
  // A marketplace purchase belongs to My library, where the app shows the marketplace.
  const shop = b.recorded ? await marketplaceFor(university, learnView(actor, false)) : null;
  // The batch's dated timetable: its incharge and the next class, with section, faculty and topic.
  const timetable = b.recorded ? null : await myBatchTimetable(actor, enrolmentId).catch(() => null);
  const nextDay = timetable?.days.find((d) => d.date === timetable.nextClassDate) ?? null;
  const target = { universityId: university.id, departmentIds: [b.departmentId], batchIds: [b.id], ownerUserId: actor.userId };

  const tabs = visibleSlots("learnerCourseTabs", actor, target);
  const requested = typeof search.tab === "string" ? search.tab : undefined;
  const active = tabs.find((t) => t.key === requested) ?? tabs[0];
  const base = `/${uni}/learn/my/${enrolmentId}`;

  return (
    <>
      {/* The back pill above leads to My learning; a marketplace purchase belongs to My library instead. */}
      {shop && (
        <Link href={shop.library} className="mb-2 inline-block py-1 text-sm text-muted">
          My library
        </Link>
      )}
      <div className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-[26px] font-semibold leading-tight tracking-tight">{e.course.title}</h1>
          {e.status === "completed" && <Badge tone="brand">Completed</Badge>}
          {e.switchRequest && <Badge tone="warn">Switch requested</Badge>}
        </div>
        {b.recorded ? (
          <p className="mt-1 text-[14px] text-muted">From {university.name}. Yours to watch at your own pace.</p>
        ) : (
        <Card className="mt-4 p-5">
          <dl className="grid gap-3 text-[14px] sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-muted">Batch</dt>
              <dd className="font-medium">{e.batch.name}</dd>
            </div>
            <div>
              <dt className="text-muted">Timings</dt>
              <dd className="font-medium">{e.batch.timings}</dd>
              <dd className="text-muted">
                {formatDate(e.batch.startDate)} to {formatDate(e.batch.endDate)}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Faculty</dt>
              <dd className="font-medium">{e.batch.faculty.length ? e.batch.faculty.join(", ") : "To be announced"}</dd>
            </div>
            <div>
              <dt className="text-muted">Batch incharge</dt>
              <dd className="font-medium">{timetable?.incharge ?? "To be announced"}</dd>
            </div>
          </dl>
          {timetable && timetable.days.length > 0 && (
            <div className={nextDay ? "mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold bg-gold-soft/40 px-4 py-3" : "mt-4"}>
              {nextDay && (
                <div className="min-w-0 text-[14px]">
                  <div className="text-[13px] font-medium text-gold-strong">
                    {nextDay.date === timetable.today ? "Today" : "Next class"} · Day {nextDay.dayNumber} of {timetable.days.length}
                  </div>
                  {nextDay.entries.map((en, k) => {
                    const teachers = [...new Set(en.sections.map((s) => s.facultyName).filter(Boolean))];
                    const topics = en.sections.map((s) => s.topic).filter(Boolean);
                    return (
                      <div key={k} className="mt-0.5">
                        <span className="font-medium">
                          {k === 0 && `${formatDate(nextDay.date, { weekday: true })}, `}
                          {formatTime(en.startTime)}–{formatTime(en.endTime)}
                          {en.sections.length > 0 && ` · ${en.sections.map((s) => s.title).join(" and ")}`}
                        </span>
                        {(teachers.length > 0 || topics.length > 0) && (
                          <span className="block text-[13px] text-muted">{[teachers.length > 0 && `with ${teachers.join(" and ")}`, ...topics].filter(Boolean).join(" · ")}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <Link href={`/${uni}/learn/my/${enrolmentId}/timetable`} className={buttonClass("secondary", "sm")}>
                See the full timetable
              </Link>
            </div>
          )}
          {e.status === "active" && (
            <SwitchBatch
              uni={uni}
              enrolmentId={e.enrolmentId}
              switchRequest={e.switchRequest}
              lastDecision={e.lastDecision}
              options={e.allOptions}
              today={todayIn(university.timezone)}
            />
          )}
        </Card>
        )}
      </div>

      {tabs.length === 0 ? (
        <Empty title="Nothing here yet">Lessons, live classes, assignments and tests for this course will show up here.</Empty>
      ) : (
        <>
          <Tabs active={active.key} tabs={tabs.map((t) => ({ key: t.key, label: t.label, href: `${base}?tab=${t.key}` }))} />
          <SlotOutlet
            slot="learnerCourseTabs"
            entry={active}
            props={{
              uni,
              href: here.app,
              actor,
              university,
              enrolment: { enrolmentId: e.enrolmentId, courseId: e.course.id, batchId: b.id, status: e.status },
              course: {
                id: e.course.id,
                title: e.course.title,
                departmentId: e.course.departmentId,
                programId: e.course.programId,
                status: e.course.status,
                certificateEnabled: e.course.certificateEnabled,
                pricePaise: e.course.pricePaise,
              },
              batch: {
                id: b.id,
                courseId: b.courseId,
                departmentId: b.departmentId,
                name: b.name,
                startDate: b.startDate,
                endDate: b.endDate,
                seatLimit: b.seatLimit,
                status: b.status,
                meetingUrl: b.meetingUrl,
                target: { universityId: university.id, departmentIds: [b.departmentId], batchIds: [b.id] },
              },
              target,
              searchParams: search,
            }}
          />
        </>
      )}
    </>
  );
}
