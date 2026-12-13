/** Links to Zinny's marketplace from an institute's learner app (src/app/[uni]/learn/view.ts `marketplaceFor`). */
export type ShopLinks = { library: string; browse: string };

/** On Zinny's own address, where the marketplace is. */
export const ZINNY_SHOP: ShopLinks = { library: "/marketplace/library", browse: "/marketplace" };
