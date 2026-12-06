import { and, desc, eq, sql } from "drizzle-orm";
import { formatCount, formatDate } from "@/components/format";
import { Card, CardTitle, Empty } from "@/components/ui";
import type { StudentTabProps } from "@/contracts/module";
import { reach, withTenant } from "@/server/core";
import { gamBadgeAwards, gamBadges, gamXpLedger } from "../schema";

/**
 * The student page's XP tab (adminStudentTabs.xp, admin redesign 4.5): their XP, what earned the
 * latest, and their badges. For people who see the leaderboard (leaderboard.view); a department's
 * XP and badges only for a department's viewer.
 */
export async function StudentXpTab({ actor, student, university }: StudentTabProps) {
  const r = reach(actor, "leaderboard.view", university.id);
  const inReach = (dept: string | null) => r.all || (dept !== null && r.departmentIds.has(dept));
  const { ledger, badges } = await withTenant(actor, async (tx) => ({
    ledger: await tx
      .select({ id: gamXpLedger.id, points: gamXpLedger.points, reason: gamXpLedger.reason, day: gamXpLedger.awardDate, departmentId: gamXpLedger.departmentId, total: sql<number>`sum(${gamXpLedger.points}) over ()::int` })
      .from(gamXpLedger)
      .where(eq(gamXpLedger.userId, student.userId))
      .orderBy(desc(gamXpLedger.occurredAt))
      .limit(200),
    badges: await tx
      .select({ id: gamBadgeAwards.id, name: gamBadges.name, description: gamBadges.description, departmentId: gamBadges.departmentId, at: gamBadgeAwards.awardedAt })
      .from(gamBadgeAwards)
      .innerJoin(gamBadges, eq(gamBadges.id, gamBadgeAwards.badgeId))
      .where(and(eq(gamBadgeAwards.userId, student.userId)))
      .orderBy(desc(gamBadgeAwards.awardedAt)),
  })).catch(() => ({ ledger: [], badges: [] }));
  const mine = ledger.filter((l) => inReach(l.departmentId));
  const shownBadges = badges.filter((b) => b.departmentId === null || inReach(b.departmentId));
  if (mine.length === 0 && shownBadges.length === 0) return <Empty title="No XP yet">They earn XP for classes attended, lessons finished and tests passed.</Empty>;
  const total = mine.reduce((n, l) => n + l.points, 0);
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <Card>
        <CardTitle hint={<span className="tabular-nums text-ink">{`${formatCount(total)} XP`}</span>}>Latest XP</CardTitle>
        <ul className="divide-y divide-line text-body">
          {mine.slice(0, 12).map((l) => (
            <li key={l.id} className="flex items-baseline justify-between gap-4 py-2">
              <span className="min-w-0 truncate">{l.reason}</span>
              <span className="shrink-0 text-meta text-muted tabular-nums">
                +{l.points} · {formatDate(l.day, { year: "auto", timeZone: university.timezone })}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <CardTitle>Badges</CardTitle>
        {shownBadges.length === 0 ? (
          <p className="text-body text-muted">No badges yet.</p>
        ) : (
          <ul className="divide-y divide-line text-body">
            {shownBadges.map((b) => (
              <li key={b.id} className="py-2">
                <span className="block font-medium">{b.name}</span>
                <span className="block text-meta text-muted">
                  {b.description ? `${b.description} · ` : ""}
                  {formatDate(b.at, { timeZone: university.timezone, year: "auto" })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
