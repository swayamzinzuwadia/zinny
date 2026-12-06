/**
 * Staff screens inside core pages: the batch workspace's Attendance section (its Overview).
 * The course page's Live classes tab went in the admin redesign (part 8): a course's batches
 * open their workspaces in Live classes. Desktop and tablet.
 */
import Link from "next/link";
import type { BatchSectionProps } from "@/contracts/module";
import { Badge, buttonClass, Card, CardTitle, ActionLink } from "@/components/ui";
import { attendanceHref, registerHref, startHref } from "../links";
import { batchAttendance, type TodayClass } from "../overview";
import { formatTime, relativeDay, startable } from "../time";
import { Pct, PctBar, classStatus } from "./bits";
import { StartClassButton } from "./client";

/* ─────────────── Batch page section ─────────────── */

export async function BatchAttendanceSection({ href, actor, batch }: BatchSectionProps) {
  const at = href("/admin");
  const data = await batchAttendance(actor, batch.id);
  const below = data.students.filter((s) => s.below && s.current);
  const recent = data.past.slice(0, 5);
  const today = data.upcoming.find((s) => s.date === data.today) ?? data.past.find((s) => s.date === data.today && s.state === "live");
  return (
    <Card>
      <CardTitle hint={`Minimum ${data.threshold}%`}>Attendance</CardTitle>
      <div className="grid grid-cols-1 gap-5 2xl:grid-cols-[220px_1fr]">
        {data.overall === null ? (
          <div className="h-fit rounded-2xl bg-canvas px-4 py-4">
            <div className="text-body font-medium">No attendance yet</div>
            <div className="mt-1 text-meta text-muted">Numbers appear once classes are started or joined here.</div>
          </div>
        ) : (
          <div>
            <div className="text-meta text-muted">Across {data.recordedClasses} class{data.recordedClasses === 1 ? "" : "es"}</div>
            <div className="mt-1 text-display font-semibold leading-none">
              <Pct value={data.overall} threshold={data.threshold} />
            </div>
            <div className="mt-3">
              <PctBar value={data.overall} threshold={data.threshold} />
            </div>
            <div className="mt-3 text-meta">
              {below.length ? (
                <span className="font-medium text-warn">
                  {below.length} student{below.length === 1 ? "" : "s"} below {data.threshold}%
                </span>
              ) : (
                <span className="text-muted">Everyone is at or above {data.threshold}%.</span>
              )}
            </div>
          </div>
        )}
        <div className="min-w-0">
          {today && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gold-soft px-4 py-3 text-body">
              <span>
                <span className="font-medium">Today, {formatTime(today.startTime)}</span>{" "}
                <span className="text-gold-strong">
                  {today.state === "upcoming" ? `${classStatus(today.state).word}.` : `${classStatus(today.state).word}. ${today.present + today.late} of ${today.total} joined.`}
                </span>
              </span>
              <span className="flex items-center gap-2">
                {data.canManage && startable(today) && <StartClassButton action={startHref(at, batch.id, today.date)} startTime={today.startTime} />}
                <Link className={buttonClass("secondary", "sm")} href={registerHref(at, batch.id, today.date, today.startTime)}>
                  Open register
                </Link>
              </span>
            </div>
          )}
          {recent.length === 0 ? (
            <p className="text-body text-muted">No classes held yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {recent.map((s) => (
                <li key={s.key} className="flex items-center gap-4 py-2.5 text-body">
                  <Link href={registerHref(at, batch.id, s.date, s.startTime)} className="min-w-0 flex-1 hover:text-brand">
                    {relativeDay(s.date, data.today)}, {formatTime(s.startTime)}
                  </Link>
                  <span className="w-28 shrink-0">
                    {s.counts ? (
                      <PctBar value={s.percent} threshold={data.threshold} />
                    ) : s.state === "live" ? (
                      <span className="text-caption text-gold-strong">{classStatus("live").word}</span>
                    ) : (
                      <span className="text-caption text-muted">Not recorded</span>
                    )}
                  </span>
                  <span className="tabular w-12 shrink-0 text-right text-meta text-muted">
                    {s.counts ? `${s.present + s.late}/${s.total}` : ""}
                  </span>
                  {s.live?.lockedAt && <Badge>Locked</Badge>}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3">
            <ActionLink href={attendanceHref(at, batch.id)} icon="view">
              See every class and student
            </ActionLink>
          </div>
        </div>
      </div>
    </Card>
  );
}

/* ─────────────── Registers ─────────────── */

/** Locked: read it. Has marks or joins: change them. Nothing yet: take it. */
export function registerButton(s: TodayClass) {
  if (s.live?.lockedAt) return "View register";
  return s.entries.some((e) => e.row) ? "Edit attendance" : "Take attendance";
}
