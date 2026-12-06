import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { formatMoney } from "@/components/format";
import type { MenuEntry } from "@/components/menu";
import { morphName } from "@/components/motion";
import { Pagination, pageSizeFrom } from "@/components/pagination";
import { ButtonLink, PageHeader, Tabs } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { can } from "@/server/core";
import { hrefs } from "@/server/site/context";
import { removeListingAction, setListingStatusAction } from "@/modules/marketplace/actions";
import { gstPercentOf, listingRows, newListingOptions, standOf, type StandKey } from "@/modules/marketplace/area";
import { putOnSaleRefusal } from "@/modules/marketplace/components/admin";
import { ListingStatusBadge, LockedAreaPage, MarketplaceAreaNav } from "@/modules/marketplace/components/area";
import { NEW_LISTING, NewListingSheet, SELL_KINDS, SELL_LABEL, sourceCourseId } from "@/modules/marketplace/components/listing-sheets";
import { MarketplaceNoAccess } from "@/modules/marketplace/components/no-access";
import { nullIfForbidden, sellerGate } from "@/modules/marketplace/gate";
import type { ListingKind } from "@/modules/marketplace/schema";
import { marketplaceLinks } from "@/modules/marketplace/public-links";

export const metadata = { title: "Listings" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** The tabs of 4.8, each a listing status; "All" first. In review and Changes needed fill once Zinny reviews listings (part 14). */
const TABS: { key: "all" | StandKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "live", label: "On sale" },
  { key: "in_review", label: "In review" },
  { key: "changes_needed", label: "Changes needed" },
  { key: "paused", label: "Paused" },
  { key: "off_sale", label: "Off sale" },
  { key: "removed", label: "Removed" },
];

const SORTS = { newest: "Date listed", title: "Title", sold: "Sold", sales: "Sales" } as const;
type Sort = keyof typeof SORTS;

const SUBTITLE = "Recorded courses, lectures, combos and seats in your live batches, on sale to anyone on Zinny. Prices are before GST.";

/**
 * Marketplace › Listings (admin redesign 4.8): every listing by its status, filtered by kind and
 * searched, with New listing (a sheet in 4 steps, for every kind) and each row's Pause or Put
 * back on sale. Combos are a kind here, not a page of their own.
 */
export default async function Listings({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams?: Promise<Search> }) {
  const { uni } = await params;
  const sp: Search = (await searchParams) ?? {};
  const { actor, university } = await spaceContext(uni);
  const gate = await sellerGate(actor).catch(nullIfForbidden);
  if (!gate) return <MarketplaceNoAccess title="Listings" />;
  if (gate.locked) return <LockedAreaPage uni={uni} active="listings" title="Listings" subtitle={SUBTITLE} gate={gate} />;
  const here = await hrefs(uni);
  const market = await marketplaceLinks();
  const listingsHref = here.app("/admin/marketplace/listings");

  const all = (await listingRows(actor)).map((r) => ({ ...r, stand: standOf(gate, r) }));
  const tab = (TABS.find((t) => t.key === one(sp.tab))?.key ?? "all") as (typeof TABS)[number]["key"];
  const kind = (SELL_KINDS.find((k) => k.kind === one(sp.kind))?.kind ?? "") as ListingKind | "";
  const q = one(sp.q).trim().toLowerCase().slice(0, 80);
  const sort: Sort = (Object.keys(SORTS) as Sort[]).includes(one(sp.sort) as Sort) ? (one(sp.sort) as Sort) : "newest";
  const dir = one(sp.dir) === "asc" ? "asc" : one(sp.dir) === "desc" ? "desc" : sort === "title" ? "asc" : "desc";

  // Counts follow the kind and the search, so each tab says what a click on it shows.
  const matching = all.filter((r) => (!kind || r.kind === kind) && (!q || r.title.toLowerCase().includes(q) || r.includes.some((t) => t.toLowerCase().includes(q))));
  const counts = Object.fromEntries(TABS.map((t) => [t.key, t.key === "all" ? matching.filter((r) => r.stand.key !== "removed").length : matching.filter((r) => r.stand.key === t.key).length]));
  const inTab = matching.filter((r) => (tab === "all" ? r.stand.key !== "removed" : r.stand.key === tab));
  const sign = dir === "asc" ? 1 : -1;
  const sorted = [...inTab].sort((a, b) => {
    if (sort === "title") return sign * a.title.localeCompare(b.title);
    if (sort === "sold") return sign * (a.orders - b.orders) || a.title.localeCompare(b.title);
    if (sort === "sales") return sign * (a.salesPaise - b.salesPaise) || a.title.localeCompare(b.title);
    return sign * (a.createdAt.getTime() - b.createdAt.getTime());
  });
  const pageSize = pageSizeFrom(one(sp.size), 50);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const page = Math.min(Math.max(1, Number(one(sp.page)) || 1), pages);
  const shown = sorted.slice((page - 1) * pageSize, page * pageSize);

  const tabHref = (key: string) => {
    const p = new URLSearchParams();
    if (key !== "all") p.set("tab", key);
    if (kind) p.set("kind", kind);
    if (q) p.set("q", one(sp.q));
    const s = p.toString();
    return `${listingsHref}${s ? `?${s}` : ""}`;
  };

  // The New listing sheet, when the address asks for it.
  const sheet = one(sp.sheet) === NEW_LISTING && gate.canSell;
  const options = sheet ? await newListingOptions(actor, one(sp.course) || undefined) : null;
  const gst = options ? await gstPercentOf(actor, sourceCourseId(options, sp)) : 0;

  type Row = (typeof all)[number];
  const sells = (r: Row) => gate.canSell && can(actor, "marketplace.manage", { universityId: university.id, departmentIds: [r.departmentId] });
  const columns: Column<Row>[] = [
    {
      key: "title",
      header: "Listing",
      priority: 1,
      sortable: true,
      width: "minmax(220px, 3fr)",
      render: (r) => <RowTitle title={r.title} meta={r.includes.length ? r.includes.join(" + ") : r.batch ? `${r.batch.batchName} · ${r.batch.seatsTaken} of ${r.batch.seatLimit} seats taken` : r.description || SELL_LABEL[r.kind]} />,
    },
    { key: "kind", header: "Kind", priority: 3, width: 160, render: (r) => SELL_LABEL[r.kind] },
    {
      key: "price",
      header: university.gstEnabled ? "Price before GST" : "Price",
      align: "right",
      priority: 2,
      width: 152,
      render: (r) => (
        <span className="truncate tabular-nums" title={university.gstEnabled ? "Before GST, which is added at checkout" : "No GST: this is what buyers pay"}>
          {r.compareAtPaise && <s className="mr-1.5 text-meta text-muted">{formatMoney(r.compareAtPaise)}</s>}
          {formatMoney(r.pricePaise)}
        </span>
      ),
    },
    { key: "sold", header: "Sold", align: "right", priority: 3, width: 64, sortable: true, render: (r) => r.orders },
    { key: "sales", header: "Sales", align: "right", priority: 2, width: 104, sortable: true, render: (r) => formatMoney(r.salesPaise) },
    { key: "status", header: "Status", priority: 1, width: 168, stack: "status", render: (r) => <ListingStatusBadge stand={r.stand} /> },
  ];

  const actions = (r: Row) => {
    if (r.stand.key === "removed") return null;
    const record = here.app(`/admin/marketplace/listings/${r.id}`);
    const more: MenuEntry[] = [];
    if (sells(r)) more.push({ label: "Edit listing", href: `${record}?sheet=edit-listing` });
    more.push({ label: "Open the listing", icon: "forward", href: record });
    if (r.stand.key === "live") more.push({ label: "See it as buyers do", icon: "view", href: market(`/marketplace/${r.id}`) });
    if (sells(r)) more.push({ label: "Make a code for it", icon: "add", href: here.app(`/admin/marketplace/codes?sheet=new-code&listing=${r.id}`) });
    if (sells(r) && r.kind === "batch")
      more.push({
        label: "Remove",
        action: removeListingAction,
        fields: { uni, listingId: r.id, stay: "1" },
        confirm: {
          title: `Remove ${r.title} from the marketplace?`,
          body: "New buyers can't get a seat in this batch any more. People who bought one keep it, and you can list the batch again later.",
          confirmLabel: "Remove listing",
          destructive: true,
        },
      });
    if (!sells(r)) return { more };
    const toLive = r.status !== "live";
    const refusal = toLive ? putOnSaleRefusal(gate, r.kind) : null;
    return {
      primary: {
        label: toLive ? "Put back on sale" : "Pause",
        icon: toLive ? ("resend" as const) : ("pause" as const),
        action: setListingStatusAction,
        fields: { uni, listingId: r.id, status: toLive ? "live" : "paused" },
        disabled: !!refusal,
        hint: refusal ?? undefined,
      },
      more,
    };
  };

  return (
    <>
      <MarketplaceAreaNav uni={uni} active="listings" />
      <PageHeader
        title="Listings"
        subtitle={SUBTITLE}
        actions={
          gate.canSell && !gate.paused ? (
            <ButtonLink href={`${listingsHref}?sheet=${NEW_LISTING}`} icon="add">
              New listing
            </ButtonLink>
          ) : undefined
        }
      />
      <Tabs label="Listings by status" active={tab} tabs={TABS.map((t) => ({ key: t.key, label: t.label, href: tabHref(t.key), count: counts[t.key] }))} />
      <FilterBar
        search={{ label: "Search listings", placeholder: "Title, or a course in a combo" }}
        filters={[{ key: "kind", label: "Kind", anyLabel: "Every kind", options: SELL_KINDS.map((k) => ({ value: k.kind, label: k.label })) }]}
        sort={{ options: (Object.keys(SORTS) as Sort[]).map((k) => ({ value: k, label: SORTS[k] })), defaultKey: "newest", defaultDir: "desc" }}
        count={inTab.length}
        noun={["listing", "listings"]}
      />
      <DataTable
        label="Listings"
        columns={columns}
        rows={shown}
        rowKey={(r) => r.id}
        rowHref={(r) => here.app(`/admin/marketplace/listings/${r.id}`)}
        rowMorph={(r) => morphName("listing", r.id)}
        rowLabel={(r) => r.title}
        sort={{ key: sort, dir }}
        defaultSort={{ key: "newest", dir: "desc" }}
        actions={actions}
        empty={
          all.length === 0 ? (
            <div className="py-6 text-center">
              <p className="text-lead font-medium text-ink">Nothing on sale yet</p>
              <p className="mx-auto mt-1 max-w-[60ch] text-body text-muted">
                {gate.canSell ? "A listing puts a recorded course, a lecture, a combo or a seat in a live batch in front of every learner on Zinny." : "Listings your institute puts on sale show here."}
              </p>
              {gate.canSell && !gate.paused && (
                <div className="mt-4 flex justify-center">
                  <ButtonLink href={`${listingsHref}?sheet=${NEW_LISTING}`} icon="add">
                    New listing
                  </ButtonLink>
                </div>
              )}
            </div>
          ) : (
            <div className="py-6 text-center">
              <p className="text-lead font-medium text-ink">No listings match</p>
              <p className="mt-1 text-body text-muted">{q ? `Nothing here matches “${one(sp.q)}”. Check the spelling or clear the search.` : "Nothing has this status. Try another tab, or clear the kind."}</p>
            </div>
          )
        }
      />
      {sorted.length > pageSize && (
        <div className="mt-4">
          <Pagination page={page} pageSize={pageSize} total={sorted.length} noun={["listing", "listings"]} />
        </div>
      )}
      {options && (
        <NewListingSheet
          uni={uni}
          listingsHref={listingsHref}
          batchesHref={here.app("/admin/products/batches")}
          search={sp}
          options={options}
          liveAllowed={gate.access.liveAllowed}
          paused={gate.paused}
          institute={university.name}
          gstRatePercent={gst}
          timeZone={university.timezone}
        />
      )}
    </>
  );
}
