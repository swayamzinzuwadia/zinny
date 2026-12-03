import { ActionLink, ButtonLink, Card, Empty } from "@/components/ui";
import type { CourseTabProps } from "@/contracts/module";
import { can } from "@/server/core";
import {
  describeFee,
  describeInstalments,
  feePlanChoices,
  listFeePlans,
} from "../fee-plans";
import { PlanMorph } from "./fee-motion";

/** Admin course page, Fees tab (adminCourseTabs.fees): the course's fee plans, for the whole course and per batch. */
export async function CourseFeesTab({
  uni,
  actor,
  course,
  university,
}: CourseTabProps) {
  const plans = await listFeePlans(actor, { courseId: course.id });
  const manages = can(actor, "finance.manage", { universityId: university.id });
  const base = `/${uni}/admin/finance/fees`;
  const whole = plans.find((p) => !p.batchId);
  const perBatch = plans.filter((p) => p.batchId);
  // "One batch" starts on the first batch that has no plan of its own.
  const free = manages
    ? (await feePlanChoices(actor)).courses
        .find((c) => c.id === course.id)
        ?.batches.find((b) => !perBatch.some((p) => p.batchId === b.id))
    : undefined;
  return (
    <div className="space-y-4">
      {plans.length === 0 ? (
        <Empty title="No fee plan for this course">
          {manages
            ? "Add one and students who get a seat here owe its instalments."
            : "Someone with Finance in full can add one."}
          {manages && (
            <div className="mt-4">
              <ButtonLink href={`${base}/plans/new?course=${course.id}`}>
                Add fee plan
              </ButtonLink>
            </div>
          )}
        </Empty>
      ) : (
        <>
          {[...(whole ? [whole] : []), ...perBatch].map((p) => (
            <PlanMorph key={p.id} planId={p.id}>
              <Card className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium">
                    {p.batchName ?? "Every batch"}
                  </div>
                  <div className="tabular text-[14px]">{describeFee(p)}</div>
                  <div className="text-[13px] text-muted">
                    {describeInstalments(p)}
                  </div>
                </div>
                <ActionLink href={`${base}/plans/${p.id}`}>
                  {manages ? "Edit" : "Open"}
                </ActionLink>
              </Card>
            </PlanMorph>
          ))}
          {manages && (
            <div className="flex flex-wrap gap-2">
              {!whole && (
                <ButtonLink
                  href={`${base}/plans/new?course=${course.id}`}
                  variant="secondary"
                >
                  Add a plan for every batch
                </ButtonLink>
              )}
              {free && (
                <ButtonLink
                  href={`${base}/plans/new?course=${course.id}&batch=${free.id}`}
                  variant="secondary"
                >
                  Add a plan for one batch
                </ButtonLink>
              )}
            </div>
          )}
          <p className="text-[13px] text-muted">
            A batch&apos;s own plan wins over the course&apos;s. Changing a plan
            doesn&apos;t change what students already owe.
          </p>
        </>
      )}
    </div>
  );
}
