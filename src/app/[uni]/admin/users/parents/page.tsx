import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { Sheet, SheetForm } from "@/components/sheet";
import { ActionLink, ButtonLink, Empty, Field, Input, PageHeader, Select } from "@/components/ui";
import { can, reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { listParentsWithChildren, listStudentRows, type ParentWithChildren } from "@/server/core";
import { hrefs } from "@/server/site/context";
import { linkParentAction, revokeRoleAction } from "../../actions";

export const metadata = { title: "Parents" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * People › Parents (admin redesign 4.5): parents and the students they follow. Link a parent to a
 * student (a sheet; the parent gets a read-only view and an invitation), or remove someone as a
 * parent. Moved off the Students list.
 */
export default async function ParentsPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const base = (await hrefs(uni)).app("/admin");
  if (!reach(actor, "user.view", university.id).all) {
    return (
      <>
        <PageHeader title="Parents" />
        <Empty title="You don't have access to parents">People who see every student in the institute see their parents. Ask your Institute Admin if you need this.</Empty>
      </>
    );
  }
  const canLink = can(actor, "user.link_parent", { universityId: university.id });
  const canRemove = can(actor, "user.manage_roles", { universityId: university.id });
  const linking = canLink && one(sp.sheet) === "link-parent";
  const [everyone, students] = await Promise.all([listParentsWithChildren(actor), linking ? listStudentRows(actor, { limit: 1000 }) : null]);
  const q = one(sp.q).trim().toLowerCase().slice(0, 80);
  const rows = q ? everyone.filter((p) => [p.name, p.email, ...p.children.map((c) => c.name)].some((t) => t.toLowerCase().includes(q))) : everyone;
  const columns: Column<ParentWithChildren>[] = [
    { key: "name", header: "Parent", priority: 1, width: "minmax(160px, 1.2fr)", render: (p) => <RowTitle title={p.name} meta={p.email} /> },
    {
      key: "children",
      header: "Follows",
      priority: 1,
      width: "minmax(160px, 1.6fr)",
      render: (p) =>
        p.children.length === 0 ? (
          <span className="text-muted">No student linked</span>
        ) : (
          <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
            {p.children.map((c) =>
              c.recordId ? (
                <a key={c.userId} href={`${base}/users/students/${c.recordId}`} className="relative z-1 truncate text-brand hover:underline">
                  {c.name}
                </a>
              ) : (
                <span key={c.userId} className="truncate">
                  {c.name}
                </span>
              ),
            )}
          </span>
        ),
    },
    { key: "phone", header: "Mobile", priority: 3, width: 140, render: (p) => <span className="text-muted tabular-nums">{p.phone ?? "Not given"}</span> },
  ];

  return (
    <>
      <PageHeader
        title="Parents"
        facts={[`${everyone.length} ${everyone.length === 1 ? "parent" : "parents"}`, "Read-only view of their children's classes, results and fees"]}
        actions={
          canLink ? (
            <ButtonLink href={`${base}/users/parents?sheet=link-parent`} icon="add">
              Link a parent
            </ButtonLink>
          ) : undefined
        }
      />
      <FilterBar search={{ label: "Search parents", placeholder: "Parent or student name, or email" }} count={rows.length} noun={["parent", "parents"]} />
      <DataTable
        label="Parents"
        columns={columns}
        rows={rows}
        rowKey={(p) => p.userId}
        rowLabel={(p) => p.name}
        actions={canRemove ? (p) => ({ primary: { label: "Remove as a parent", action: revokeRoleAction, fields: { uni, assignmentId: p.assignmentId }, confirm: { title: `Remove ${p.name} as a parent?`, body: "They lose their read-only view of their children here. Their account stays.", confirmLabel: "Remove as a parent", destructive: true } } }) : undefined}
        empty={
          everyone.length === 0 ? (
            <Empty title="No parents yet">Link a parent to a student, and they can follow their child&apos;s classes, results and fees.</Empty>
          ) : (
            <Empty title={`Nobody matches “${q}”`}>Search by the parent&apos;s or the student&apos;s name, or by email.</Empty>
          )
        }
      />
      {canLink && (
        <Sheet id="link-parent" title="Link a parent" size="simple" description="The parent gets a read-only view of this student, and an email to set their password if they're new to Zinny.">
          <SheetForm action={linkParentAction} submitLabel="Link parent" pendingText="Linking…">
            <input type="hidden" name="uni" value={uni} />
            <Field label="Student">
              <Select name="userId" required defaultValue="">
                <option value="" disabled>
                  Pick a student
                </option>
                {(students?.rows ?? [])
                  .filter((r) => r.record.status !== "left")
                  .map((r) => (
                    <option key={r.record.id} value={r.record.userId}>
                      {r.record.displayName} · {r.record.studentNo}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Parent's name">
              <Input name="parentName" required autoComplete="off" />
            </Field>
            <Field label="Parent's email">
              <Input name="parentEmail" type="email" required autoComplete="off" />
            </Field>
          </SheetForm>
        </Sheet>
      )}
      <p className="mt-6 text-meta text-muted">
        A student&apos;s page links their parent too. <ActionLink href={`${base}/users/students`}>Open students</ActionLink>
      </p>
    </>
  );
}
