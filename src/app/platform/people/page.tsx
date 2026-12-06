import Link from "next/link";
import { statusTone } from "@/components/status";
import { Avatar, Badge, ButtonLabel, Card, Empty, Field, Input, PageHeader, Select, Tabs, Td, buttonClass, cx, ActionLink } from "@/components/ui";
import { ROLE_LABELS } from "@/server/authz/roles";
import { platformContext } from "@/server/context";
import { NoAccess, PanelTable, WIDE_ONLY } from "@/modules/zinny-team-panel/components/bits";
import { PersonActions } from "@/modules/zinny-team-panel/components/person-actions";
import { isSuperAdmin } from "@/modules/zinny-team-panel/lib/access";
import { formatDate } from "@/modules/zinny-team-panel/lib/format";
import {
  ACCOUNT_STATES,
  FILTER_ROLES,
  PEOPLE_GROUPS,
  PEOPLE_SORTS,
  isAccountState,
  isFilterRole,
  isPeopleGroup,
  isPeopleSort,
  listPeople,
  peopleCounts,
  type PeopleGroup,
  type PeopleSort,
  type PersonRow,
  type SortDir,
} from "@/modules/zinny-team-panel/services/people";
import { universityOptions } from "@/modules/zinny-team-panel/services/universities";
import { JoinedFields } from "./joined-fields";

export const metadata = { title: "Users" };

type Search = { q?: string; university?: string; group?: string; role?: string; account?: string; phone?: string; from?: string; to?: string; sort?: string; dir?: string; page?: string };

const CUSTOM = new Set<string>(["custom_institute", "custom_department", "custom_platform"]);

/** Role labels for a row, with custom roles by their own names. */
function roleNames(p: PersonRow): string[] {
  const builtIn = p.roles.filter((r) => !CUSTOM.has(r)).map((r) => ROLE_LABELS[r]);
  const custom = p.customRoleNames.length ? p.customRoleNames : p.roles.some((r) => CUSTOM.has(r)) ? [ROLE_LABELS.custom_institute] : [];
  return [...new Set([...builtIn, ...custom])];
}

export default async function UsersPage({ searchParams }: { searchParams: Promise<Search> }) {
  const actor = await platformContext();
  if (!isSuperAdmin(actor)) return <NoAccess section="Users" who="Only Super Admins" />;
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const universityId = sp.university ?? "";
  const group: PeopleGroup = sp.group && isPeopleGroup(sp.group) ? sp.group : "all";
  const pageNo = Math.max(1, Number(sp.page) || 1);
  const role = sp.role && isFilterRole(sp.role) ? sp.role : undefined;
  const account = sp.account && isAccountState(sp.account) ? sp.account : undefined;
  const phone = sp.phone === "yes" || sp.phone === "no" ? sp.phone : undefined;
  const joinedFrom = sp.from ?? "";
  const joinedTo = sp.to ?? "";
  const sort: PeopleSort = sp.sort && isPeopleSort(sp.sort) ? sp.sort : "name";
  const dir: SortDir = sp.dir === "desc" ? "desc" : "asc";

  const [{ rows, hasMore, page }, counts, institutes] = await Promise.all([
    listPeople(actor, { q, universityId, group, role, account, phone, joinedFrom, joinedTo, sort, dir, page: pageNo }),
    peopleCounts(actor, universityId),
    universityOptions(actor),
  ]);
  const href = (over: Partial<Record<keyof Search, string>>) => {
    const p = new URLSearchParams();
    const next = {
      q,
      university: universityId,
      group: group === "all" ? "" : group,
      role: role ?? "",
      account: account ?? "",
      phone: phone ?? "",
      from: joinedFrom,
      to: joinedTo,
      sort: sort === "name" ? "" : sort,
      dir: dir === "asc" ? "" : dir,
      page: "",
      ...over,
    };
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    const s = p.toString();
    return `/platform/people${s ? `?${s}` : ""}`;
  };
  const filtered = !!(q || universityId || role || account || phone || joinedFrom || joinedTo);
  const reset = { q: "", university: "", role: "", account: "", phone: "", from: "", to: "", sort: "", dir: "" };

  /** A column header that sorts by that column, and flips the direction when it already is the sort. */
  const sortHead = (key: PeopleSort, className?: string) => ({
    className,
    label: (
      <Link
        href={href({ sort: key === "name" ? "" : key, dir: sort === key && dir === "asc" ? "desc" : "" })}
        aria-label={`Sort by ${PEOPLE_SORTS[key].toLowerCase()}${sort === key ? (dir === "asc" ? ", now ascending" : ", now descending") : ""}`}
        className={cx("inline-flex items-center gap-1 hover:text-ink", sort === key && "font-medium text-ink")}
      >
        {PEOPLE_SORTS[key]}
        <span aria-hidden className="text-caption">
          {sort === key ? (dir === "asc" ? "▲" : "▼") : ""}
        </span>
      </Link>
    ),
  });

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Every account on Zinny: institute admins, staff, students, parents, marketplace learners and the Zinny team. Edit anyone's details, set their password or sign in as them from their row, or open them for more. Only Super Admins can open this page, and each view is kept in the activity log."
      />

      <Tabs
        variant="pills"
        label="Filter users by group"
        active={group}
        tabs={(Object.keys(PEOPLE_GROUPS) as PeopleGroup[]).map((g) => ({ key: g, label: PEOPLE_GROUPS[g].label, href: href({ group: g === "all" ? "" : g }), count: counts[g] }))}
      />

      <Card className="mb-6">
        {/* Keyed on the search, so after every search and after "Clear filters" (a link, which
            keeps the page on screen) its fields start again from the filters in the address. */}
        <form key={href({})} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" role="search" aria-label="Filter users">
          {group !== "all" && <input type="hidden" name="group" value={group} />}
          <div className="xl:col-span-2">
            <Field label="Search">
              <Input name="q" type="search" defaultValue={q} placeholder="Name, email, phone, role or institute" />
            </Field>
          </div>
          <Field label="Institute">
            <Select name="university" defaultValue={universityId}>
              <option value="">All institutes</option>
              {institutes.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Role">
            <Select name="role" defaultValue={role ?? ""}>
              <option value="">Any role</option>
              {FILTER_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Account">
            <Select name="account" defaultValue={account ?? ""}>
              <option value="">Any account</option>
              {(Object.keys(ACCOUNT_STATES) as (keyof typeof ACCOUNT_STATES)[]).map((a) => (
                <option key={a} value={a}>
                  {ACCOUNT_STATES[a]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Mobile number">
            <Select name="phone" defaultValue={phone ?? ""}>
              <option value="">Either</option>
              <option value="yes">Has a mobile number</option>
              <option value="no">No mobile number</option>
            </Select>
          </Field>
          <JoinedFields from={joinedFrom} to={joinedTo} />
          <Field label="Sort by">
            <Select name="sort" defaultValue={sort}>
              {(Object.keys(PEOPLE_SORTS) as PeopleSort[]).map((k) => (
                <option key={k} value={k}>
                  {PEOPLE_SORTS[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Order">
            <Select name="dir" defaultValue={dir}>
              <option value="asc">Ascending (A to Z, oldest first)</option>
              <option value="desc">Descending (Z to A, newest first)</option>
            </Select>
          </Field>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2 xl:col-span-4">
            <button type="submit" className={buttonClass("primary")}>
              <ButtonLabel icon="check">Apply filters</ButtonLabel>
            </button>
            {(filtered || sort !== "name" || dir !== "asc") && <ActionLink href={href(reset)}>Clear filters</ActionLink>}
          </div>
        </form>
      </Card>

      {rows.length === 0 ? (
        <Empty title="No users match">Try another search, or clear the filters.</Empty>
      ) : (
        <PanelTable
          head={[
            sortHead("name"),
            sortHead("institute"),
            "Role",
            { label: "Phone", className: WIDE_ONLY },
            sortHead("account"),
            sortHead("joined", WIDE_ONLY),
            { label: <span className="sr-only">Actions</span> },
          ]}
        >
          {rows.map((p) => (
            <tr key={`${p.userId}-${p.universityId ?? "none"}`} className="hover:bg-canvas/60">
              <Td>
                <Link href={`/platform/people/${p.userId}`} className="flex items-center gap-3">
                  <Avatar name={p.name} size={34} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink hover:text-brand">{p.name}</span>
                    <span className="block truncate text-meta text-muted">{p.email}</span>
                  </span>
                </Link>
              </Td>
              <Td>
                {p.universityId ? (
                  <Link href={`/platform/institutes/${p.universityId}`} className="hover:text-brand">
                    {p.universityName}
                  </Link>
                ) : p.roles.length ? (
                  <span className="text-muted">Zinny team</span>
                ) : (
                  <span className="text-muted">No institute</span>
                )}
              </Td>
              <Td>
                <span className="text-meta">{p.roles.length === 0 ? <span className="text-muted">Marketplace account</span> : roleNames(p).join(", ")}</span>
              </Td>
              <Td className={cx(WIDE_ONLY, "whitespace-nowrap tabular")}>{p.phone ?? <span className="text-muted">Not set</span>}</Td>
              <Td className="whitespace-nowrap">
                <AccountBadge state={p.canSignIn ? "active" : "invited"} />
              </Td>
              <Td className={cx(WIDE_ONLY, "whitespace-nowrap tabular")}>{formatDate(p.joinedAt.toISOString().slice(0, 10))}</Td>
              <Td className="text-right">
                <PersonActions userId={p.userId} name={p.name} email={p.email} phone={p.phone} universityId={p.universityId} self={p.userId === actor.userId} />
              </Td>
            </tr>
          ))}
        </PanelTable>
      )}

      {(page > 1 || hasMore) && (
        <div className="mt-5 flex items-center justify-between text-body">
          {page > 1 ? (
            <ActionLink href={href({ page: String(page - 1) })} icon="back">
              Previous page
            </ActionLink>
          ) : (
            <span />
          )}
          <span className="text-muted">Page {page}</span>
          {hasMore ? (
            <ActionLink href={href({ page: String(page + 1) })} icon="forward">
              Next page
            </ActionLink>
          ) : (
            <span />
          )}
        </div>
      )}
    </>
  );
}

function AccountBadge({ state }: { state: "active" | "invited" }) {
  const s = statusTone("account", state);
  return <Badge tone={s.tone}>{s.word}</Badge>;
}
