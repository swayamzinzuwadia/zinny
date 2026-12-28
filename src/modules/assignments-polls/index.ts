import type { ZinnyModule } from "@/contracts/module";
import { batchDeleteBlockers } from "./batch-delete";
import { courseMoveBlockers } from "./course-move";
import { BatchAssignmentsSection, CourseAssignmentsTab, ToGradeCard, toGradeRows } from "./components/admin-slots";
import { AssignmentGradesSection, DueSoonCard, LearnerAssignmentsTab } from "./components/learner-slots";
import { CoursePollsTab } from "./components/polls-tab";
import { StudentAssignmentsTab } from "./components/student-assignments-tab";
import { handlers } from "./events";
import { jobs } from "./jobs";
import { seed } from "./seed";

/** assignments-polls: assignments with files, grading, and course polls. Brief: .claude/agents/assignments-polls.md */
const assignmentsPolls: ZinnyModule = {
  id: "assignments-polls",
  // What keeps a batch from being deleted (admin redesign, part 8).
  batchDeleteBlockers,
  // What keeps a course from changing department (admin redesign, part 12d).
  courseMoveBlockers,
  adminCourseTabs: [
    { key: "assignments", label: "Assignments", order: 300, action: "assignment.view", component: CourseAssignmentsTab },
    { key: "polls", label: "Polls", order: 310, action: "poll.manage", component: CoursePollsTab },
  ],
  adminBatchSections: [{ key: "assignments", order: 300, action: "assignment.view", component: BatchAssignmentsSection }],
  // The student page (admin redesign 4.5, part 12a).
  adminStudentTabs: [{ key: "assignments", label: "Assignments", order: 350, action: "assignment.view", component: StudentAssignmentsTab }],
  learnerCourseTabs: [{ key: "assignments", label: "Assignments", order: 300, action: "self.submit_assignment", component: LearnerAssignmentsTab }],
  learnerHubSections: [{ key: "assignment-grades", order: 300, action: "self.submit_assignment", component: AssignmentGradesSection }],
  learnerHomeCards: [{ key: "due-soon", order: 300, action: "self.submit_assignment", component: DueSoonCard }],
  dashboardCards: [{ key: "to-grade-assignments", order: 300, action: "assignment.grade", component: ToGradeCard, needsYou: toGradeRows }],
  eventHandlers: handlers,
  jobs,
  seed,
};

export default assignmentsPolls;
