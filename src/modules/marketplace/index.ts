import type { ZinnyModule } from "@/contracts/module";
import { batchDeleteBlockers } from "./batch-delete";
import { marketplaceCourseLines } from "./components/course-summary";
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
  // What keeps a batch from being deleted (admin redesign, part 8).
  batchDeleteBlockers,
  eventHandlers: handlers,
  seed,
  // Riverside's listings and Sunrise Academy's application: those institutes come from later modules' seeds.
  lateSeed,
  // The course's Marketplace tab became a line on its Overview (admin redesign, part 7): how it sells, and
  // "Sell on the marketplace", which opens New listing in the Marketplace area with the course filled in.
  adminCourseSummary: [{ key: "marketplace", order: 200, action: "marketplace.view", lines: marketplaceCourseLines }],
  // Last on the learner home (900 and up come after "My courses"): the student's own learning comes first.
  learnerHomeCards: [{ key: "library", order: 900, action: "self.view_learning", component: LibraryHomeCard }],
  // Anyone who sees marketplace sales, while the institute sells or is paused (still earning from past sales).
  dashboardCards: [{ key: "marketplace-sales", order: 150, action: "marketplace.view", component: MarketplaceDashboardCard, thisMonth: marketplaceMonthLines }],
};

export default marketplace;
