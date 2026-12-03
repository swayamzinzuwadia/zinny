import { reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { STUDENT_VIEWS, listStudentRows, type StudentView } from "@/server/core";
import { waitingStudentIds } from "@/modules/connect/arrivals";
import { studentFeeStates } from "@/modules/payments/fees";
import { SOURCE_LABEL } from "../parts";

/**
 * The students list as a CSV file: the same search and filter as on screen, every row of it
 * (up to 5,000), and only the students the viewer may see. Fees are left out; Finance has
 * its own exports.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** A mobile number a spreadsheet won't mistake for a sum: "98200 11041" for an Indian number, "00" and the digits for any other. */
function phone(e164: string | null): string {
  if (!e164) return "";
  const d = e164.replace(/\D/g, "");
  if (e164.startsWith("+91") && d.length === 12) return `${d.slice(2, 7)} ${d.slice(7)}`;
  return e164.startsWith("+") ? `00${d}` : e164;
}

/** One CSV cell. A value that a spreadsheet would run as a formula is made plain text. */
function cell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(req: Request, ctx: { params: Promise<{ uni: string }> }) {
  const { uni } = await ctx.params;
  const { actor, university } = await spaceContext(uni);
  const sees = reach(actor, "user.view", university.id);
  if (!sees.all && sees.departmentIds.size === 0 && sees.batchIds.size === 0) return new Response("Not found", { status: 404 });
  const sp = new URL(req.url).searchParams;
  const view: StudentView = STUDENT_VIEWS.includes(sp.get("view") as StudentView) ? (sp.get("view") as StudentView) : "everyone";
  const [waitingIds, due] = await Promise.all([waitingStudentIds(actor), studentFeeStates(actor)]);
  const list = await listStudentRows(actor, { view, search: sp.get("q") ?? "", waitingStudentIds: waitingIds, feesDueUserIds: [...due.keys()], limit: 5000 });
  const head = ["Student ID", "Name", "Mobile", "Email", "Batch", "Came from", "Status", "Guardian", "Guardian mobile", "School", "City"];
  const lines = list.rows.map(({ record: s, seats, waiting }) =>
    [
      s.studentNo,
      s.displayName,
      phone(s.contactPhone),
      s.contactEmail,
      waiting ? "Waiting for a seat" : seats.map((b) => `${b.courseTitle}, ${b.batchName}`).join("; "),
      SOURCE_LABEL[s.source],
      s.status === "left" ? "Has left" : s.status === "alumni" ? "Alumni" : "Active",
      s.guardianName,
      phone(s.guardianPhone),
      s.school,
      s.city,
    ]
      .map(cell)
      .join(","),
  );
  // The byte order mark makes spreadsheet programs read names in any script correctly.
  const body = `﻿${[head.join(","), ...lines].join("\r\n")}\r\n`;
  return new Response(body, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="students-${uni}.csv"`, "cache-control": "no-store" },
  });
}
