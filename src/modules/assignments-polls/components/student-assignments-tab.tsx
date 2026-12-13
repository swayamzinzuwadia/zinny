import { and, desc, eq } from "drizzle-orm";
import { formatDate, formatPercent } from "@/components/format";
import { ActionLink, Card, Empty } from "@/components/ui";
import type { StudentTabProps } from "@/contracts/module";
import { batches, courses } from "@/db/schema";
import { reach, withTenant } from "@/server/core";
import { asgnAssignments, asgnSubmissions } from "../schema";

/**
 * The student page's Assignments tab (adminStudentTabs.assignments, admin redesign 4.5): their
 * work, newest first, with the grade, in the batches the viewer's assignment.view reaches.
 */
export async function StudentAssignmentsTab({ actor, href, student, university }: StudentTabProps) {
  const r = reach(actor, "assignment.view", university.id);
  const rows = await withTenant(actor, (tx) =>
    tx
      .select({ id: asgnSubmissions.id, assignmentId: asgnAssignments.id, title: asgnAssignments.title, course: courses.title, batchId: asgnSubmissions.batchId, departmentId: batches.departmentId, submittedAt: asgnSubmissions.submittedAt, late: asgnSubmissions.late, gradedAt: asgnSubmissions.gradedAt, percent: asgnSubmissions.scorePercent, dueAt: asgnAssignments.dueAt })
      .from(asgnSubmissions)
      .innerJoin(asgnAssignments, eq(asgnAssignments.id, asgnSubmissions.assignmentId))
      .innerJoin(courses, eq(courses.id, asgnAssignments.courseId))
      .innerJoin(batches, eq(batches.id, asgnSubmissions.batchId))
      .where(and(eq(asgnSubmissions.userId, student.userId)))
      .orderBy(desc(asgnAssignments.dueAt))
      .limit(100),
  ).catch(() => []);
  const shown = rows.filter((x) => r.all || r.departmentIds.has(x.departmentId) || r.batchIds.has(x.batchId));
  if (shown.length === 0) return <Empty title="No assignments yet">Work they hand in shows here with its grade.</Empty>;
  const tz = university.timezone;
  return (
    <Card className="py-2">
      <ul className="divide-y divide-line">
        {shown.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-body">
            <span className="min-w-0">
              <span className="block truncate font-medium">{a.title}</span>
              <span className="block text-meta text-muted">
                {a.course} · due {formatDate(a.dueAt, { timeZone: tz, year: "auto" })}
                {a.submittedAt ? ` · handed in ${formatDate(a.submittedAt, { timeZone: tz, year: "auto" })}${a.late ? ", late" : ""}` : " · not handed in"}
              </span>
            </span>
            <span className="flex items-center gap-3">
              <span className="tabular-nums">{a.gradedAt && a.percent !== null ? formatPercent(a.percent / 100) : a.submittedAt ? "To be graded" : "Nothing yet"}</span>
              <ActionLink href={href(`/admin/products/assignments/${a.assignmentId}`)}>Open assignment</ActionLink>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
