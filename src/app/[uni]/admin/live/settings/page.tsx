import { ActionForm, SubmitButton } from "@/components/forms";
import { KeyValue } from "@/components/key-value";
import { Section } from "@/components/section";
import { ActionLink, Card, Empty, Field, Input, PageHeader } from "@/components/ui";
import { reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { setThresholdAction } from "@/modules/live-classes/actions";
import { attendanceThreshold, canSetThreshold } from "@/modules/live-classes/staff";
import { JOIN_OPENS_MINUTES, LATE_AFTER_MINUTES, MIN_CLASSES_FOR_ALERT, START_OPENS_MINUTES } from "@/modules/live-classes/time";

export const metadata = { title: "Live classes settings" };

/**
 * Live classes › Settings (admin redesign 4.4, part 8): the attendance threshold, now its only
 * home (it left the Settings hub and the batch attendance page), and the fixed rules as plain
 * facts. The Institute Admin saves the threshold; whoever sees attendance across the whole
 * institute (the Board) reads it.
 */
export default async function LiveSettings({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  const at = (await hrefs(uni)).app("/admin");
  if (!reach(actor, "attendance.view", university.id).all)
    return (
      <>
        <PageHeader title="Live classes settings" />
        <Empty title="Only the Institute Admin sets these">Live classes settings apply to every batch. Ask your Institute Admin to change them.</Empty>
      </>
    );
  const threshold = await attendanceThreshold(actor);
  const canSave = canSetThreshold(actor);
  return (
    <div className="max-w-narrow">
      <PageHeader title="Live classes settings" facts={["For every batch in the institute"]} />
      <div className="space-y-8">
        <Section id="threshold" title="Attendance threshold" description="Students below it are highlighted on registers and lists, and get a reminder each Monday, with a summary for their HOD.">
          <Card>
            {canSave ? (
              <ActionForm action={setThresholdAction} resetOnSuccess={false} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="uni" value={uni} />
                <Field label="Minimum attendance (%)">
                  <Input name="threshold" type="number" min={1} max={100} step={1} defaultValue={threshold} className="w-28" required inputMode="numeric" />
                </Field>
                <SubmitButton variant="secondary">Save threshold</SubmitButton>
              </ActionForm>
            ) : (
              <KeyValue layout="inline" items={[{ label: "Minimum attendance", value: `${threshold}%`, hint: "Only the Institute Admin can change it." }]} />
            )}
          </Card>
        </Section>
        <Section title="How classes work" description="The same for every class. They can't be changed.">
          <Card>
            <KeyValue
              layout="inline"
              items={[
                { label: "Joining opens", value: `${JOIN_OPENS_MINUTES} minutes before a class starts` },
                { label: "Late", value: `Joining more than ${LATE_AFTER_MINUTES} minutes after the start` },
                { label: "Start class", value: `From ${START_OPENS_MINUTES} minutes before, until the class ends` },
                { label: "Absent", value: "Students who never join a class held in Zinny, once it has ended" },
                { label: "Weekly alerts", value: `On Mondays, after ${MIN_CLASSES_FOR_ALERT} counted classes below the threshold` },
              ]}
            />
          </Card>
        </Section>
        <Section title="Notifications">
          <p className="mb-3 text-body text-muted">Which messages students and staff get about classes (timetable changes, low attendance, recordings) is set with the rest of the institute&apos;s notifications.</p>
          <ActionLink href={`${at}/settings/notifications`} icon="settings">
            Manage notifications
          </ActionLink>
        </Section>
      </div>
    </div>
  );
}
