import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { formatDate, formatRelative } from "@/components/format";
import { Sheet, SheetForm } from "@/components/sheet";
import { ButtonLink, Empty, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { listAnnouncements, type AnnouncementRow } from "@/server/core";
import { quickChoices } from "@/server/services/daily";
import { hrefs } from "@/server/site/context";
import { announceAction } from "../daily-actions";

export const metadata = { title: "Announcements" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * Home › Announcements (admin redesign 4.3, part 12a): what was sent to batches, newest first,
 * with who it went to, the headline, who sent it, when, and how many students it reached. Kept in
 * the core table `announcements` by `sendAnnouncement`. "Send an announcement" is a sheet with the
 * same form and action as Home's quick form. For people who teach or look after batches
 * (`batch.teach`).
 */
export default async function AnnouncementsPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const page = (await hrefs(uni)).app("/admin/announcements");
  const r = reach(actor, "batch.teach", university.id);
  if (!r.all && r.departmentIds.size === 0 && r.batchIds.size === 0) {
    return (
      <>
        <PageHeader title="Announcements" />
        <Empty title="You don't have access to announcements">Announcements are for the people who teach or look after a batch. Ask your Institute Admin if you need this.</Empty>
      </>
    );
  }
  const sending = one(sp.sheet) === "announce";
  const [all, choices] = await Promise.all([listAnnouncements(actor, { limit: 200 }), sending ? quickChoices(actor) : null]);
  const q = one(sp.q).trim().toLowerCase().slice(0, 80);
  const rows = q ? all.filter((a) => [a.title, a.body, a.sentBy ?? "", ...a.audience.map((x) => x.label)].some((t) => t.toLowerCase().includes(q))) : all;
  const tz = university.timezone;
  const now = new Date();
  const columns: Column<AnnouncementRow>[] = [
    { key: "title", header: "Headline", priority: 1, width: "minmax(180px, 1.6fr)", render: (a) => <RowTitle title={a.title} meta={a.body ? a.body.split("\n")[0] : undefined} /> },
    {
      key: "audience",
      header: "Sent to",
      priority: 1,
      width: "minmax(150px, 1.2fr)",
      render: (a) => {
        const line = a.audience.map((x) => x.label).join(", ") + (a.hidden ? ` and ${a.hidden} more` : "");
        return (
          <span className="truncate" title={line}>
            {line}
          </span>
        );
      },
    },
    { key: "students", header: "Students reached", align: "right", priority: 2, width: 140, render: (a) => <span className="tabular-nums">{a.students}</span> },
    { key: "by", header: "Sent by", priority: 3, width: 140, render: (a) => <span className="truncate">{a.sentBy ?? "Someone who has left"}</span> },
    {
      key: "when",
      header: "When",
      priority: 2,
      width: 120,
      render: (a) => (
        <span className="text-muted" title={formatDate(a.sentAt, { timeZone: tz })}>
          {formatRelative(a.sentAt, { timeZone: tz, now })}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Announcements"
        facts={[`${all.length} sent`, "Students get them in Zinny and by email, as they chose"]}
        actions={
          <ButtonLink href={`${page}?sheet=announce`} icon="send">
            Send an announcement
          </ButtonLink>
        }
      />
      {all.length > 0 && <FilterBar search={{ label: "Search announcements", placeholder: "Headline, batch or sender" }} count={rows.length} noun={["announcement", "announcements"]} />}
      <DataTable
        label="Announcements"
        columns={columns}
        rows={rows}
        rowKey={(a) => a.id}
        rowLabel={(a) => a.title}
        empty={
          all.length === 0 ? (
            <Empty title="No announcements yet">An announcement reaches every student of the batches you pick, like “No class on Friday”.</Empty>
          ) : (
            <Empty title={`Nothing matches “${q}”`}>Search by the headline, a batch or who sent it.</Empty>
          )
        }
      />
      <Sheet id="announce" title="Send an announcement" description="Every student in the batches you pick gets it, once, in Zinny and by email as they chose.">
        {choices && choices.announce.length === 0 ? (
          <div className="p-6 text-body text-muted">Start a batch before sending an announcement. Announcements go to the students of a running batch.</div>
        ) : (
          <SheetForm action={announceAction} submitLabel="Send announcement" pendingText="Sending…">
            <input type="hidden" name="uni" value={uni} />
            <fieldset>
              <legend className="mb-1.5 text-meta font-medium">Send to</legend>
              <div className="flex flex-wrap gap-2">
                {(choices?.announce ?? []).map((b) => (
                  <label key={b.id} className="flex items-center gap-2 rounded-chip border border-line bg-surface px-3 py-1.5 text-meta has-[:checked]:border-brand has-[:checked]:bg-brand-soft">
                    <input type="checkbox" name="batchId" value={b.id} defaultChecked={choices?.announce.length === 1} className="accent-brand" />
                    {b.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <Field label="Headline">
              <Input name="title" required maxLength={120} placeholder="No class on Friday" />
            </Field>
            <Field label="Message (optional)">
              <Textarea name="body" maxLength={1000} rows={4} placeholder="We make it up on Saturday at the usual time." />
            </Field>
          </SheetForm>
        )}
      </Sheet>
    </>
  );
}
