import { notFound } from "next/navigation";
import { InstituteRuleCards } from "@/components/fees/institute-rules";
import { ActionLink, PageHeader } from "@/components/ui";
import { platformContext } from "@/server/context";
import { canManageFeeRules, canPlatform, getInstituteFeeRules } from "@/server/core";
import { NotFoundError } from "@/server/errors";
import { NoAccess } from "@/modules/zinny-team-panel/components/bits";
import { formatDateTime } from "@/modules/zinny-team-panel/lib/format";
import { saveInstituteGroupAction } from "../../actions";

export const metadata = { title: "Institute fee rules" };
export const dynamic = "force-dynamic";

export default async function InstituteFeeRulesPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await platformContext();
  if (!canManageFeeRules(actor)) return <NoAccess section="Fees" who="The Super Admin and Zinny's Finance team" />;
  const { id } = await params;
  const rules = await getInstituteFeeRules(actor, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });

  return (
    <>
      <PageHeader
        title={`${rules.institute.name}: fee rules`}
        subtitle="Zinny's default, or this institute's own values, for each group. What you set here counts at once and the institute can't change it."
        actions={
          <>
            <ActionLink href="/platform/fees" icon="back" size="md">
              Back to Fees
            </ActionLink>
            {canPlatform(actor, "platform.manage_universities") && (
              <ActionLink href={`/platform/institutes/${rules.institute.id}`} size="md">
                Open the institute
              </ActionLink>
            )}
          </>
        }
      />
      <div className="max-w-3xl">
        <InstituteRuleCards rules={rules} universityId={rules.institute.id} action={saveInstituteGroupAction} viewer="zinny" />
        <p className="mt-4 px-1 text-[13px] text-muted">
          {rules.own.updatedAt ? `This institute's own rules last changed ${formatDateTime(rules.own.updatedAt)}.` : "This institute follows Zinny's default for everything."}
        </p>
      </div>
    </>
  );
}
