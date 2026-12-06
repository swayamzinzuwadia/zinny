import { DataTable, RowTitle, type Column } from "@/components/data-table";
import { formatMoney } from "@/components/format";
import { statusTone } from "@/components/status";
import { Badge, ButtonLink, PageHeader } from "@/components/ui";
import { can, reach } from "@/server/core";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { setCodeStatusAction } from "@/modules/marketplace/actions";
import { codeRows, listingRows, type CodeRow } from "@/modules/marketplace/area";
import { LockedAreaPage, MarketplaceAreaNav } from "@/modules/marketplace/components/area";
import { codeTakesOff, codeWhen } from "@/modules/marketplace/components/codes";
import { NewCodeSheet } from "@/modules/marketplace/components/listing-sheets";
import { MarketplaceNoAccess } from "@/modules/marketplace/components/no-access";
import { nullIfForbidden, sellerGate } from "@/modules/marketplace/gate";

export const metadata = { title: "Discount codes" };

const SUBTITLE = "Codes buyers type on a listing before they pay. They come off the price before GST, and the price never drops below ₹1.";

/**
 * Marketplace › Discount codes (admin redesign 4.8): each code with what it takes off, what it
 * works on, its dates, its uses, the discount it gave and the paid orders it was used on. New
 * code opens a sheet; Pause and Switch back on sit on each row. Codes keep working while Zinny
 * has paused the institute's selling, so it can still fix its deals.
 */
export default async function Codes({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams?: Promise<{ listing?: string }> }) {
  const { uni } = await params;
  const sp = (await searchParams) ?? {};
  const { actor, university } = await spaceContext(uni);
  const gate = await sellerGate(actor).catch(nullIfForbidden);
  if (!gate) return <MarketplaceNoAccess title="Discount codes" />;
  if (gate.locked) return <LockedAreaPage uni={uni} active="codes" title="Discount codes" subtitle={SUBTITLE} gate={gate} />;
  const here = await hrefs(uni);
  const [codes, listings] = await Promise.all([codeRows(actor), listingRows(actor)]);
  const everything = reach(actor, "marketplace.manage", university.id).all;
  const own = listings.filter((l) => l.status !== "removed" && can(actor, "marketplace.manage", { universityId: university.id, departmentIds: [l.departmentId] }));
  const canMake = gate.canSell && (everything || own.length > 0);
  const codesHref = here.app("/admin/marketplace/codes");
  const listingHref = (id: string) => here.app(`/admin/marketplace/listings/${id}`);
  const mayChange = (c: CodeRow) => gate.canSell && (c.listingId ? own.some((l) => l.id === c.listingId) : everything);

  const columns: Column<CodeRow>[] = [
    {
      key: "code",
      header: "Code",
      priority: 1,
      width: "minmax(140px, 1.2fr)",
      render: (c) => <RowTitle title={<span className="font-mono">{c.code}</span>} meta={c.listingTitle ?? "Everything you sell"} />,
    },
    { key: "off", header: "Takes off", priority: 1, width: 96, render: (c) => codeTakesOff(c) },
    { key: "when", header: "Dates", priority: 3, width: 196, render: (c) => codeWhen(c, university.timezone) },
    { key: "uses", header: "Uses", align: "right", priority: 2, width: 88, render: (c) => (c.maxUses !== null ? `${c.uses} of ${c.maxUses}` : c.uses) },
    { key: "given", header: "Discount given", align: "right", priority: 2, width: 128, render: (c) => formatMoney(c.discountPaise) },
    { key: "orders", header: "Orders", align: "right", priority: 3, width: 80, render: (c) => c.orders },
    {
      key: "status",
      header: "Status",
      priority: 1,
      width: 96,
      stack: "status",
      render: (c) => {
        // Paused is the listing's own word and tone; a code that works needs no badge.
        const paused = statusTone("listing", "paused");
        return c.status === "paused" ? <Badge tone={paused.tone}>{paused.word}</Badge> : <span className="text-muted">On</span>;
      },
    },
  ];

  return (
    <>
      <MarketplaceAreaNav uni={uni} active="codes" />
      <PageHeader
        title="Discount codes"
        subtitle={SUBTITLE}
        actions={
          canMake ? (
            <ButtonLink href={`${codesHref}?sheet=new-code`} icon="add">
              New code
            </ButtonLink>
          ) : undefined
        }
      />
      <DataTable
        label="Discount codes"
        columns={columns}
        rows={codes}
        rowKey={(c) => c.id}
        rowLabel={(c) => c.code}
        actions={(c) => ({
          primary: mayChange(c)
            ? {
                label: c.status === "active" ? "Pause" : "Switch back on",
                icon: c.status === "active" ? "pause" : "resend",
                action: setCodeStatusAction,
                fields: { uni, codeId: c.id, status: c.status === "active" ? "paused" : "active" },
              }
            : null,
          more: c.listingId ? [{ label: "Open the listing", icon: "forward", href: listingHref(c.listingId) }] : [],
        })}
        empty={
          <div className="py-6 text-center">
            <p className="text-lead font-medium text-ink">No discount codes yet</p>
            <p className="mx-auto mt-1 max-w-[60ch] text-body text-muted">{canMake ? "Make one, then share it with the people you want to reach." : "Codes your institute runs show here."}</p>
            {canMake && (
              <div className="mt-4 flex justify-center">
                <ButtonLink href={`${codesHref}?sheet=new-code`} icon="add">
                  New code
                </ButtonLink>
              </div>
            )}
          </div>
        }
      />
      {canMake && (
        <NewCodeSheet
          uni={uni}
          listings={own.map((l) => ({ id: l.id, title: l.title, batchName: l.batch?.batchName }))}
          everything={everything}
          listingId={typeof sp.listing === "string" ? sp.listing : undefined}
        />
      )}
    </>
  );
}
