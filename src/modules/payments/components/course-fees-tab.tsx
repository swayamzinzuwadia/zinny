import { ActionLink, ButtonLink, Card, Empty } from "@/components/ui";
import type { CourseTabProps } from "@/contracts/module";
import { can } from "@/server/core";
import { describeFee, describeInstalments, listFeePlans } from "../fee-plans";

/** Admin course page, Fees tab (adminCourseTabs.fees): the course's fee plans, for the whole course and per batch. */
export async function CourseFeesTab({ uni, actor, course, university }: CourseTabProps) {
  const plans = await listFeePlans(actor, { courseId: course.id });
  const manages = can(actor, "finance.manage", { universityId: university.id });
  const base = `/${uni}/admin/finance/fees`;
  const whole = plans.find((p) => !p.batchId);
  const perBatch = plans.filter((p) => p.batchId);
  return (
    <div className="space-y-4">
      {plans.length === 0 ? (
        <Empty title="No fee plan for this course">
          {manages ? "Add one and students who get a seat here owe its instalments." : "Someone with Finance in full can add one."}
          {manages && (
            <div className="mt-4">
              <ButtonLink href={`${base}/plans/new?course=${course.id}`}>Add fee plan</ButtonLink>
            </div>
          )}
        </Empty>
      ) : (
        <>
          {[...(whole ? [whole] : []), ...perBatch].map((p) => (
            <Card key={p.id} className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-medium">{p.batchName ?? "Every batch"}</div>
                <div className="tabular text-[14px]">{describeFee(p)}</div>
                <div className="text-[13px] text-muted">{describeInstalments(p)}</div>
              </div>
              <ActionLink href={`${base}/plans/${p.id}`}>{manages ? "Edit" : "Open"}</ActionLink>
            </Card>
          ))}
          {manages && (
            <div className="flex flex-wrap gap-2">
              {!whole && <ButtonLink href={`${base}/plans/new?course=${course.id}`} variant="secondary">Add a plan for every batch</ButtonLink>}
              <ButtonLink href={`${base}/plans/new?course=${course.id}`} variant="secondary">
                Add a plan for one batch
              </ButtonLink>
            </div>
          )}
          <p className="text-[13px] text-muted">A batch&apos;s own plan wins over the course&apos;s. Changing a plan doesn&apos;t change what students already owe.</p>
        </>
      )}
    </div>
  );
}
