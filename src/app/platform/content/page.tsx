import { DataTable, RowTitle } from "@/components/data-table";
import { Badge, Empty, PageHeader, Select, Tabs, buttonClass } from "@/components/ui";
import { canPlatform } from "@/server/core";
import { platformContext } from "@/server/context";
import { NoAccess } from "@/modules/zinny-team-panel/components/bits";
import { canSeeContentFlags } from "@/modules/zinny-team-panel/lib/access";
import { formatCount, formatINR, timeAgo } from "@/modules/zinny-team-panel/lib/format";
import { QUEUE_TABS, reviewQueue, reviewUniversityOptions, type QueueTab } from "@/modules/zinny-team-panel/services/content";

export const metadata = { title: "Content review" };

const TAB_LABELS: Record<QueueTab, string> = { "to-review": "To review", flagged: "Flagged", cleared: "Reviewed" };

export default async function ContentReviewPage({ searchParams }: { searchParams: Promise<{ tab?: string; university?: string }> }) {
  const actor = await platformContext();
  if (!canSeeContentFlags(actor)) return <NoAccess section="Content review" />;
  const sp = await searchParams;
  const canReview = canPlatform(actor, "platform.content_review");
  const fallback: QueueTab = canReview ? "to-review" : "flagged";
  const tab = (QUEUE_TABS as string[]).includes(sp.tab ?? "") ? (sp.tab as QueueTab) : fallback;
  const uni = sp.university;
  const [{ rows, counts }, unis] = await Promise.all([
    reviewQueue(actor, tab, { universityId: uni }),
    reviewUniversityOptions(actor),
  ]);
  const href = (t: QueueTab) => `/platform/content?tab=${t}${uni ? `&university=${uni}` : ""}`;

  return (
    <>
      <PageHeader
        title="Content review"
        subtitle={
          canReview
            ? "Newly published courses across institutes, newest first. Preview each one, then mark it reviewed or flag an issue for the institute's Account Manager. Nobody on the Zinny team edits an institute's content."
            : "Issues Content QA found in institute courses. Follow up with the institute; Content QA resolves the flag once it's fixed."
        }
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <Tabs variant="pills" label="Filter the review queue" tabs={QUEUE_TABS.map((t) => ({ key: t, label: TAB_LABELS[t], href: href(t), count: counts[t] }))} active={tab} />
        <form className="flex gap-2">
          <input type="hidden" name="tab" value={tab} />
          <Select name="university" defaultValue={uni ?? ""} aria-label="Institute" className="w-56">
            <option value="">Every institute</option>
            {unis.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
          <button className={buttonClass("secondary")}>Show</button>
        </form>
      </div>

      {rows.length === 0 ? (
        <Empty title={tab === "to-review" ? "Nothing waits for review" : tab === "flagged" ? "No open flags" : "Nothing reviewed yet"}>
          {tab === "to-review" ? "New courses appear here as soon as an institute publishes them." : undefined}
        </Empty>
      ) : (
        <DataTable
          label={TAB_LABELS[tab]}
          rows={rows}
          rowKey={(r) => r.courseId}
          rowHref={(r) => `/platform/content/${r.courseId}`}
          rowLabel={(r) => r.title}
          columns={[
            { key: "course", header: "Course", priority: 1, width: "minmax(180px, 2fr)", render: (r) => <RowTitle title={r.title} meta={r.departmentName} /> },
            { key: "institute", header: "Institute", priority: 1, width: "minmax(0, 1.3fr)", render: (r) => r.universityName },
            { key: "batches", header: "Batches", priority: 3, width: 88, align: "right", render: (r) => formatCount(r.batches) },
            { key: "students", header: "Students", priority: 2, width: 96, align: "right", render: (r) => formatCount(r.students) },
            { key: "price", header: "Price", priority: 2, width: 104, align: "right", render: (r) => (r.pricePaise ? formatINR(r.pricePaise) : "Free") },
            {
              key: "when",
              header: tab === "cleared" ? "Reviewed" : "Created",
              priority: 3,
              width: "minmax(0, 1fr)",
              render: (r) =>
                tab === "cleared" && r.reviewedAt ? (
                  <span className="truncate text-muted" title={r.reviewedByName ? `Reviewed by ${r.reviewedByName}` : undefined}>
                    {timeAgo(r.reviewedAt)}
                    {r.reviewedByName ? ` by ${r.reviewedByName}` : ""}
                  </span>
                ) : (
                  <span className="truncate text-muted">{timeAgo(r.createdAt)}</span>
                ),
            },
            {
              key: "state",
              header: "State",
              priority: 1,
              width: "auto",
              stack: "status",
              render: (r) => (
                <span className="flex flex-wrap items-center gap-1.5">
                  {r.openFlags > 0 && (
                    <Badge tone="gold">
                      {r.openFlags} open flag{r.openFlags === 1 ? "" : "s"}
                    </Badge>
                  )}
                  {r.status !== "published" && <Badge>{r.status === "archived" ? "Archived" : "Draft"}</Badge>}
                </span>
              ),
            },
          ]}
          actions={(r) => ({ primary: { label: canReview && tab === "to-review" ? "Review" : "Open", href: `/platform/content/${r.courseId}` } })}
        />
      )}
    </>
  );
}
