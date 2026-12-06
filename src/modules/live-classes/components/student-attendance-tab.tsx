import { Card, CardTitle, Empty } from "@/components/ui";
import type { StudentTabProps } from "@/contracts/module";
import { formatDate, todayIn } from "@/server/lib/dates";
import { recentClasses, type ClassDot } from "../students";
import { ClassDots } from "./class-dots";

/** "One late on 14 Nov. One absent on 24 Nov." */
function attendanceLine(dots: ClassDot[]) {
  if (dots.length === 0) return "No classes yet.";
  const about = (status: "late" | "absent") => {
    const hits = dots.filter((d) => d.status === status);
    if (hits.length === 0) return "";
    const last = formatDate(hits[hits.length - 1].date, { year: false });
    return hits.length === 1 ? `One ${status} on ${last}.` : `${hits.length} ${status}, the last on ${last}.`;
  };
  return [about("late"), about("absent")].filter(Boolean).join(" ") || "Present at every class.";
}

/**
 * The student page's Attendance tab (adminStudentTabs.attendance, admin redesign 4.5): the last 24
 * classes that count, across the batches the viewer's attendance.view reaches, oldest first, then
 * each class with its batch.
 */
export async function StudentAttendanceTab({ actor, student, university }: StudentTabProps) {
  const dots = (await recentClasses(actor, [student.userId], 24)).get(student.userId) ?? [];
  if (dots.length === 0) return <Empty title="No classes yet">Their classes show here once a register is taken in a batch they are in.</Empty>;
  const today = todayIn(university.timezone);
  const present = dots.filter((d) => d.status !== "absent").length;
  return (
    <div className="space-y-6">
      <Card>
        <CardTitle hint={<span className="tabular-nums text-ink">{`${present} of ${dots.length} attended`}</span>}>Last {dots.length} classes</CardTitle>
        <ClassDots dots={dots} size="md" />
        <p className="mt-3 text-body text-muted">{attendanceLine(dots)}</p>
      </Card>
      <Card className="py-2">
        <ol className="divide-y divide-line">
          {[...dots].reverse().map((d) => (
            <li key={`${d.date}-${d.startTime}-${d.batchName}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-body">
              <span className="min-w-0 truncate">
                {d.courseTitle} <span className="text-muted">· {d.batchName}</span>
              </span>
              <span className="flex items-center gap-3">
                <span className="text-meta text-muted tabular-nums">{d.date === today ? "Today" : formatDate(d.date, { year: false })}</span>
                <span className={d.status === "absent" ? "text-danger" : d.status === "late" ? "text-warn" : "text-brand-strong"}>{d.status === "present" ? "Present" : d.status === "late" ? "Late" : "Absent"}</span>
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
