import { notFound } from "next/navigation";
import { formatDate, formatMoney } from "@/components/format";
import { KeyValue } from "@/components/key-value";
import { Meter } from "@/components/meter";
import { Morph, MorphLink, morphName } from "@/components/motion";
import { statusTone } from "@/components/status";
import { Timeline } from "@/components/timeline";
import { Badge, ButtonLabel, Card, CardTitle, PageHeader, actionClass } from "@/components/ui";
import { BATCHES, HISTORY, NOW } from "../../kit-data";

/*
 * A record page for the kit's list (development only): a row grows into this header and
 * Back shrinks it into the same row again (Morph, MorphLink).
 */

export const metadata = { title: "Kit record" };

export default async function KitRecordPage({ params }: { params: Promise<{ id: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { id } = await params;
  const b = BATCHES.find((x) => x.id === id);
  if (!b) notFound();
  const s = statusTone("batch", b.status);
  return (
    <div className="mx-auto max-w-standard px-4 py-8 md:px-6 xl:px-8">
      <div className="mb-4">
        <MorphLink href="/dev/kit#data-table" direction="close" className={actionClass("Back")}>
          <ButtonLabel icon="back">Back to the kit</ButtonLabel>
        </MorphLink>
      </div>
      <Morph name={morphName("kit-batch", b.id)}>
        <div>
          <PageHeader
            crumbs={[{ label: "Kit", href: "/dev/kit" }, { label: "Batches", href: "/dev/kit#data-table" }, { label: b.name }]}
            title={b.name}
            status={<Badge tone={s.tone}>{s.word}</Badge>}
            facts={[b.course, b.teacher, `${b.students} of ${b.seats} seats`, `Starts ${formatDate(b.starts)}`]}
          />
        </div>
      </Morph>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Card>
          <CardTitle>History</CardTitle>
          <Timeline entries={HISTORY} now={NOW} />
        </Card>
        <Card>
          <CardTitle>Facts and actions</CardTitle>
          <KeyValue
            layout="inline"
            items={[
              { label: "Department", value: b.department },
              { label: "Teacher", value: b.teacher },
              { label: "Seats", value: <Meter label="Seats" showLabel={false} value={b.students} max={b.seats} /> },
              { label: "Fee", value: b.fee ? formatMoney(b.fee) : "Free" },
              { label: "Starts", value: formatDate(b.starts) },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}
