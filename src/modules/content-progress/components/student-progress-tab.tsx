import { and, desc, eq } from "drizzle-orm";
import { formatDate } from "@/components/format";
import { Card, Empty } from "@/components/ui";
import type { StudentTabProps } from "@/contracts/module";
import { batches, courses, enrolments } from "@/db/schema";
import { reach, withTenant } from "@/server/core";
import { contentCourseProgress } from "../schema";

/**
 * The student page's Progress tab (adminStudentTabs.progress, admin redesign 4.5): how far they
 * are through each course's lessons, in the batches the viewer's content.view_progress reaches.
 */
export async function StudentProgressTab({ actor, student, university }: StudentTabProps) {
  const r = reach(actor, "content.view_progress", university.id);
  const rows = await withTenant(actor, (tx) =>
    tx
      .select({ id: contentCourseProgress.id, course: courses.title, batch: batches.name, batchId: batches.id, departmentId: batches.departmentId, percent: contentCourseProgress.percent, done: contentCourseProgress.completedRequired, total: contentCourseProgress.totalRequired, last: contentCourseProgress.lastActivityAt, completedAt: contentCourseProgress.completedAt })
      .from(contentCourseProgress)
      .innerJoin(enrolments, eq(enrolments.id, contentCourseProgress.enrolmentId))
      .innerJoin(batches, eq(batches.id, enrolments.batchId))
      .innerJoin(courses, eq(courses.id, contentCourseProgress.courseId))
      .where(and(eq(contentCourseProgress.userId, student.userId)))
      .orderBy(desc(contentCourseProgress.lastActivityAt)),
  ).catch(() => []);
  const shown = rows.filter((x) => r.all || r.departmentIds.has(x.departmentId) || r.batchIds.has(x.batchId));
  if (shown.length === 0) return <Empty title="No progress yet">Once they open their course&apos;s lessons, how far they are shows here.</Empty>;
  const tz = university.timezone;
  return (
    <Card>
      <ul className="space-y-5">
        {shown.map((p) => (
          <li key={p.id}>
            <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-4 text-body">
              <span className="min-w-0 truncate">
                <span className="font-medium">{p.course}</span> <span className="text-muted">· {p.batch}</span>
              </span>
              <span className="text-meta text-muted tabular-nums">
                {p.completedAt ? `Completed ${formatDate(p.completedAt, { timeZone: tz, year: "auto" })}` : `${p.done} of ${p.total} lessons`}
                {!p.completedAt && p.last ? ` · last opened ${formatDate(p.last, { timeZone: tz, year: "auto" })}` : ""}
              </span>
            </div>
            <div role="progressbar" aria-label={`${p.course}: ${p.percent}% done`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent} className="h-1.5 overflow-hidden rounded-full bg-sunken">
              <div className="h-full rounded-full bg-brand" style={{ width: `${p.percent}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
