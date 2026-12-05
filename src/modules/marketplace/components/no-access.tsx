import { Empty, PageHeader } from "@/components/ui";

/**
 * A marketplace page opened by someone who can't see the institute's marketplace area: it says
 * so, and shows nothing of the area, not even its seller state or Zinny's reasons.
 */
export function MarketplaceNoAccess({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <Empty title="You don't have access to the marketplace">Only people who sell or see sales on the marketplace can open it. Ask your Institute Admin.</Empty>
    </>
  );
}
