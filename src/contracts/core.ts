/**
 * Small, stable shapes the core API returns (contracts.md section 8). Modules use
 * these instead of core table types, so core tables can change between waves.
 */
import type { Target } from "@/server/authz/engine";

export type UniversityLite = {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  legalName: string | null;
  gstin: string | null;
  /** False when the institute has turned GST off: prices are shown and charged without tax. */
  gstEnabled: boolean;
  branding: { primaryColor?: string; logoUrl?: string };
};

export type PersonLite = { id: string; name: string; email: string };

/**
 * An institute's own record of a student (core table `students`). The name and contact are the
 * institute's copy, separate from the person's login: reading or changing them never touches `users`.
 */
export type StudentRecord = {
  id: string;
  universityId: string;
  userId: string;
  /** The student ID, like "SCC/26/0042". */
  studentNo: string;
  displayName: string;
  contactEmail: string | null;
  contactPhone: string | null;
  source: "website" | "staff" | "import" | "joining_code" | "marketplace";
  /** The institute's website's own ID for this student. */
  sourceRef: string | null;
  status: "active" | "left" | "alumni";
  guardianName: string | null;
  guardianPhone: string | null;
  school: string | null;
  city: string | null;
  /** Anything else the website sent, as it came. */
  extra: Record<string, unknown>;
  /** Whether the institute's website may sign this student in with a one-time link. */
  websiteSignIn: boolean;
  /** When the student finished their first visit; null while it is still to do, or when they have none to do. */
  welcomedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type CourseLite = {
  id: string;
  title: string;
  departmentId: string;
  programId: string | null;
  status: "draft" | "published" | "archived";
  certificateEnabled: boolean;
  pricePaise: number;
};

export type BatchLite = {
  id: string;
  courseId: string;
  departmentId: string;
  name: string;
  startDate: string;
  endDate: string;
  seatLimit: number;
  status: "draft" | "open" | "closed" | "archived";
  meetingUrl: string | null;
  /** Ready for assertCan: the batch's university, department and id. */
  target: Target;
};

export type EnrolmentStatus = "held" | "active" | "completed" | "cancelled" | "expired" | "ended" | "requested" | "approved";

export type StudentEnrolment = { enrolmentId: string; courseId: string; batchId: string; status: EnrolmentStatus };

export type EnrolmentLite = StudentEnrolment & { userId: string; enrolledAt: Date | null };

/** What `orderForCheckout` returns: the student's own order with its course, batch and seat hold. */
export type CheckoutOrder = {
  order: {
    id: string;
    status: "pending" | "paid" | "failed" | "expired" | "refund_due" | "refunded";
    basePaise: number;
    gstPaise: number;
    totalPaise: number;
    gateway: string;
    gatewayOrderId: string | null;
    gatewayPaymentId: string | null;
    paidAt: Date | null;
    userId: string;
    universityId: string;
  };
  course: { id: string; title: string; gstRateBp: number };
  batch: { id: string; name: string; recorded: boolean };
  enrolment: { id: string; status: EnrolmentStatus; holdExpiresAt: Date | null } | null;
};
