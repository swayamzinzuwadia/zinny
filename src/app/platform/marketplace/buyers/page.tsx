import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { formatDate, formatMoney } from "@/components/format";
import { Pagination, pageSizeFrom } from "@/components/pagination";
import { PageHeader } from "@/components/ui";
import { canPlatform, hasRole } from "@/server/core";
import { platformContext } from "@/server/context";
import { ZINNY_TZ } from "@/modules/marketplace/analytics";
import { ZinnyMarketplaceNav, ZinnyNoAccess } from "@/modules/marketplace/components/zinny-nav";
import { zinnyMarketplaceBuyers, type ZinnyBuyerRow } from "@/modules/marketplace/zinny";

export const metadata = { title: "Marketplace buyers" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * Zinny's Marketplace › Buyers (admin redesign 3.2): marketplace learners with their purchases,
 * spend before GST, the institutes they bought from and their first and last purchase. Opening
 * the person (People › Accounts) is for Super Admins. For platform.marketplace.
 */
export default async function ZinnyMarketplaceBuyers({ searchParams }: { searchParams?: Promise<Search> }) {
  const actor = await platformContext();
  if (!canPlatform(actor, "platform.marketplace")) return <ZinnyNoAccess title="Marketplace buyers" who="people who decide on sellers" />;
  const sp: Search = (await searchParams) ?? {};
  const data = await zinnyMarketplaceBuyers(actor, { q: one(sp.q), page: Number(one(sp.page)) || 1, size: pageSizeFrom(one(sp.size), 50) });
  // The person's page (People) opens for Super Admins only; no platform action says that, so ask core for the role.
  const opensPeople = hasRole(actor, ["super_admin"]);

  const columns: Column<ZinnyBuyerRow>[] = [
    { key: "name", header: "Buyer", priority: 1, width: "minmax(180px, 1.5fr)", render: (b) => <RowTitle title={b.name} meta={b.email} /> },
    { key: "orders", header: "Purchases", align: "right", priority: 2, width: 96, render: (b) => b.orders },
    { key: "spend", header: "Spent", align: "right", priority: 1, width: 104, render: (b) => formatMoney(b.spendPaise) },
    {
      key: "institutes",
      header: "Bought from",
      priority: 2,
      width: "minmax(140px, 1.4fr)",
      render: (b) => (
        <span className="min-w-0 truncate" title={b.institutes.join(", ")}>
          {b.institutes.join(", ")}
        </span>
      ),
    },
    { key: "first", header: "First bought", priority: 3, width: 112, render: (b) => <span className="tabular-nums">{formatDate(b.firstAt, { year: "auto", timeZone: ZINNY_TZ })}</span> },
    { key: "last", header: "Last bought", priority: 3, width: 112, render: (b) => <span className="tabular-nums">{formatDate(b.lastAt, { year: "auto", timeZone: ZINNY_TZ })}</span> },
    { key: "who", header: "Account", priority: 3, width: 152, render: (b) => (b.independent ? "Signed up on their own" : "An institute's student") },
  ];

  return (
    <>
      <ZinnyMarketplaceNav actor={actor} active="buyers" />
      <PageHeader title="Buyers" subtitle="Everyone who paid for something on the marketplace, at any institute. Spent is before GST." />
      <FilterBar search={{ label: "Search buyers", placeholder: "Name or email" }} count={data.total} noun={["buyer", "buyers"]} />
      <DataTable
        label="Marketplace buyers across institutes"
        columns={columns}
        rows={data.rows}
        rowKey={(b) => b.userId}
        rowHref={opensPeople ? (b) => `/platform/people/${b.userId}` : undefined}
        rowLabel={(b) => b.name}
        empty={
          <div className="py-6 text-center">
            <p className="text-lead font-medium text-ink">{one(sp.q) ? "No buyers match" : "No buyers yet"}</p>
            <p className="mt-1 text-body text-muted">{one(sp.q) ? "Search by name or email." : "Learners show here once they pay for something on the marketplace."}</p>
          </div>
        }
      />
      {data.total > 0 && (
        <div className="mt-4">
          <Pagination page={data.page} pageSize={data.size} total={data.total} noun={["buyer", "buyers"]} />
        </div>
      )}
    </>
  );
}
