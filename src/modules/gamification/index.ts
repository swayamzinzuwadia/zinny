import type { ZinnyModule } from "@/contracts/module";
import { batchDeleteBlockers } from "./batch-delete";
import { courseMoveBlockers } from "./course-move";
import { CourseLeaderboardTab, TopLearnersCard, XpHomeCard, XpHubSection } from "./components/slots";
import { StudentXpTab } from "./components/student-xp-tab";
import { handlers } from "./events";
import { jobs } from "./jobs";
import { seed } from "./seed";

/** gamification: XP rules, badges, challenges and leaderboards, driven by events. Brief: .claude/agents/gamification.md */
const gamification: ZinnyModule = {
  id: "gamification",
  // What keeps a batch from being deleted (admin redesign, part 8).
  batchDeleteBlockers,
  // What keeps a course from changing department (admin redesign, part 12d).
  courseMoveBlockers,
  eventHandlers: handlers,
  jobs,
  learnerCourseTabs: [{ key: "leaderboard", label: "Leaderboard", order: 600, action: "self.view_xp", component: CourseLeaderboardTab }],
  learnerHubSections: [{ key: "xp", order: 600, action: "self.view_xp", component: XpHubSection }],
  learnerHomeCards: [{ key: "xp", order: 600, action: "self.view_xp", component: XpHomeCard }],
  dashboardCards: [{ key: "top-learners", order: 600, action: "leaderboard.view", component: TopLearnersCard }],
  // The student page (admin redesign 4.5, part 12a): their XP and badges.
  adminStudentTabs: [{ key: "xp", label: "XP and badges", order: 700, action: "leaderboard.view", component: StudentXpTab }],
  seed,
};

export default gamification;
