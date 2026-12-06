import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar, type FilterDef } from "@/components/filter-bar";
import { formatDate, formatRelative } from "@/components/format";
import { morphName } from "@/components/motion";
import { Sheet, SheetForm } from "@/components/sheet";
import { statusTone } from "@/components/status";
import { Badge, ButtonLink, DateField, Empty, Field, Input, Notice, PageHeader, Select, Tabs } from "@/components/ui";
import type { RoleName } from "@/db/schema";
import { can, reach } from "@/server/authz/engine";
import { ROLE_LABELS } from "@/server/authz/roles";
import { spaceContext } from "@/server/context";
import { listDepartments } from "@/server/core";
import { customRoleChoices } from "@/server/services/roles";
import { listStaff, type StaffRow } from "@/server/services/users";
import { hrefs } from "@/server/site/context";
import { inviteStaffAction } from "./actions";

export const metadata = { title: "Staff" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** The chips above the list (4.5). */
const GROUPS = [
  { key: "all", label: "Everyone" },
  { key: "admin", label: "Admins and office" },
  { key: "teaching", label: "Teaching" },
  { key: "visiting", label: "Visiting, ending in 30 days" },
  { key: "invited", label: "Invited" },
] as const;
type Group = (typeof GROUPS)[number]["key"];

const inGroup = (p: StaffRow, g: Group) =>
  g === "all" ? true : g === "admin" ? p.groups.includes("admin") : g === "teaching" ? p.groups.includes("teaching") : g === "visiting" ? p.endingSoon : p.invited;

/** Roles an Institute Admin gives from here; a HOD gives faculty roles in their department. */
const STAFF_CHOICES: RoleName[] = ["institute_admin", "board_owner", "accounts_fees", "hod", "permanent_faculty", "visiting_faculty"];

/**
 * People › Staff (admin redesign 4.5): one list instead of Administration and Teaching. Each
 * person once, with their roles and scope, the batches they teach and when they last did
 * something here. Chips for Admins and office, Teaching, Visiting ending soon and Invited;
 * filters for role and department. A row opens the staff page. Invite staff is a sheet.
 */
export default async function StaffPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const base = (await hrefs(uni)).app("/admin");
  const sees = reach(actor, "user.view", university.id);
  // Staff is for people who look after the institute's people or a department's teachers. A
  // teacher's user.view reaches only their batches' students: they get a calm no-access state.
  if (!sees.all && sees.departmentIds.size === 0) {
    return (
      <>
        <PageHeader title="Staff" />
        <Empty title="Staff isn't part of your role">
          Institute Admins, the Board and Heads of Department see the institute&apos;s staff. You find your students on your batches&apos; pages in Live classes.
        </Empty>
      </>
    );
  }
  const [everyone, departments, custom] = await Promise.all([
    listStaff(actor),
    listDepartments(actor),
    customRoleChoices(actor, university.id),
  ]);
  const group = (GROUPS.find((g) => g.key === one(sp.group))?.key ?? "all") as Group;
  const q = one(sp.q).trim().toLowerCase().slice(0, 80);
  const role = one(sp.role);
  const dept = one(sp.dept);
  const deptName = new Map(departments.map((d) => [d.id, d.name]));
  const matches = (p: StaffRow) =>
    (!q || p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)) &&
    (!role || p.roles.some((r) => r.role === role || r.label === role)) &&
    (!dept || p.roles.some((r) => r.scope === deptName.get(dept) || r.scope.startsWith(`${deptName.get(dept)} `)));
  const rows = everyone.filter((p) => inGroup(p, group) && matches(p));
  const now = new Date();
  const tz = university.timezone;

  const isAdmin = can(actor, "user.manage_roles", { universityId: university.id });
  const hodReach = reach(actor, "user.manage_roles", university.id);
  const myDepts = departments.filter((d) => isAdmin || hodReach.departmentIds.has(d.id));
  const canInvite = isAdmin || myDepts.length > 0;
  const choices = isAdmin ? STAFF_CHOICES : (["permanent_faculty", "visiting_faculty"] as RoleName[]);
  const customChoices = isAdmin ? custom.filter((c) => c.kind === "custom_institute" || c.kind === "custom_department") : [];

  const roleOptions = [...new Map(everyone.flatMap((p) => p.roles.map((r) => [r.label, { value: r.label, label: r.label }]))).values()].sort((a, b) => a.label.localeCompare(b.label));
  const filters: FilterDef[] = [
    { key: "role", label: "Role", anyLabel: "Any role", options: roleOptions },
    ...(departments.length > 1 ? [{ key: "dept", label: "Department", anyLabel: "Every department", options: departments.map((d) => ({ value: d.id, label: d.name })) }] : []),
  ];
  const tabQuery = (g: Group) => {
    const p = new URLSearchParams();
    if (g !== "all") p.set("group", g);
    for (const k of ["q", "role", "dept"]) if (one(sp[k])) p.set(k, one(sp[k]));
    const s = p.toString();
    return `${base}/users/staff${s ? `?${s}` : ""}`;
  };

  const columns: Column<StaffRow>[] = [
    {
      key: "name",
      header: "Name",
      priority: 1,
      width: "minmax(160px, 1.4fr)",
      render: (p) => <RowTitle title={p.name} meta={p.email} />,
    },
    {
      key: "roles",
      header: "Role and scope",
      priority: 1,
      width: "minmax(160px, 1.6fr)",
      // Roles come by rank (listStaff), so the top one shows first and the rest as "+N".
      render: (p) => {
        const [top, ...rest] = p.roles;
        const all = p.roles.map((r) => `${r.label} · ${r.scope}`).join("; ");
        const ends = p.roles.find((r) => r.endsAt)?.endsAt;
        return (
          <span className="min-w-0">
            <span className="flex min-w-0 items-center gap-2" title={all}>
              <span className="truncate">{top ? `${top.label} · ${top.scope}` : "No role"}</span>
              {rest.length > 0 && <span className="shrink-0 text-meta text-muted">+{rest.length} more</span>}
            </span>
            {ends && <span className="block truncate text-meta text-muted">{ends <= now ? "Access ended" : `Until ${formatDate(ends, { timeZone: tz })}`}</span>}
          </span>
        );
      },
    },
    { key: "batches", header: "Batches taught", align: "right", priority: 2, width: 128, render: (p) => <span className="tabular-nums">{p.batches || "None"}</span> },
    {
      key: "active",
      header: "Last active",
      priority: 3,
      width: 132,
      render: (p) => <span className="text-muted">{p.lastActive ? formatRelative(p.lastActive, { timeZone: tz, now }) : "Not yet"}</span>,
    },
    {
      key: "state",
      header: "Account",
      priority: 2,
      width: 112,
      stack: "status",
      render: (p) => {
        const s = statusTone("account", p.invited ? "invited" : "active");
        return <Badge tone={s.tone}>{s.label}</Badge>;
      },
    },
  ];

  return (
    <>
      <PageHeader
        title="Staff"
        facts={[`${everyone.length} ${everyone.length === 1 ? "person" : "people"}`, sees.all ? "Admins, office and teaching" : "Teaching staff of your department"]}
        actions={
          canInvite ? (
            <ButtonLink href={`${tabQuery(group)}${tabQuery(group).includes("?") ? "&" : "?"}sheet=invite`} icon="add">
              Invite staff
            </ButtonLink>
          ) : undefined
        }
      />
      {one(sp.removed) && (
        <div className="mb-4">
          <Notice>Removed from the institute. Their account stays; they can no longer open this panel.</Notice>
        </div>
      )}
      <Tabs variant="pills" label="Show staff" active={group} tabs={GROUPS.map((g) => ({ key: g.key, label: g.label, href: tabQuery(g.key), count: everyone.filter((p) => inGroup(p, g.key)).length }))} />
      <FilterBar search={{ label: "Search staff", placeholder: "Name or email" }} filters={filters} count={rows.length} noun={["person", "people"]} />
      <DataTable
        label="Staff"
        columns={columns}
        rows={rows}
        rowKey={(p) => p.id}
        rowLabel={(p) => p.name}
        rowHref={(p) => `${base}/users/staff/${p.id}`}
        rowMorph={(p) => morphName("staff", p.id)}
        empty={
          everyone.length === 0 ? (
            <p className="text-body text-muted">No staff yet. Invite the people who run classes and the office.</p>
          ) : (
            <p className="text-body text-muted">Nobody matches. Clear the search or pick another chip.</p>
          )
        }
      />
      {canInvite && (
        <Sheet id="invite" title="Invite staff" description="They get an email to set their password. The link works once, for 7 days.">
          <SheetForm action={inviteStaffAction} submitLabel="Send invitation" pendingText="Sending…">
            <input type="hidden" name="uni" value={uni} />
            <Field label="Name">
              <Input name="name" required autoComplete="off" />
            </Field>
            <Field label="Email">
              <Input name="email" type="email" required autoComplete="off" />
            </Field>
            <Field label="Mobile (optional)">
              <Input name="phone" inputMode="tel" />
            </Field>
            <Field label="Role">
              <Select name="role" defaultValue={choices[choices.length - 2] ?? choices[0]}>
                {choices.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
                {customChoices.map((c) => (
                  <option key={c.id} value={`custom:${c.id}`}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            {myDepts.length > 0 && (
              <Field label="Department" hint="For Heads of Department, faculty and department roles.">
                <Select name="departmentId" defaultValue={myDepts[0]?.id}>
                  {isAdmin && <option value="">Whole institute (admins and office)</option>}
                  {myDepts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Access ends" hint="Needed for visiting faculty: their access stops after this day.">
              <DateField name="endsAt" />
            </Field>
          </SheetForm>
        </Sheet>
      )}
    </>
  );
}
