/**
 * Report `payments.fee-collection` (v2 fees, part 4): fee instalments by batch and by the
 * month they fall due: how many, what was collected (the receipts), what is still owed and
 * how much of it is overdue, what was waived, and what concessions took off.
 * Filters: date range (of due dates), course, batch. Needs `finance.view`.
 */
import { and, eq, gte, lte } from "drizzle-orm";
import type { ReportDefinition, ReportParams, ReportResult } from "@/contracts/module";
import { batches, courses, enrolments } from "@/db/schema";
import { can, todayIn, withTenant, type Actor } from "@/server/core";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { duePayable } from "./fee-dues";
import { UUID_RE, universityRow } from "./internal";
import { payFeeDues, payManualInvoices } from "./schema";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });

export async function feeCollection(actor: Actor, params: ReportParams): Promise<ReportResult> {
  if (!actor.universityId || !can(actor, "finance.view", { universityId: actor.universityId })) throw new ForbiddenError();
  for (const k of ["courseId", "batchId"] as const) {
    if (params[k] && !UUID_RE.test(params[k]!)) throw new ValidationError("That filter doesn't match anything. Pick it again from the list.");
  }
  if ((params.from && !DATE_RE.test(params.from)) || (params.to && !DATE_RE.test(params.to))) throw new ValidationError("Dates must look like 2026-11-07.");
  return withTenant(actor, async (tx) => {
    const u = await universityRow(tx);
    const today = todayIn(u.timezone);
    const from = params.from ?? addDays(today, -365);
    const to = params.to ?? addDays(today, 90);
    if (from > to) throw new ValidationError("The start date must be on or before the end date.");
    const dues = await tx
      .select({
        dueOn: payFeeDues.dueOn,
        status: payFeeDues.status,
        amountPaise: payFeeDues.amountPaise,
        concessionPaise: payFeeDues.concessionPaise,
        lateFeePaise: payFeeDues.lateFeePaise,
        gstRateBp: payFeeDues.gstRateBp,
        receiptPaise: payManualInvoices.totalPaise,
        courseTitle: courses.title,
        batchId: batches.id,
        batchName: batches.name,
      })
      .from(payFeeDues)
      .innerJoin(enrolments, eq(enrolments.id, payFeeDues.enrolmentId))
      .innerJoin(batches, eq(batches.id, enrolments.batchId))
      .innerJoin(courses, eq(courses.id, payFeeDues.courseId))
      .leftJoin(payManualInvoices, eq(payManualInvoices.id, payFeeDues.invoiceId))
      .where(
        and(
          gte(payFeeDues.dueOn, from),
          lte(payFeeDues.dueOn, to),
          params.courseId ? eq(payFeeDues.courseId, params.courseId) : undefined,
          params.batchId ? eq(enrolments.batchId, params.batchId) : undefined,
        ),
      );
    type Row = { month: string; course: string; batch: string; instalments: number; collected: number; outstanding: number; overdue: number; waived: number; concessions: number };
    const groups = new Map<string, Row>();
    for (const d of dues) {
      const month = d.dueOn.slice(0, 7);
      const key = `${month}|${d.batchId}`;
      const g = groups.get(key) ?? { month, course: d.courseTitle, batch: d.batchName, instalments: 0, collected: 0, outstanding: 0, overdue: 0, waived: 0, concessions: 0 };
      g.instalments++;
      g.concessions += d.concessionPaise;
      if (d.status === "paid") g.collected += d.receiptPaise ?? duePayable(d, u.gstEnabled).totalPaise;
      else if (d.status === "waived") g.waived++;
      else {
        const p = duePayable(d, u.gstEnabled).totalPaise;
        g.outstanding += p;
        if (d.dueOn < today) g.overdue += p;
      }
      groups.set(key, g);
    }
    const rows = [...groups.values()]
      .sort((a, b) => a.month.localeCompare(b.month) || a.course.localeCompare(b.course) || a.batch.localeCompare(b.batch))
      .map((g) => ({ ...g, month: monthLabel(g.month) }));
    return {
      columns: [
        { key: "month", label: "Falls due in", type: "text" },
        { key: "course", label: "Course", type: "text" },
        { key: "batch", label: "Batch", type: "text" },
        { key: "instalments", label: "Instalments", type: "number" },
        { key: "collected", label: "Collected", type: "money" },
        { key: "outstanding", label: "Still owed", type: "money" },
        { key: "overdue", label: "Of which overdue", type: "money" },
        { key: "waived", label: "Waived", type: "number" },
        { key: "concessions", label: "Concessions, before GST", type: "money" },
      ],
      rows,
    };
  });
}

export const feeCollectionReport: ReportDefinition = {
  id: "payments.fee-collection",
  label: "Fees collected and outstanding",
  description: "Fee instalments by batch and by the month they fall due: what was collected, what is still owed and overdue, what was waived.",
  action: "finance.view",
  filters: ["dateRange", "course", "batch"],
  run: feeCollection,
};
