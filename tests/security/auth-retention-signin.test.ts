/**
 * The retention notice tells a flagged learner "Sign in to keep it". Signing in must then
 * count as activity, or the daily job anonymises the account anyway, 48 hours later. The
 * sign-in action is driven the way the login page does it, so the test covers the wiring too.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, roleAssignments, users } from "@/db/schema";
import { systemActorFor } from "@/server/actor";
import { hashPassword } from "@/server/auth/passwords";
import { listRetentionFlags, retentionSweep, saveRetentionSettings } from "@/modules/privacy/services/retention";
import { instituteWithStudent } from "../privacy/helpers";

const browser = vi.hoisted(() => {
  const values = new Map<string, string>();
  return {
    jar: {
      get: (name: string) => (values.has(name) ? { value: values.get(name)! } : undefined),
      set: (name: string, value: string) => void values.set(name, value),
      delete: (name: string) => void values.delete(name),
    },
  };
});
vi.mock("next/headers", () => ({
  cookies: async () => browser.jar,
  headers: async () => new Headers({ "x-forwarded-for": "10.49.0.7", "user-agent": "Mozilla/5.0 Chrome/141.0" }),
}));

const { passwordSignInAction } = await import("@/app/login/actions");

afterAll(closeDb);

const DAY = 86_400_000;
const PW = "a long pass phrase 42";

/** An institute that anonymises after a year, with a student who joined 400 days ago and has done nothing since. */
async function longQuietStudent(name: string) {
  const s = await instituteWithStudent(name);
  await saveRetentionSettings(s.admin, { inactiveDays: 365, retentionAction: "anonymise", grievanceName: "", grievanceEmail: "" });
  await systemDb().update(users).set({ passwordHash: await hashPassword(PW) }).where(eq(users.id, s.studentUser.id));
  await systemDb().update(roleAssignments).set({ startsAt: new Date(Date.now() - 400 * DAY) }).where(eq(roleAssignments.userId, s.studentUser.id));
  return s;
}

describe("the retention notice says: sign in to keep your account", () => {
  it("a flagged learner who signs in is kept, not anonymised", async () => {
    const { uni, studentUser } = await longQuietStudent("Retention Sign In");
    const sys = systemActorFor(uni.id);
    expect((await retentionSweep(sys)).flagged).toBe(1);

    const form = new FormData();
    form.set("email", studentUser.email);
    form.set("password", PW);
    await expect(passwordSignInAction(null, form)).rejects.toMatchObject({ digest: expect.stringMatching(/^NEXT_REDIRECT/) });
    // The sign-in is on the institute's log, with the learner as the one who did it.
    const signIns = await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, uni.id), eq(auditLog.actorUserId, studentUser.id), eq(auditLog.action, "auth.sign_in")));
    expect(signIns).toHaveLength(1);

    // Three days on, past the 48-hour notice: the flag is cleared and nobody is erased.
    expect(await retentionSweep(sys, new Date(Date.now() + 3 * DAY))).toMatchObject({ cleared: 1, anonymised: 0, erased: [] });
    const [after] = await systemDb().select().from(users).where(eq(users.id, studentUser.id));
    expect(after.email).toBe(studentUser.email);
  });

  it("one who doesn't sign in is still anonymised once the notice has passed", async () => {
    const { uni, studentUser } = await longQuietStudent("Retention No Sign In");
    const sys = systemActorFor(uni.id);
    expect((await retentionSweep(sys)).flagged).toBe(1);
    expect(await retentionSweep(sys, new Date(Date.now() + 3 * DAY))).toMatchObject({ cleared: 0, anonymised: 1 });
    const [after] = await systemDb().select().from(users).where(eq(users.id, studentUser.id));
    expect(after.email).not.toBe(studentUser.email);
  });

  it("an account the admin chose to keep isn't flagged again the next day", async () => {
    const { uni, admin } = await longQuietStudent("Retention Kept");
    const sys = systemActorFor(uni.id);
    expect((await retentionSweep(sys)).flagged).toBe(1);
    const { resolveRetentionFlag } = await import("@/modules/privacy/services/retention");
    const [flag] = await listRetentionFlags(admin);
    await resolveRetentionFlag(admin, flag.id, "kept");
    // The next daily runs leave the account alone: no new flag, no second notice, nothing erased.
    expect(await retentionSweep(sys, new Date(Date.now() + DAY))).toMatchObject({ flagged: 0, anonymised: 0 });
    expect(await retentionSweep(sys, new Date(Date.now() + 4 * DAY))).toMatchObject({ flagged: 0, anonymised: 0 });
    expect(await listRetentionFlags(admin)).toEqual([]);
    // A decision to keep lasts one more period, not for ever: a year and a bit later it is flagged again.
    expect((await retentionSweep(sys, new Date(Date.now() + 370 * DAY))).flagged).toBe(1);
  });
});
