import type { ZinnyModule } from "@/contracts/module";
import { batchDeleteBlockers } from "./batch-delete";
import type { PaymentGateway } from "@/contracts/payments";
import { CourseFeesTab } from "./components/course-fees-tab";
import { FeesDueCard, FeesHubSection } from "./components/learner-fees";
import { FeesOverdueCard, overdueFeeRows } from "./components/fees-attention";
import { RefundsDueCard, failedRefundRows } from "./components/finance-card";
import { InvoicesHubSection } from "./components/invoices-hub-section";
import { StudentFeesTab } from "./components/student-fees-tab";
import { razorpayFromEnv } from "./config";
import { handlers } from "./events";
import { feeCollectionReport } from "./fee-report";
import { jobs } from "./jobs";
import { moneyIn } from "./sales";
import { seed } from "./seed";

/**
 * payments: Razorpay checkout and webhooks, refunds, GST invoice PDFs and the Sales page.
 * Brief: .claude/agents/payments.md
 */
const payments: ZinnyModule = {
  id: "payments",
  // What keeps a batch from being deleted (admin redesign, part 8).
  batchDeleteBlockers,
  /**
   * Razorpay when RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set (read on each use, so a
   * changed environment applies without a code change); otherwise nothing, and core keeps
   * its mock gateway.
   */
  get paymentGateway(): PaymentGateway | undefined {
    return razorpayFromEnv() ?? undefined;
  },
  eventHandlers: handlers,
  // Collected and Revenue for Home, Insights and Finance › Overview (admin redesign 6.11).
  moneyIn,
  jobs,
  reports: [feeCollectionReport],
  seed,
  learnerHubSections: [
    // v2 fees: the learner's instalments, just above their invoices.
    { key: "fees", order: 690, action: "self.view_invoices", component: FeesHubSection },
    { key: "invoices", order: 700, action: "self.view_invoices", component: InvoicesHubSection },
  ],
  learnerHomeCards: [{ key: "fees-due", order: 250, action: "self.view_invoices", component: FeesDueCard }],
  // A course's fee plans (v2 fees), for people who see Finance.
  adminCourseTabs: [{ key: "fees", label: "Fees", order: 600, action: "finance.view", component: CourseFeesTab }],
  // The student page (admin redesign 4.5, part 12a): what they paid and owe.
  adminStudentTabs: [{ key: "fees", label: "Fees and invoices", order: 500, action: "finance.view", component: StudentFeesTab }],
  dashboardCards: [
    { key: "refunds-due", order: 700, action: "finance.refund", component: RefundsDueCard, needsYou: failedRefundRows },
    // v2 fees: overdue instalments, as a row in "Needs you".
    { key: "fees-overdue", order: 705, action: "finance.view", component: FeesOverdueCard, needsYou: overdueFeeRows },
  ],
};

export default payments;
