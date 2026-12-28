/**
 * Live classes › Today (admin redesign 4.4, part 6) and Home's compact Today list. Server
 * components: the actions are the dashboard's own (TodayPanel, StartClassButton), so a class
 * behaves the same wherever it shows.
 */
import Link from "next/link";
import { AttentionList, AttentionRow } from "@/components/attention-row";
import type { FormAction } from "@/components/forms";
import { DEFAULT_TIME_ZONE, formatDate, formatRange, todayIn } from "@/components/format";
import { statusTone } from "@/components/status";
import { ActionIcon, ActionLink, Badge, Card, cx } from "@/components/ui";
import { can, type Actor, type InstituteBatch, type TeacherClash } from "@/server/core";
import { attendanceHref, registerHref, startHref, workspaceHref } from "../links";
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
  at,
  actor,
  classes,
  day,
  today,
  tz,
  cancelAction,
  moveAction,
  lead,
}: {
  uni: string;
  /** The admin panel's root on this address, for links. */
  at?: string;
  actor: Actor;
  classes: TodayClass[];
  day: TodayClass[];
  today: string;
  tz: string;
  cancelAction: FormAction;
  moveAction: FormAction;
  /** The page's one class with a primary button (leadClass). */
  lead?: string | null;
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
                <Link href={registerHref(at ?? uni, s.batchId, s.date, s.startTime)} className="block truncate text-lead font-medium text-ink hover:text-brand">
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
              <ClassActions uni={uni} at={at} actor={actor} s={s} day={day} today={today} tz={tz} cancelAction={cancelAction} moveAction={moveAction} from="live" lead={lead} className="mt-auto border-t border-line pt-3" />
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
  at,
  actor,
  classes,
  day,
  today,
  tz,
  cancelAction,
  moveAction,
  empty,
  notice,
  lead,
}: {
  uni: string;
  /** The admin panel's root on this address, for links. */
  at?: string;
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
  /** The page's one class with a primary button (leadClass). */
  lead?: string | null;
}) {
  return (
    <Card>
      <TodayPanel uni={uni} at={at} actor={actor} classes={classes} day={day} today={today} tz={tz} cancelAction={cancelAction} moveAction={moveAction} empty={empty} notice={notice} from="live" lead={lead} bare />
    </Card>
  );
}

/**
 * A running or upcoming batch about to have nobody to teach it: no current teacher at all
 * (`endsOn` null), or every teacher's access ending within 14 days, before the batch does
 * (visiting faculty).
 */
export type EndingAccess = { batch: InstituteBatch; endsOn: string | null };

/**
 * Batches with no teacher now, or about to lose their last one: every teacher's access ends
 * within `days`, before the batch ends. `endsOn` is the last day of access in `timeZone`, the
 * institute's, like `today` and the batch's own dates.
 */
export function endingAccess(batches: InstituteBatch[], today: string, now = new Date(), days = 14, timeZone: string = DEFAULT_TIME_ZONE): EndingAccess[] {
  const horizon = now.getTime() + days * 86_400_000;
  const out: EndingAccess[] = [];
  for (const b of batches) {
    if (b.phase === "ended") continue;
    if (b.teachers.length === 0) {
      out.push({ batch: b, endsOn: null });
      continue;
    }
    if (b.teachers.some((t) => !t.endsAt || t.endsAt.getTime() > horizon)) continue;
    const last = new Date(Math.max(...b.teachers.map((t) => t.endsAt!.getTime())));
    const endsOn = todayIn(timeZone, last);
    if (b.endDate < endsOn || endsOn < today) continue;
    out.push({ batch: b, endsOn });
  }
  return out;
}

/** What the person may do to a batch from Needs attention: change it (assign faculty, its link), or only a class's own link. */
export type AttentionPowers = { updates: (batchId: string) => boolean; setsClassLinks: (batchId: string) => boolean };

/** AttentionPowers from the person's actions on each batch (`batch.update`, `live.manage`), by its department and id. */
export function attentionPowers(actor: Actor, batches: Pick<InstituteBatch, "batchId" | "departmentId">[]): AttentionPowers {
  const dept = new Map(batches.map((b) => [b.batchId, b.departmentId]));
  const target = (batchId: string) => ({ universityId: actor.universityId!, departmentIds: dept.has(batchId) ? [dept.get(batchId)!] : [], batchIds: [batchId] });
  return { updates: (id) => can(actor, "batch.update", target(id)), setsClassLinks: (id) => can(actor, "live.manage", target(id)) };
}

/**
 * Needs attention: registers not locked, classes with no link, recordings missing, teachers'
 * access ending and students below the threshold. Each row starts with its count and opens the
 * first thing to fix.
 */
export function NeedsAttention({
  base,
  items,
  ending,
  threshold,
  powers,
  clashes = [],
}: {
  uni: string;
  /** The admin panel's root on this address (hrefs(uni).app("/admin")). */
  base: string;
  items: AttentionItem[];
  ending: EndingAccess[];
  threshold: number;
  /** Each row offers only what the person can do; otherwise it opens the batch. */
  powers: AttentionPowers;
  /** Teachers booked in two classes at once (teacherClashes): a warning, never a refusal. */
  clashes?: TeacherClash[];
}) {
  const batchHref = (batchId: string) => workspaceHref(base, batchId);
  const uni = base;
  const openBatch = (batchId: string) => ({ href: batchHref(batchId), label: "Open the batch", icon: "forward" as const });
  const rows = [
    ...items.map((it) => {
      const detail = batchesLine(it.batches);
      const at = it.first.date && it.first.startTime ? registerHref(uni, it.first.batchId, it.first.date, it.first.startTime) : null;
      switch (it.kind) {
        case "unlocked":
          return (
            <AttentionRow
              stack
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
              stack
              key="no_link"
              tone="warn"
              icon={<ActionIcon name="open" />}
              title={`${plural(it.count, "class", "classes")} with no link`}
              detail={`In the next 7 days · ${detail}`}
              action={
                // The batch's link, for people who change the batch; a teacher sets the class's own link on its register.
                powers.updates(it.first.batchId)
                  ? { href: `${workspaceHref(base, it.first.batchId, "settings")}#batch-link`, label: "Set a link", icon: "edit" }
                  : at && powers.setsClassLinks(it.first.batchId)
                    ? { href: `${at}#class-links`, label: "Set a link", icon: "edit" }
                    : openBatch(it.first.batchId)
              }
            />
          );
        case "no_recording":
          return (
            <AttentionRow
              stack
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
              stack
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
        stack
        key={`ending-${e.batch.batchId}`}
        tone="warn"
        icon={<ActionIcon name="key" />}
        title={e.endsOn ? `${e.batch.name} needs a new teacher` : `${e.batch.name} has no teacher`}
        detail={
          e.endsOn
            ? `${e.batch.courseTitle} · Visiting faculty access ends on ${formatDate(e.endsOn)}, before the batch does`
            : `${e.batch.courseTitle} · ${e.batch.phase === "running" ? "Running" : `Starts on ${formatDate(e.batch.startDate)}`} with nobody to teach it`
        }
        action={powers.updates(e.batch.batchId) ? { href: `${workspaceHref(base, e.batch.batchId, "settings")}#teachers`, label: "Assign faculty", icon: "add" } : openBatch(e.batch.batchId)}
      />
    )),
    ...clashes.map((c) => (
      <AttentionRow
        stack
        key={`teacher-${c.userId}-${c.batches[0].batchId}-${c.batches[1].batchId}`}
        tone="warn"
        icon={<ActionIcon name="extend" />}
        title={`${c.name} is booked in two classes at once`}
        detail={`${c.batches[0].label} and ${c.batches[1].label} · ${c.clashes
          .slice(0, 2)
          .map((x) => x.when)
          .join("; ")}${c.clashes.length > 2 ? ` and ${c.clashes.length - 2} more` : ""}`}
        action={
          powers.updates(c.batches[1].batchId)
            ? { href: `${workspaceHref(base, c.batches[1].batchId, "settings")}#teachers`, label: "Change a teacher", icon: "edit" }
            : powers.updates(c.batches[0].batchId)
              ? { href: `${workspaceHref(base, c.batches[0].batchId, "settings")}#teachers`, label: "Change a teacher", icon: "edit" }
              : openBatch(c.batches[0].batchId)
        }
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
export function TodayList({ base, classes, limit = 5 }: { uni: string; base: string; classes: TodayClass[]; limit?: number }) {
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
                  <Link href={registerHref(base, s.batchId, s.date, s.startTime)} className={cx("block truncate text-body font-medium hover:text-brand", s.state === "ended" && "text-muted")}>
                    {s.courseTitle}, {s.batchName}
                  </Link>
                </div>
                <div className="shrink-0">
                  {start ? (
                    <StartClassButton action={startHref(base, s.batchId, s.date)} startTime={s.startTime} variant={s.state === "live" ? "gold" : "quiet"} />
                  ) : s.canMark && s.state !== "upcoming" ? (
                    <ActionLink href={registerHref(base, s.batchId, s.date, s.startTime)} icon={s.live?.lockedAt ? "view" : "check"}>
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
