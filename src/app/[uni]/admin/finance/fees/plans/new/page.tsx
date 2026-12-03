import { Card, Empty, PageHeader } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { can } from "@/server/core";
import { FeePlanEditor } from "@/modules/payments/components/fee-plan-editor";
import { feePlanChoices } from "@/modules/payments/fee-plans";
import { saveFeePlanAction } from "../actions";

export const metadata = { title: "Add fee plan" };
export const dynamic = "force-dynamic";

export default async function NewFeePlanPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<{ course?: string; batch?: string }> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  if (!can(actor, "finance.manage", { universityId: university.id })) {
    return (
      <>
        <PageHeader title="Add fee plan" />
        <Empty title="You can't add fee plans">Adding a fee plan needs Finance in full. Ask an Institute Admin if you need it.</Empty>
      </>
    );
  }
  const choices = await feePlanChoices(actor);
  return (
    <>
      <PageHeader
        title="Add fee plan"
        subtitle="The fee for a course, or one batch of it, and how it is paid. Students who get a seat from now owe these instalments."
      />
      <Card className="max-w-3xl p-6">
        <FeePlanEditor
          action={saveFeePlanAction.bind(null, uni)}
          courses={choices.courses}
          templates={choices.templates}
          limits={choices.limits}
          gstEnabled={choices.gstEnabled}
          preset={{ courseId: sp.course, batchId: sp.batch }}
        />
      </Card>
    </>
  );
}
