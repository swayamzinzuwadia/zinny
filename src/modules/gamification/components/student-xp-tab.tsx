import { formatCount, formatDate } from "@/components/format";
import { Card, CardTitle, Empty } from "@/components/ui";
import type { StudentTabProps } from "@/contracts/module";
import { studentXp } from "../student-xp";

/**
 * The student page's XP tab (adminStudentTabs.xp, admin redesign 4.5): their XP, what earned the
 * latest, and their badges. For people who see the leaderboard (leaderboard.view); a department's
 * XP and badges only for a department's viewer (`studentXp`, which checks, filters and adds up).
 */
export async function StudentXpTab({ actor, student, university }: StudentTabProps) {
  const { total, latest: mine, badges: shownBadges } = await studentXp(actor, student.userId);
  if (mine.length === 0 && shownBadges.length === 0) return <Empty title="No XP yet">They earn XP for classes attended, lessons finished and tests passed.</Empty>;
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <Card>
        <CardTitle hint={<span className="tabular-nums text-ink">{`${formatCount(total)} XP`}</span>}>Latest XP</CardTitle>
        <ul className="divide-y divide-line text-body">
          {mine.map((l) => (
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
