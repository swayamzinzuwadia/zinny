/**
 * Demo data: the Demo Institute's website is connected and has been sending students.
 *
 * Three website courses: one matched to a batch that has room (a student is placed, one paid
 * the wrong amount), one matched to a batch that is full, and one nobody has matched yet.
 * Together with the two website orders the core seed leaves waiting, Arrivals shows every
 * reason a student can wait for. Everything goes through the same services the API uses.
 */
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { SeedContext } from "@/contracts/module";
import { students, users } from "@/db/schema";
import { completeFirstVisit, createApiKey, firstVisitState, withTenant } from "@/server/core";
import { chooseForCourse } from "./courses";
import { sendOrder } from "./orders";
import { connCourses, connEvents } from "./schema";
import { sendStudent } from "./students";

const MIN = 60_000;

export async function seed(ctx: SeedContext) {
  const sys = ctx.systemActor;
  const already = await withTenant(sys, (tx) => tx.select({ id: connCourses.id }).from(connCourses).where(eq(connCourses.universityId, ctx.universityId)).limit(1));
  if (already.length) return;

  // The demo students who already have a website ID (the core seed gives a few of them one)
  // sign in with their demo passwords, so their first visit counts as done. Otherwise the
  // demo's main learner would meet the first visit instead of her classes.
  const veterans = await withTenant(sys, (tx) =>
    tx
      .select({ email: users.email })
      .from(students)
      .innerJoin(users, eq(users.id, students.userId))
      .where(and(eq(students.universityId, ctx.universityId), isNotNull(students.sourceRef), isNull(students.welcomedAt), isNotNull(users.passwordHash))),
  );
  for (const { email } of veterans) {
    const me = await ctx.actorFor(email);
    if ((await firstVisitState(me))?.due) await completeFirstVisit(me);
  }

  const admin = await ctx.actorFor("asha@demo.edu");
  // The key itself is thrown away: the page only ever shows how it starts.
  await createApiKey(admin, { name: "Institute website", mode: "live" });

  const now = Date.now();
  const student = (ref: string, name: string, mobile: string, extra: Record<string, unknown> = {}) =>
    sendStudent(sys, ref, { name, email: `${name.toLowerCase().replace(/\s+/g, ".")}@example.com`, mobile, city: "Mumbai", ...extra });
  const heardAt: [ref: string, at: Date][] = [];
  const order = (ref: string, studentRef: string, course: { id: string; name: string }, rupees: number, minutesAgo: number) => {
    heardAt.push([ref, new Date(now - minutesAgo * MIN)]);
    return sendOrder(sys, ref, { studentRef, courseId: course.id, courseName: course.name, amountPaise: rupees * 100, paymentRef: `pay_${ref.replace(/\W/g, "")}`, paidAt: new Date(now - minutesAgo * MIN) });
  };
  const rowId = async (externalId: string) => {
    const rows = await withTenant(sys, (tx) => tx.select({ id: connCourses.id, externalId: connCourses.externalId }).from(connCourses).where(eq(connCourses.universityId, ctx.universityId)));
    return rows.find((r) => r.externalId === externalId)!.id;
  };

  const marketing = { id: "305", name: "Digital Marketing (Saturday)" };
  const analytics = { id: "218", name: "Data Analytics (Weekend)" };
  const foundation = { id: "412", name: "Foundation, Class 10" };

  // Digital Marketing: the first buyer arrives before anyone has matched the course.
  await student("1038", "Pooja Desai", "9820011038", { guardianName: "Hemant Desai", school: "R. N. Podar School" });
  await order("WC-20502", "1038", marketing, 8_000, 3 * 24 * 60);
  const saturday = ctx.ids.batches["Digital Marketing / Saturday intensive"];
  if (saturday) await chooseForCourse(admin, await rowId(marketing.id), { batchId: saturday });
  // From then on: the exact fee is placed by rule, another amount waits.
  await student("1041", "Ananya Iyer", "9820011041", { extra: { board: "CBSE", class: 12 } });
  await order("WC-20517", "1041", marketing, 8_000, 26 * 60);
  await student("1043", "Vikram Nair", "9820011043");
  await order("WC-20533", "1043", marketing, 9_000, 62);

  // Data Analytics: matched to the Weekend batch, which is full.
  await student("1044", "Fatima Khan", "9820011044", { guardianName: "Imran Khan" });
  await order("WC-20536", "1044", analytics, 12_000, 20 * 60);
  const weekend = ctx.ids.batches["Data Analytics / Weekend"];
  if (weekend) await chooseForCourse(admin, await rowId(analytics.id), { batchId: weekend });

  // A course the institute's website started selling yesterday.
  await student("1047", "Dev Patel", "9820011047");
  await order("WC-20541", "1047", foundation, 9_500, 22);

  // Someone who signed up and hasn't bought yet.
  await student("1049", "Kabir Jain", "9820011049");
  heardAt.push(["1049", new Date(now - 27 * 60 * MIN)]);

  // The sentences read as if each arrived when it was paid, not all at the moment of seeding.
  await withTenant(sys, async (tx) => {
    for (const [ref, at] of heardAt) {
      await tx.update(connEvents).set({ createdAt: at }).where(and(eq(connEvents.universityId, ctx.universityId), sql`${connEvents.payload}->>'ref' = ${ref}`));
    }
  });
}
