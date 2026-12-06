import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { formatDate, formatMoney, formatPercent } from "@/components/format";
import { Pagination, pageSizeFrom } from "@/components/pagination";
import { PageHeader } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { marketplaceBuyers, type BuyerRow } from "@/modules/marketplace/area";
import { LockedAreaPage, MarketplaceAreaNav } from "@/modules/marketplace/components/area";
import { MarketplaceNoAccess } from "@/modules/marketplace/components/no-access";
import { nullIfForbidden, sellerGate } from "@/modules/marketplace/gate";

export const metadata = { title: "Marketplace buyers" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const SUBTITLE = "Everyone who paid for something you sell on the marketplace, one row each.";

/**
 * Marketplace › Buyers (admin redesign 4.8): one row per buyer with what they bought, what
 * they spent before GST, their first and last purchase, their progress, and whether they were
 * already your student or came new through the marketplace. A row opens the student.
 */
export default async function MarketplaceBuyers({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams?: Promise<Search> }) {
  const { uni } = await params;
  const sp: Search = (await searchParams) ?? {};
  const { actor, university } = await spaceContext(uni);
  const gate = await sellerGate(actor).catch(nullIfForbidden);
  if (!gate) return <MarketplaceNoAccess title="Buyers" />;
  if (gate.locked) return <LockedAreaPage uni={uni} active="buyers" title="Buyers" subtitle={SUBTITLE} gate={gate} />;
  const here = await hrefs(uni);
  const kind = one(sp.came) === "new" ? "new" : one(sp.came) === "existing" ? "existing" : undefined;
  const data = await marketplaceBuyers(actor, { q: one(sp.q), kind, page: Number(one(sp.page)) || 1, size: pageSizeFrom(one(sp.size), 50) });
  const tz = university.timezone;

  const columns: Column<BuyerRow>[] = [
    { key: "name", header: "Buyer", priority: 1, width: "minmax(180px, 1.5fr)", render: (b) => <RowTitle title={b.name} meta={b.email} /> },
    {
      key: "bought",
      header: "Bought",
      priority: 2,
      width: "minmax(160px, 1.8fr)",
      render: (b) => (
        <span className="min-w-0 truncate" title={b.bought.join(", ")}>
          {b.bought.join(", ") || "A listing no longer on record"}
        </span>
      ),
    },
    { key: "spend", header: "Spent", align: "right", priority: 1, width: 104, render: (b) => formatMoney(b.spendPaise) },
    { key: "first", header: "First bought", priority: 3, width: 112, render: (b) => <span className="tabular-nums">{formatDate(b.firstAt, { year: "auto", timeZone: tz })}</span> },
    { key: "last", header: "Last bought", priority: 3, width: 112, render: (b) => <span className="tabular-nums">{formatDate(b.lastAt, { year: "auto", timeZone: tz })}</span> },
    {
      key: "progress",
      header: "Progress",
      priority: 3,
      align: "right",
      width: 96,
      render: (b) => (b.progress === null ? <span className="text-muted">Not tracked</span> : formatPercent(b.progress / 100)),
    },
    { key: "came", header: "Came from", priority: 2, width: 208, stack: "value", render: (b) => (b.newThroughMarketplace ? "New through the marketplace" : "Already your student") },
  ];

  return (
    <>
      <MarketplaceAreaNav uni={uni} active="buyers" />
      <PageHeader
        title="Buyers"
        subtitle={SUBTITLE}
        about={{ label: "About buyers", content: "Spent is before GST, over every paid marketplace order. Progress is the average across the recorded courses they bought. A buyer who joined your institute through the marketplace has a student record that says so." }}
      />
      <FilterBar
        search={{ label: "Search buyers", placeholder: "Name or email" }}
        filters={[
          {
            key: "came",
            label: "Came from",
            anyLabel: "Anywhere",
            options: [
              { value: "new", label: "New through the marketplace", count: data.counts.new },
              { value: "existing", label: "Already your student", count: data.counts.existing },
            ],
          },
        ]}
        count={data.total}
        noun={["buyer", "buyers"]}
      />
      <DataTable
        label="Marketplace buyers"
        columns={columns}
        rows={data.rows}
        rowKey={(b) => b.userId}
        rowHref={(b) => (b.studentId && data.canOpen ? here.app(`/admin/users/students/${b.studentId}`) : null)}
        rowLabel={(b) => b.name}
        empty={
          <div className="py-6 text-center">
            <p className="text-lead font-medium text-ink">{one(sp.q) || kind ? "No buyers match" : "No buyers yet"}</p>
            <p className="mt-1 text-body text-muted">{one(sp.q) || kind ? "Search by name or email, or clear the filter." : "People who pay for your listings show here."}</p>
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
