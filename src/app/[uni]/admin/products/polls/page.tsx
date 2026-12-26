import Link from "next/link";
import { Meter } from "@/components/meter";
import { statusTone } from "@/components/status";
import { Badge, Empty, PageHeader, Table, Tabs, Td } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { formatWhen } from "@/modules/assignments-polls/lib/time";
import { courseTab, staffPolls } from "@/modules/assignments-polls/links";
import { listStaffPolls, type PollResult, type PollState } from "@/modules/assignments-polls/service/polls";

export const metadata = { title: "Polls" };

const STATES: PollState[] = ["open", "upcoming", "closed"];

/** "Sunday, 60%", "Tied", or "No votes yet". */
function leading(p: PollResult) {
  if (p.totalVotes === 0) return "No votes yet";
  const top = Math.max(...p.options.map((o) => o.votes));
  const first = p.options.filter((o) => o.votes === top);
  return first.length > 1 ? "Tied" : `${first[0].label}, ${Math.round(first[0].percent)}%`;
}

/**
 * Courses › Polls (admin redesign 4.6, part 12d): every poll the viewer runs, across courses,
 * open ones first. A poll is added, closed and deleted on its course's Polls tab, which each
 * row opens.
 */
export default async function PollsPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { uni } = await params;
  const search = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const all = await listStaffPolls(actor);
  const tz = university.timezone;
  const now = new Date();
  const state = STATES.find((s) => s === search.state);
  const list = state ? all.filter((p) => p.state === state) : all;
  const count = (s: PollState) => all.filter((p) => p.state === s).length;

  return (
    <>
      <PageHeader title="Polls" subtitle="Quick questions for a course or one of its batches. Add a poll from a course's Polls tab." />
      {all.length > 0 && (
        <Tabs
          variant="pills"
          label="Filter polls"
          active={state ?? "all"}
          tabs={[
            { key: "all", label: "All", href: staffPolls(uni), count: all.length },
            ...STATES.map((s) => ({ key: s, label: statusTone("poll", s).word, href: staffPolls(uni, s), count: count(s) })),
          ]}
        />
      )}
      {all.length === 0 ? (
        <Empty title="No polls yet">Open a course and use its Polls tab to ask students a quick question, like which day suits an extra class.</Empty>
      ) : list.length === 0 ? (
        <Empty title={state === "open" ? "No polls are open for voting" : state === "upcoming" ? "No polls open later" : "No closed polls"}>Pick All to see every poll.</Empty>
      ) : (
        <Table head={["Poll", "Course", "Voted", "Leading answer", "When", "Status"]}>
          {list.map((p) => {
            const status = statusTone("poll", p.state);
            return (
              <tr key={p.id} className="hover:bg-canvas/60">
                <Td>
                  <Link href={courseTab(uni, p.courseId, "polls")} className="font-medium text-ink hover:text-brand">
                    {p.question}
                  </Link>
                  <div className="text-caption text-muted">
                    {p.batchName ? `${p.batchName} only` : "Every batch"}
                    {p.anonymous && " · Anonymous"}
                  </div>
                </Td>
                <Td className="text-meta">
                  <Link href={`/${uni}/admin/products/courses/${p.courseId}`} className="hover:text-brand">
                    {p.courseTitle}
                  </Link>
                </Td>
                <Td>
                  <div className="w-28">
                    <Meter value={p.totalVotes} max={p.eligible || null} label="Students who voted" showLabel={false} />
                  </div>
                </Td>
                <Td className="text-meta">{p.totalVotes === 0 ? <span className="text-muted">{leading(p)}</span> : leading(p)}</Td>
                <Td className="text-meta whitespace-nowrap text-muted">
                  {p.state === "upcoming" ? `Opens ${formatWhen(p.opensAt, tz, now)}` : p.state === "open" ? `Closes ${formatWhen(p.closesAt, tz, now)}` : `Closed ${formatWhen(p.closesAt, tz, now)}`}
                </Td>
                <Td>
                  <Badge tone={status.tone}>{status.word}</Badge>
                </Td>
              </tr>
            );
          })}
        </Table>
      )}
    </>
  );
}
