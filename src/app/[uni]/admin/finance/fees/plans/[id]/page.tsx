import { notFound } from "next/navigation";
import { Card, Empty, PageHeader } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { can } from "@/server/core";
import { NotFoundError } from "@/server/errors";
import { FeePlanEditor } from "@/modules/payments/components/fee-plan-editor";
import { PlanMorph } from "@/modules/payments/components/fee-motion";
import {
  describeFee,
  describeInstalments,
  feePlanChoices,
  getFeePlan,
} from "@/modules/payments/fee-plans";
import { saveFeePlanAction } from "../actions";

export const metadata = { title: "Fee plan" };
export const dynamic = "force-dynamic";

export default async function FeePlanPage({
  params,
}: {
  params: Promise<{ uni: string; id: string }>;
}) {
  const { uni, id } = await params;
  const { actor, university } = await spaceContext(uni);
  if (!can(actor, "finance.view", { universityId: university.id })) {
    return (
      <>
        <PageHeader title="Fee plan" />
        <Empty title="You don't have access to Fees">
          Your role doesn&apos;t include Finance. Ask an Institute Admin if you
          need it.
        </Empty>
      </>
    );
  }
  const plan = await getFeePlan(actor, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const manages =
    can(actor, "finance.manage", { universityId: university.id }) &&
    !plan.archived;
  const title = `${plan.courseTitle}${plan.batchName ? `, ${plan.batchName}` : ""}`;
  if (!manages) {
    return (
      <>
        <PageHeader
          title={title}
          subtitle={plan.archived ? "This plan is stopped." : "The fee plan."}
        />
        <Card className="max-w-3xl space-y-2 p-6 text-[14px]">
          <p>
            <span className="text-muted">Fee:</span> {describeFee(plan)}
          </p>
          <p>
            <span className="text-muted">Instalments:</span>{" "}
            {describeInstalments(plan)}
          </p>
        </Card>
      </>
    );
  }
  const choices = await feePlanChoices(actor);
  // The plan's own course and batch stay in the lists even if they are archived now.
  const own = {
    id: plan.courseId,
    title: plan.courseTitle,
    pricePaise: 0,
    gstRateBp: plan.gstRateBp,
    batches: [] as { id: string; name: string; startDate: string }[],
  };
  const courses = (
    choices.courses.some((c) => c.id === plan.courseId)
      ? choices.courses
      : [own, ...choices.courses]
  ).map((c) =>
    c.id === plan.courseId &&
    plan.batchId &&
    !c.batches.some((b) => b.id === plan.batchId)
      ? {
          ...c,
          batches: [
            { id: plan.batchId, name: plan.batchName ?? "", startDate: "" },
            ...c.batches,
          ],
        }
      : c,
  );
  return (
    <>
      <PageHeader
        title={title}
        subtitle="Change the fee or its instalments. Students already on this plan keep their dues; students seated from now get the new ones."
      />
      <PlanMorph planId={plan.id}>
        <Card className="max-w-3xl p-6">
          <FeePlanEditor
            action={saveFeePlanAction.bind(null, uni)}
            courses={courses}
            templates={choices.templates}
            limits={choices.limits}
            gstEnabled={choices.gstEnabled}
            plan={{
              id: plan.id,
              courseId: plan.courseId,
              batchId: plan.batchId,
              feePaise: plan.feePaise,
              schedule: plan.schedule,
              instalments: plan.instalments,
            }}
          />
        </Card>
      </PlanMorph>
    </>
  );
}
