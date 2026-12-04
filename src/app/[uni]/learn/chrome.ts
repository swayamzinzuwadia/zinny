/**
 * The learner app's links, worked out once for the learn and profile layouts so a test can
 * check what they render: the tabs (nav.tsx) and the account menu. Plain module, no request
 * reads: the layouts pass what they found.
 */
import type { AccountLink } from "./account-menu";
import type { LearnView } from "./nav";
import type { ShopLinks } from "./shop";

/** What LearnTabs and LearnBottomBar take. */
export type LearnTabProps = { base: string; view: LearnView; canShop: boolean; buyerLive: boolean; shop?: ShopLinks };

/**
 * The tabs' props. `shop` is marketplaceFor's answer: null inside a white-label institute's
 * app, so its people get no My library or Marketplace whatever `shopper` (the marketplace's
 * own "may shop") says.
 */
export function learnTabProps(o: { base: string; view: LearnView; shop: ShopLinks | null; shopper: boolean; buyerLive?: boolean }): LearnTabProps {
  return { base: o.base, view: o.view, canShop: o.shopper && o.shop !== null, buyerLive: !!o.buyerLive, shop: o.shop ?? undefined };
}

/**
 * The account menu. On phones the tab bar holds four sections, so the rest live here; wider
 * screens show them as tabs. `profile` and `admin` are this address's links to those apps.
 */
export function learnAccountLinks(tabs: LearnTabProps, o: { invoices: boolean; isAdminUser: boolean; profile: string; admin: string }): AccountLink[] {
  const { base, view, canShop, shop } = tabs;
  return [
    ...(view === "student"
      ? [
          // Same order as the tabs on wider screens.
          { href: `${base}/assignments`, label: "Assignments", phoneOnly: true },
          { href: `${base}/tests`, label: "Tests", phoneOnly: true },
          { href: `${base}/polls`, label: "Polls", phoneOnly: true },
          { href: `${base}/leaderboard`, label: "Leaderboard", phoneOnly: true },
          { href: `${base}/certificates`, label: "Certificates", phoneOnly: true },
          ...(canShop && shop
            ? [
                { href: shop.library, label: "My library", phoneOnly: true },
                { href: shop.browse, label: "Marketplace", phoneOnly: true },
              ]
            : []),
        ]
      : []),
    // Institute courses are free for their students, so most learners never have an invoice.
    ...(o.invoices ? [{ href: `${base}/invoices`, label: "Invoices" }] : []),
    // A parent gets no notifications of their own to set up yet.
    ...(view === "parent" ? [] : [{ href: `${base}/settings/notifications`, label: "Notification settings" }]),
    { href: o.profile, label: "Your profile" },
    ...(o.isAdminUser ? [{ href: o.admin, label: "Admin panel" }] : []),
  ];
}
