/**
 * A batch's attendance (PRD page 7), the body of its workspace's Attendance tab (admin redesign
 * 4.4, part 8): every class with % present, each student's %, students below the threshold.
 * The threshold itself is set in one place only, Live classes › Settings.
 */
import Link from "next/link";
import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { formatDate, formatRange } from "@/components/format";
import { Section } from "@/components/section";
import { StatStrip } from "@/components/stat-strip";
import { statusTone } from "@/components/status";
import { ActionLink, Badge, ButtonLink, Empty } from "@/components/ui";
import { registerHref, startHref } from "../links";
import type { BatchAttendance, StudentRow } from "../overview";
import { startable } from "../time";
import { KindNote, Pct, PctBar, StateBadge, classStatus } from "./bits";
import { StartClassButton } from "./client";

type Past = BatchAttendance["past"][number];

export function BatchAttendanceBody({ at, data, settingsHref }: { at: string; data: BatchAttendance; settingsHref: string | null }) {
  const id = data.batch.id;
  const below = data.students.filter((s) => s.below && s.current);
  const onNow = data.past.find((s) => s.state === "live") ?? data.upcoming.find((s) => s.state === "open");

  const studentColumns: Column<StudentRow>[] = [
    {
      key: "student",
      header: "Student",
      priority: 1,
      width: "minmax(160px, 2fr)",
      render: (s) => <RowTitle title={s.person.name} meta={s.current ? s.person.email : `${s.person.email} · moved to another batch`} />,
    },
    {
      key: "attendance",
      header: "Attendance",
      priority: 1,
      width: 168,
      render: (s) => (
        <span className="flex w-full items-center gap-3">
          <Pct value={s.percent} threshold={data.threshold} className="w-11 shrink-0 text-right" />
          <span className="min-w-0 flex-1">
            <PctBar value={s.percent} threshold={data.threshold} />
          </span>
        </span>
      ),
    },
    { key: "present", header: "Present", align: "right", priority: 2, width: 80, render: (s) => <span className="tabular-nums">{s.present}</span> },
    { key: "late", header: "Late", align: "right", priority: 3, width: 64, render: (s) => <span className="tabular-nums">{s.late}</span> },
    { key: "absent", header: "Absent", align: "right", priority: 2, width: 72, render: (s) => <span className="tabular-nums">{s.absent}</span> },
    {
      key: "state",
      header: "State",
      priority: 2,
      width: 112,
      stack: "status",
      render: (s) => (s.below && s.current ? <Badge tone="warn">Below {data.threshold}%</Badge> : <span className="text-muted">{s.held} classes</span>),
    },
  ];

  const classColumns: Column<Past>[] = [
    {
      key: "class",
      header: "Class",
      priority: 1,
      width: "minmax(160px, 2fr)",
      render: (s) => <RowTitle title={`${formatDate(s.date)}, ${formatRange(s.startTime, s.endTime)}`} meta={<KindNote s={s} />} />,
    },
    { key: "present", header: "Present", align: "right", priority: 2, width: 80, render: (s) => <span className="tabular-nums">{s.counts ? s.present : "–"}</span> },
    { key: "late", header: "Late", align: "right", priority: 3, width: 64, render: (s) => <span className="tabular-nums">{s.counts ? s.late : "–"}</span> },
    { key: "absent", header: "Absent", align: "right", priority: 3, width: 72, render: (s) => <span className="tabular-nums">{s.counts ? s.absent : "–"}</span> },
    {
      key: "attendance",
      header: "Attendance",
      priority: 1,
      width: 168,
      render: (s) =>
        s.counts ? (
          <span className="flex w-full items-center gap-3">
            <Pct value={s.percent} threshold={data.threshold} className="w-11 shrink-0 text-right" />
            <span className="min-w-0 flex-1">
              <PctBar value={s.percent} threshold={data.threshold} />
            </span>
          </span>
        ) : s.state === "live" ? (
          <span className="text-meta text-muted">
            {s.present + s.late} of {s.total} joined so far
          </span>
        ) : (
          <span className="text-meta text-muted">Not recorded in Zinny</span>
        ),
    },
    {
      key: "register",
      header: "Register",
      priority: 2,
      width: 112,
      stack: "status",
      render: (s) => {
        if (s.state === "live") return <StateBadge state="live" />;
        const st = statusTone("register", s.live?.lockedAt ? "locked" : s.counts ? "taken" : "not_taken");
        return <Badge tone={st.tone}>{st.word}</Badge>;
      },
    },
  ];

  return (
    <div className="space-y-8">
      {onNow && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface px-5 py-4">
          <div className="text-body">
            <span className="font-medium">
              {classStatus(onNow.state).word}: {formatRange(onNow.startTime, onNow.endTime)}.
            </span>{" "}
            <span className="text-muted">
              {onNow.present + onNow.late} of {onNow.total} joined
            </span>
          </div>
          <div className="flex gap-2">
            {data.canManage && startable(onNow) && <StartClassButton action={startHref(at, id, onNow.date)} startTime={onNow.startTime} variant={onNow.state === "live" ? "gold" : "primary"} />}
            <ButtonLink href={registerHref(at, id, onNow.date, onNow.startTime)} variant="secondary" size="sm" icon="check">
              {data.canMark ? "Take attendance" : "Open register"}
            </ButtonLink>
          </div>
        </div>
      )}

      <StatStrip
        label="Attendance in this batch"
        items={[
          { label: "Attendance", value: data.overall === null ? "None yet" : `${data.overall}%`, definition: "Present and late, over every class recorded in Zinny." },
          { label: "Classes recorded", value: data.recordedClasses, definition: data.unrecordedClasses ? `${data.unrecordedClasses} ended without being recorded in Zinny.` : "Every class so far." },
          { label: `Below ${data.threshold}%`, value: below.length, definition: "Current students under the attendance threshold. They get a reminder each Monday." },
          { label: "Students", value: data.students.filter((s) => s.current).length, definition: "Active in this batch now." },
        ]}
      />
      {settingsHref && (
        <p className="-mt-4 text-meta text-muted">
          The threshold is {data.threshold}% for every batch.{" "}
          <Link href={settingsHref} className="text-brand underline-offset-2 hover:underline">
            Change it in Live classes settings
          </Link>
          .
        </p>
      )}

      <Section title="Students">
        <DataTable
          label="Students' attendance"
          columns={studentColumns}
          rows={data.students}
          rowKey={(s) => s.userId}
          empty={<Empty title="No students yet">Students appear here once they have a seat in the batch.</Empty>}
        />
      </Section>

      {data.upcoming.length > 0 && (
        <Section title="Coming up">
          <ul className="divide-y divide-line rounded-card border border-line bg-surface">
            {data.upcoming.map((s) => (
              <li key={s.key} className="flex items-center justify-between gap-3 px-4 py-2.5 text-body">
                <Link href={registerHref(at, id, s.date, s.startTime)} className="min-w-0 truncate hover:text-brand">
                  {formatDate(s.date)}, {formatRange(s.startTime, s.endTime)}
                </Link>
                <span className="flex shrink-0 items-center gap-2">
                  <KindNote s={s} />
                  {s.state === "open" && <StateBadge state={s.state} />}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Classes">
        <DataTable
          label="Classes held"
          columns={classColumns}
          rows={data.past}
          rowKey={(s) => s.key}
          rowHref={(s) => registerHref(at, id, s.date, s.startTime)}
          rowLabel={(s) => `${formatDate(s.date)}, ${formatRange(s.startTime, s.endTime)}`}
          empty={<Empty title="No classes held yet">Each class appears here once it starts, with the share of students present.</Empty>}
        />
      </Section>
      {data.past.length === 0 && data.upcoming.length === 0 && (
        <ActionLink href={`${at}/live/timetable?batch=${id}`} icon="view">
          See its classes on the timetable
        </ActionLink>
      )}
    </div>
  );
}
