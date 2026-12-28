import Link from "next/link";
import { Morph, morphName } from "@/components/motion";
import { statusTone } from "@/components/status";
import { Badge, ButtonLink, Empty, Notice, PageHeader, Table, Tabs, Td, ActionLink } from "@/components/ui";
import { can } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { listCourses } from "@/server/services/courses";
import { listDepartments } from "@/server/services/departments";
import { formatINR } from "@/server/services/finance";
import { marketplaceOnlyCourseIds } from "@/modules/marketplace/listings";

export const metadata = { title: "Courses" };

type Search = Record<string, string | string[] | undefined>;

/**
 * Courses › All courses. Archived courses leave this list (admin redesign 4.6, part 12d): they
 * have their own, under Archived, where a course is opened and restored.
 */
export default async function CoursesPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const search = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const showArchived = search.show === "archived";
  const [current, old, depts, forSale] = await Promise.all([listCourses(actor), listCourses(actor, { status: "archived" }), listDepartments(actor), marketplaceOnlyCourseIds(actor)]);
  // Courses sold only on the marketplace (one lecture's own course) are kept in the Marketplace area.
  const inUse = current.filter((c) => !forSale.has(c.id));
  const archived = old.filter((c) => !forSale.has(c.id));
  const courses = showArchived ? archived : inUse;
  const listHref = `/${uni}/admin/products/courses`;
  // Someone who can make a department can always start a course: the New course page makes both.
  const canCreate =
    can(actor, "department.manage", { universityId: university.id }) ||
    depts.some((d) => can(actor, "course.create", { universityId: university.id, departmentIds: [d.id] }));
  const newHref = `/${uni}/admin/products/courses/new`;

  return (
    <>
      <PageHeader
        title="Courses"
        subtitle="Each course lives in one department. Batches inside it set the days, timings and seats."
        actions={canCreate ? <ButtonLink href={newHref}>New course</ButtonLink> : null}
      />
      {typeof search.deleted === "string" && (
        <div className="mb-6">
          <Notice tone="brand">{search.deleted.slice(0, 200)} was deleted.</Notice>
        </div>
      )}
      {(archived.length > 0 || showArchived) && (
        <Tabs
          variant="pills"
          label="Filter courses"
          active={showArchived ? "archived" : "current"}
          tabs={[
            { key: "current", label: "Courses", href: listHref, count: inUse.length },
            { key: "archived", label: "Archived", href: `${listHref}?show=archived`, count: archived.length },
          ]}
        />
      )}
      {courses.length === 0 ? (
        showArchived ? (
          <Empty title="No archived courses">A course you archive leaves the Courses list and shows here. Its students, batches and records stay.</Empty>
        ) : canCreate ? (
          <Empty title="No courses yet">
            <p>Create your first course on one page: its department, first batch, timings and teacher. Only the title is needed.</p>
            <div className="mt-4">
              <ButtonLink href={newHref}>Create your first course</ButtonLink>
            </div>
          </Empty>
        ) : (
          <Empty title="No courses for you yet">
            Courses you teach show here once you&apos;re added to a batch. Institute admins and heads of department create courses and choose who teaches them.
          </Empty>
        )
      ) : (
        <Table head={["Course", "Department", "Batches", "Students", "Price", "Status"]}>
          {courses.map((c) => (
            <tr key={c.id} className="hover:bg-canvas/60">
              <Td>
                <Morph name={morphName("course", c.id)}>
                  <Link href={`/${uni}/admin/products/courses/${c.id}`} className="font-medium text-ink hover:text-brand">
                    {c.title}
                  </Link>
                </Morph>
              </Td>
              <Td className="text-muted">{c.departmentName}</Td>
              <Td align="right">
                {c.batchCount === 0 && !showArchived ? (
                  <ActionLink href={`/${uni}/admin/products/courses/${c.id}?tab=batches`}>
                    Add a batch
                  </ActionLink>
                ) : (
                  c.batchCount
                )}
              </Td>
              <Td align="right">{c.studentCount}</Td>
              <Td align="right">{c.pricePaise ? formatINR(c.pricePaise) : "Free"}</Td>
              <Td>
                <Badge tone={statusTone("course", c.status).tone}>{statusTone("course", c.status).word}</Badge>
              </Td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
