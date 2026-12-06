import { formatDate } from "@/components/format";
import { statusTone } from "@/components/status";
import { ActionLink, Badge, Card, Empty } from "@/components/ui";
import type { StudentTabProps } from "@/contracts/module";
import { ForbiddenError } from "@/server/errors";
import { searchCertificates } from "../service/certificates";

/** The student page's Certificates tab (adminStudentTabs.certificates, admin redesign 4.5): what was issued to them, in the viewer's reach. */
export async function StudentCertificatesTab({ actor, href, student }: StudentTabProps) {
  const rows = (await searchCertificates(actor, { userId: student.userId, limit: 50 }).catch((e) => (e instanceof ForbiddenError ? { rows: [] } : Promise.reject(e)))).rows;
  if (rows.length === 0) return <Empty title="No certificates yet">A certificate is issued when they complete a course that gives one.</Empty>;
  return (
    <Card className="py-2">
      <ul className="divide-y divide-line">
        {rows.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-body">
            <span className="min-w-0">
              <span className="block truncate font-medium">{c.courseTitle}</span>
              <span className="block text-meta text-muted">
                Issued {formatDate(c.issuedOn)}
                {c.validUntil ? ` · valid until ${formatDate(c.validUntil)}` : ""} · {c.displayCode}
              </span>
            </span>
            <span className="flex items-center gap-2">
              {c.status !== "valid" && <Badge tone={statusTone("certificate", c.status).tone}>{statusTone("certificate", c.status).label}</Badge>}
              <ActionLink href={href(`/admin/products/certificates/issued/${c.id}`)}>Open certificate</ActionLink>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
