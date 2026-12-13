import Link from "next/link";
import { Badge, Empty, Table, Tabs, Td, cx } from "@/components/ui";
import type { AdmissionsQueueProps } from "@/contracts/module";
import { ENQUIRY_STATUS_LABEL, listEnquiries, type EnquiryFilter, type EnquiryStatus } from "../enquiries";
import { formatMoment, truncate } from "../format";

const STATUSES: (EnquiryStatus | "all")[] = ["new", "contacted", "closed", "all"];
/** New ones wait for you (info: waiting on someone); contacted ones are in hand; closed ones are done. */
const TONE = { new: "info", contacted: "brand", closed: "neutral" } as const;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * People › Admissions › Enquiries (admissionsQueues.enquiries, admin redesign 4.5): questions
 * sent from the website's enquiry form. Reply by email or phone, mark them contacted, close them.
 * Each enquiry's own page stays at /admin/website/sections/enquiries/[id].
 */
export async function EnquiriesQueue({ actor, university, href, searchParams }: AdmissionsQueueProps) {
  const show = one(searchParams.show);
  const who = one(searchParams.who);
  const status = (STATUSES.includes(show as EnquiryStatus) ? show : "new") as EnquiryStatus | "all";
  const assignee = (["me", "unassigned"].includes(who) ? who : "anyone") as EnquiryFilter["assignee"];
  const { rows, counts } = await listEnquiries(actor, { status, assignee });
  const base = href("/admin/users/admissions");
  const q = (s: string, w: string | undefined) => `${base}?queue=enquiries&show=${s}${w && w !== "anyone" ? `&who=${w}` : ""}`;
  const total = Object.values(counts).reduce((n, c) => n + (c ?? 0), 0);
  const page = href("/admin/website/sections/enquiries");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <Tabs
          variant="pills"
          label="Filter enquiries by status"
          active={status}
          tabs={STATUSES.map((s) => ({ key: s, label: s === "all" ? "All" : ENQUIRY_STATUS_LABEL[s], href: q(s, assignee), count: s === "all" ? total : (counts[s] ?? 0) }))}
        />
        <Tabs
          variant="pills"
          label="Assigned to"
          active={assignee ?? "anyone"}
          tabs={[
            { key: "anyone", label: "Everyone's", href: q(status, "anyone") },
            { key: "me", label: "Mine", href: q(status, "me") },
            { key: "unassigned", label: "Unassigned", href: q(status, "unassigned") },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <Empty title={status === "new" ? "No new enquiries" : "No enquiries here"}>
          {status === "new" ? "New enquiries from your website show up here, and you get a notification for each one." : "Try another status."}
        </Empty>
      ) : (
        <Table head={["From", "Message", "Received", "Status"]}>
          {rows.map((e) => (
            <tr key={e.id} className="hover:bg-canvas">
              <Td className="min-w-44">
                <Link href={`${page}/${e.id}`} className="font-medium text-ink hover:text-brand">
                  {e.name}
                </Link>
                <div className="break-all text-meta text-muted">{e.email}</div>
                {e.phone && <div className="text-meta text-muted">{e.phone}</div>}
              </Td>
              <Td className={cx("min-w-56 text-meta")}>
                <div className="text-muted">About {e.courseTitle ?? "the institute in general"}</div>
                <div className="mt-0.5 text-ink">{e.message ? truncate(e.message, 110) : <span className="text-muted">No message</span>}</div>
              </Td>
              <Td className="whitespace-nowrap text-meta text-muted">{formatMoment(e.createdAt, university.timezone)}</Td>
              <Td className="whitespace-nowrap">
                <Badge tone={TONE[e.status]}>{ENQUIRY_STATUS_LABEL[e.status]}</Badge>
                <div className="mt-1 text-meta text-muted">{e.assigneeName ? e.assigneeName : "Not assigned"}</div>
              </Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
