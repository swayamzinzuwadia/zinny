import { Section } from "@/components/section";
import { DayBoard, BOARD_MAX_BATCHES, boardStates, boardSummary, classHref, type BoardBlock } from "@/components/today-board";
import { formatDate } from "@/components/format";
import { ButtonLink, Empty } from "@/components/ui";
import { reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { instituteBatches, instituteTimetable, teacherClashes } from "@/server/core";
import { minutesNowIn } from "@/server/lib/dates";
import { hrefs } from "@/server/site/context";
import { RefreshEvery } from "@/modules/live-classes/components/client";
import { ClassLinkSheet } from "@/modules/live-classes/components/class-link-sheet";
import { ExtraClassSheet } from "@/modules/live-classes/components/extra-class-sheet";
import { ClassGroup, NeedsAttention, RightNow, attentionPowers, endingAccess } from "@/modules/live-classes/components/live-today";
import { leadClass } from "@/modules/live-classes/components/today-panel";
import { setClassLinkAction } from "@/modules/live-classes/actions";
import { CLASS_LINK, EXTRA_CLASS, NEW_BATCH } from "@/modules/live-classes/links";
import { liveAttention, todaysClasses } from "@/modules/live-classes/overview";
import { addDays } from "@/modules/live-classes/time";
import { quickChoices } from "@/server/services/daily";
import { cancelClassAction, extraClassAction, moveClassAction } from "../daily-actions";

export const metadata = { title: "Today" };

/**
 * Live classes › Today (admin redesign 4.4): the area's home, and where faculty land. The board
 * puts today's classes on one timeline with the now line (above 12 batches a day, only what is
 * on now); then Right now, Later today, Ended today with each register's state, and Needs
 * attention. The classes' actions are the dashboard's own, so they behave the same here.
 */
export default async function LiveToday({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<{ classDone?: string | string[]; sheet?: string | string[]; batch?: string | string[] }> }) {
  const { uni } = await params;
  const { classDone, sheet, batch } = await searchParams;
  const notice = typeof classDone === "string" ? classDone.slice(0, 300) : undefined;
  const { actor, university } = await spaceContext(uni);
  const base = (await hrefs(uni)).app("/admin");
  const r = reach(actor, "batch.view", university.id);
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0)
    return <Empty title="No live classes for you here">Live classes are for people who teach or look after batches. Ask your Institute Admin if you need them.</Empty>;

  const [day, attention, week, batches, clashes] = await Promise.all([todaysClasses(actor), liveAttention(actor), instituteTimetable(actor), instituteBatches(actor), teacherClashes(actor)]);
  const { today, tz } = day;
  const nowMin = minutesNowIn(tz);
  const changes = reach(actor, "batch.update", university.id);
  const canChange = changes.all || changes.departmentIds.size > 0 || changes.batchIds.size > 0;
  // Add an extra class opens here, in a sheet, so people stay in Live classes.
  const extra = sheet === EXTRA_CLASS && canChange ? (await quickChoices(actor)).schedule : null;
  // Create's Set a link for one class opens here too: the batches whose classes this person may change.
  const linkFor = sheet === CLASS_LINK && canChange ? (await quickChoices(actor)).schedule.map((b) => ({ id: b.id, label: b.label })) : null;
  const creates = reach(actor, "batch.create", university.id);
  // Needs attention offers only what the person can do to each batch.
  const powers = attentionPowers(actor, batches.batches);

  // The board: the classes this person follows in Zinny (with their registers), or, for
  // someone who sees batches but not attendance, today's classes from the timetable.
  const source = day.classes.length
    ? day.classes.map((s) => ({ key: s.key, batchId: s.batchId, date: s.date, startTime: s.startTime, endTime: s.endTime, courseTitle: s.courseTitle, batchName: s.batchName, students: s.total as number | null, opens: true }))
    : week.sessions
        .filter((s) => s.date === week.today)
        .map((s, i) => ({ key: `${s.batchId}-${s.startTime}-${i}`, batchId: s.batchId, date: s.date, startTime: s.startTime.slice(0, 5), endTime: s.endTime.slice(0, 5), courseTitle: s.courseTitle, batchName: s.batchName, students: null as number | null, opens: false }));
  const blocks: BoardBlock[] = boardStates(source, nowMin).map((s) => ({
    key: s.key,
    startTime: s.startTime,
    endTime: s.endTime,
    title: s.courseTitle,
    detail: s.students === null ? s.batchName : `${s.batchName}, ${s.students} student${s.students === 1 ? "" : "s"}`,
    state: s.state,
    href: s.opens ? classHref(base, s) : null,
  }));
  const ending = endingAccess(batches.batches, today, new Date(), 14, university.timezone);
  const needs = attention.items.length + ending.length + clashes.length;
  const nextDay = week.sessions.find((s) => s.date > week.today);

  const now = day.classes.filter((s) => s.state === "live");
  const later = day.classes.filter((s) => s.state === "upcoming" || s.state === "open");
  const ended = day.classes.filter((s) => s.state === "ended");
  // At most one primary button on the page: the most urgent class's.
  const group = { uni, at: base, actor, day: day.classes, today, tz, cancelAction: cancelClassAction, moveAction: moveClassAction, lead: leadClass(day.classes) };

  return (
    <div className="space-y-8">
      {day.classes.some((s) => s.state === "live" || s.state === "open") && <RefreshEvery seconds={30} />}
      <DayBoard
        title={formatDate(today, { style: "long" })}
        summary={boardSummary(blocks, needs ? [`${needs} ${needs === 1 ? "thing needs" : "things need"} attention`] : [])}
        blocks={blocks}
        nowMin={nowMin}
        nowOnly={new Set(source.map((s) => s.batchId)).size > BOARD_MAX_BATCHES}
        empty={nextDay ? `No classes today. Next up: ${formatDate(nextDay.date, { style: "long" })}.` : "No classes today."}
        actions={
          <div className="flex flex-wrap gap-2">
            {canChange && (
              // A sheet on this page (also Create's Add an extra class), posting to Home's quick form's action.
              <ButtonLink href={`${base}/live?sheet=${EXTRA_CLASS}`} variant="onDark" icon="add">
                Add an extra class
              </ButtonLink>
            )}
            <ButtonLink href={`${base}/live/timetable`} variant="onDark" icon="forward">
              Open the timetable
            </ButtonLink>
          </div>
        }
      />

      {(day.classes.length > 0 || notice) && (
        <>
          <Section title="Right now" description={now.length ? "Refreshes every 30 seconds." : undefined}>
            <RightNow {...group} classes={now} />
          </Section>
          <Section title="Later today">
            <ClassGroup {...group} classes={later} empty="No more classes today." notice={notice} />
          </Section>
          <Section title="Ended today" description="Each register's state: Not taken, Taken or Locked.">
            <ClassGroup {...group} classes={ended} empty="No class has ended yet today." />
          </Section>
        </>
      )}

      <Section title="Needs attention">
        <NeedsAttention uni={uni} base={base} items={attention.items} ending={ending} threshold={attention.threshold} powers={powers} clashes={clashes} />
      </Section>
      {linkFor && <ClassLinkSheet uni={uni} batches={linkFor} batch={typeof batch === "string" ? batch : undefined} today={today} tomorrow={addDays(today, 1)} action={setClassLinkAction} />}
      {extra && (
        <ExtraClassSheet
          uni={uni}
          batches={extra}
          today={today}
          tomorrow={addDays(today, 1)}
          action={extraClassAction}
          newBatchHref={creates.all || creates.departmentIds.size > 0 ? `${base}/live/batches?sheet=${NEW_BATCH}` : null}
        />
      )}
    </div>
  );
}
