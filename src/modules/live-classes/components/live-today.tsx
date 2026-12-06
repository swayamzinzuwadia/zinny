/**
 * Live classes › Today (admin redesign 4.4, part 6) and Home's compact Today list. Server
 * components: the actions are the dashboard's own (TodayPanel, StartClassButton), so a class
 * behaves the same wherever it shows.
 */
import Link from "next/link";
import { AttentionList, AttentionRow } from "@/components/attention-row";
import type { FormAction } from "@/components/forms";
import { formatDate, formatRange } from "@/components/format";
import { statusTone } from "@/components/status";
import { ActionIcon, ActionLink, Badge, Card, cx } from "@/components/ui";
import type { Actor, InstituteBatch } from "@/server/core";
import { attendanceHref, registerHref, startHref } from "../links";
import type { AttentionItem, TodayClass } from "../overview";
import { StateBadge } from "./bits";
import { StartClassButton } from "./client";
import { registerButton } from "./staff";
import { ClassActions, TodayPanel } from "./today-panel";

/** "Data Analytics, Weekday morning and 2 more". */
function batchesLine(list: { label: string }[]) {
  if (list.length === 0) return "";
  return list.length === 1 ? list[0].label : `${list[0].label} and ${list.length - 1} more`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Who teaches this class: its section's teachers, else the batch's. */
const teachersOf = (s: TodayClass) => (s.sectionFaculty?.length ? s.sectionFaculty : s.faculty);

/**
 * Right now: one card per class that is live, with its teachers, whether it has a link, and
 * how many joined out of those expected. The page refreshes every 30 s while one is on.
 */
export function RightNow({
  uni,
  actor,
  classes,
  day,
  today,
  tz,
  cancelAction,
  moveAction,
}: {
  uni: string;
  actor: Actor;
  classes: TodayClass[];
  day: TodayClass[];
  today: string;
  tz: string;
  cancelAction: FormAction;
  moveAction: FormAction;
}) {
  if (classes.length === 0) return <p className="text-body text-muted">Nothing is live right now.</p>;
  return (
    <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
      {classes.map((s) => {
        const teachers = teachersOf(s);
        const joined = s.present + s.late;
        return (
          <li key={s.key}>
            <Card className="flex h-full flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <StateBadge state={s.state} />
                <span className="tabular text-meta text-muted">{formatRange(s.startTime, s.endTime)}</span>
              </div>
              <div className="min-w-0">
                <Link href={registerHref(uni, s.batchId, s.date, s.startTime)} className="block truncate text-lead font-medium text-ink hover:text-brand">
                  {s.courseTitle}
                </Link>
                <p className="truncate text-meta text-muted">
                  {[s.batchName, s.dayNumber ? `Day ${s.dayNumber}` : null, s.topic].filter(Boolean).join(" · ")}
                </p>
              </div>
              <dl className="grid grid-cols-3 gap-3 text-meta">
                <div className="min-w-0">
                  <dt className="text-muted">Teacher</dt>
                  <dd className="truncate text-ink" title={teachers.join(", ")}>
                    {teachers.length ? teachers.join(", ") : "Not set"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Link</dt>
                  <dd className={s.link ? "text-ink" : "font-medium text-warn"}>{s.link ? "Set" : "No link"}</dd>
                </div>
                <div className="text-right">
                  <dt className="text-muted">Joined</dt>
                  <dd className="tabular text-ink">
                    <span className="font-medium">{joined}</span> of {s.total}
                  </dd>
                </div>
              </dl>
              {/* The dashboard's own actions for the class. */}
              <ClassActions uni={uni} actor={actor} s={s} day={day} today={today} tz={tz} cancelAction={cancelAction} moveAction={moveAction} from="live" className="mt-auto border-t border-line pt-3" />
            </Card>
          </li>
        );
      })}
    </ul>
  );
}

/** Later today and Ended today: the dashboard's own rows (Start class, the register, Mark everyone present, Cancel, Move). */
export function ClassGroup({
  uni,
  actor,
  classes,
  day,
  today,
  tz,
  cancelAction,
  moveAction,
  empty,
  notice,
}: {
  uni: string;
  actor: Actor;
  classes: TodayClass[];
  day: TodayClass[];
  today: string;
  tz: string;
  cancelAction: FormAction;
  moveAction: FormAction;
  empty: string;
  /** What just happened to a class that left the list (cancelled or moved). */
  notice?: string;
}) {
  return (
    <Card>
      <TodayPanel uni={uni} actor={actor} classes={classes} day={day} today={today} tz={tz} cancelAction={cancelAction} moveAction={moveAction} empty={empty} notice={notice} from="live" bare />
    </Card>
  );
}

/** A batch whose teachers' access all ends before the batch does, within 14 days (visiting faculty). */
export type EndingAccess = { batch: InstituteBatch; endsOn: string };

/** Batches about to lose their last teacher: every teacher's access ends within `days`, before the batch ends. */
export function endingAccess(batches: InstituteBatch[], today: string, now = new Date(), days = 14): EndingAccess[] {
  const horizon = now.getTime() + days * 86_400_000;
  const out: EndingAccess[] = [];
  for (const b of batches) {
    if (b.phase === "ended" || b.teachers.length === 0) continue;
    if (b.teachers.some((t) => !t.endsAt || t.endsAt.getTime() > horizon)) continue;
    const last = new Date(Math.max(...b.teachers.map((t) => t.endsAt!.getTime())));
    const endsOn = last.toISOString().slice(0, 10);
    if (b.endDate < endsOn || endsOn < today) continue;
    out.push({ batch: b, endsOn });
  }
  return out;
}

/**
 * Needs attention: registers not locked, classes with no link, recordings missing, teachers'
 * access ending and students below the threshold. Each row starts with its count and opens the
 * first thing to fix.
 */
export function NeedsAttention({ uni, base, items, ending, threshold }: { uni: string; base: string; items: AttentionItem[]; ending: EndingAccess[]; threshold: number }) {
  const rows = [
    ...items.map((it) => {
      const detail = batchesLine(it.batches);
      const at = it.first.date && it.first.startTime ? registerHref(uni, it.first.batchId, it.first.date, it.first.startTime) : null;
      switch (it.kind) {
        case "unlocked":
          return (
            <AttentionRow
              key="unlocked"
              tone="warn"
              icon={<ActionIcon name="lock" />}
              title={`${plural(it.count, "register", "registers")} not locked`}
              detail={["From the last 7 days", it.notTaken ? `${it.notTaken} not taken` : null, detail].filter(Boolean).join(" · ")}
              action={at ? { href: at, label: "Open the oldest", icon: "forward" } : undefined}
            />
          );
        case "no_link":
          return (
            <AttentionRow
              key="no_link"
              tone="warn"
              icon={<ActionIcon name="open" />}
              title={`${plural(it.count, "class", "classes")} with no link`}
              detail={`In the next 7 days · ${detail}`}
              action={{ href: `${base}/products/batches/${it.first.batchId}`, label: "Set a link", icon: "edit" }}
            />
          );
        case "no_recording":
          return (
            <AttentionRow
              key="no_recording"
              tone="neutral"
              icon={<ActionIcon name="play" />}
              title={`${plural(it.count, "class", "classes")} with no recording`}
              detail={`Held in the last 7 days · ${detail}`}
              action={at ? { href: at, label: "Add a recording", icon: "add" } : undefined}
            />
          );
        case "below":
          return (
            <AttentionRow
              key="below"
              tone="warn"
              icon={<ActionIcon name="view" />}
              title={`${plural(it.count, "student", "students")} below ${threshold}%`}
              detail={`Attendance in running batches · ${detail}`}
              action={{ href: attendanceHref(uni, it.first.batchId), label: "See attendance", icon: "view" }}
            />
          );
      }
    }),
    ...ending.map((e) => (
      <AttentionRow
        key={`ending-${e.batch.batchId}`}
        tone="warn"
        icon={<ActionIcon name="key" />}
        title={`${e.batch.name} needs a new teacher`}
        detail={`${e.batch.courseTitle} · Visiting faculty access ends on ${formatDate(e.endsOn)}, before the batch does`}
        action={{ href: `${base}/products/batches/${e.batch.batchId}`, label: "Assign faculty", icon: "add" }}
      />
    )),
  ];
  if (rows.length === 0) return <p className="text-body text-muted">Nothing needs attention right now.</p>;
  return (
    <Card>
      <AttentionList label="Needs attention">{rows}</AttentionList>
    </Card>
  );
}

/**
 * Home's compact Today list (admin redesign 4.3): up to 5 classes, one action each (Start
 * class while it can start, else the register), then a link to Live classes › Today.
 */
export function TodayList({ uni, base, classes, limit = 5 }: { uni: string; base: string; classes: TodayClass[]; limit?: number }) {
  // What's on and next first; ended classes last.
  const order = { live: 0, open: 1, upcoming: 2, ended: 3 } as const;
  const shown = [...classes].sort((a, b) => order[a.state] - order[b.state] || a.startTime.localeCompare(b.startTime)).slice(0, limit);
  return (
    <div>
      {classes.length === 0 ? (
        <p className="text-body text-muted">No classes today in your batches.</p>
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((s) => {
            const start = s.canStart && !!s.link && s.state !== "ended";
            return (
              <li key={s.key} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="tabular text-meta text-muted">{formatRange(s.startTime, s.endTime)}</span>
                    {(s.state === "live" || s.state === "open") && <StateBadge state={s.state} />}
                  </div>
                  <Link href={registerHref(uni, s.batchId, s.date, s.startTime)} className={cx("block truncate text-body font-medium hover:text-brand", s.state === "ended" && "text-muted")}>
                    {s.courseTitle}, {s.batchName}
                  </Link>
                </div>
                <div className="shrink-0">
                  {start ? (
                    <StartClassButton action={startHref(uni, s.batchId, s.date)} startTime={s.startTime} variant={s.state === "live" ? "gold" : "quiet"} />
                  ) : s.canMark && s.state !== "upcoming" ? (
                    <ActionLink href={registerHref(uni, s.batchId, s.date, s.startTime)} icon={s.live?.lockedAt ? "view" : "check"}>
                      {registerButton(s)}
                    </ActionLink>
                  ) : s.state === "ended" && !s.recorded ? (
                    <Badge tone={statusTone("register", "not_taken").tone}>{statusTone("register", "not_taken").word}</Badge>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ActionLink href={`${base}/live`} className="mt-4" icon="forward">
        {classes.length > shown.length ? `See all ${classes.length} in Live classes` : "Open Live classes"}
      </ActionLink>
    </div>
  );
}
