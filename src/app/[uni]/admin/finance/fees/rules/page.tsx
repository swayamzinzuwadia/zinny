import { InstituteRuleCards } from "@/components/fees/institute-rules";
import { describeConcession, describeParts } from "@/components/fees/describe";
import { Card, CardTitle, Empty, PageHeader } from "@/components/ui";
import { FeesTabs } from "@/modules/payments/components/fees-tabs";
import { spaceContext } from "@/server/context";
import { can, getInstituteFeeRules, listConcessionTypes, listFeeTemplates } from "@/server/core";
import { saveOwnFeeRulesAction } from "./actions";

export const metadata = { title: "Fee rules" };
export const dynamic = "force-dynamic";

export default async function FeeRulesPage({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  if (!can(actor, "finance.view", { universityId: university.id })) {
    return (
      <>
        <PageHeader title="Fees" />
        <Empty title="You don't have access to Fees">Your role doesn&apos;t include Finance. Ask an Institute Admin if you need it.</Empty>
      </>
    );
  }
  const [rules, templates, concessions] = await Promise.all([getInstituteFeeRules(actor, university.id), listFeeTemplates(), listConcessionTypes()]);
  const manages = can(actor, "finance.manage", { universityId: university.id }) && !actor.limitedSession;
  // The action builds the same context from the address's slug.
  const action = saveOwnFeeRulesAction.bind(null, uni);

  return (
    <>
      <PageHeader
        title="Fees"
        subtitle="How your students' fees are reminded, what a late payment costs, and the limits fee plans keep to. Zinny sets the defaults; you set your own where Zinny allows it."
      />
      <FeesTabs uni={uni} active="rules" />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1.4fr_1fr]">
        <div className="min-w-0">
          <InstituteRuleCards rules={rules} universityId={university.id} action={action} viewer="institute" manages={manages} />
        </div>
        <div className="min-w-0 space-y-4">
          <Card>
            <CardTitle>Instalment templates</CardTitle>
            <p className="mb-3 text-[14px] text-muted">Your fee plans start from one of these. Zinny keeps the list.</p>
            <ul className="space-y-2.5">
              {templates.map((t) => (
                <li key={t.id}>
                  <span className="block font-medium">{t.name}</span>
                  <span className="block text-[13px] text-muted">{describeParts(t.parts)}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardTitle>Concession types</CardTitle>
            <p className="mb-3 text-[14px] text-muted">What you may take off a student&apos;s fee, with a reason. Zinny keeps the list.</p>
            <ul className="space-y-2.5">
              {concessions.map((c) => (
                <li key={c.id}>
                  <span className="block font-medium">{c.name}</span>
                  <span className="block text-[13px] text-muted">{describeConcession(c)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
