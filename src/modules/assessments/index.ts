import type { ZinnyModule } from "@/contracts/module";
import { batchDeleteBlockers } from "./batch-delete";
import { courseMoveBlockers } from "./course-move";
import { closeExpiredAttempts } from "./attempts";
import { BatchTestsSection, CourseTestsTab, LearnerCourseTestsTab, TestResultsHub, ToGradeCard, UpcomingTestsCard, toGradeTestRows } from "./components/slots";
import { reports } from "./reports";
import { StudentResultsTab } from "./components/student-results-tab";
import { seed } from "./seed";

/** assessments: tests, quizzes, test series and the question pool. Brief: .claude/agents/assessments.md */
const assessments: ZinnyModule = {
  id: "assessments",
  // What keeps a batch from being deleted (admin redesign, part 8).
  batchDeleteBlockers,
  // What keeps a course from changing department (admin redesign, part 12d).
  courseMoveBlockers,
  adminCourseTabs: [{ key: "tests", label: "Tests", order: 400, action: "assess.view_results", component: CourseTestsTab }],
  adminBatchSections: [{ key: "tests", order: 400, action: "assess.view_results", component: BatchTestsSection }],
  // The student page (admin redesign 4.5, part 12a).
  adminStudentTabs: [{ key: "results", label: "Results", order: 300, action: "assess.view_results", component: StudentResultsTab }],
  learnerCourseTabs: [{ key: "tests", label: "Tests", order: 400, action: "self.take_test", component: LearnerCourseTestsTab }],
  learnerHubSections: [{ key: "test-results", order: 400, action: "self.take_test", component: TestResultsHub }],
  learnerHomeCards: [{ key: "upcoming-tests", order: 400, action: "self.take_test", component: UpcomingTestsCard }],
  dashboardCards: [{ key: "to-grade-tests", order: 400, action: "assess.grade", component: ToGradeCard, needsYou: toGradeTestRows }],
  reports,
  jobs: [
    {
      // Submits attempts whose time ran out while the student was away, so results and
      // test.submitted never wait for the student to come back.
      id: "assessments.close-expired-attempts",
      every: "minute",
      run: async (actor) => void (await closeExpiredAttempts(actor)),
    },
  ],
  seed,
};

export default assessments;
