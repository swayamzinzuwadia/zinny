/**
 * Changes to a batch's classes (session overrides): the latest cancel or move of a class is the
 * one that stands, extra classes stand side by side, a change can be taken back, and nothing
 * depends on the order the database returns rows in.
 */
import { afterAll, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, notifications, sessionOverrides } from "@/db/schema";
import { systemActorFor } from "@/server/actor";
import { withTenant } from "@/server/core";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { addSessionOverride, listSessionChanges, removeSessionChange, scheduledBatches } from "@/server/services/batches";
import { addStudentToBatch } from "@/server/services/enrolment";
import { batchTimetable, expandSessions, latestOverrides } from "@/server/services/schedule";
import { person, setupCourse } from "../fixtures";

afterAll(() => closeDb());

// The fixture batch: Mon to Fri, 9 to 11 am, from Mon 4 Nov 2030.
const MON = "2030-11-04";
const WED = "2030-11-06";
const THU = "2030-11-07";
const WEEK = { from: "2030-11-04", to: "2030-11-10" };

type Shop = Awaited<ReturnType<typeof setupCourse>>;
let n = 0;

async function shop() {
  const s = await setupCourse({ name: `Changes ${++n}` });
  const student = await person(`Changes Student ${n}`, "student", { universityId: s.uni.id });
  await addStudentToBatch(s.hod, { batchId: s.batch.id, email: student.user.email });
  return { ...s, studentUserId: student.user.id };
}

/** The batch as every screen reads it, and its classes in the first week. */
async function read(s: Shop) {
  const sys = systemActorFor(s.uni.id);
  const [b] = await withTenant(sys, (tx) => scheduledBatches(tx, [s.batch.id]));
  const week = expandSessions([b], WEEK.from, WEEK.to).map((x) => `${x.date} ${x.startTime.slice(0, 5)} ${x.kind}`);
  const offDays = batchTimetable(b, [], []).offDays.map((d) => `${d.date} ${d.kind}${d.movedTo ? ` ${d.movedTo}` : ""}`);
  return { week, offDays };
}

const lastAudit = async (action: string) => (await systemDb().select().from(auditLog).where(eq(auditLog.action, action)).orderBy(desc(auditLog.at)).limit(1))[0];
const move = (to: string, start = "14:00", end = "16:00") => ({ date: MON, kind: "rescheduled" as const, newDate: to, startTime: start, endTime: end });

describe("the latest change to a class", () => {
  it("moved twice, shows only where it was moved last", async () => {
    const s = await shop();
    await addSessionOverride(s.hod, s.batch.id, move(WED));
    await addSessionOverride(s.hod, s.batch.id, move(THU));
    const { week, offDays } = await read(s);
    expect(week.filter((x) => x.includes("rescheduled"))).toEqual([`${THU} 14:00 rescheduled`]);
    expect(week.some((x) => x.startsWith(MON))).toBe(false);
    expect(offDays).toEqual([`${MON} moved ${THU}`]);
    // Stored: one change for Monday's class.
    expect(await systemDb().select().from(sessionOverrides).where(eq(sessionOverrides.batchId, s.batch.id))).toHaveLength(1);
    expect((await lastAudit("batch.override")).data).toMatchObject({ newDate: THU, replaced: [expect.objectContaining({ newDate: WED })] });
    // Students hear the class's new state, and that it replaces the earlier change.
    const [last] = await systemDb().select().from(notifications).where(and(eq(notifications.userId, s.studentUserId), eq(notifications.kind, "timetable.changed"))).orderBy(desc(notifications.createdAt)).limit(1);
    expect(last.title).toContain("moved to Thu");
    expect(last.body).toContain("replaces the earlier change");
  });

  it("cancelled then moved is moved; moved then cancelled is cancelled", async () => {
    const a = await shop();
    await addSessionOverride(a.hod, a.batch.id, { date: MON, kind: "cancelled" });
    await addSessionOverride(a.hod, a.batch.id, move(WED));
    expect((await read(a)).offDays).toEqual([`${MON} moved ${WED}`]);
    expect((await read(a)).week).toContain(`${WED} 14:00 rescheduled`);

    const b = await shop();
    await addSessionOverride(b.hod, b.batch.id, move(WED));
    await addSessionOverride(b.hod, b.batch.id, { date: MON, kind: "cancelled" });
    const { week, offDays } = await read(b);
    expect(offDays).toEqual([`${MON} cancelled`]);
    expect(week.some((x) => x.includes("rescheduled"))).toBe(false);
  });

  it("leaves extra classes alone, on the same date too", async () => {
    const s = await shop();
    await addSessionOverride(s.hod, s.batch.id, { date: MON, kind: "extra", startTime: "15:00", endTime: "16:00" });
    await addSessionOverride(s.hod, s.batch.id, { date: MON, kind: "extra", startTime: "17:00", endTime: "18:00" });
    await addSessionOverride(s.hod, s.batch.id, { date: MON, kind: "cancelled" });
    const { week } = await read(s);
    expect(week.filter((x) => x.startsWith(MON))).toEqual([`${MON} 15:00 extra`, `${MON} 17:00 extra`]);
  });

  it("is the one that counts for changes stored before this rule, whatever order they come back in", () => {
    const at = (m: number) => new Date(Date.UTC(2030, 10, 1, 0, m));
    const rows = [
      { id: "b", batchId: "x", date: MON, kind: "rescheduled", createdAt: at(5) },
      { id: "e", batchId: "x", date: MON, kind: "extra", createdAt: at(1) },
      { id: "a", batchId: "x", date: MON, kind: "rescheduled", createdAt: at(1) },
      { id: "c", batchId: "y", date: MON, kind: "cancelled", createdAt: at(0) },
    ];
    const pick = (r: typeof rows) => latestOverrides(r).map((o) => o.id);
    expect(pick(rows)).toEqual(["e", "b", "c"]);
    expect(pick([...rows].reverse())).toEqual(["e", "b", "c"]);
  });

  it("two saves at once leave one change standing", async () => {
    const s = await shop();
    await Promise.all([addSessionOverride(s.hod, s.batch.id, move(WED)), addSessionOverride(s.hod, s.batch.id, move(THU))]);
    const stored = await systemDb().select().from(sessionOverrides).where(eq(sessionOverrides.batchId, s.batch.id));
    expect(stored).toHaveLength(1);
    expect((await read(s)).week.filter((x) => x.includes("rescheduled"))).toHaveLength(1);
  });
});

describe("taking a change back", () => {
  it("puts the class back as usual, or takes the extra class off, and tells students", async () => {
    const s = await shop();
    await addSessionOverride(s.hod, s.batch.id, move(WED));
    await addSessionOverride(s.hod, s.batch.id, { date: THU, kind: "extra", startTime: "15:00", endTime: "16:00" });
    const changes = await listSessionChanges(s.hod, s.batch.id);
    expect(changes.map((c) => [c.date, c.kind])).toEqual([
      [MON, "rescheduled"],
      [THU, "extra"],
    ]);
    await removeSessionChange(s.hod, s.batch.id, changes[0].id);
    const back = await read(s);
    expect(back.week).toContain(`${MON} 09:00 regular`);
    expect(back.offDays).toEqual([]);
    expect((await lastAudit("batch.override_remove")).data).toMatchObject({ removed: [expect.objectContaining({ kind: "rescheduled", newDate: WED })] });
    await removeSessionChange(s.admin, s.batch.id, changes[1].id);
    expect((await read(s)).week.some((x) => x.includes("extra"))).toBe(false);
    const told = await systemDb().select().from(notifications).where(and(eq(notifications.userId, s.studentUserId), eq(notifications.kind, "timetable.changed")));
    expect(told.map((x) => x.title)).toEqual(expect.arrayContaining([expect.stringContaining("is back on as usual"), expect.stringContaining("the extra class on")]));
    // Already gone, or not a change of this batch: not found.
    await expect(removeSessionChange(s.hod, s.batch.id, changes[0].id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(removeSessionChange(s.hod, s.batch.id, "not-an-id")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("is for people who may change the batch, at its institute", async () => {
    const s = await shop();
    const o = await addSessionOverride(s.hod, s.batch.id, move(WED));
    const student = await s.student("Changes Nosy");
    const faculty = await (await person("Changes Visiting", "visiting_faculty", { batchId: s.batch.id, universityId: s.uni.id })).actor();
    for (const who of [student, faculty]) {
      await expect(removeSessionChange(who, s.batch.id, o.id)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(listSessionChanges(who, s.batch.id)).rejects.toBeInstanceOf(ForbiddenError);
    }
    const other = await setupCourse({ name: "Changes Elsewhere" });
    await expect(removeSessionChange(other.admin, s.batch.id, o.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(listSessionChanges(other.admin, s.batch.id)).rejects.toBeInstanceOf(NotFoundError);
    // Another batch's change can't be taken back through this batch.
    await expect(removeSessionChange(other.hod, other.batch.id, o.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await systemDb().select().from(sessionOverrides).where(eq(sessionOverrides.id, o.id))).toHaveLength(1);
  });
});
