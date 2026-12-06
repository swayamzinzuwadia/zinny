import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Sheet, SheetForm } from "@/components/sheet";
import { ActionLink, Badge, ButtonLink, Card, Empty, Field, Input, Notice, PageHeader, Select } from "@/components/ui";
import { hrefs } from "@/server/site/context";
import { InvoiceTabs } from "@/modules/payments/components/invoice-tabs";
import { spaceContext } from "@/server/context";
import { can } from "@/server/core";
import { DESCRIPTION_MAX, NAME_MAX, listCategories, type Category } from "@/modules/payments/categories";
import { archiveCategoryAction, createCategoryAction, restoreCategoryAction, updateCategoryAction } from "@/modules/payments/invoice-actions";

export const metadata = { title: "Invoice categories" };
export const dynamic = "force-dynamic";

/*
 * Finance › Invoices › Categories (admin redesign 4.7): a tab of Invoices. Adding a category and
 * changing one are sheets (`?sheet=new-category`, `?sheet=edit-category&category=…`).
 */

const RATES = [0, 5, 12, 18, 28];

function Fields({ c, gstEnabled }: { c?: Category; gstEnabled: boolean }) {
  return (
    <>
      <Field label="Name" hint="What the invoice is for, like Exam fees or Hostel.">
        <Input name="name" defaultValue={c?.name ?? ""} required minLength={2} maxLength={NAME_MAX} />
      </Field>
      <Field label="Description (optional)">
        <Input name="description" defaultValue={c?.description ?? ""} maxLength={DESCRIPTION_MAX} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Default GST rate" hint={gstEnabled ? "New invoices start with this." : "Used once GST is turned on."}>
          <Select name="gstRate" defaultValue={String((c?.defaultGstRateBp ?? 1800) / 100)}>
            {RATES.map((r) => (
              <option key={r} value={r}>
                {r === 0 ? "0% (exempt)" : `${r}%`}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="SAC code (optional)" hint="Empty uses the institute's code.">
          <Input name="sacCode" defaultValue={c?.sacCode ?? ""} inputMode="numeric" pattern="99[0-9]{2}([0-9]{2})?" className="font-mono" placeholder="999299" />
        </Field>
      </div>
    </>
  );
}

export default async function CategoriesPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<{ sheet?: string; category?: string }> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const admin = (await hrefs(uni)).app("/admin");
  const base = `${admin}/finance/invoices`;
  if (!can(actor, "finance.view", { universityId: university.id })) {
    return (
      <>
        <PageHeader title="Invoice categories" />
        <Empty title="You don't have access to invoice categories">Your role doesn&apos;t include Finance. Ask an Institute Admin if you need it.</Empty>
      </>
    );
  }
  const canManage = can(actor, "finance.manage", { universityId: university.id });
  const all = await listCategories(actor, { includeArchived: true });
  const live = all.filter((c) => !c.archived);
  const archived = all.filter((c) => c.archived);
  const gstEnabled = university.gstEnabled;
  const editing = canManage && sp.sheet === "edit-category" ? live.find((c) => c.id === sp.category && !c.builtIn) : undefined;

  return (
    <>
      <PageHeader
        title="Invoice categories"
        subtitle="Your own headings for what you bill. Each one sets the GST rate and SAC code its invoices start with, and gets its own line in the totals."
        actions={
          canManage ? (
            <ButtonLink href={`${base}/categories?sheet=new-category`} icon="add">
              Add a category
            </ButtonLink>
          ) : undefined
        }
        tabs={<InvoiceTabs base={base} active="categories" />}
      />

      {!gstEnabled && (
        <div className="mb-6">
          <Notice tone="neutral">
            GST is turned off for this institute, so invoices carry no tax whatever the rate here says. The rates are kept for when GST is turned back on.{" "}
            <Link href={`${admin}/settings/invoices`} className="font-medium text-brand hover:underline">
              Settings › Invoices and GST
            </Link>
          </Notice>
        </div>
      )}

      <div className="max-w-standard">
        <div className="space-y-6">
          <Card className="p-0">
            <ul className="divide-y divide-line">
              {live.map((c) => (
                <li key={c.id} className="px-6 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-body font-medium">{c.name}</span>
                        {c.builtIn && <Badge tone="brand">Built in</Badge>}
                      </div>
                      {c.description && <div className="mt-0.5 text-meta text-muted">{c.description}</div>}
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-meta text-muted">
                        {c.builtIn ? (
                          <span>GST follows each course&apos;s own rate</span>
                        ) : (
                          <>
                            <span>GST {c.defaultGstRateBp / 100}%</span>
                            <span>
                              SAC <span className="font-mono">{c.sacCode ?? "institute's code"}</span>
                            </span>
                          </>
                        )}
                        <Link href={`${base}?category=${c.id}`} className="font-medium text-brand hover:underline">
                          {c.builtIn ? "See invoices" : `${c.invoices} ${c.invoices === 1 ? "invoice" : "invoices"}`}
                        </Link>
                      </div>
                    </div>
                    {canManage && !c.builtIn && (
                      <div className="flex flex-wrap gap-1">
                        <ActionLink href={`${base}/categories?sheet=edit-category&category=${c.id}`}>Change category</ActionLink>
                        <ActionForm action={archiveCategoryAction} confirm={`Archive ${c.name}? It stays on its invoices but can't be picked for new ones.`}>
                          <input type="hidden" name="uni" value={uni} />
                          <input type="hidden" name="categoryId" value={c.id} />
                          <SubmitButton variant="quiet" size="sm" icon="archive" pendingText="Archiving…">
                            Archive
                          </SubmitButton>
                        </ActionForm>
                      </div>
                    )}
                  </div>
                  {c.builtIn && <p className="mt-2 text-meta text-muted">Course fees can&apos;t be renamed or archived: every order invoice needs it.</p>}
                </li>
              ))}
            </ul>
          </Card>

          {archived.length > 0 && (
            <Card className="p-0">
              <div className="border-b border-line px-6 py-4">
                <h2 className="text-lead font-medium">Archived</h2>
                <p className="mt-0.5 text-meta text-muted">Still shown on the invoices that used them. Restore one to pick it again.</p>
              </div>
              <ul className="divide-y divide-line">
                {archived.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5">
                    <div className="min-w-0">
                      <span className="text-body text-muted">{c.name}</span>
                      <span className="ml-3 text-meta text-muted">
                        {c.invoices} {c.invoices === 1 ? "invoice" : "invoices"}
                      </span>
                    </div>
                    {canManage && (
                      <ActionForm action={restoreCategoryAction}>
                        <input type="hidden" name="uni" value={uni} />
                        <input type="hidden" name="categoryId" value={c.id} />
                        <SubmitButton variant="secondary" size="sm" pendingText="Restoring…">
                          Restore
                        </SubmitButton>
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        {!canManage && <p className="mt-4 text-meta text-muted">Only Accounts and fees and Institute Admins can add or change categories.</p>}
      </div>
      {canManage && (
        <Sheet id="new-category" title="Add a category" size="simple" description="A heading for what you bill, like Exam fees or Hostel, with the GST rate and SAC code its invoices start with.">
          <SheetForm action={createCategoryAction} submitLabel="Add category" pendingText="Adding…">
            <input type="hidden" name="uni" value={uni} />
            <Fields gstEnabled={gstEnabled} />
          </SheetForm>
        </Sheet>
      )}
      {editing && (
        <Sheet id="edit-category" params={["category"]} title={`Change ${editing.name}`} size="simple" description="Invoices already issued keep what they were issued with.">
          <SheetForm action={updateCategoryAction} submitLabel="Save category">
            <input type="hidden" name="uni" value={uni} />
            <input type="hidden" name="categoryId" value={editing.id} />
            <Fields c={editing} gstEnabled={gstEnabled} />
          </SheetForm>
        </Sheet>
      )}
    </>
  );
}
