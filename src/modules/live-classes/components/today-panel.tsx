import Link from "next/link";
import { ActionForm, SubmitButton, type FormAction } from "@/components/forms";
import { formatRange } from "@/components/format";
import { statusTone } from "@/components/status";
import { Badge, ButtonLink, Card, CardTitle, DateField, Field, Input, TimeField, buttonClass, cx, ButtonLabel } from "@/components/ui";
import { can, type Actor } from "@/server/core";
import { markRestPresentAction } from "../actions";
import { registerHref, startHref } from "../links";
import { registerStateOf, type TodayClass } from "../overview";
import { addDays, clockIn, formatTime } from "../time";
import { StateBadge } from "./bits";
import { StartClassButton } from "./client";
import { registerButton } from "./staff";

/**
 * "Today" on the dashboard: every class of the day in the person's reach, each with what
 * they can do to it right here. Take attendance opens the register (everyone starts as
 * present); "Everyone was present" saves it in one click; Cancel and Move change the
 * timetable and tell the students, without leaving the dashboard.
 */
export function TodayPanel({
  uni,
  at,
  actor,
  classes,
  today,
  tz,
  cancelAction,
  moveAction,
  notice,
  bare = false,
  day,
  empty = "No classes today in your batches.",
  from,
  lead,
}: {
  uni: string;
  /** The admin panel's root on this address (hrefs(uni).app("/admin")), for links. Unset: Zinny's form for `uni`. */
  at?: string;
  actor: Actor;
  classes: TodayClass[];
  today: string;
  tz: string;
  cancelAction: FormAction;
  moveAction: FormAction;
  /** What just happened to a class that left the list (cancelled or moved). */
  notice?: string;
  /** Without its own card: the dashboard puts it under a heading in "Today and needs you". */
  bare?: boolean;
  /**
   * All of today's classes, when `classes` is only some of them (Live classes › Today lists
   * Right now, Later today and Ended today apart). A cancel or move takes a batch's whole day,
   * so what it offers is worked out from the whole day, exactly as on the dashboard.
   */
  day?: TodayClass[];
  empty?: string;
  /** The page a cancel or move goes back to with its message: Live classes › Today ("live"), else the dashboard. */
  from?: "live";
  /** The one class on the page that may carry a primary button (leadClass); others' are secondary. Unset: each row its own. */
  lead?: string | null;
}) {
  const all = day ?? classes;
  const body = (
    <>
      {notice && <p className="mb-3 rounded-control bg-brand-soft px-4 py-3 text-body text-brand-strong">{notice}</p>}
      {classes.length === 0 ? (
        <p className="py-2 text-body text-muted">{empty}</p>
      ) : (
        <ul className="divide-y divide-line">
          {classes.map((s) => {
            const locked = !!s.live?.lockedAt;
            const register = registerStateOf(s);
            const reg = register ? statusTone("register", register) : null;
            return (
              <li key={s.key} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="tabular text-meta text-muted">{formatRange(s.startTime, s.endTime)}</span>
                      {s.state !== "upcoming" && <StateBadge state={s.state} />}
                      {s.kind === "extra" && <Badge>Extra class</Badge>}
                      {s.kind === "rescheduled" && <Badge>Moved here</Badge>}
                      {reg ? (
                        <Badge tone={reg.tone}>
                          <span className="sr-only">Register: </span>
                          {reg.word}
                        </Badge>
                      ) : (
                        locked && <Badge>Locked</Badge>
                      )}
                    </div>
                    {/* The class opens its register (its class page, until part 8). */}
                    <Link href={registerHref(at ?? uni, s.batchId, s.date, s.startTime)} className="text-body font-medium hover:text-brand">
                      {s.courseTitle}, {s.batchName}
                    </Link>
                  </div>
                  <div className="tabular shrink-0 text-right text-body">
                    {s.state === "upcoming" || !s.recorded ? (
                      <span className="text-muted">
                        {s.total} student{s.total === 1 ? "" : "s"}
                      </span>
                    ) : (
                      <>
                        <span className="font-medium">{s.present + s.late}</span>
                        <span className="text-muted">
                          {" "}
                          of {s.total} {s.state === "ended" ? "attended" : "joined"}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <ClassActions uni={uni} at={at} actor={actor} s={s} day={all} today={today} tz={tz} cancelAction={cancelAction} moveAction={moveAction} from={from} lead={lead} className="mt-2.5" />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
  if (bare) return body;
  return (
    <Card>
      <CardTitle hint={classes.length ? `${classes.length} class${classes.length === 1 ? "" : "es"}` : undefined}>Today&apos;s classes</CardTitle>
      {body}
    </Card>
  );
}

/**
 * One class's actions, the same wherever the class shows (the dashboard, Live classes › Today's
 * rows and Right now cards): Start class while it can start (gold only while live), the
 * register, Mark everyone present, and Cancel or Move while none of the batch's classes that
 * day has ended. `day` is all of today's classes: a cancel or move takes the batch's whole day.
 */
export function ClassActions({
  uni,
  at,
  actor,
  s,
  day,
  today,
  tz,
  cancelAction,
  moveAction,
  from,
  lead,
  className,
}: {
  uni: string;
  /** See TodayPanel. */
  at?: string;
  actor: Actor;
  s: TodayClass;
  day: TodayClass[];
  today: string;
  tz: string;
  cancelAction: FormAction;
  moveAction: FormAction;
  from?: "live";
  /** See TodayPanel: the page's one class with a primary button. Unset: this row decides alone. */
  lead?: string | null;
  className?: string;
}) {
  const target = { universityId: actor.universityId!, departmentIds: [s.departmentId], batchIds: [s.batchId] };
  // A cancel or move takes all of the batch's usual classes that day, and a class that has
  // ended stays as it is (the service refuses it too), so none of them may be over.
  const dayClasses = day.filter((c) => c.batchId === s.batchId && c.kind === "regular");
  const canEdit = can(actor, "batch.update", target) && s.kind === "regular" && dayClasses.every((c) => c.state !== "ended");
  const several = dayClasses.length > 1;
  const times = dayClasses.map((c) => formatTime(c.startTime)).join(" and ");
  const both = dayClasses.length === 2 ? "both" : "all";
  const locked = !!s.live?.lockedAt;
  const markable = s.canMark && s.state !== "upcoming" && !locked;
  const fresh = markable && s.entries.every((e) => !e.status);
  // One primary per row: Start class while the class can be started, else the register. With
  // `lead`, one per page: only the lead class's; the rest are secondary.
  const startFirst = s.canStart && !!s.link && s.state !== "ended";
  const mayLead = lead === undefined || lead === s.key;
  const showStart = s.canStart && !!s.link;
  const showRegister = s.canMark && s.state !== "upcoming";
  const opens = s.canMark && s.state === "upcoming";
  // Nothing this person can do to the class: no empty bar.
  if (!showStart && !showRegister && !opens && !canEdit) return null;
  const hidden = (
    <>
      <input type="hidden" name="uni" value={uni} />
      <input type="hidden" name="batchId" value={s.batchId} />
      <input type="hidden" name="date" value={s.date} />
      <input type="hidden" name="start" value={s.startTime} />
      <input type="hidden" name="label" value={`${s.courseTitle}, ${s.batchName}`} />
      {from && <input type="hidden" name="from" value={from} />}
      {several && <input type="hidden" name="times" value={times} />}
    </>
  );
  return (
    <div className={cx("flex flex-wrap items-center gap-x-5 gap-y-1", className)} data-class-actions={s.key}>
      {showStart && (
        // Gold only while the class is live (6.3); otherwise the row's primary, or quiet beside it.
        <StartClassButton action={startHref(at ?? uni, s.batchId, s.date)} startTime={s.startTime} variant={startFirst ? (s.state === "live" ? "gold" : mayLead ? "primary" : "secondary") : "quiet"} />
      )}
      {showRegister && (
        <ButtonLink href={registerHref(at ?? uni, s.batchId, s.date, s.startTime)} variant={startFirst ? "quiet" : fresh && mayLead ? "primary" : "secondary"} size="sm" icon={locked ? "view" : "check"}>
          {registerButton(s)}
        </ButtonLink>
      )}
      {/* Kept mounted once marked, so "8 students marked present" stays after the refresh. */}
      {markable && (
        <ActionForm action={markRestPresentAction} resetOnSuccess={false} className={fresh ? undefined : "contents"}>
          {hidden}
          {fresh && (
            <SubmitButton size="sm" variant="quiet" pendingText="Saving…">
              Mark everyone present
            </SubmitButton>
          )}
        </ActionForm>
      )}
      {opens && <span className="text-meta text-muted">Attendance opens at {clockIn(s.window.opensAt, tz)}</span>}
      {canEdit && (
        <ActionForm
          action={cancelAction}
          resetOnSuccess={false}
          confirm={
            several
              ? `Cancel ${both} of today's classes of ${s.courseTitle}, ${s.batchName} (${times})? A cancel takes the whole day. Its students are told straight away.`
              : `Cancel ${s.courseTitle}, ${s.batchName} at ${formatTime(s.startTime)} today? Its students are told straight away.`
          }
        >
          {hidden}
          <SubmitButton size="sm" variant="quiet" pendingText="Cancelling…">
            {several ? `Cancel ${both} classes` : "Cancel class"}
          </SubmitButton>
        </ActionForm>
      )}
      {canEdit && (
        <details className="group w-full sm:w-auto">
          <summary className={cx(buttonClass("quiet", "sm"), "cursor-pointer list-none")}>
            <ButtonLabel>{several ? `Move ${both} classes` : "Move class"}</ButtonLabel>
          </summary>
          <ActionForm action={moveAction} resetOnSuccess={false} className="mt-3 grid grid-cols-1 gap-3 rounded-control bg-canvas p-4 sm:grid-cols-3">
            {hidden}
            {several && <p className="text-meta text-muted sm:col-span-3">Today&apos;s classes at {times} move together, as one class at the new time.</p>}
            <Field label="New day">
              <DateField name="newDate" defaultValue={addDays(today, 1)} min={today} required />
            </Field>
            <Field label="From">
              <TimeField name="startTime" defaultValue={s.startTime} required />
            </Field>
            <Field label="To">
              <TimeField name="endTime" defaultValue={s.endTime} required />
            </Field>
            <div className="sm:col-span-3">
              <Field label="Note for students (optional)">
                <Input name="note" maxLength={200} placeholder="Teacher is unwell" />
              </Field>
            </div>
            <div className="sm:col-span-3">
              <SubmitButton size="sm" pendingText="Moving…">
                {several ? `Move ${both} classes and tell students` : "Move class and tell students"}
              </SubmitButton>
            </div>
          </ActionForm>
        </details>
      )}
    </div>
  );
}

/**
 * The one class on a page of today's classes that keeps a primary button (at most one primary
 * per view): a class that can start now and isn't live yet (Start class; a live one is gold),
 * else a class whose register nobody has touched, live first, then the one that ended first.
 * Null when no class has a primary action.
 */
export function leadClass(day: TodayClass[]): string | null {
  const order = { live: 0, open: 1, upcoming: 2, ended: 3 } as const;
  const sorted = [...day].sort((a, b) => order[a.state] - order[b.state] || a.startTime.localeCompare(b.startTime));
  const startable = sorted.find((s) => s.canStart && !!s.link && s.state !== "ended" && s.state !== "live");
  if (startable) return startable.key;
  const fresh = sorted.find(
    (s) => !(s.canStart && !!s.link && s.state !== "ended") && s.canMark && s.state !== "upcoming" && !s.live?.lockedAt && s.entries.every((e) => !e.status),
  );
  return fresh?.key ?? null;
}
