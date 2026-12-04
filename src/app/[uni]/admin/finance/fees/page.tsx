import { ActionForm, SubmitButton } from "@/components/forms";
import { ActionLink, Badge, ButtonLink, Empty, Notice, PageHeader, Table, Td } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { can } from "@/server/core";
import { FeesTabs } from "@/modules/payments/components/fees-tabs";
import { PlanMorph } from "@/modules/payments/components/fee-motion";
import { describeFee, describeInstalments, listFeePlans } from "@/modules/payments/fee-plans";
import { stopFeePlanAction } from "./plans/actions";

export const metadata = { title: "Fees" };
export const dynamic = "force-dynamic";

export default async function FeePlansPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<{ stopped?: string; saved?: string }> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  if (!can(actor, "finance.view", { universityId: university.id })) {
    return (
      <>
        <PageHeader title="Fees" />
        <Empty title="You don't have access to Fees">Your role doesn&apos;t include Finance. Ask an Institute Admin if you need it.</Empty>
      </>
    );
  }
  const showStopped = sp.stopped === "1";
  const plans = await listFeePlans(actor, { includeStopped: showStopped });
  const manages = can(actor, "finance.manage", { universityId: university.id });
  const base = `/${uni}/admin/finance/fees`;
  const saved = sp.saved ? plans.find((p) => p.id === sp.saved) : undefined;
  const stop = stopFeePlanAction.bind(null, uni);

  return (
    <>
      <PageHeader
        title="Fees"
        subtitle="How each course's fee is paid: the fee, its GST and its instalments. A student who gets a seat in a course with a plan owes its instalments."
        actions={manages ? <ButtonLink href={`${base}/plans/new`}>Add fee plan</ButtonLink> : undefined}
      />
      <FeesTabs uni={uni} active="plans" />
      {saved && (
        <div className="mb-5">
          <Notice>
            Fee plan for {saved.courseTitle}
            {saved.batchName ? `, ${saved.batchName},` : ""} saved.
          </Notice>
        </div>
      )}
      {plans.length === 0 ? (
        <Empty title={showStopped ? "No fee plans yet" : "No fee plans in use"}>
          Add a plan for a course, or for one batch of it, and students who get a seat there owe its instalments.
        </Empty>
      ) : (
        <Table head={["Course", "Fee", "Instalments", ""]}>
          {plans.map((p) => (
            <tr key={p.id} className={p.archived ? "text-muted" : undefined}>
              <Td>
                <PlanMorph planId={p.id}>
                  <div>
                    <div className="font-medium text-ink">{p.courseTitle}</div>
                    <div className="text-[13px] text-muted">{p.batchName ?? "Every batch"}</div>
                  </div>
                </PlanMorph>
                {p.archived && (
                  <div className="pt-1">
                    <Badge>Stopped</Badge>
                  </div>
                )}
              </Td>
              <Td className="tabular whitespace-nowrap">{describeFee(p)}</Td>
              <Td>
                <div className="text-[14px]">{describeInstalments(p)}</div>
                {p.templateName && <div className="text-[13px] text-muted">Started from the {p.templateName} template</div>}
              </Td>
              <Td className="whitespace-nowrap text-right">
                {manages && !p.archived && (
                  <div className="flex justify-end gap-1">
                    <ActionLink href={`${base}/plans/${p.id}`}>Edit</ActionLink>
                    <ActionForm action={stop} confirm={`Stop the fee plan for ${p.courseTitle}${p.batchName ? `, ${p.batchName}` : ""}? Students seated from now owe nothing from it. Dues already set stay.`}>
                      <input type="hidden" name="id" value={p.id} />
                      <SubmitButton variant="quiet" size="sm" icon="archive" pendingText="Stopping…">
                        Stop plan
                      </SubmitButton>
                    </ActionForm>
                  </div>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      <div className="mt-4">
        <ActionLink href={showStopped ? base : `${base}?stopped=1`} icon={showStopped ? "hide" : "view"}>
          {showStopped ? "Hide stopped plans" : "Show stopped plans"}
        </ActionLink>
      </div>
    </>
  );
}
