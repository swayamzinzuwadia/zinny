import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Card, CardTitle, Field, Input, PageHeader } from "@/components/ui";
import { can } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { getStudentNoPrefix } from "@/server/core";
import { todayIn } from "@/server/lib/dates";
import { setStudentNoPrefixAction } from "../../users/students/actions";

export const metadata = { title: "Student records" };

/**
 * Settings › Student records (admin redesign 4.11, part 12c): the student ID format, its only
 * home (it was a card on the old Settings page). Institute-wide: settings.manage.
 */
export default async function StudentRecordsPage({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  if (!can(actor, "settings.manage", { universityId: university.id })) notFound();
  const prefix = await getStudentNoPrefix(actor);
  const yy = todayIn(university.timezone).slice(2, 4);

  return (
    <div className="max-w-narrow">
      <PageHeader title="Student records" subtitle="Every student here has a record with a student ID, whichever way they arrived." />
      <Card>
        <CardTitle>Student ID format</CardTitle>
        <p className="mb-4 text-body text-muted">
          A new student gets an ID like <span className="tabular font-medium text-ink">{`${prefix}/${yy}/0042`}</span>: these letters, the year they joined, then a running number.
        </p>
        <ActionForm action={setStudentNoPrefixAction} resetOnSuccess={false} className="space-y-4">
          <input type="hidden" name="uni" value={uni} />
          <Field label="Starts with" hint="1 to 6 letters or digits. Changing it affects new students only; nobody is renumbered.">
            <Input name="prefix" defaultValue={prefix} required minLength={1} maxLength={6} pattern="[A-Za-z0-9]{1,6}" className="w-32 uppercase" autoComplete="off" />
          </Field>
          <SubmitButton pendingText="Saving…">Save student ID format</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}
