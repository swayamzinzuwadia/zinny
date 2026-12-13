import type { ZinnyModule } from "@/contracts/module";
import { JoinNextCard, LearnerLiveTab } from "./components/learner";
import { BatchAttendanceSection } from "./components/staff";
import { StudentAttendanceTab } from "./components/student-attendance-tab";
import { jobs } from "./jobs";
import { reports } from "./reports";
import { seed } from "./seed";

/**
 * live-classes: join links, the attendance register, attendance percentages and alerts.
 * Brief: .claude/agents/live-classes.md. Routes it owns: /[uni]/learn/join/[batchId]/[date],
 * the Live classes area's pages under /[uni]/admin/live (admin redesign, parts 6 and 8: Today,
 * Timetable, Batches and each batch's workspace, each class's page, Attendance, Class
 * recordings, Changes and holidays, Settings), and the old attendance addresses under
 * /[uni]/admin/products/batches/[id]/attendance, which redirect there. Its dashboard card
 * ("Attendance today") and its course tab ("Live classes") went: Home's Today list and Live
 * classes show those classes, and a course's batches open their workspaces.
 */
const liveClasses: ZinnyModule = {
  id: "live-classes",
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
