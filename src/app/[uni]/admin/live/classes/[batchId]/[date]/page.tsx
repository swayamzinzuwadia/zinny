import { notFound } from "next/navigation";
import { formatDate, formatRange } from "@/components/format";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Section } from "@/components/section";
import { SheetButton } from "@/components/sheet";
import { statusTone } from "@/components/status";
import { Segmented } from "@/components/segmented";
import { StatStrip } from "@/components/stat-strip";
import { Timeline, type TimelineEntry } from "@/components/timeline";
import { ActionLink, Badge, Card, Field, Input, Notice, PageHeader } from "@/components/ui";
import { can } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { AppError, ForbiddenError, NotFoundError } from "@/server/errors";
import { todayIn } from "@/server/lib/dates";
import { getBatchDetail, listSessionChanges } from "@/server/services/batches";
import { hrefs } from "@/server/site/context";
import { lockRegisterAction, saveLinksAction, unlockRegisterAction } from "@/modules/live-classes/actions";
import { LinkText, StateBadge } from "@/modules/live-classes/components/bits";
import { ChangeClassSheet } from "@/modules/live-classes/components/change-class-sheet";
import { dayLabel } from "@/modules/live-classes/day-label";
import { RefreshEvery, StartClassButton } from "@/modules/live-classes/components/client";
import { CopyLinkButton } from "@/modules/live-classes/components/copy-link";
import { NoAttendanceAccess } from "@/modules/live-classes/components/no-access";
import { RegisterForm, type RegisterRow } from "@/modules/live-classes/components/register-form";
import { WindowRail } from "@/modules/live-classes/components/window-rail";
import { CHANGE_CLASS, registerHref, startHref, workspaceHref } from "@/modules/live-classes/links";
import { register, START_OPENS_MINUTES, startable, type Register } from "@/modules/live-classes/staff";
import { clockIn, LATE_AFTER_MINUTES } from "@/modules/live-classes/time";
import { changeClassAction } from "../../../actions";

export const metadata = { title: "Class" };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  too_early: `You can start a class from ${START_OPENS_MINUTES} minutes before it begins.`,
  ended: "This class has already ended, so it can't be started.",
  no_link: "This class has no join link. Add one under Links, or for the whole batch on its Settings tab, then start it.",
  forbidden: "You can't start this class. Only its teachers, the HOD and admins can.",
  not_found: "That class isn't on this batch's timetable.",
};

function detail(e: Register["entries"][number], tz: string, ended: boolean): string {
  if (e.source === "join") return `Joined at ${clockIn(e.joinedAt!, tz)}${e.joins > 1 ? `, ${e.joins} times` : ""}`;
  if (e.source === "staff") return `Marked by ${e.markedBy ?? "staff"}${e.joinedAt ? `. Joined at ${clockIn(e.joinedAt, tz)}` : ""}`;
  if (e.source === "system" || e.source === "auto") return "Automatic: didn't join";
  if (e.lateEnrolment) return "Not counted";
  return ended ? "Didn't join" : "Hasn't joined yet";
}

/**
 * A class's page (admin redesign 4.4, part 8): "Thu 4 Dec · 9–11 am", with the course and batch
 * above it and badges for Live now, Extra and Moved. The register with Mark the rest present;
 * beside it the join window, the links (this class's own, its class recording), Lock or Unlock
 * and what happened. Start class (a POST, gold only while live), Change this class for any date
 * (cancel, move or take back), Copy the join link. The old register addresses redirect here.
 */
export default async function ClassPage({ params, searchParams }: { params: Promise<{ uni: string; batchId: string; date: string }>; searchParams: Promise<{ start?: string; notice?: string; sheet?: string; kind?: string }> }) {
  const { uni, batchId, date } = await params;
  const { start, notice, sheet, kind } = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const here = await hrefs(uni);
  const at = here.app("/admin");
  const now = new Date();
  const day = (d: string) => dayLabel(d, university.timezone);
  const startTime = start && /^\d{2}:\d{2}$/.test(start) ? start : null;
  const result = await register(actor, { batchId, date, startTime }, now).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    if (e instanceof AppError) return e;
    throw e;
  });
  if (result instanceof ForbiddenError) return <NoAttendanceAccess uni={uni} />;

  // Change this class, for this date (and any other): the batch's timings and the changes that stand.
  const detailOf = await getBatchDetail(actor, batchId).catch(() => null);
  const canChange = !!detailOf && can(actor, "batch.update", detailOf.target);
  const changes = canChange ? await listSessionChanges(actor, batchId) : [];
  const label = detailOf ? `${detailOf.course.title}, ${detailOf.batch.name}` : "";
  const sheetEl =
    sheet === CHANGE_CLASS && canChange && detailOf ? (
      <ChangeClassSheet
        uni={uni}
        title="Change this class"
        batch={{ id: batchId, label, startDate: detailOf.batch.startDate, endDate: detailOf.batch.endDate, slots: detailOf.schedule.slots, earlier: detailOf.schedule.earlier, changes: changes.map((c) => ({ id: c.id, date: c.date, kind: c.kind, newDate: c.newDate, startTime: c.startTime, endTime: c.endTime, note: c.note, takeBack: c.takeBack, cancelMoved: c.cancelMoved, whyItStays: c.whyItStays })) }}
        date={date}
        today={todayIn(university.timezone)}
        kind={kind === "cancelled" || kind === "rescheduled" || kind === "extra" ? kind : undefined}
        action={changeClassAction}
      />
    ) : null;
  const changeButton = canChange ? (
    <SheetButton sheet={CHANGE_CLASS} variant="secondary" icon="edit">
      Change this class
    </SheetButton>
  ) : null;
  const badge = (state: "extra" | "moved" | "cancelled") => {
    const t = statusTone("class", state);
    return <Badge tone={t.tone}>{t.word}</Badge>;
  };
  const crumbs = detailOf
    ? [
        { label: "Live classes", href: here.app("/admin/live") },
        { label: "Batches", href: here.app("/admin/live/batches") },
        { label, href: workspaceHref(at, batchId) },
      ]
    : [{ label: "Live classes", href: here.app("/admin/live") }];

  if (result instanceof AppError) {
    // Cancelled or moved: no register, but the change can be taken back or the class moved again.
    const to = (result.details as { to?: { date: string; startTime: string } } | undefined)?.to;
    return (
      <div className="max-w-standard">
        <PageHeader crumbs={crumbs} title={`Class on ${day(date)}`} status={badge(result.code === "moved" ? "moved" : "cancelled")} actions={changeButton} />
        <Notice tone="warn">{result.message}</Notice>
        <div className="mt-4 flex flex-wrap gap-4">
          {to && (
            <ActionLink href={registerHref(at, batchId, to.date, to.startTime)} icon="forward">
              Open the class on {day(to.date)}
            </ActionLink>
          )}
          <ActionLink href={workspaceHref(at, batchId, "schedule")} icon="back">
            Back to the batch&apos;s schedule
          </ActionLink>
        </div>
        {sheetEl}
      </div>
    );
  }

  const r = result;
  const s = r.session;
  const locked = !!r.lockedAt;
  const editable = r.canMark && !locked && r.markable;
  const rows: RegisterRow[] = r.entries.map((e) => ({
    userId: e.person.id,
    name: e.person.name,
    email: e.person.email,
    status: e.status,
    detail: detail(e, r.tz, s.state === "ended"),
    note: e.note ?? "",
    current: e.current,
    lateEnrolment: e.lateEnrolment,
  }));
  const ref = { uni, batchId, date: s.date, start: s.startTime };
  const canStartNow = r.canManage && startable(s, now);
  const teachers = s.sectionFaculty?.length ? s.sectionFaculty : s.faculty;

  // What happened to the class: started, marked (the latest staff mark), locked.
  const history: TimelineEntry[] = [];
  if (r.startedAt) history.push({ id: "started", actor: r.startedBy ?? "Someone", action: "started the class", at: r.startedAt, tone: "brand" });
  const marked = r.entries.filter((e) => e.source === "staff" && e.markedAt).sort((a, b) => b.markedAt!.getTime() - a.markedAt!.getTime());
  if (marked.length)
    history.push({ id: "marked", actor: marked[0].markedBy ?? "Staff", action: `marked ${marked.length === 1 ? "1 student" : `${marked.length} students`}`, at: marked[0].markedAt!, tone: "brand" });
  if (r.lockedAt) history.push({ id: "locked", actor: r.lockedBy ?? "Staff", action: "locked the register", at: r.lockedAt, tone: "neutral" });
  history.sort((a, b) => b.at.getTime() - a.at.getTime());

  return (
    <div className="max-w-wide">
      {(s.state === "live" || s.state === "open") && <RefreshEvery seconds={30} />}
      <PageHeader
        crumbs={crumbs}
        title={`${day(s.date)} · ${formatRange(s.startTime, s.endTime)}`}
        wrapFacts
        status={
          <span className="flex flex-wrap items-center gap-2">
            {(s.state === "live" || s.state === "open") && <StateBadge state={s.state} />}
            {s.kind === "extra" && badge("extra")}
            {s.kind === "rescheduled" && badge("moved")}
            {locked && <Badge>Locked</Badge>}
          </span>
        }
        facts={[s.dayNumber ? `Day ${s.dayNumber}` : null, s.topic ?? s.section ?? null, teachers.length ? teachers.join(", ") : "No teacher", s.note]}
        actions={
          <>
            {changeButton}
            {canStartNow && r.meetingUrl && <StartClassButton action={startHref(at, batchId, s.date)} startTime={s.startTime} size="md" variant={s.state === "live" ? "gold" : "primary"} />}
          </>
        }
      />

      {notice && NOTICES[notice] && (
        <div className="mb-5">
          <Notice tone="warn">{NOTICES[notice]}</Notice>
        </div>
      )}

      {r.sameDay.length > 1 && (
        <div className="mb-6">
          <Segmented
            label="Classes this day"
            value={s.startTime}
            items={r.sameDay.map((x) => ({ value: x.startTime, label: formatRange(x.startTime, x.endTime), href: registerHref(at, batchId, x.date, x.startTime) }))}
          />
        </div>
      )}

      <div className="mb-8">
        <StatStrip
          label="This class"
          items={[
            { label: "Present", value: s.present },
            { label: "Late", value: s.late, definition: `Joined more than ${LATE_AFTER_MINUTES} minutes after the start.` },
            { label: "Absent", value: s.absent },
            s.state === "ended"
              ? { label: "Attendance", value: s.percent === null ? "None" : `${s.percent}%`, definition: `Present and late, out of ${s.total}.` }
              : { label: "Not joined yet", value: s.pending, definition: `Out of ${s.total}.` },
          ]}
        />
      </div>

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="min-w-0">
          {!r.markable && (
            <div className="mb-4">
              <Notice tone="neutral">The register opens at {clockIn(s.window.opensAt, r.tz)}, when students can start joining. Statuses fill in as they join.</Notice>
            </div>
          )}
          {locked && (
            <div className="mb-4">
              <Notice tone="neutral">This register is locked{r.canUnlock ? ". Unlock it to make a correction." : ". Ask a HOD or admin to unlock it if something needs correcting."}</Notice>
            </div>
          )}
          {s.state === "ended" && !s.recorded && !locked && (
            <div className="mb-4">
              <Notice tone="neutral">Nobody joined this class through Zinny. If it was held, mark who attended; until then it doesn&apos;t count towards percentages.</Notice>
            </div>
          )}
          {rows.length === 0 ? (
            <Notice tone="neutral">No students in this batch.</Notice>
          ) : (
            <RegisterForm uni={uni} batchId={batchId} date={s.date} start={s.startTime} rows={rows} editable={editable} presetPresent={editable && rows.every((x) => !x.status)} />
          )}
        </section>

        <aside className="space-y-6">
          <Card>
            <h2 className="mb-3 text-lead font-medium">When students can join</h2>
            <WindowRail window={s.window} tz={r.tz} now={now} />
          </Card>

          {/* Needs attention's "Set a link" for a teacher lands here (#class-links). */}
          <Card id="class-links" className="scroll-mt-20">
            <h2 className="mb-3 text-lead font-medium">Links</h2>
            <div className="mb-3 text-body">
              <div className="text-meta text-muted">Students join at</div>
              {r.meetingUrl ? (
                <a href={r.meetingUrl} target="_blank" rel="noreferrer" className="text-brand hover:underline">
                  <LinkText url={r.meetingUrl} />
                </a>
              ) : (
                <span className="text-warn">No link yet. Students can&apos;t join until there is one.</span>
              )}
              {r.meetingUrl && <div className="text-caption text-muted">{r.usesBatchLink ? "The batch's link" : "This class's own link"}</div>}
              {r.meetingUrl && (
                <div className="mt-2">
                  <CopyLinkButton url={r.meetingUrl} />
                </div>
              )}
            </div>
            {r.recordingUrl && (
              <div className="mb-3 text-body">
                <div className="text-meta text-muted">Class recording</div>
                <a href={r.recordingUrl} target="_blank" rel="noreferrer" className="text-brand hover:underline">
                  <LinkText url={r.recordingUrl} />
                </a>
              </div>
            )}
            {r.canManage && (
              <ActionForm action={saveLinksAction} resetOnSuccess={false} className="space-y-3 border-t border-line pt-3">
                <Hidden {...ref} />
                <Field label="Link for this class only" hint="Leave empty to use the batch's link.">
                  <Input name="meetingUrl" type="url" placeholder="https://meet.google.com/…" defaultValue={r.usesBatchLink ? "" : (r.meetingUrl ?? "")} />
                </Field>
                {s.state !== "upcoming" && (
                  <Field label="Class recording link" hint="Students see it in their past classes.">
                    <Input name="recordingUrl" type="url" placeholder="https://drive.google.com/…" defaultValue={r.recordingUrl ?? ""} />
                  </Field>
                )}
                <SubmitButton variant="secondary">Save links</SubmitButton>
              </ActionForm>
            )}
          </Card>

          {r.canMark && (s.state === "live" || s.state === "ended") && (
            <Card>
              <h2 className="mb-3 text-lead font-medium">{locked ? "Locked" : "Lock the register"}</h2>
              {locked ? (
                <>
                  <p className="text-body text-muted">
                    Locked by {r.lockedBy ?? "staff"} on {formatDate(r.lockedAt!)}. Teachers can&apos;t change it now.
                  </p>
                  {r.canUnlock && (
                    <ActionForm action={unlockRegisterAction} className="mt-3" resetOnSuccess={false}>
                      <Hidden {...ref} />
                      <SubmitButton variant="secondary">Unlock register</SubmitButton>
                    </ActionForm>
                  )}
                </>
              ) : (
                <ActionForm
                  action={lockRegisterAction}
                  resetOnSuccess={false}
                  confirm={s.pending ? `Lock the register? ${s.pending} student${s.pending === 1 ? "" : "s"} without a status will be marked absent.` : undefined}
                >
                  <Hidden {...ref} />
                  <p className="mb-3 text-body text-muted">Locking saves the register as final. {s.pending ? "Students without a status are marked absent. " : ""}Only a HOD or admin can unlock it.</p>
                  <SubmitButton variant="secondary">Lock register</SubmitButton>
                </ActionForm>
              )}
            </Card>
          )}

          <Section title="What happened">
            <Timeline entries={history} now={now} timeZone={r.tz} empty="Nothing yet: nobody has started, marked or locked this class." />
          </Section>
        </aside>
      </div>
      {sheetEl}
    </div>
  );
}

function Hidden({ uni, batchId, date, start }: { uni: string; batchId: string; date: string; start: string }) {
  return (
    <>
      <input type="hidden" name="uni" value={uni} />
      <input type="hidden" name="batchId" value={batchId} />
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="start" value={start} />
    </>
  );
}
