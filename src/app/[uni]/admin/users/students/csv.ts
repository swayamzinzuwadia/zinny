import type { StudentRow } from "@/server/core";
import { SOURCE_LABEL } from "./parts";

/** A value a spreadsheet would run as a formula: it starts (after any spaces) with =, +, -, @, a tab or a return, plain or full-width. */
const FORMULA_START = /^[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/;

/** One CSV cell. A value a spreadsheet would run as a formula is made plain text. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (FORMULA_START.test(s) || FORMULA_START.test(s.trimStart())) s = `'${s}`;
  return /[",\n\r]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A mobile number a spreadsheet won't mistake for a sum: "98200 11041" for an Indian number, "00" and the digits for any other. */
export function csvPhone(e164: string | null): string {
  if (!e164) return "";
  const d = e164.replace(/\D/g, "");
  if (e164.startsWith("+91") && d.length === 12) return `${d.slice(2, 7)} ${d.slice(7)}`;
  return e164.startsWith("+") ? `00${d}` : e164;
}

const HEAD = ["Student ID", "Name", "Mobile", "Email", "Batch", "Came from", "Status", "Guardian", "Guardian mobile", "School", "City"];

/** The students list as CSV text. Fees are left out; Finance has its own exports. `cutAt` says the list was longer than the file. */
export function studentsCsv(rows: StudentRow[], cutAt?: number): string {
  const lines = rows.map(({ record: s, seats, waiting }) =>
    [
      s.studentNo,
      s.displayName,
      csvPhone(s.contactPhone),
      s.contactEmail,
      [...seats.map((b) => `${b.courseTitle}, ${b.batchName}`), ...(waiting ? ["Waiting for a seat"] : [])].join("; "),
      SOURCE_LABEL[s.source],
      s.status === "left" ? "Has left" : s.status === "alumni" ? "Alumni" : "Active",
      s.guardianName,
      csvPhone(s.guardianPhone),
      s.school,
      s.city,
    ]
      .map(csvCell)
      .join(","),
  );
  if (cutAt) lines.push(csvCell(`Only the first ${cutAt} students are in this file. Narrow the list with a search or a filter to download the rest.`));
  // The byte order mark makes spreadsheet programs read names in any script correctly.
  return `\uFEFF${[HEAD.join(","), ...lines].join("\r\n")}\r\n`;
}
