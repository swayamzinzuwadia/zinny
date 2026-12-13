/**
 * One student's XP and badges for the admin student page's XP tab (admin redesign 4.5). For
 * people who see the leaderboard (`leaderboard.view`): across the institute everything, a
 * department's viewer only that department's XP and badges (and badges for everyone). Filtered
 * and added up in SQL, so the total counts every entry, not only the latest ones listed.
 */
import { and, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { reach, withTenant, type Actor } from "@/server/core";
import { ForbiddenError } from "@/server/errors";
import { uni } from "./scope";
import { gamBadgeAwards, gamBadges, gamXpLedger } from "./schema";

export type StudentXp = {
  /** All the XP they earned in the viewer's reach. */
  total: number;
  /** The latest entries, newest first (at most 12). */
  latest: { id: string; points: number; reason: string; day: string }[];
  badges: { id: string; name: string; description: string | null; at: Date }[];
};

export async function studentXp(actor: Actor, studentUserId: string): Promise<StudentXp> {
  const r = reach(actor, "leaderboard.view", uni(actor));
  if (!r.all && r.departmentIds.size === 0) throw new ForbiddenError();
  const depts = [...r.departmentIds];
  const xpScope: SQL | undefined = r.all ? undefined : inArray(gamXpLedger.departmentId, depts);
  const badgeScope: SQL | undefined = r.all ? undefined : or(isNull(gamBadges.departmentId), inArray(gamBadges.departmentId, depts));
  return withTenant(actor, async (tx) => {
    const mine = and(eq(gamXpLedger.userId, studentUserId), xpScope);
    const [{ total }] = await tx.select({ total: sql<number>`coalesce(sum(${gamXpLedger.points}), 0)::int` }).from(gamXpLedger).where(mine);
    const latest = await tx
      .select({ id: gamXpLedger.id, points: gamXpLedger.points, reason: gamXpLedger.reason, day: gamXpLedger.awardDate })
      .from(gamXpLedger)
      .where(mine)
      .orderBy(desc(gamXpLedger.occurredAt))
      .limit(12);
    const badges = await tx
      .select({ id: gamBadgeAwards.id, name: gamBadges.name, description: gamBadges.description, at: gamBadgeAwards.awardedAt })
      .from(gamBadgeAwards)
      .innerJoin(gamBadges, eq(gamBadges.id, gamBadgeAwards.badgeId))
      .where(and(eq(gamBadgeAwards.userId, studentUserId), badgeScope))
      .orderBy(desc(gamBadgeAwards.awardedAt));
    return { total, latest, badges };
  });
}
