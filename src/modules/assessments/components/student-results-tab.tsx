import { formatDate, formatPercent } from "@/components/format";
import { ActionLink, Card, Empty } from "@/components/ui";
import type { StudentTabProps } from "@/contracts/module";
import { studentResults } from "../results";

/**
 * The student page's Results tab (adminStudentTabs.results, admin redesign 4.5): their submitted
 * tests, newest first, with the score, in the batches the viewer's assess.view_results reaches
 * (`studentResults`, which checks and filters). Each opens the attempt's page.
 */
export async function StudentResultsTab({ actor, href, student, university }: StudentTabProps) {
  const shown = await studentResults(actor, student.userId);
  if (shown.length === 0) return <Empty title="No results yet">Tests they submit show here with their score.</Empty>;
  return (
    <Card className="py-2">
      <ul className="divide-y divide-line">
        {shown.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-body">
            <span className="min-w-0">
              <span className="block truncate font-medium">{a.title}</span>
              <span className="block text-meta text-muted">
                {a.course}
                {a.submittedAt ? ` · ${formatDate(a.submittedAt, { timeZone: university.timezone, year: "auto" })}` : ""}
              </span>
            </span>
            <span className="flex items-center gap-3">
              <span className="tabular-nums">
                {a.percent !== null ? formatPercent(a.percent / 100) : "To be graded"}
                {a.passed === false && <span className="text-meta text-danger"> · not passed</span>}
              </span>
              <ActionLink href={href(`/admin/products/tests/attempts/${a.id}`)}>Open attempt</ActionLink>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
