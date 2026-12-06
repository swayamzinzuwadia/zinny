import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/forms";
import { KeyValue } from "@/components/key-value";
import { Card, CardTitle, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { can } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { ownInstitute } from "@/server/core";
import { GST_STATES } from "@/modules/payments/money";
import { saveInstituteAction } from "./actions";

export const metadata = { title: "Institute details" };

/**
 * Settings › Institute details (admin redesign 4.11, part 12c): the name, legal name, address,
 * GSTIN, GST state, colour and logo, saved through `updateOwnInstitute` (university.update across
 * the institute; the change goes in the activity log). The web address, time zone and invoice
 * prefix are set by Zinny (appendix B, 18): shown here, with how to ask for a change.
 */
export default async function InstituteDetailsPage({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  if (!can(actor, "university.update", { universityId: university.id })) notFound();
  const u = await ownInstitute(actor);

  return (
    <div className="max-w-narrow">
      <PageHeader title="Institute details" subtitle="How your institute is named on invoices, certificates, your website and this panel." />
      <ActionForm action={saveInstituteAction} resetOnSuccess={false} className="space-y-6">
        <input type="hidden" name="uni" value={uni} />
        <Card>
          <CardTitle>Name and address</CardTitle>
          <div className="space-y-4">
            <Field label="Name" hint="What students and staff see everywhere.">
              <Input name="name" defaultValue={u.name} required minLength={2} maxLength={120} />
            </Field>
            <Field label="Legal name (optional)" hint="As registered, for invoices. Leave it empty to use the name.">
              <Input name="legalName" defaultValue={u.legalName ?? ""} maxLength={160} />
            </Field>
            <Field label="Registered address (optional)" hint="Printed on every invoice.">
              <Textarea name="address" defaultValue={u.address ?? ""} rows={3} maxLength={400} />
            </Field>
          </div>
        </Card>
        <Card>
          <CardTitle>GST</CardTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="GSTIN (optional)" hint="15 characters, starting with your state's code.">
              <Input name="gstin" defaultValue={u.gstin ?? ""} maxLength={15} className="font-mono uppercase" autoComplete="off" />
            </Field>
            <Field label="State" hint="Where the institute is registered for GST.">
              <Select name="stateCode" defaultValue={u.stateCode}>
                {Object.entries(GST_STATES).map(([code, name]) => (
                  <option key={code} value={code}>
                    {name} ({code})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </Card>
        <Card>
          <CardTitle>Colour and logo</CardTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Colour (optional)" hint="A hex code dark enough to read on cream. Empty uses Zinny green.">
              <Input name="primaryColor" defaultValue={u.primaryColor ?? ""} maxLength={7} className="font-mono" autoComplete="off" />
            </Field>
            <Field label="Logo address (optional)" hint="An https link to your logo image. Empty shows your initials.">
              <Input name="logoUrl" type="url" defaultValue={u.logoUrl ?? ""} maxLength={500} placeholder="https://" autoComplete="off" />
            </Field>
          </div>
          <p className="mt-3 text-meta text-muted">Your website has its own logo and colour, under Website › Profile.</p>
        </Card>
        <SubmitButton pendingText="Saving…">Save institute details</SubmitButton>
      </ActionForm>
      <Card className="mt-8">
        <CardTitle>Set by Zinny</CardTitle>
        <KeyValue
          layout="inline"
          items={[
            { label: "Web address", value: u.slug, hint: "Changing it moves every link to your institute." },
            { label: "Time zone", value: u.timezone },
            { label: "Invoice numbers start with", value: <span className="font-mono">{u.invoicePrefix}</span> },
          ]}
        />
        <p className="mt-4 text-meta text-muted">Ask Zinny to change these: write to support@zinny.in from your institute&apos;s email, saying what should change.</p>
      </Card>
    </div>
  );
}
