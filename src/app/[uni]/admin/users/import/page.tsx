import { Card, PageHeader } from "@/components/ui";
import { assertCan } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { quickChoices } from "@/server/services/daily";
import { ImportForm } from "./import-form";

export const metadata = { title: "Bulk import" };

export default async function ImportPage({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  assertCan(actor, "user.import", { universityId: university.id });
  const { place } = await quickChoices(actor);
  return (
    <>
      <PageHeader
        title="Bulk import"
        subtitle="Upload a CSV of students and staff. Every row is checked first; nothing is saved unless all rows are valid. Re-importing the same file never creates duplicates."
      />
      <div className="grid gap-6 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <ImportForm uni={uni} batches={place.map((b) => ({ id: b.id, label: b.label, seatsLeft: b.seatsLeft }))} />
        </Card>
        <Card className="h-fit text-body">
          <div className="mb-2 font-semibold">Columns</div>
          <ul className="space-y-1.5 text-muted">
            <li><b className="text-ink">name</b>, <b className="text-ink">email</b>: required</li>
            <li><b className="text-ink">role</b>: student, permanent_faculty, visiting_faculty, hod, accounts_fees, board_owner or institute_admin</li>
            <li><b className="text-ink">department</b>: the department code (CS, MKT). Needed for faculty and HODs. A student sees only their department&apos;s courses, so give students one too.</li>
            <li><b className="text-ink">access_ends</b>: date like 2027-03-31. Needed for visiting faculty.</li>
            <li><b className="text-ink">phone</b>: optional</li>
          </ul>
          <div className="mt-5 mb-2 font-semibold">Students from your website</div>
          <p className="mb-2 text-muted">To load students who signed up on your own website before it was connected, add these columns. All are optional.</p>
          <ul className="space-y-1.5 text-muted">
            <li><b className="text-ink">website_id</b>: your website&apos;s own ID for the student</li>
            <li><b className="text-ink">order_course</b>: the course they paid for, by its title in Zinny</li>
            <li><b className="text-ink">order_amount</b>: what they paid in rupees, tax included</li>
            <li><b className="text-ink">order_paid_on</b>: date like 2026-06-15</li>
            <li><b className="text-ink">order_id</b>: your website&apos;s order number</li>
          </ul>
          <p className="mt-2 text-muted">An order needs all four order columns. Pick a batch of that course below the file and the student gets their seat; otherwise they wait in Arrivals.</p>
        </Card>
      </div>
    </>
  );
}
