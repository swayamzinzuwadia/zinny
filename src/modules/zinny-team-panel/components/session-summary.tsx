import { Card, CardTitle, ActionLink } from "@/components/ui";
import { formatCount, formatDateTime, formatTime } from "@/components/format";
import type { SessionChange, SessionSummary } from "../services/support";

const IST = { timeZone: "Asia/Kolkata" };

function ChangeList({ items }: { items: SessionChange[] }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((c) => (
        <li key={c.id} className="flex items-baseline gap-4 py-2.5 first:pt-0 last:pb-0">
          <span className="w-16 shrink-0 text-meta tabular text-muted">{formatTime(c.at, IST)}</span>
          <span className="min-w-0">
            <span className="block text-body text-ink">{c.what}</span>
            {c.detail && <span className="block truncate text-meta text-muted" title={c.detail}>{c.detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * "Changes made in this session" (docs/v2/admin-redesign.md 3.5), shown on leaving support
 * mode: every change the session wrote in the institute's log, with the roles given first,
 * since a role outlives the session.
 */
export function SessionSummaryCard({ summary }: { summary: SessionSummary }) {
  const { session: s, rolesGiven, others } = summary;
  const total = rolesGiven.length + others.length;
  return (
    <Card>
      <CardTitle hint={`${formatCount(total)} ${total === 1 ? "change" : "changes"}`}>Changes made in this session</CardTitle>
      <p className="mb-4 text-body text-muted">
        {s.staffName} at {s.universityName}, from {formatDateTime(s.startedAt, IST)}. Reason: {s.reason}
      </p>
      {total === 0 ? (
        <p className="text-body text-muted">Nothing was changed in this session.</p>
      ) : (
        <div className="space-y-5">
          {rolesGiven.length > 0 && (
            <section aria-label="Roles given">
              <h3 className="mb-2 text-meta font-medium text-ink">Roles given ({formatCount(rolesGiven.length)})</h3>
              <ChangeList items={rolesGiven} />
            </section>
          )}
          {others.length > 0 && (
            <section aria-label="Other changes">
              <h3 className="mb-2 text-meta font-medium text-ink">{rolesGiven.length ? "Other changes" : "Changes"} ({formatCount(others.length)})</h3>
              <ChangeList items={others} />
            </section>
          )}
        </div>
      )}
      <div className="mt-4">
        <ActionLink href={`/platform/support/log?scope=all&university=${s.universityId}&person=${s.staffUserId}`} icon="view">
          See it in the activity log
        </ActionLink>
      </div>
    </Card>
  );
}
