/**
 * The student's first visit. Someone who signed up on the institute's website arrives in
 * Zinny through its "Go to my classes" button, and before anything else sees who runs their
 * classes here and when the first one is. Then two things: confirm the mobile number with a
 * code, and read and accept how their details are used.
 *
 * This file is the page's own reading: who the student is and what their first class is.
 * The steps themselves are other owners' rules, called by the page's actions: the code is
 * identity's, the consent and the guardian's part for a student under 18 are privacy's, and
 * marking the visit as done is core's (`completeFirstVisit`).
 */
import { and, eq, isNull } from "drizzle-orm";
import { batches, enrolments, orders } from "@/db/schema";
import { firstVisitState, studentTimetable, todayIn, universityLite, withTenant, type Actor } from "@/server/core";
import { addDays, formatTime } from "@/server/lib/dates";
import { firstName } from "@/server/lib/names";
import { connOrders } from "./schema";

export type Welcome = {
  firstName: string;
  studentNo: string;
  institute: string;
  /** The number the institute's website sent, in E.164, if it sent one. */
  contactPhone: string | null;
  /** What the website sent about a parent or guardian, to save typing for a student under 18. */
  guardianName: string | null;
  guardianPhone: string | null;
  /** "Monday, 7 am" and "Physics with Mr Iyer". Null when they have no class yet. */
  firstClass: { when: string; what: string } | null;
  /** They paid and the institute is still choosing their batch. */
  waitingForSeat: boolean;
};

const DAY = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "long" });
const DATE = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });

/** "today", "tomorrow", "Monday" within the week, else "Monday, 7 December". */
function dayWord(date: string, today: string) {
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  const d = new Date(`${date}T12:00:00Z`);
  return date <= addDays(today, 6) ? DAY.format(d) : DATE.format(d);
}

/** What the first visit shows this student, or null when they have no first visit to do. */
export async function welcomeFor(actor: Actor): Promise<Welcome | null> {
  const state = await firstVisitState(actor);
  if (!state?.due) return null;
  const { student } = state;
  const { name: institute, timezone } = await withTenant(actor, (tx) => universityLite(tx));
  const today = todayIn(timezone);
  // Their batch may start months from now: look from today, or from the day their first batch starts.
  const seats = await withTenant(actor, (tx) =>
    tx
      .select({ startDate: batches.startDate, endDate: batches.endDate })
      .from(enrolments)
      .innerJoin(batches, eq(batches.id, enrolments.batchId))
      .where(and(eq(enrolments.universityId, actor.universityId!), eq(enrolments.userId, actor.userId), eq(enrolments.status, "active"))),
  );
  const starts = seats.filter((b) => b.endDate >= today).map((b) => (b.startDate > today ? b.startDate : today)).sort();
  const from = starts[0] ?? today;
  const { sessions } = starts.length ? await studentTimetable(actor, { from, to: addDays(from, 35) }) : { sessions: [] };
  const nowTime = new Date().toLocaleTimeString("en-GB", { timeZone: timezone, hour12: false });
  const next = sessions.find((s) => s.date > today || s.endTime > nowTime);
  const teacher = next ? (next.sectionFaculty?.length ? next.sectionFaculty : next.faculty)[0] : null;
  const waitingForSeat =
    !next &&
    (await withTenant(actor, async (tx) => {
      const [recorded] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.universityId, actor.universityId!), eq(orders.userId, actor.userId), eq(orders.channel, "website"), eq(orders.status, "paid"), isNull(orders.enrolmentId)))
        .limit(1);
      if (recorded) return true;
      const [held] = await tx.select({ id: connOrders.id }).from(connOrders).where(and(eq(connOrders.universityId, actor.universityId!), eq(connOrders.studentId, student.id), isNull(connOrders.orderId))).limit(1);
      return !!held;
    }));
  return {
    firstName: firstName(student.displayName),
    studentNo: student.studentNo,
    institute,
    contactPhone: student.contactPhone,
    guardianName: student.guardianName,
    guardianPhone: student.guardianPhone,
    firstClass: next ? { when: `${dayWord(next.date, today)}, ${formatTime(next.startTime)}`, what: `${next.section ?? next.courseTitle}${teacher ? ` with ${teacher}` : ""}` } : null,
    waitingForSeat,
  };
}
