import type { ZinnyModule } from "@/contracts/module";
import { MarketplaceCourseTab } from "./components/course-tab";
import { MarketplaceDashboardCard, marketplaceMonthLines } from "./components/dashboard-card";
import { LibraryHomeCard } from "./components/library";
import { handlers } from "./events";
import { lateSeed, seed } from "./seed";

/**
 * marketplace: institutes sell recorded courses, lectures, combos and seats in live batches to
 * every learner on Zinny, once Zinny approves them (admin redesign, part 1).
 */
const marketplace: ZinnyModule = {
  id: "marketplace",
  eventHandlers: handlers,
  seed,
  // Riverside's listings and Sunrise Academy's application: those institutes come from later modules' seeds.
  lateSeed,
  // Selling a course is "Sell on the marketplace" on its department; the tab shows the seller state when the institute isn't selling.
  adminCourseTabs: [{ key: "marketplace", label: "Marketplace", order: 150, action: "marketplace.manage", component: MarketplaceCourseTab }],
  // Last on the learner home (900 and up come after "My courses"): the student's own learning comes first.
  learnerHomeCards: [{ key: "library", order: 900, action: "self.view_learning", component: LibraryHomeCard }],
  // Anyone who sees marketplace sales, while the institute sells or is paused (still earning from past sales).
  dashboardCards: [{ key: "marketplace-sales", order: 150, action: "marketplace.view", component: MarketplaceDashboardCard, thisMonth: marketplaceMonthLines }],
};

export default marketplace;
