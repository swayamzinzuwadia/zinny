import type { ZinnyModule } from "@/contracts/module";
import { JoinNextCard, LearnerLiveTab } from "./components/learner";
import { BatchAttendanceSection, CourseLiveTab } from "./components/staff";
import { StudentAttendanceTab } from "./components/student-attendance-tab";
import { jobs } from "./jobs";
import { reports } from "./reports";
import { seed } from "./seed";

/**
 * live-classes: join links, the attendance register, attendance percentages and alerts.
 * Brief: .claude/agents/live-classes.md. Routes it owns: /[uni]/learn/join/[batchId]/[date]
 * and /[uni]/admin/products/batches/[id]/attendance (plus /[date] and /[date]/start), and the
 * Live classes area's pages, /[uni]/admin/live (admin redesign, part 6). Its dashboard card
 * ("Attendance today") went: Home's Today list and Live classes › Today show those classes.
 */
const liveClasses: ZinnyModule = {
  id: "live-classes",
  adminCourseTabs: [{ key: "live", label: "Live classes", order: 200, action: "attendance.view", component: CourseLiveTab }],
  adminBatchSections: [{ key: "attendance", order: 200, action: "attendance.view", component: BatchAttendanceSection }],
  // The student page (admin redesign 4.5, part 12a).
  adminStudentTabs: [{ key: "attendance", label: "Attendance", order: 200, action: "attendance.view", component: StudentAttendanceTab }],
  learnerCourseTabs: [{ key: "live", label: "Live classes", order: 200, action: "self.join_class", component: LearnerLiveTab }],
  learnerHomeCards: [{ key: "join-next", order: 200, action: "self.join_class", component: JoinNextCard }],
  reports,
  jobs,
  seed,
};

export default liveClasses;
