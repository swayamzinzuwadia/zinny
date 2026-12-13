import Link from "next/link";
import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { formatDate } from "@/components/format";
import { morphName } from "@/components/motion";
import { Pagination, pageSizeFrom } from "@/components/pagination";
import { statusTone } from "@/components/status";
import { ToastProvider } from "@/components/toast";
import { ActionLink, Avatar, Badge, Empty, PageHeader, Tabs } from "@/components/ui";
import { ROLE_LABELS } from "@/server/authz/roles";
import { platformContext } from "@/server/context";
import { signInAsAction } from "@/modules/zinny-team-panel/actions";
import { NoAccess } from "@/modules/zinny-team-panel/components/bits";
import { EDIT_PERSON, EditPersonSheet, SET_PASSWORD, SetPasswordSheet } from "@/modules/zinny-team-panel/components/person-sheets";
import { isSuperAdmin } from "@/modules/zinny-team-panel/lib/access";
import {
  ACCOUNT_STATES,
  FILTER_ROLES,
  PEOPLE_GROUPS,
  PEOPLE_PAGE_SIZE,
  PEOPLE_SORTS,
  isAccountState,
  isFilterRole,
  isPeopleGroup,
  isPeopleSort,
  listPeople,
  peopleCounts,
  personDetail,
  type PeopleGroup,
  type PeopleSort,
  type PersonRow,
  type SortDir,
} from "@/modules/zinny-team-panel/services/people";
import { universityOptions } from "@/modules/zinny-team-panel/services/universities";

export const metadata = { title: "Users" };

/** The address. The filters keep the names they always had, so old links still work. */
type Search = {
  q?: string;
  university?: string;
  group?: string;
  role?: string;
  account?: string;
  phone?: string;
  from?: string;
  to?: string;
  sort?: string;
  dir?: string;
  page?: string;
  size?: string;
  sheet?: string;
  person?: string;
};

const CUSTOM = new Set<string>(["custom_institute", "custom_department", "custom_platform"]);

/** Role labels for a row, with custom roles by their own names. */
function roleNames(p: PersonRow): string[] {
  const builtIn = p.roles.filter((r) => !CUSTOM.has(r)).map((r) => ROLE_LABELS[r]);
  const custom = p.customRoleNames.length ? p.customRoleNames : p.roles.some((r) => CUSTOM.has(r)) ? [ROLE_LABELS.custom_institute] : [];
  return [...new Set([...builtIn, ...custom])];
}

/** "+91 98200 11041" for an Indian mobile number; anything else as it was saved. */
function phoneText(phone: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(phone);
  return m ? `+91 ${m[1]} ${m[2]}` : phone;
}

function AccountBadge({ state }: { state: "active" | "invited" }) {
  const s = statusTone("account", state);
  return <Badge tone={s.tone}>{s.word}</Badge>;
}

export default async function UsersPage({ searchParams }: { searchParams: Promise<Search> }) {
  const actor = await platformContext();
  if (!isSuperAdmin(actor)) return <NoAccess section="Users" who="Only Super Admins" />;
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const universityId = sp.university ?? "";
  const group: PeopleGroup = sp.group && isPeopleGroup(sp.group) ? sp.group : "all";
  const pageNo = Math.max(1, Number(sp.page) || 1);
  const pageSize = pageSizeFrom(sp.size, PEOPLE_PAGE_SIZE);
  const role = sp.role && isFilterRole(sp.role) ? sp.role : undefined;
  const account = sp.account && isAccountState(sp.account) ? sp.account : undefined;
  const phone = sp.phone === "yes" || sp.phone === "no" ? sp.phone : undefined;
  const joinedFrom = sp.from ?? "";
  const joinedTo = sp.to ?? "";
  const sort: PeopleSort = sp.sort && isPeopleSort(sp.sort) ? sp.sort : "name";
  const dir: SortDir = sp.dir === "desc" ? "desc" : "asc";

  const [{ rows, total, page }, counts, institutes] = await Promise.all([
    listPeople(actor, { q, universityId, group, role, account, phone, joinedFrom, joinedTo, sort, dir, page: pageNo, pageSize }),
    peopleCounts(actor, universityId),
    universityOptions(actor),
  ]);

  // A sheet asked for in the address: the person from this page, or looked up (a shared link).
  const sheet = sp.sheet === EDIT_PERSON || sp.sheet === SET_PASSWORD ? sp.sheet : null;
  const sheetPerson = sheet && sp.person ? (rows.find((r) => r.userId === sp.person) ?? (await personDetail(actor, sp.person).then((d) => ({ userId: d.person.id, ...d.person })).catch(() => null))) : null;

  /** The same list with other filters; the page starts again. */
  const href = (over: Partial<Record<keyof Search, string>>) => {
    const p = new URLSearchParams();
    const next = { q, university: universityId, group: group === "all" ? "" : group, role: role ?? "", account: account ?? "", phone: phone ?? "", from: joinedFrom, to: joinedTo, sort: sort === "name" ? "" : sort, dir: dir === "asc" ? "" : dir, size: pageSize === PEOPLE_PAGE_SIZE ? "" : String(pageSize), ...over };
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    const s = p.toString();
    return `/platform/people${s ? `?${s}` : ""}`;
  };
  const filtered = !!(q || universityId || role || account || phone || joinedFrom || joinedTo);
  // A person at two institutes has two rows; only the first grows into their page.
  const firstRow = new Set<PersonRow>();
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.userId)) continue;
    seen.add(r.userId);
    firstRow.add(r);
  }

  const columns: Column<PersonRow>[] = [
    {
      key: "name",
      header: "Name",
      priority: 1,
      sortable: true,
      width: "minmax(176px, 1.6fr)",
      render: (p) => <RowTitle lead={<Avatar name={p.name} size={32} />} title={p.name} meta={p.email} />,
    },
    {
      key: "institute",
      header: "Institute",
      priority: 1,
      sortable: true,
      width: "minmax(0, 1.2fr)",
      stack: "value",
      render: (p) =>
        p.universityId ? (
          <Link href={`/platform/institutes/${p.universityId}`} title={p.universityName ?? undefined} className="min-w-0 truncate rounded-chip hover:text-brand">
            {p.universityName}
          </Link>
        ) : (
          <span className="truncate text-muted">{p.roles.length ? "Zinny team" : "No institute"}</span>
        ),
    },
    {
      key: "role",
      header: "Role",
      priority: 2,
      width: "minmax(0, 1.2fr)",
      stack: "value",
      render: (p) => (p.roles.length === 0 ? <span className="truncate text-muted">Marketplace account</span> : roleNames(p).join(", ")),
    },
    {
      key: "phone",
      header: "Mobile",
      priority: 3,
      // A whole number fits: "+91 98200 11041".
      width: 136,
      render: (p) => (p.phone ? <span className="truncate tabular-nums">{phoneText(p.phone)}</span> : <span className="text-muted">Not set</span>),
    },
    {
      key: "account",
      header: "Account",
      priority: 2,
      sortable: true,
      width: 92,
      stack: "status",
      render: (p) => <AccountBadge state={p.canSignIn ? "active" : "invited"} />,
    },
    {
      key: "joined",
      header: "Joined",
      priority: 3,
      sortable: true,
      // A date from another year fits: "28 Nov 2025".
      width: 108,
      render: (p) => (
        <time dateTime={p.joinedAt.toISOString()} className="truncate tabular-nums" title={formatDate(p.joinedAt)}>
          {formatDate(p.joinedAt, { year: "auto" })}
        </time>
      ),
    },
  ];

  return (
    <>
      <ToastProvider />
      <PageHeader
        title="Users"
        subtitle="Every account on Zinny, at every institute and on the Zinny team."
        about={{
          label: "About this page",
          content:
            "Institute admins, staff, students, parents, marketplace learners and the Zinny team. A person at two institutes has a row for each. Edit anyone's details, set their password or sign in as them from their row, or open them for more. Only Super Admins can open this page, and each view is kept in the activity log.",
        }}
      />

      <Tabs
        variant="pills"
        label="Filter users by group"
        active={group}
        tabs={(Object.keys(PEOPLE_GROUPS) as PeopleGroup[]).map((g) => ({ key: g, label: PEOPLE_GROUPS[g].label, href: href({ group: g === "all" ? "" : g }), count: counts[g] }))}
      />

      <FilterBar
        search={{ label: "Search users", placeholder: "Name, email, phone or role" }}
        filters={[
          { key: "university", label: "Institute", anyLabel: "All institutes", options: institutes.map((u) => ({ value: u.id, label: u.name })) },
          { key: "role", label: "Role", anyLabel: "Any role", options: FILTER_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })) },
          { key: "account", label: "Account", anyLabel: "Any account", options: (Object.keys(ACCOUNT_STATES) as (keyof typeof ACCOUNT_STATES)[]).map((a) => ({ value: a, label: ACCOUNT_STATES[a] })) },
          {
            key: "phone",
            label: "Mobile number",
            anyLabel: "Either",
            more: true,
            options: [
              { value: "yes", label: "Has a mobile number" },
              { value: "no", label: "No mobile number" },
            ],
          },
          { kind: "dates", label: "Joined", fromKey: "from", toKey: "to", more: true },
        ]}
        sort={{ options: (Object.keys(PEOPLE_SORTS) as PeopleSort[]).map((k) => ({ value: k, label: PEOPLE_SORTS[k] })), defaultKey: "name" }}
        count={total}
        noun={["user", "users"]}
      />

      <DataTable
        label="Users"
        columns={columns}
        rows={rows}
        rowKey={(p) => `${p.userId}-${p.universityId ?? "none"}`}
        rowHref={(p) => `/platform/people/${p.userId}`}
        rowMorph={(p) => (firstRow.has(p) ? morphName("person", p.userId) : undefined)}
        rowLabel={(p) => p.name}
        sort={{ key: sort, dir }}
        defaultSort={{ key: "name", dir: "asc" }}
        actions={(p) => ({
          primary:
            p.userId === actor.userId
              ? null
              : {
                  label: "Sign in as",
                  icon: "place",
                  action: signInAsAction,
                  fields: { userId: p.userId, ...(p.universityId ? { universityId: p.universityId } : {}) },
                  confirm: {
                    title: `Sign in as ${p.name}?`,
                    body: "You can do anything they can, for up to 2 hours. Everything is recorded as them, with your name alongside.",
                    confirmLabel: "Sign in as them",
                  },
                },
          more: [
            { label: "Edit details", sheet: { sheet: EDIT_PERSON, params: { person: p.userId } } },
            { label: "Set password", icon: "key", sheet: { sheet: SET_PASSWORD, params: { person: p.userId } } },
          ],
        })}
        empty={
          <Empty title={q ? `No users match “${q}”` : filtered ? "No users match these filters" : "No users here yet"}>
            {filtered ? "Search by name, email, mobile number, role or institute, or clear the filters." : "People appear here as soon as an institute adds them or they sign up."}
            {filtered && (
              <div className="mt-4">
                <ActionLink href={href({ q: "", university: "", role: "", account: "", phone: "", from: "", to: "" })}>Clear filters</ActionLink>
              </div>
            )}
          </Empty>
        }
      />

      <Pagination page={page} pageSize={pageSize} total={total} defaultSize={PEOPLE_PAGE_SIZE} noun={["user", "users"]} />

      {sheetPerson && sheet === EDIT_PERSON && <EditPersonSheet person={sheetPerson} />}
      {sheetPerson && sheet === SET_PASSWORD && <SetPasswordSheet person={sheetPerson} />}
    </>
  );
}
